import { createServer } from "node:http";
import { definePact } from "@routepact/core";
import {
  createRouter,
  RequestValidationError,
  ResponseValidationError,
  toExpressRouter,
  ValidationError,
} from "@routepact/express";
import {
  createRouter as createHonoRouter,
  toHonoRouter,
} from "@routepact/hono";
import express from "express";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { listenOnLoopback, request } from "../support/http.js";

const Pacts = definePact({
  create: {
    method: "post",
    path: "/users",
    request: z.object({ name: z.string() }),
    response: { 200: z.object({ name: z.string() }) },
  },
  broken: {
    method: "get",
    path: "/broken",
    response: { 200: z.object({ name: z.string() }) },
  },
});

const handlers = {
  create: (route: { handler: (fn: (ctx: never) => unknown) => unknown }) =>
    route.handler((ctx: never) => {
      const { body } = ctx as unknown as { body: { name: string } };
      return { status: 200, body: { name: body.name } };
    }),
  broken: (route: { handler: (fn: () => unknown) => unknown }) =>
    // Returns a body the response schema rejects, to reach the 500 branch.
    route.handler(() => ({ status: 200, body: { name: 123 } })),
};

function expressApp() {
  const app = express();
  app.use(express.json());
  app.use(toExpressRouter(createRouter(Pacts).routes(handlers as never)));

  // --- README snippet, verbatim ---
  app.use(
    (
      error: Error,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (res.headersSent) {
        return next(error);
      }
      if (error instanceof RequestValidationError) {
        return res.status(400).json({ message: "Invalid request" });
      }
      if (error instanceof ResponseValidationError) {
        return res.status(500).json({ message: "Internal server error" });
      }
      if (error instanceof ValidationError) {
        return res.status(error.status).json({ message: error.message });
      }
      next(error);
    },
  );
  // --- end snippet ---

  return app;
}

function honoApp() {
  const app = toHonoRouter(createHonoRouter(Pacts).routes(handlers as never));

  // --- README snippet, verbatim ---
  app.onError((error, c) => {
    if (error instanceof RequestValidationError) {
      return c.json({ message: "Invalid request" }, 400);
    }
    if (error instanceof ResponseValidationError) {
      return c.json({ message: "Internal server error" }, 500);
    }
    if (error instanceof ValidationError) {
      return c.json(
        { message: error.message },
        error.status as ContentfulStatusCode,
      );
    }
    return c.json({ message: "Internal server error" }, 500);
  });
  // --- end snippet ---

  return app;
}

const json = { "Content-Type": "application/json" };

describe("README error handlers", () => {
  it("returns 400 for an invalid request body", async () => {
    const expressRes = await request(expressApp())
      .post("/users")
      .send({ name: 123 });
    const honoRes = await honoApp().request("/users", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ name: 123 }),
    });

    expect(expressRes.status).toBe(400);
    expect(expressRes.body).toEqual({ message: "Invalid request" });
    expect(honoRes.status).toBe(400);
    expect(await honoRes.json()).toEqual({ message: "Invalid request" });
  });

  it("returns 415 for a body that is not JSON", async () => {
    const expressRes = await request(expressApp())
      .post("/users")
      .set("Content-Type", "text/plain")
      .send(JSON.stringify({ name: "a" }));
    const honoRes = await honoApp().request("/users", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ name: "a" }),
    });

    // Reached through the generic `ValidationError` branch via `error.status`.
    expect(expressRes.status).toBe(415);
    expect(honoRes.status).toBe(415);
  });

  it("returns 500 when the response fails its schema", async () => {
    const expressRes = await request(expressApp()).get("/broken");
    const honoRes = await honoApp().request("/broken");

    expect(expressRes.status).toBe(500);
    expect(expressRes.body).toEqual({ message: "Internal server error" });
    expect(honoRes.status).toBe(500);
  });

  it("does not leak schema issues to the caller", async () => {
    const expressRes = await request(expressApp())
      .post("/users")
      .send({ name: 123 });

    // `cause` carries Standard Schema issues whose messages quote the received
    // value; the documented handler keeps them out of the response.
    expect(expressRes.text).not.toContain("expected");
    expect(expressRes.text).not.toContain("123");
  });

  it("delegates a post-response error instead of throwing over it", async () => {
    const outcomes: string[] = [];

    const appWith = (guard: boolean) => {
      const app = express();
      app.get("/late", (_req, res, next) => {
        res.status(200).write("partial");
        next(new Error("failed after the response started"));
      });
      app.use(
        (
          error: Error,
          _req: express.Request,
          res: express.Response,
          next: express.NextFunction,
        ) => {
          if (guard && res.headersSent) {
            outcomes.push("delegated to express");
            return next(error);
          }
          try {
            res.status(500).json({ message: "Internal server error" });
            outcomes.push("responded");
          } catch (thrown) {
            outcomes.push(`threw ${(thrown as { code?: string }).code}`);
          }
        },
      );
      return app;
    };

    // Express destroys the socket either way once a response has started, so
    // the request aborts. What differs is whether the handler itself blew up.
    for (const guard of [false, true]) {
      const server = await listenOnLoopback(createServer(appWith(guard)));
      const { port } = server.address() as { port: number };
      try {
        const res = await fetch(`http://127.0.0.1:${port}/late`, {
          signal: AbortSignal.timeout(2000),
        });
        await res.text();
      } catch {
        // The aborted connection is expected; the assertion is on `outcomes`.
      } finally {
        server.close();
      }
    }

    expect(outcomes).toEqual([
      "threw ERR_HTTP_HEADERS_SENT", // no guard: the original error is lost
      "delegated to express", // with the guard, as documented
    ]);
  });
});
