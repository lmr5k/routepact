import { createPactDefinition, type RouteInfo } from "@routepact/core";
import { createRouter, getRoute, toExpressRouter } from "@routepact/express";
import express from "express";
import { describe, expect, it } from "vitest";
import z from "zod/v4";
import { request } from "../support/http.js";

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

function makeApp(router: express.Router) {
  const app = express();
  app.use(express.json());
  app.use(router);
  return app;
}

describe("toExpressRouter - ctx.route", () => {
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

    const app = makeApp(toExpressRouter(built));
    await request(app).get("/users/1");
    await request(app).put("/users/1").send({ name: "x" });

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
      .useNative((req, _res, next) => {
        seen.push(getRoute<OperatorMeta>(req));
        next();
      })
      .routes({
        getById: (route) =>
          route
            .useNative((req, _res, next) => {
              seen.push(getRoute<OperatorMeta>(req));
              next();
            })
            .handler(() => ({ status: 200, body: { ok: true } })),
        update: (route) => route.handler(() => ({ status: 204 })),
      });

    await request(makeApp(toExpressRouter(built))).get("/users/1");

    expect(seen).toEqual([getById, getById]);
  });

  it("resolves the GET route for HEAD requests", async () => {
    let seen: RouteInfo | undefined;

    const built = createRouter(CustomerPact)
      .useNative((req, _res, next) => {
        seen = getRoute(req);
        next();
      })
      .routes({
        getById: (route) =>
          route.handler(() => ({ status: 200, body: { ok: true } })),
        update: (route) => route.handler(() => ({ status: 204 })),
      });

    const res = await request(makeApp(toExpressRouter(built))).head("/users/1");

    expect(res.status).toBe(200);
    expect(seen).toEqual(getById);
  });

  it("returns undefined outside a routepact route", async () => {
    let seen: RouteInfo | undefined | "unset" = "unset";

    const app = express();
    app.use((req, _res, next) => {
      seen = getRoute(req);
      next();
    });
    app.get("/plain", (_req, res) => {
      res.send("ok");
    });

    await request(app).get("/plain");

    expect(seen).toBeUndefined();
  });
});
