import {
  ClientValidationError,
  createClient,
  StreamContentTypeError,
  StreamStatusError,
  UnexpectedStatusError,
} from "@routepact/client";
import { definePact } from "@routepact/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import z from "zod/v4";

// ---------------------------------------------------------------------------
// Shared pact groups
// ---------------------------------------------------------------------------

const SseEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message"), text: z.string() }),
  z.object({ type: z.literal("ping"), timestamp: z.number() }),
]);

const SsePacts = definePact({
  stream: {
    path: "/stream/:id",
    method: "get",
    sse: true,
    events: SseEventSchema,
  },
});

const SseNoParamsPacts = definePact({
  notifications: {
    path: "/notifications",
    method: "get",
    sse: true,
    events: z.object({ message: z.string() }),
  },
});

const SsePostPacts = definePact({
  ask: {
    path: "/ask",
    method: "post",
    sse: true,
    request: z.object({ prompt: z.string() }),
    events: z.object({ message: z.string() }),
  },
});

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function sseBody(chunks: string[], { truncate = false } = {}) {
  const encoder = new TextEncoder();
  let next = 0;

  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (next < chunks.length) {
        controller.enqueue(encoder.encode(chunks[next++]));
      } else if (truncate) {
        controller.error(new Error("connection reset"));
      } else {
        controller.close();
      }
    },
  });
}

function makeFetch(response: Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response),
  );
  return vi.mocked(fetch);
}

function makeSseFetch(chunks: string[], options?: { truncate?: boolean }) {
  return makeFetch(
    new Response(sseBody(chunks, options), {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    }),
  );
}

function frame(data: unknown) {
  return `data: ${JSON.stringify(data)}\n\n`;
}

const sentRequest = (mockFetch: ReturnType<typeof makeFetch>) =>
  mockFetch.mock.calls[0][0] as Request;

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Requesting the stream
// ---------------------------------------------------------------------------

