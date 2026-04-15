import {
  type AnyPactRoute,
  definePact,
  definePact,
  type MergeMiddlewares,
  type RouteResponse,
} from "@routepact/core";
import {
  createEndpointMiddleware,
  defineEndpoint,
  defineRouteGroup,
  type HonoExtendingMiddleware,
  type HonoPactHandlerContext,
} from "@routepact/hono";
import type { Context } from "hono";
import { describe, expectTypeOf, it } from "vitest";
import z from "zod/v4";

// --- Test pacts ---------------------------------------------------------------

const getPact = definePact({
  path: "/users",
  method: "get",
  response: z.object({ id: z.string(), name: z.string() }),
});

const getWithParamsPact = definePact({
  path: "/users/:id",
  method: "get",
  response: z.object({ id: z.string(), name: z.string() }),
});

const postPact = definePact({
  path: "/users",
  method: "post",
  request: z.object({ name: z.string() }),
  response: z.object({ id: z.string(), name: z.string() }),
  query: z.object({ dry: z.string().optional() }),
});

// --- Handler context ----------------------------------------------------------

describe("HonoPactHandlerContext", () => {
  it("infers body from request schema", () => {
    type Ctx = HonoPactHandlerContext<typeof postPact>;
    expectTypeOf<Ctx["body"]>().toEqualTypeOf<{ name: string }>();
  });

  it("body is never when no request schema", () => {
    type Ctx = HonoPactHandlerContext<typeof getPact>;
    expectTypeOf<Ctx["body"]>().toBeNever();
  });

  it("infers params from path", () => {
    type Ctx = HonoPactHandlerContext<typeof getWithParamsPact>;
    expectTypeOf<Ctx["params"]>().toEqualTypeOf<{ id: string }>();
  });

  it("params is never when no path params", () => {
    type Ctx = HonoPactHandlerContext<typeof getPact>;
    expectTypeOf<Ctx["params"]>().toBeNever();
  });

  it("infers query from schema", () => {
    type Ctx = HonoPactHandlerContext<typeof postPact>;
    expectTypeOf<Ctx["query"]>().toEqualTypeOf<{ dry?: string }>();
  });

  it("query is never when no query schema", () => {
    type Ctx = HonoPactHandlerContext<typeof getPact>;
    expectTypeOf<Ctx["query"]>().toBeNever();
  });

  it("exposes raw Hono context as Context", () => {
    type Ctx = HonoPactHandlerContext<typeof getPact>;
    expectTypeOf<Ctx["c"]>().toExtend<Context>();
  });
});

// --- Endpoint middleware typing -----------------------------------------------

describe("MergeMiddlewares", () => {
  it("merges additions from multiple middlewares", () => {
    type M1 = HonoExtendingMiddleware<{ user: string }>;
    type M2 = HonoExtendingMiddleware<{ tenantId: number }>;

    type Merged = MergeMiddlewares<readonly [M1, M2]>;
    expectTypeOf<Merged>().toEqualTypeOf<
      { user: string } & {
        tenantId: number;
      }
    >();
  });

  it("is empty object for no middlewares", () => {
    type Merged = MergeMiddlewares<readonly []>;
    // biome-ignore lint/complexity/noBannedTypes: testing empty merge result
    expectTypeOf<Merged>().toEqualTypeOf<{}>();
  });
});

describe("HonoPactHandlerContext with middlewares", () => {
  it("exposes middleware additions in extensions", () => {
    type M = HonoExtendingMiddleware<{ user: { id: string; role: string } }>;
    type Ctx = HonoPactHandlerContext<typeof getPact, readonly [M]>;

    expectTypeOf<Ctx["extensions"]>().toEqualTypeOf<{
      user: { id: string; role: string };
    }>();
  });
});

// --- RouteEndpoint handler typing ---------------------------------------------

describe("RouteEndpoint handler", () => {
  it("handler response type matches pact response schema", () => {
    expectTypeOf<RouteResponse<typeof getPact>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();

    expectTypeOf<RouteResponse<typeof postPact>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
  });

  it("handler receives typed context", () => {
    defineEndpoint({
      pact: postPact,
      handler: (ctx) => {
        expectTypeOf(ctx.body).toEqualTypeOf<{ name: string }>();
        expectTypeOf(ctx.query).toEqualTypeOf<{ dry?: string }>();
        return { body: { id: "1", name: ctx.body.name } };
      },
    });
  });

  it("handler receives middleware extensions", () => {
    const withUser = createEndpointMiddleware(async () => ({
      user: { id: "u1" },
    }));

    defineEndpoint({
      pact: getPact,
      middlewares: [withUser],
      handler: (ctx) => {
        expectTypeOf(ctx.extensions).toExtend<{
          user: { id: string };
        }>();
        return { body: { id: "1", name: "Alice" } };
      },
    });
  });
});

// --- AnyRouteEndpoint assignability -------------------------------------------

describe("AnyRouteEndpoint assignability", () => {
  it("factory builders produce correctly typed endpoints", () => {
    const withUser = createEndpointMiddleware(async () => ({ user: "test" }));

    const TestPacts = definePact({ post: postPact, get: getPact });

    defineRouteGroup(TestPacts, (on) => ({
      post: on.post({
        handler: ({ body }) => ({ body: { id: "1", name: body.name } }),
      }),
      get: on.get({
        middlewares: [withUser],
        handler: (ctx) => {
          expectTypeOf(ctx.extensions).toExtend<{ user: string }>();
          return { body: { id: "1", name: "Alice" } };
        },
      }),
    }));
  });

  it("pact is assignable to AnyRoutePact", () => {
    expectTypeOf(postPact).toExtend<AnyPactRoute>();
    expectTypeOf(getPact).toExtend<AnyPactRoute>();
    expectTypeOf(getWithParamsPact).toExtend<AnyPactRoute>();
  });
});
