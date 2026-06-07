import {
  type AnyPactRoute,
  buildEndpointUrl,
  type RouteEvent,
  type RouteOptions,
  type RouteOptionsRequired,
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
        onEvent: (event: RouteEvent<TPact>) => void,
        onError?: (error: unknown) => void,
      ]
    : [
        options: RouteOptions<TPact> | undefined,
        onEvent: (event: RouteEvent<TPact>) => void,
        onError?: (error: unknown) => void,
      ]
): () => void {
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
    source.onerror = (e) => onError(e);
  }

  return () => source.close();
}