describe("client.stream request", () => {
  it("requests the correct URL with params", async () => {
    const mockFetch = makeSseFetch([]);

    createClient("https://api.test").stream(
      SsePacts.stream,
      { params: { id: "42" } },
      vi.fn(),
    );

    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(sentRequest(mockFetch).url).toBe("https://api.test/stream/42");
  });

  it("requests the correct URL without params", async () => {
    const mockFetch = makeSseFetch([]);

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      vi.fn(),
    );

    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(sentRequest(mockFetch).url).toBe("https://api.test/notifications");
  });

  it("appends query parameters to the URL", async () => {
    const QuerySsePacts = definePact({
      stream: {
        path: "/stream",
        method: "get",
        sse: true,
        query: z.object({ room: z.string() }),
        events: z.object({ message: z.string() }),
      },
    });
    const mockFetch = makeSseFetch([]);

    createClient("https://api.test").stream(
      QuerySsePacts.stream,
      { query: { room: "general" } },
      vi.fn(),
    );

    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(sentRequest(mockFetch).url).toBe(
      "https://api.test/stream?room=general",
    );
  });

  it("asks for an event stream", async () => {
    const mockFetch = makeSseFetch([]);

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      vi.fn(),
    );

    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(sentRequest(mockFetch).headers.get("Accept")).toBe(
      "text/event-stream",
    );
  });

  it("runs the beforeRequest hooks", async () => {
    const mockFetch = makeSseFetch([]);

    createClient("https://api.test", {
      beforeRequest: [
        (request) =>
          new Request(request, {
            headers: {
              ...Object.fromEntries(request.headers),
              Authorization: "Bearer token",
            },
          }),
      ],
    }).stream(SseNoParamsPacts.notifications, undefined, vi.fn());

    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(sentRequest(mockFetch).headers.get("Authorization")).toBe(
      "Bearer token",
    );
  });

  it("forwards fetchInit to the request", async () => {
    const mockFetch = makeSseFetch([]);

    createClient("https://api.test", {
      fetchInit: { credentials: "include" },
    }).stream(SseNoParamsPacts.notifications, undefined, vi.fn());

    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(sentRequest(mockFetch).credentials).toBe("include");
  });

  it("runs the afterResponse hooks", async () => {
    makeSseFetch([]);
    const afterResponse = vi.fn();

    createClient("https://api.test", { afterResponse: [afterResponse] }).stream(
      SseNoParamsPacts.notifications,
      undefined,
      vi.fn(),
    );

    await vi.waitFor(() => expect(afterResponse).toHaveBeenCalledOnce());
  });

  it("uses fetchImpl instead of the global fetch", async () => {
    const mockFetch = makeSseFetch([]);
    const fetchImpl = vi.fn(
      async () =>
        new Response(sseBody([frame({ message: "hi" })]), {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        }),
    );
    const onEvent = vi.fn();

    createClient("https://api.test", { fetchImpl }).stream(
      SseNoParamsPacts.notifications,
      undefined,
      onEvent,
    );

    await vi.waitFor(() =>
      expect(onEvent).toHaveBeenCalledWith({ message: "hi" }),
    );
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("sends the payload of a post stream as the request body", async () => {
    const mockFetch = makeSseFetch([]);

    createClient("https://api.test").stream(
      SsePostPacts.ask,
      { payload: { prompt: "why" } },
      vi.fn(),
    );

    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const request = sentRequest(mockFetch);
    expect(request.method).toBe("POST");
    await expect(request.json()).resolves.toEqual({ prompt: "why" });
  });

  it("reports an invalid payload without requesting anything", async () => {
    const mockFetch = makeSseFetch([]);
    const onError = vi.fn();

    createClient("https://api.test").stream(
      SsePostPacts.ask,
      // @ts-expect-error - prompt must be a string
      { payload: { prompt: 42 } },
      vi.fn(),
      onError,
    );

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(onError.mock.calls[0][0]).toBeInstanceOf(ClientValidationError);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Reading the stream
// ---------------------------------------------------------------------------

describe("client.stream events", () => {
  it("calls onEvent with validated event data", async () => {
    makeSseFetch([frame({ type: "message", text: "hello" })]);
    const onEvent = vi.fn();

    createClient("https://api.test").stream(
      SsePacts.stream,
      { params: { id: "1" } },
      onEvent,
    );

    await vi.waitFor(() =>
      expect(onEvent).toHaveBeenCalledWith({ type: "message", text: "hello" }),
    );
  });

  it("calls onEvent for both discriminated union members, in order", async () => {
    makeSseFetch([
      frame({ type: "message", text: "hi" }),
      frame({ type: "ping", timestamp: 1234 }),
    ]);
    const events: unknown[] = [];

    createClient("https://api.test").stream(
      SsePacts.stream,
      { params: { id: "1" } },
      (event) => events.push(event),
    );

    await vi.waitFor(() => expect(events).toHaveLength(2));
    expect(events).toEqual([
      { type: "message", text: "hi" },
      { type: "ping", timestamp: 1234 },
    ]);
  });

  it("joins multiple data lines of one frame with a newline", async () => {
    makeSseFetch(['data: {"message":\ndata: "multi line"}\n\n']);
    const onEvent = vi.fn();

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      onEvent,
    );

    await vi.waitFor(() =>
      expect(onEvent).toHaveBeenCalledWith({ message: "multi line" }),
    );
  });

  it("discards comment lines", async () => {
    makeSseFetch([
      ": keep alive\n\n",
      `: another comment\n${frame({ message: "after comments" })}`,
    ]);
    const onEvent = vi.fn();
    const onError = vi.fn();

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      onEvent,
      onError,
    );

    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledOnce());
    expect(onEvent).toHaveBeenCalledWith({ message: "after comments" });
    expect(onError).not.toHaveBeenCalled();
  });

  it("parses frames delimited by CRLF", async () => {
    makeSseFetch([
      'data: {"message":"crlf"}\r\n\r\n',
      'data: {"message":\r\ndata: "crlf multi"}\r\n\r\n',
    ]);
    const events: unknown[] = [];

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      (event) => events.push(event),
    );

    await vi.waitFor(() => expect(events).toHaveLength(2));
    expect(events).toEqual([{ message: "crlf" }, { message: "crlf multi" }]);
  });

  it("reads a frame that arrives split across chunks", async () => {
    makeSseFetch(['data: {"mess', 'age":"split"}', "\n", "\n"]);
    const onEvent = vi.fn();

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      onEvent,
    );

    await vi.waitFor(() =>
      expect(onEvent).toHaveBeenCalledWith({ message: "split" }),
    );
  });

  it("reads data without a space after the colon", async () => {
    makeSseFetch(['data:{"message":"tight"}\n\n']);
    const onEvent = vi.fn();

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      onEvent,
    );

    await vi.waitFor(() =>
      expect(onEvent).toHaveBeenCalledWith({ message: "tight" }),
    );
  });

  it("calls onError when event validation fails and keeps reading", async () => {
    makeSseFetch([
      frame({ type: "unknown", text: "bad" }),
      frame({ type: "message", text: "good" }),
    ]);
    const onEvent = vi.fn();
    const onError = vi.fn();

    createClient("https://api.test").stream(
      SsePacts.stream,
      { params: { id: "1" } },
      onEvent,
      onError,
    );

    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledOnce());
    expect(onEvent).toHaveBeenCalledWith({ type: "message", text: "good" });
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0][0]).toBeInstanceOf(ClientValidationError);
  });

  it("does not call onError when the stream ends normally", async () => {
    makeSseFetch([frame({ message: "only one" })]);
    const onEvent = vi.fn();
    const onError = vi.fn();

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      onEvent,
      onError,
    );

    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledOnce());
    expect(onError).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Failures
