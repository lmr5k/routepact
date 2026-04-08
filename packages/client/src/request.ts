import {
  type AnyRoutePact,
  buildEndpointUrl,
  exhaustiveGuard,
  type PactResponse,
  type RouteOptionsRequired,
} from "@routepact/core";
import type { KyInstance, KyResponse } from "ky";
import { ClientValidationError } from "./errors.js";
import type { ClientRequestOptions } from "./types.js";

/**
 * Creates a type-safe request function bound to a ky instance and base URL.
 *
 * The returned function accepts a route pact and infers the required options
 * (params, payload, query) and return type from the pact's Zod schemas.
 *
 * @example
 * const request = createRequest(kyInstance, "https://api.example.com");
 * const result = await request(UserPacts.getById, { params: { id: "123" } });
 */
export function createRequest(apiInstance: KyInstance, baseUrl: string) {
  return async <TPact extends AnyRoutePact>(
    pact: TPact,
    ...[options]: RouteOptionsRequired<TPact> extends true
      ? [options: ClientRequestOptions<TPact>]
      : [options?: ClientRequestOptions<TPact>]
  ): Promise<PactResponse<TPact, undefined>> => {
    const endpoint = `${baseUrl}${buildEndpointUrl(pact, options)}`;

    if (pact.request && options?.payload !== undefined) {
      const validationResult = await pact.request["~standard"].validate(
        options.payload,
      );

      if (validationResult.issues) {
        throw new ClientValidationError("request", validationResult.issues);
      }
    }

    const responseSchema = pact.response;
    const kyOptions = { hooks: options?.hooks };

    let httpResponse: KyResponse;
    switch (pact.method) {
      case "get":
        httpResponse = await apiInstance.get(endpoint, kyOptions);
        break;
      case "post":
        httpResponse = await apiInstance.post(endpoint, {
          ...kyOptions,
          json: options?.payload ?? {},
        });
        break;
      case "patch":
        httpResponse = await apiInstance.patch(endpoint, {
          ...kyOptions,
          json: options?.payload ?? {},
        });
        break;
      case "put":
        httpResponse = await apiInstance.put(endpoint, {
          ...kyOptions,
          json: options?.payload ?? {},
        });
        break;
      case "delete":
        httpResponse = await apiInstance.delete(endpoint, kyOptions);
        break;
      default:
        exhaustiveGuard(pact.method);
    }

    if (!httpResponse.ok) {
      throw new Error(
        `HTTP error ${httpResponse.status}: ${httpResponse.statusText}`,
      );
    }

    if (responseSchema === undefined) {
      return undefined as PactResponse<TPact, undefined>;
    }

    const data = await httpResponse.json<unknown>();
    const validationResult = await responseSchema["~standard"].validate(data);
    if (validationResult.issues) {
      throw new ClientValidationError("response", validationResult.issues);
    }

    return validationResult.value as PactResponse<TPact>;
  };
}
