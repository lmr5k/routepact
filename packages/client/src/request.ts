import {
  type AnyPactRoute,
  buildEndpointUrl,
  type RouteOptionsRequired,
  type RouteResponse,
} from "@routepact/core";
import { ClientValidationError } from "./errors.js";
import type { ClientRequestOptions, RequestConfig } from "./types.js";

export function createRequest(baseUrl: string, config?: RequestConfig) {
  return async <TPact extends AnyPactRoute>(
    pact: TPact,
    ...[options]: RouteOptionsRequired<TPact> extends true
      ? [options: ClientRequestOptions<TPact>]
      : [options?: ClientRequestOptions<TPact>]
  ): Promise<RouteResponse<TPact, undefined>> => {
    const endpoint = `${baseUrl}${buildEndpointUrl(pact, options)}`;

    if (pact.request && options?.payload !== undefined) {
      const validationResult = await pact.request["~standard"].validate(
        options.payload,
      );
      if (validationResult.issues) {
        throw new ClientValidationError("request", validationResult.issues);
      }
    }

    const isBodyMethod =
      pact.method === "post" ||
      pact.method === "patch" ||
      pact.method === "put";

    let request = new Request(endpoint, {
      ...config?.fetchInit,
      method: pact.method.toUpperCase(),
      headers: { "Content-Type": "application/json" },
      ...(isBodyMethod
        ? { body: JSON.stringify(options?.payload ?? {}) }
        : {}),
    });

    if (config?.beforeRequest) {
      for (const hook of config.beforeRequest) {
        request = (await hook(request)) ?? request;
      }
    }

    let response = await fetch(request);

    if (config?.afterResponse) {
      for (const hook of config.afterResponse) {
        response = (await hook(request, response)) ?? response;
      }
    }

    if (!response.ok) {
      throw new Error(`HTTP error ${response.status}: ${response.statusText}`);
    }

    const responseSchema = pact.response;
    if (!responseSchema) {
      return undefined as RouteResponse<TPact, undefined>;
    }

    const data = (await response.json()) as unknown;
    const validationResult = await responseSchema["~standard"].validate(data);
    if (validationResult.issues) {
      throw new ClientValidationError("response", validationResult.issues);
    }

    return validationResult.value as RouteResponse<TPact>;
  };
}
