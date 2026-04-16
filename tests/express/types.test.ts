import {
  type AnyPactRoute,
  definePact,
  type RouteResponse,
} from "@routepact/core";
import { createRouter } from "@routepact/express";
import type { NextFunction, Request, Response } from "express";
import { describe, expectTypeOf, it } from "vitest";
import z from "zod/v4";

// --- Test pacts ---------------------------------------------------------------

const getPact = definePact({
  get: {
    path: "/users",
    method: "get",
    response: z.object({ id: z.string(), name: z.string() }),
  },
});

const getWithParamsPact = definePact({
  getById: {
    path: "/users/:id",
    method: "get",
    response: z.object({ id: z.string(), name: z.string() }),
  },
});

const postPact = definePact({
  create: {
    path: "/users",
    method: "post",
    request: z.object({ name: z.string() }),
    response: z.object({ id: z.string(), name: z.string() }),
    query: z.object({ dry: z.string().optional() }),
  },
});

// ---------------------------------------------------------------------------
// Handler context shape
// ---------------------------------------------------------------------------

describe("handler context - body", () => {
  it("infers body from request schema", () => {
    createRouter(postPact).routes({
      create: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.body).toEqualTypeOf<{ name: string }>();
          return { status: 201, body: { id: "1", name: ctx.body.name } };
        }),
    });
  });

  it("body is never when no request schema", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.body).toBeNever();
          return { status: 200, body: { id: "1", name: "Alice" } };
        }),
    });
  });
});

describe("handler context - params", () => {
  it("infers params from path", () => {
    createRouter(getWithParamsPact).routes({
      getById: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.params).toEqualTypeOf<{ id: string }>();
          return { status: 200, body: { id: ctx.params.id, name: "Alice" } };
        }),
    });
  });

  it("params is never when no path params", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.params).toBeNever();
          return { status: 200, body: { id: "1", name: "Alice" } };
        }),
    });
  });
});

describe("handler context - query", () => {
  it("infers query from schema", () => {
    createRouter(postPact).routes({
      create: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.query).toEqualTypeOf<{ dry?: string }>();
          return { status: 201, body: { id: "1", name: ctx.body.name } };
        }),
    });
  });

  it("query is never when no query schema", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.query).toBeNever();
          return { status: 200, body: { id: "1", name: "Alice" } };
        }),
    });
  });
});

describe("handler context - framework context", () => {
  it("exposes raw Express req as Request", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.req).toExtend<Request>();
          return { status: 200, body: { id: "1", name: "Alice" } };
        }),
    });
  });

  it("exposes next as NextFunction", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.next).toExtend<NextFunction>();
          return { status: 200, body: { id: "1", name: "Alice" } };
        }),
    });
  });

  it("exposes res as Response", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.res).toExtend<Response>();
          return { status: 200, body: { id: "1", name: "Alice" } };
        }),
    });
  });
});

// ---------------------------------------------------------------------------
// Middleware extensions
// ---------------------------------------------------------------------------

describe("handler context - middleware extensions", () => {
  it("exposes route-level middleware additions in extensions", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route
          .use(async () => ({ user: { id: "u1", role: "admin" } }))
          .handler((ctx) => {
            expectTypeOf(ctx.extensions).toEqualTypeOf<{
              user: { id: string; role: string };
            }>();
            return { status: 200, body: { id: "1", name: "Alice" } };
          }),
    });
  });

  it("merges additions from multiple route-level middlewares", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route
          .use(async () => ({ userId: "u1" }))
          .use(async () => ({ tenantId: 42 }))
          .handler((ctx) => {
            expectTypeOf(ctx.extensions).toEqualTypeOf({
              userId: "",
              tenantId: 1,
            });
            return { status: 200, body: { id: "1", name: "Alice" } };
          }),
    });
  });
});

// ---------------------------------------------------------------------------
// RouteResponse helper type
// ---------------------------------------------------------------------------

describe("RouteResponse", () => {
  it("handler response type matches pact response schema", () => {
    expectTypeOf<RouteResponse<(typeof getPact)["get"]>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();

    expectTypeOf<RouteResponse<(typeof postPact)["create"]>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
  });
});

// ---------------------------------------------------------------------------
// AnyPactRoute assignability
// ---------------------------------------------------------------------------

describe("AnyPactRoute assignability", () => {
  it("pact is assignable to AnyPactRoute", () => {
    expectTypeOf(postPact.create).toExtend<AnyPactRoute>();
    expectTypeOf(getPact.get).toExtend<AnyPactRoute>();
    expectTypeOf(getWithParamsPact.getById).toExtend<AnyPactRoute>();
  });
});
