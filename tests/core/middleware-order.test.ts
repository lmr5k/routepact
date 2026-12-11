import { definePact, ValidationError } from "@routepact/core";
import { createRouter, toExpressRouter } from "@routepact/express";
import {
  createRouter as createHonoRouter,
  toHonoRouter,
} from "@routepact/hono";
import express from "express";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { request } from "../support/http.js";

const Pacts = definePact({
  create: {
    method: "post",
    path: "/users",
    request: z.object({ name: z.string() }),
    response: { 200: z.object({ ok: z.boolean() }) },
  },
});

let calls: string[] = [];

beforeEach(() => {
  calls = [];
});

class Unauthorized extends Error {
  status = 401;
}

function build(routerGuardRejects = false) {
  const routerMiddleware = () => {
    calls.push("router");
    if (routerGuardRejects) {
      throw new Unauthorized("nope");
    }
  };
  const routeMiddleware = () => {
    calls.push("route");
  };
  const handler = () => {
    calls.push("handler");
    return { status: 200, body: { ok: true } };
  };

  return {
    express: () => {
      const app = express();
      app.use(express.json());
      app.use(
        toExpressRouter(
          createRouter(Pacts)
            .use(routerMiddleware as never)
            .routes({
              create: (route) =>
                route.use(routeMiddleware as never).handler(handler as never),
            }) as never,
        ),
      );
      app.use(
        (
          error: Error & { status?: number },
          _req: express.Request,
          res: express.Response,
          _next: express.NextFunction,
        ) => {
          const status =
            error instanceof ValidationError
              ? error.status
              : (error.status ?? 500);
          res.status(status).end();
        },
      );
      return app;
    },
    hono: () => {
      const app = toHonoRouter(
        createHonoRouter(Pacts)
          .use(routerMiddleware as never)
          .routes({
            create: (route) =>
              route.use(routeMiddleware as never).handler(handler as never),
          }) as never,
      );
      app.onError((error, c) => {
        const status =
          error instanceof ValidationError
            ? error.status
            : ((error as Error & { status?: number }).status ?? 500);
        return c.body(null, status as never);
      });
      return app;
    },
  };
}

async function post(body: unknown, routerGuardRejects = false) {
  const apps = build(routerGuardRejects);

  calls = [];
  const expressRes = await request(apps.express())
    .post("/users")
    .send(body as object);
  const expressCalls = [...calls];

  calls = [];
  const honoRes = await apps.hono().request("/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const honoCalls = [...calls];

  // Both adapters must agree on status and on what ran.
  expect(honoRes.status).toBe(expressRes.status);
  expect(honoCalls).toEqual(expressCalls);

  return { status: expressRes.status, calls: expressCalls };
}

describe("middleware order", () => {
  it("runs router, then route, then handler for a valid request", async () => {
    expect(await post({ name: "rick" })).toEqual({
      status: 200,
      calls: ["router", "route", "handler"],
    });
  });

  it("runs router middleware before validation rejects the request", async () => {
    // The guard saw the request; the schema engine still rejected the body, and
    // route middleware — which may depend on that body — never ran.
    expect(await post({ name: 123 })).toEqual({
      status: 400,
      calls: ["router"],
    });
  });

  it("lets a router-level guard reject before the schema engine runs", async () => {
    // 401 rather than 400: the guard rejected first, so an anonymous caller
    // never reaches validation for this route.
    expect(await post({ name: 123 }, true)).toEqual({
      status: 401,
      calls: ["router"],
    });
  });

  it("rejects a non-JSON body before route middleware too", async () => {
    const apps = build();

    calls = [];
    const expressRes = await request(apps.express())
      .post("/users")
      .set("Content-Type", "text/plain")
      .send(JSON.stringify({ name: "rick" }));

    expect(expressRes.status).toBe(415);
    expect(calls).toEqual(["router"]);
  });
});
