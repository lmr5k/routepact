import {
  type AnyRoutePact,
  buildEndpoint,
  exhaustiveGuard,
  type PactResponse,
  type RouteOptions,
  type RouteOptionsRequired,
} from "@routepact/core";
import type { Hooks, KyInstance, KyResponse } from "ky";
import type z from "zod/v4";
import { ClientValidationError } from "./errors.js";

/**
 * Creates a type-safe request function bound to a ky instance and base URL.
 *
 * The returned function accepts a route pact and infers the required options
 * (params, payload, queries) and return type from the pact's Zod schemas.
 *
 * @example
 * const request = createRequest(kyInstance, "https://api.example.com");
 * const result = await request(UserPacts.getById, { params: { id: "123" } });
 */
export function createRequest(apiInstance: KyInstance, baseUrl: string) {
  return async <TPact extends AnyRoutePact>(
    pact: TPact,
    ...[options]: RouteOptionsRequired<TPact> extends true
      ? [options: RouteOptions<TPact> & { hooks?: Hooks }]
      : [options?: RouteOptions<TPact> & { hooks?: Hooks }]
  ): Promise<PactResponse<TPact>> => {
    const endpoint = `${baseUrl}${buildEndpoint(pact, options)}`;

    if (pact.request && options?.payload !== undefined) {
      pact.request.parse(options.payload);
    }

    const responseSchema = pact.response;
    const responseMetaSchema = pact.meta;
    const kyOptions = { hooks: options?.hooks };

    let httpResponse: KyResponse;
    switch (pact.method) {
      case "get":
        httpResponse = await apiInstance.get(endpoint, kyOptions);
        break;
      case "post":
        httpResponse = await apiInstance.post(endpoint, {
          ...kyOptions,
          json: { resource: options?.payload ?? {} },
        });
        break;
      case "patch":
        httpResponse = await apiInstance.patch(endpoint, {
          ...kyOptions,
          json: { resource: options?.payload ?? {} },
        });
        break;
      case "put":
        httpResponse = await apiInstance.put(endpoint, {
          ...kyOptions,
          json: { resource: options?.payload ?? {} },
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

    const data = await httpResponse.json<{
      resource?: unknown;
      meta?: unknown;
    }>();

    if (data.resource && responseSchema) {
      const dataParseResult = responseSchema.safeParse(data.resource);
      if (!dataParseResult.success) {
        throw new ClientValidationError("resource", dataParseResult.error);
      }

      let meta: z.infer<TPact["meta"]> | undefined;
      if (responseMetaSchema && data.meta) {
        const metaParseResult = responseMetaSchema.safeParse(data.meta);
        if (!metaParseResult.success) {
          throw new ClientValidationError("meta", metaParseResult.error);
        }
        meta = metaParseResult.data as z.infer<TPact["meta"]>;
      }

      return {
        resource: dataParseResult.data,
        meta,
      } as PactResponse<TPact>;
    }

    return { resource: undefined } as PactResponse<TPact>;
  };
}
