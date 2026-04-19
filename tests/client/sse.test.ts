import {
  ClientValidationError,
  createSSESubscription,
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
    response: SseEventSchema,
  },
});

const SseNoParamsPacts = definePact({
  notifications: {
    path: "/notifications",
    method: "get",
    sse: true,
    response: z.object({ message: z.string() }),
  },
});

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function makeMockEventSource() {
  const close = vi.fn();
  let storedUrl = "";
  let storedOnmessage: ((e: MessageEvent) => void) | null = null;
  let storedOnerror: ((e: Event) => void) | null = null;

  class MockEventSourceClass {
    constructor(url: string) {
      storedUrl = url;
    }
    get onmessage() {
      return storedOnmessage;
    }
    set onmessage(fn: ((e: MessageEvent) => void) | null) {
      storedOnmessage = fn;
    }
    get onerror() {
      return storedOnerror;
    }
    set onerror(fn: ((e: Event) => void) | null) {
      storedOnerror = fn;
    }
    close = close;
  }

  vi.stubGlobal("EventSource", MockEventSourceClass);

  return {
    get url() {
      return storedUrl;
    },
    close,
    trigger: (data: unknown) => {
      storedOnmessage?.({ data: JSON.stringify(data) } as MessageEvent);
    },
    triggerError: (e: Event = new Event("error")) => {
      storedOnerror?.(e);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("createSSESubscription", () => {
  it("opens an EventSource to the correct URL with params", () => {
    const mock = makeMockEventSource();

    createSSESubscription(
      SsePacts.stream,
      "https://api.test",
      { params: { id: "42" } },
      vi.fn(),
    );

    expect(mock.url).toBe("https://api.test/stream/42");
  });

  it("opens an EventSource to the correct URL without params", () => {
    const mock = makeMockEventSource();

    createSSESubscription(
      SseNoParamsPacts.notifications,
      "https://api.test",
      undefined,
      vi.fn(),
    );

    expect(mock.url).toBe("https://api.test/notifications");
  });

  it("calls onEvent with validated event data", async () => {
    const { trigger } = makeMockEventSource();
    const onEvent = vi.fn();

    createSSESubscription(
      SsePacts.stream,
      "https://api.test",
      { params: { id: "1" } },
      onEvent,
    );
    trigger({ type: "message", text: "hello" });
    await Promise.resolve();

    expect(onEvent).toHaveBeenCalledWith({ type: "message", text: "hello" });
  });

  it("calls onEvent for both discriminated union members", async () => {
    const { trigger } = makeMockEventSource();
    const events: unknown[] = [];

    createSSESubscription(
      SsePacts.stream,
      "https://api.test",
      { params: { id: "1" } },
      (e) => events.push(e),
    );
    trigger({ type: "message", text: "hi" });
    trigger({ type: "ping", timestamp: 1234 });
    await Promise.resolve();

    expect(events).toEqual([
      { type: "message", text: "hi" },
      { type: "ping", timestamp: 1234 },
    ]);
  });

  it("calls onError when event validation fails", async () => {
    const { trigger } = makeMockEventSource();
    const onEvent = vi.fn();
    const onError = vi.fn();

    createSSESubscription(
      SsePacts.stream,
      "https://api.test",
      { params: { id: "1" } },
      onEvent,
      onError,
    );
    trigger({ type: "unknown", text: "bad" });
    await Promise.resolve();

    expect(onEvent).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0][0]).toBeInstanceOf(ClientValidationError);
  });

  it("calls onError on EventSource connection error", () => {
    const { triggerError } = makeMockEventSource();
    const onError = vi.fn();

    createSSESubscription(
      SsePacts.stream,
      "https://api.test",
      { params: { id: "1" } },
      vi.fn(),
      onError,
    );
    const e = new Event("error");
    triggerError(e);

    expect(onError).toHaveBeenCalledWith(e);
  });

  it("returned cleanup function closes the EventSource", () => {
    const mock = makeMockEventSource();

    const close = createSSESubscription(
      SsePacts.stream,
      "https://api.test",
      { params: { id: "1" } },
      vi.fn(),
    );
    close();

    expect(mock.close).toHaveBeenCalledOnce();
  });

  it("appends query parameters to the URL", () => {
    const QuerySsePacts = definePact({
      stream: {
        path: "/stream",
        method: "get",
        sse: true,
        query: z.object({ room: z.string() }),
        response: z.object({ message: z.string() }),
      },
    });

    const mock = makeMockEventSource();

    createSSESubscription(
      QuerySsePacts.stream,
      "https://api.test",
      { query: { room: "general" } },
      vi.fn(),
    );

    expect(mock.url).toBe("https://api.test/stream?room=general");
  });
});
