import { createPactDefinition, type RouteInfo } from "@routepact/core";
import { createRouter, getRoute, toHonoRouter } from "@routepact/hono";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import z from "zod/v4";

type OperatorMeta = { operatorAccess: "none" | "read" | "configure" };

const CustomerPact = createPactDefinition<OperatorMeta>()({
  getById: {
    path: "/users/:id",
    method: "get",
    description: "Fetches one user",
    meta: { operatorAccess: "read" },
    response: { 200: z.object({ ok: z.boolean() }) },
  },
  update: {
    path: "/users/:id",
    method: "put",
    meta: { operatorAccess: "configure" },
    request: z.object({ name: z.string() }),
    response: { 204: null },
  },
});

const getById: RouteInfo<OperatorMeta> = {
  key: "getById",
  path: "/users/:id",
  method: "get",
  description: "Fetches one user",
  meta: { operatorAccess: "read" },
};

describe("toHonoRouter - ctx.route", () => {
  it("hands the matched route to router middleware, route middleware and handler", async () => {
    const seen: Record<string, RouteInfo<unknown>> = {};

    const built = createRouter(CustomerPact)
      .use(({ route }) => {
        seen[`router:${route.key}`] = route;
      })
      .routes({
        getById: (route) =>
          route
            .use(({ route }) => {
              seen.route = route;
            })
            .handler(({ route }) => {
              seen.handler = route;
              return { status: 200, body: { ok: true } };
            }),
        update: (route) => route.handler(() => ({ status: 204 })),
      });

    const app = toHonoRouter(built);
    await app.request("/users/1");
    await app.request("/users/1", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "x" }),
    });

    expect(seen["router:getById"]).toEqual(getById);
    expect(seen.route).toEqual(getById);
    expect(seen.handler).toEqual(getById);
    expect(seen["router:update"]).toEqual({
      key: "update",
      path: "/users/:id",
      method: "put",
      description: undefined,
      meta: { operatorAccess: "configure" },
    });
  });

  it("exposes the matched route to native middleware through getRoute", async () => {
    const seen: (RouteInfo<OperatorMeta> | undefined)[] = [];

    const built = createRouter(CustomerPact)
      .useNative(async (c, next) => {
        seen.push(getRoute<OperatorMeta>(c));
        await next();
      })
      .routes({
        getById: (route) =>
          route
            .useNative(async (c, next) => {
              seen.push(getRoute<OperatorMeta>(c));
              await next();
            })
            .handler(() => ({ status: 200, body: { ok: true } })),
        update: (route) => route.handler(() => ({ status: 204 })),
      });

    await toHonoRouter(built).request("/users/1");

    expect(seen).toEqual([getById, getById]);
  });

  it("resolves the GET route for HEAD requests", async () => {
    let seen: RouteInfo | undefined;

    const built = createRouter(CustomerPact)
      .useNative(async (c, next) => {
        seen = getRoute(c);
        await next();
      })
      .routes({
        getById: (route) =>
          route.handler(() => ({ status: 200, body: { ok: true } })),
        update: (route) => route.handler(() => ({ status: 204 })),
      });

    const res = await toHonoRouter(built).request("/users/1", {
      method: "HEAD",
    });

    expect(res.status).toBe(200);
    expect(seen).toEqual(getById);
  });

  it("returns undefined outside a routepact route", async () => {
    let seen: RouteInfo | undefined | "unset" = "unset";

    const app = new Hono();
    app.use(async (c, next) => {
      seen = getRoute(c);
      await next();
    });
    app.get("/plain", (c) => c.text("ok"));

    await app.request("/plain");

    expect(seen).toBeUndefined();
  });
});