// ---------------------------------------------------------------------------

describe("client.stream failures", () => {
  it("reports a truncated stream to onError after the events it did receive", async () => {
    makeSseFetch([frame({ message: "before the cut" })], { truncate: true });
    const onEvent = vi.fn();
    const onError = vi.fn();

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      onEvent,
      onError,
    );

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(onEvent).toHaveBeenCalledWith({ message: "before the cut" });
    expect(String(onError.mock.calls[0][0])).toContain("connection reset");
  });

  it("reports a declared error status as a typed StreamStatusError", async () => {
    makeFetch(
      new Response(JSON.stringify({ error: "session expired" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const onError = vi.fn();

    createClient("https://api.test", {
      defaultResponses: { 401: z.object({ error: z.string() }) },
    }).stream(SseNoParamsPacts.notifications, undefined, vi.fn(), onError);

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    const error = onError.mock.calls[0][0] as StreamStatusError;
    expect(error).toBeInstanceOf(StreamStatusError);
    expect(error.status).toBe(401);
    expect(error.body).toEqual({ error: "session expired" });
  });

  it("reports an undeclared error status as an UnexpectedStatusError", async () => {
    makeFetch(
      new Response(JSON.stringify({ error: "boom" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const onError = vi.fn();

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      vi.fn(),
      onError,
    );

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    const error = onError.mock.calls[0][0] as UnexpectedStatusError;
    expect(error).toBeInstanceOf(UnexpectedStatusError);
    expect(error.status).toBe(500);
    expect(error.body).toEqual({ error: "boom" });
  });

  it("reports a response that is not an event stream", async () => {
    makeFetch(
      new Response("<html>login</html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    );
    const onEvent = vi.fn();
    const onError = vi.fn();

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      onEvent,
      onError,
    );

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    const error = onError.mock.calls[0][0] as StreamContentTypeError;
    expect(error).toBeInstanceOf(StreamContentTypeError);
    expect(error.contentType).toBe("text/html");
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("accepts a content type that carries a charset", async () => {
    makeFetch(
      new Response(sseBody([frame({ message: "charset" })]), {
        status: 200,
        headers: { "Content-Type": "text/event-stream; charset=utf-8" },
      }),
    );
    const onEvent = vi.fn();

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      onEvent,
    );

    await vi.waitFor(() =>
      expect(onEvent).toHaveBeenCalledWith({ message: "charset" }),
    );
  });

  it("reports a malformed frame and keeps reading", async () => {
    makeSseFetch(["data: not json\n\n", frame({ message: "still here" })]);
    const onEvent = vi.fn();
    const onError = vi.fn();

    createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      onEvent,
      onError,
    );

    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledOnce());
    expect(onEvent).toHaveBeenCalledWith({ message: "still here" });
    expect(onError).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// Closing
// ---------------------------------------------------------------------------

describe("client.stream close", () => {
  it("handles cancellation when abort has already errored the body", async () => {
    let streamController: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
      },
    });
    const abortError = new DOMException(
      "The operation was aborted",
      "AbortError",
    );
    const fetchImpl = vi.fn(async (request: Request) => {
      request.signal.addEventListener("abort", () => {
        streamController.error(abortError);
      });
      return new Response(body, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    });
    const onError = vi.fn();
    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandledRejection);

    try {
      const close = createClient("https://api.test", { fetchImpl }).stream(
        SseNoParamsPacts.notifications,
        undefined,
        vi.fn(),
        onError,
      );

      await vi.waitFor(() => expect(body.locked).toBe(true));
      close();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(unhandledRejections).toEqual([]);
      expect(onError).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", onUnhandledRejection);
    }
  });

  it("aborts the request signal", async () => {
    const mockFetch = makeSseFetch([]);

    const close = createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      vi.fn(),
    );

    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const { signal } = sentRequest(mockFetch);
    expect(signal.aborted).toBe(false);

    close();
    expect(signal.aborted).toBe(true);
  });

  it("cancels the response body and stops delivering events", async () => {
    const encoder = new TextEncoder();
    const cancelled = vi.fn();
    let streamController: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
      },
      cancel: cancelled,
    });
    makeFetch(
      new Response(body, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );
    const onEvent = vi.fn();
    const onError = vi.fn();

    const close = createClient("https://api.test").stream(
      SseNoParamsPacts.notifications,
      undefined,
      onEvent,
      onError,
    );

    // biome-ignore lint/style/noNonNullAssertion: assigned synchronously by the stream constructor
    streamController!.enqueue(encoder.encode(frame({ message: "first" })));
    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledOnce());

    close();

    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
    expect(onEvent).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });
});
