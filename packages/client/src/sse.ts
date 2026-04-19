import {
  type AnyPactRoute,
  buildEndpointUrl,
  type RouteOptions,
  type RouteOptionsRequired,
  type RouteResponse,
} from "@routepact/core";
import { ClientValidationError } from "./errors.js";

export function createSSESubscription<
  TPact extends AnyPactRoute & { sse: true },
>(
  pact: TPact,
  baseUrl: string,
  ...[options, onEvent, onError]: RouteOptionsRequired<TPact> extends true
    ? [
        options: RouteOptions<TPact>,
        onEvent: (event: RouteResponse<TPact>) => void,
        onError?: (error: unknown) => void,
      ]
    : [
        options: RouteOptions<TPact> | undefined,
        onEvent: (event: RouteResponse<TPact>) => void,
        onError?: (error: unknown) => void,
      ]
): () => void {
  const url = `${baseUrl}${buildEndpointUrl(pact, options as RouteOptions<TPact>)}`;
  const source = new EventSource(url);

  source.onmessage = (event) => {
    const parsed = JSON.parse(event.data) as unknown;

    if (pact.response) {
      Promise.resolve(pact.response["~standard"].validate(parsed)).then(
        (result) => {
          if (result.issues) {
            onError?.(new ClientValidationError("response", result.issues));
          } else {
            onEvent(result.value as RouteResponse<TPact>);
          }
        },
      );
    } else {
      onEvent(parsed as RouteResponse<TPact>);
    }
  };

  if (onError) {
    source.onerror = (e) => onError(e);
  }

  return () => source.close();
}
