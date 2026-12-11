import { createServer } from "node:http";
import { definePact } from "@routepact/core";
import { createRouter, toExpressRouter } from "@routepact/express";
import {
  createRouter as createHonoRouter,
  toHonoRouter,
} from "@routepact/hono";
import express from "express";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { listenOnLoopback } from "../support/http.js";

const StreamPacts = definePact({
  events: {
    method: "get",
    path: "/sse",
    sse: true,
    events: z.object({ n: z.number() }),
  },
});

type Failure = "none" | "throw" | "invalid-event";

function handlers(failure: Failure) {
  return {
    events: (route: { handler: (fn: (ctx: never) => unknown) => unknown }) =>
      route.handler(async (ctx: never) => {
        const { sendEvent } = ctx as unknown as {
          sendEvent: (data: unknown) => Promise<void>;
        };
        await sendEvent({ n: 1 });
        if (failure === "throw") {
          throw new Error("handler failed mid-stream");
        }
        if (failure === "invalid-event") {
          await sendEvent({ n: "not a number" });
        }
      }),
  };
}

/** Runs over a real socket so a hung or destroyed response would show up. */
async function streamExpress(failure: Failure, reported: unknown[]) {
  const app = express();
  app.use(
    toExpressRouter(
      createRouter(StreamPacts).routes(handlers(failure) as never),
      {
        onStreamError: (error) => reported.push(error),
      },
    ),
  );
  // The error handler the README recommends, which cannot check headersSent.
  app.use(
    (
      error: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res.status(500).json({ error: error.message });
    },
  );

  const server = await listenOnLoopback(createServer(app));
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}/sse`, {
      signal: AbortSignal.timeout(2000),
    });
    return { status: res.status, body: await res.text() };
  } finally {
    server.close();
  }
}

async function streamHono(failure: Failure, reported: unknown[]) {
  const app = toHonoRouter(
    createHonoRouter(StreamPacts).routes(handlers(failure) as never),
    { onStreamError: (error) => reported.push(error) },
  );
  const res = await app.request("/sse");
  return { status: res.status, body: await res.text() };
}

describe("sse routers require a stream error handler", () => {
  it("refuses to build an SSE router without onStreamError", () => {
    const build = () =>
      toExpressRouter(
        createRouter(StreamPacts).routes(handlers("none") as never),
      );

    expect(build).toThrow("API Router Setup Failed");
    try {
      build();
      expect.unreachable("expected the router build to throw");
    } catch (error) {
      expect(String((error as Error).cause)).toContain(
        "SSE routes but no `onStreamError` option",
      );
    }
  });

  it("applies the same requirement in the hono adapter", () => {
    expect(() =>
      toHonoRouter(
        createHonoRouter(StreamPacts).routes(handlers("none") as never),
      ),
    ).toThrow("API Router Setup Failed");
  });

  it("accepts an explicit discard", () => {
    expect(() =>
      toExpressRouter(
        createRouter(StreamPacts).routes(handlers("none") as never),
        { onStreamError: () => {} },
      ),
    ).not.toThrow();
  });

  it("does not require it for routers with no SSE routes", () => {
    const HttpPacts = definePact({
      get: {
        method: "get",
        path: "/x",
        response: { 200: z.object({ ok: z.boolean() }) },
      },
    });
    const h = {
      get: (route: { handler: (fn: () => unknown) => unknown }) =>
        route.handler(() => ({ status: 200, body: { ok: true } })),
    };

    expect(() =>
      toExpressRouter(createRouter(HttpPacts).routes(h as never)),
    ).not.toThrow();
    expect(() =>
      toHonoRouter(createHonoRouter(HttpPacts).routes(h as never)),
    ).not.toThrow();
  });
});

describe("sse stream errors", () => {
  it("streams normally when the handler succeeds", async () => {
    const reported: unknown[] = [];
    const expressRes = await streamExpress("none", reported);
    const honoRes = await streamHono("none", reported);

    expect(expressRes).toEqual({ status: 200, body: 'data: {"n":1}\n\n' });
    expect(honoRes).toEqual({ status: 200, body: 'data: {"n":1}\n\n' });
    expect(reported).toEqual([]);
  });

  it("closes the stream and reports when the handler throws", async () => {
    const reported: Error[] = [];
    const expressRes = await streamExpress("throw", reported as unknown[]);
    const honoRes = await streamHono("throw", reported as unknown[]);

    // The response completes rather than hanging or being destroyed, and the
    // events sent before the failure still reach the client.
    expect(expressRes.body).toBe('data: {"n":1}\n\n');
    expect(honoRes.body).toBe('data: {"n":1}\n\n');

    expect(reported).toHaveLength(2);
    for (const error of reported) {
      expect(error).toBeInstanceOf(Error);
      expect(error.message).toBe("handler failed mid-stream");
    }
  });

  it("reports an event that fails the events schema", async () => {
    const reported: Error[] = [];
    await streamExpress("invalid-event", reported as unknown[]);
    await streamHono("invalid-event", reported as unknown[]);

    expect(reported).toHaveLength(2);
    for (const error of reported) {
      expect(error.name).toBe("ResponseValidationError");
    }
  });

  it("does not invoke the express error handler once headers are sent", async () => {
    const reported: unknown[] = [];
    let errorHandlerRan = false;

    const app = express();
    app.use(
      toExpressRouter(
        createRouter(StreamPacts).routes(handlers("throw") as never),
        { onStreamError: (error) => reported.push(error) },
      ),
    );
    app.use(
      (
        _error: Error,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        errorHandlerRan = true;
        res.status(500).json({ error: "should never run" });
      },
    );

    const server = await listenOnLoopback(createServer(app));
    const { port } = server.address() as { port: number };
    try {
      const res = await fetch(`http://127.0.0.1:${port}/sse`, {
        signal: AbortSignal.timeout(2000),
      });
      await res.text();
    } finally {
      server.close();
    }

    // Handing a post-flush error to next() only makes the error handler throw
    // ERR_HTTP_HEADERS_SENT, which loses the original error.
    expect(errorHandlerRan).toBe(false);
    expect(reported).toHaveLength(1);
  });
});
