import {
  type AnyPactRoute,
  buildEndpointUrl,
  type ResponseSchemaMap,
  type RouteClientResult,
  type RouteEvent,
  type RouteOptions,
  type RouteOptionsRequired,
} from "@routepact/core";
import { ClientValidationError, UnexpectedStatusError } from "./errors.js";
import type { RequestConfig } from "./types.js";

export function createClient<
  TDefaultResponse extends ResponseSchemaMap = Record<never, never>,
>(baseUrl: string, config?: RequestConfig<TDefaultResponse>) {
  return {
    request: async <TPact extends AnyPactRoute>(
      pact: TPact,
      ...[options]: RouteOptionsRequired<TPact> extends true
        ? [options: RouteOptions<TPact>]
        : [options?: RouteOptions<TPact>]
    ): Promise<RouteClientResult<TPact, TDefaultResponse> & {}> => {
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

      const pactResponses = pact.response ?? {};
      const schema =
        status in pactResponses
          ? pactResponses[status]
          : config?.defaultResponses?.[status];

      if (schema === null) {
        return { status, body: undefined } as RouteClientResult<
          TPact,
          TDefaultResponse
        > & {};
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
      } as RouteClientResult<TPact, TDefaultResponse> & {};
    },

    stream: <TPact extends AnyPactRoute & { sse: true }>(
      pact: TPact,
      ...[options, onEvent, onError]: RouteOptionsRequired<TPact> extends true
        ? [
            options: RouteOptions<TPact>,
            onEvent: (event: RouteEvent<TPact>) => void,
            onError?: (error: unknown) => void,
          ]
        : [
            options: RouteOptions<TPact> | undefined,
            onEvent: (event: RouteEvent<TPact>) => void,
            onError?: (error: unknown) => void,
          ]
    ): (() => void) => {
      const url = `${baseUrl}${buildEndpointUrl(pact, options as RouteOptions<TPact>)}`;
      const source = new EventSource(url);

      source.onmessage = (event) => {
        const parsed = JSON.parse(event.data) as unknown;

        Promise.resolve(pact.events["~standard"].validate(parsed)).then(
          (result) => {
            if (result.issues) {
              onError?.(new ClientValidationError("response", result.issues));
            } else {
              onEvent(result.value as RouteEvent<TPact>);
            }
          },
        );
      };

      if (onError) {
        source.onerror = (error) => onError(error);
      }

      return () => source.close();
    },
  };
}
