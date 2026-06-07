import {
  type AnyPactRoute,
  buildEndpointUrl,
  type RouteClientResult,
  type RouteOptionsRequired,
} from "@routepact/core";
import { ClientValidationError, UnexpectedStatusError } from "./errors.js";
import type { ClientRequestOptions, RequestConfig } from "./types.js";

export function createClient(baseUrl: string, config?: RequestConfig) {
  return {
    request: async <TPact extends AnyPactRoute>(
      pact: TPact,
      ...[options]: RouteOptionsRequired<TPact> extends true
        ? [options: ClientRequestOptions<TPact>]
        : [options?: ClientRequestOptions<TPact>]
    ): Promise<RouteClientResult<TPact>> => {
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

      const { status } = response;
      const schema = pact.response?.[status];

      if (schema === null) {
        return { status, body: undefined } as RouteClientResult<TPact>;
      }

      if (schema === undefined) {
        throw new UnexpectedStatusError(
          status,
          await response.json().catch(() => ({})),
        );
      }

      const data = (await response.json()) as unknown;
      const validationResult = await schema["~standard"].validate(data);
      if (validationResult.issues) {
        throw new ClientValidationError("response", validationResult.issues);
      }

      return {
        status,
        body: validationResult.value,
      } as RouteClientResult<TPact>;
    },
  };
}
