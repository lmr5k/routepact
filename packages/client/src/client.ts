import {
  type AnyPactRoute,
  buildEndpointUrl,
  type ResponseSchemaMap,
  type RouteClientResult,
  type RouteEvent,
  type RouteOptions,
  type RouteOptionsRequired,
} from "@routepact/core";
import {
  ClientValidationError,
  StreamContentTypeError,
  StreamStatusError,
  UnexpectedStatusError,
} from "./errors.js";
import type { FetchImpl, RequestConfig } from "./types.js";

const SSE_MEDIA_TYPE = "text/event-stream";

const FRAME_SEPARATOR = /\r\n\r\n|\n\n|\r\r/;
const LINE_SEPARATOR = /\r\n|\r|\n/;

async function prepareRequest<TDefaultResponse extends ResponseSchemaMap>(
  endpoint: string,
  pact: AnyPactRoute,
  payload: unknown,
  config: RequestConfig<TDefaultResponse> | undefined,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
): Promise<Request> {
  if (pact.request && payload !== undefined) {
    const validationResult = await pact.request["~standard"].validate(payload);
    if (validationResult.issues) {
      throw new ClientValidationError("request", validationResult.issues);
    }
  }

  const isBodyMethod =
    pact.method === "post" || pact.method === "patch" || pact.method === "put";

  let request = new Request(endpoint, {
    ...config?.fetchInit,
    ...init,
    method: pact.method.toUpperCase(),
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...(isBodyMethod ? { body: JSON.stringify(payload ?? {}) } : {}),
  });

  for (const hook of config?.beforeRequest ?? []) {
    request = (await hook(request)) ?? request;
  }

  return request;
}

async function runAfterResponse<TDefaultResponse extends ResponseSchemaMap>(
  request: Request,
  response: Response,
  config: RequestConfig<TDefaultResponse> | undefined,
): Promise<Response> {
  let current = response;
  for (const hook of config?.afterResponse ?? []) {
    current = (await hook(request, current)) ?? current;
  }
  return current;
}

async function parseResponse<TDefaultResponse extends ResponseSchemaMap>(
  pact: AnyPactRoute,
  response: Response,
  config: RequestConfig<TDefaultResponse> | undefined,
): Promise<{ status: number; body: unknown }> {
  const { status } = response;

  const pactResponses = pact.response ?? {};
  const schema =
    status in pactResponses
      ? pactResponses[status]
      : config?.defaultResponses?.[status];

  if (schema === null) {
    return { status, body: undefined };
  }

  if (schema === undefined) {
    throw new UnexpectedStatusError(
      status,
      await response.json().catch(() => ({})),
    );
  }

  const data: unknown = await response.json();
  const validationResult = await schema["~standard"].validate(data);
  if (validationResult.issues) {
    throw new ClientValidationError("response", validationResult.issues);
  }

  return { status, body: validationResult.value };
}

function frameData(frame: string): string | undefined {
  const data = frame
    .split(LINE_SEPARATOR)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).replace(/^ /, ""))
    .join("\n");

  return data === "" ? undefined : data;
}

async function readFrames(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onFrame: (data: string) => Promise<void>,
): Promise<void> {
  const reader = body.getReader();
  const cancel = () => {
    reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });

  try {
    const decoder = new TextDecoder();
    let buffer = "";

    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) {
        return;
      }

      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split(FRAME_SEPARATOR);
      buffer = frames.pop() ?? "";

      for (const frame of frames) {
        if (signal.aborted) {
          return;
        }

        const data = frameData(frame);
        if (data !== undefined) {
          await onFrame(data);
        }
      }
    }
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export function createClient<
  TDefaultResponse extends ResponseSchemaMap = Record<never, never>,
>(baseUrl: string, config?: RequestConfig<TDefaultResponse>) {
  const doFetch: FetchImpl = config?.fetchImpl ?? ((request) => fetch(request));

  return {
    request: async <TPact extends AnyPactRoute>(
      pact: TPact,
      ...[options]: RouteOptionsRequired<TPact> extends true
        ? [options: RouteOptions<TPact>]
        : [options?: RouteOptions<TPact>]
    ): Promise<RouteClientResult<TPact, TDefaultResponse> & {}> => {
      const endpoint = `${baseUrl}${buildEndpointUrl(pact, options)}`;

      const request = await prepareRequest(
        endpoint,
        pact,
        options?.payload,
        config,
      );

      const response = await runAfterResponse(
        request,
        await doFetch(request),
        config,
      );

      // biome-ignore lint/nursery/noUnsafeTypeAssertion: the schema of the status has validated the body
      return (await parseResponse(pact, response, config)) as RouteClientResult<
        TPact,
        TDefaultResponse
      > & {};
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
      const routeOptions: RouteOptions<TPact> | undefined = options;
      const endpoint = `${baseUrl}${buildEndpointUrl(pact, routeOptions)}`;
      const controller = new AbortController();

      const handleFrame = async (data: string) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(data);
        } catch (error) {
          onError?.(error);
          return;
        }

        const result = await pact.events["~standard"].validate(parsed);
        if (result.issues) {
          onError?.(new ClientValidationError("response", result.issues));
        } else {
          // biome-ignore lint/nursery/noUnsafeTypeAssertion: the schema of the pact has validated the event
          onEvent(result.value as RouteEvent<TPact>);
        }
      };

      const run = async () => {
        const request = await prepareRequest(
          endpoint,
          pact,
          routeOptions?.payload,
          config,
          { headers: { Accept: SSE_MEDIA_TYPE }, signal: controller.signal },
        );

        const response = await runAfterResponse(
          request,
          await doFetch(request),
          config,
        );

        if (!response.ok) {
          const { status, body } = await parseResponse(pact, response, config);
          throw new StreamStatusError(status, body);
        }

        const contentType = response.headers.get("content-type");
        if (!contentType?.toLowerCase().includes(SSE_MEDIA_TYPE)) {
          throw new StreamContentTypeError(contentType);
        }

        if (!response.body) {
          throw new Error(
            "SSE response has no readable body — this fetch implementation buffers instead of streaming, pass a streaming one as `fetchImpl`",
          );
        }

        await readFrames(response.body, controller.signal, handleFrame);
      };

      run().catch((error) => {
        if (!controller.signal.aborted) {
          onError?.(error);
        }
      });

      return () => controller.abort();
    },
  };
}
