import {
  type AnyPactRoute,
  definePact,
  type RouteResponse,
} from "@routepact/core";
import { createRouter, defineMiddleware } from "@routepact/hono";
import type { Context } from "hono";
import { describe, expectTypeOf, it } from "vitest";
import z from "zod/v4";

// --- Test pacts ---------------------------------------------------------------

const getPact = definePact({
  get: {
    path: "/users",
    method: "get",
    response: { 200: z.object({ id: z.string(), name: z.string() }) },
  },
});

const getWithParamsPact = definePact({
  getById: {
    path: "/users/:id",
    method: "get",
    response: { 200: z.object({ id: z.string(), name: z.string() }) },
  },
});

const postPact = definePact({
  create: {
    path: "/users",
    method: "post",
    request: z.object({ name: z.string() }),
    response: { 201: z.object({ id: z.string(), name: z.string() }) },
    query: z.object({ dry: z.string().optional() }),
  },
});

const multiStatusPact = definePact({
  getById: {
    path: "/users/:id",
    method: "get",
    response: {
      200: z.object({ id: z.string(), name: z.string() }),
      404: z.object({ error: z.string() }),
    },
  },
});

const ssePact = definePact({
  stream: {
    path: "/stream/:id",
    method: "get",
    sse: true,
    events: z.object({ message: z.string() }),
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

  it("body is undefined when no request schema", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.body).toEqualTypeOf<undefined>();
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

  it("params is empty record when no path params", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.params).toEqualTypeOf<Record<never, never>>();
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
          expectTypeOf(ctx.query).toEqualTypeOf<Record<never, never>>;
          return { status: 200, body: { id: "1", name: "Alice" } };
        }),
    });
  });
});

describe("handler context - framework context", () => {
  it("exposes raw Hono context as Context", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.c).toExtend<Context>();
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
            expectTypeOf(ctx.extensions).toEqualTypeOf<{
              userId: string;
              tenantId: number;
            }>();
            return { status: 200, body: { id: "1", name: "Alice" } };
          }),
    });
  });
});

// ---------------------------------------------------------------------------
// defineMiddleware requirements
// ---------------------------------------------------------------------------

type User = { id: string; isActive: boolean };

const spaceWithParamsPact = definePact({
  getSpace: {
    path: "/space/:spaceId",
    method: "get",
    response: { 200: z.object({ id: z.string() }) },
  },
});

describe("defineMiddleware requirements", () => {
  it("extensions requirement types the extensions property in the function body", () => {
    defineMiddleware<void, { extensions: { user: User } }>(({ extensions }) => {
      expectTypeOf(extensions.user).toEqualTypeOf<User>();
    });
  });

  it("params requirement types the params property in the function body", () => {
    defineMiddleware<
      void,
      { extensions: { user: User }; params: { spaceId: string } }
    >(({ extensions, params }) => {
      expectTypeOf(extensions.user).toEqualTypeOf<User>();
      expectTypeOf(params.spaceId).toEqualTypeOf<string>();
    });
  });

  it("extension-returning middleware with requirements types correctly", () => {
    const middleware = defineMiddleware<
      { role: string },
      { extensions: { user: User } }
    >(({ extensions }) => {
      expectTypeOf(extensions.user).toEqualTypeOf<User>();
      return { role: "admin" };
    });
    expectTypeOf(middleware).toBeFunction();
  });

  it("middleware with extension requirement is accepted after auth middleware adds the extension", () => {
    const authMiddleware = defineMiddleware(async () => ({
      user: { id: "u1", isActive: true } as User,
    }));
    const spaceGuard = defineMiddleware<
      void,
      { extensions: { user: User }; params: { spaceId: string } }
    >(({ extensions, params }) => {
      expectTypeOf(extensions.user).toEqualTypeOf<User>();
      expectTypeOf(params.spaceId).toEqualTypeOf<string>();
    });

    createRouter(spaceWithParamsPact).routes({
      getSpace: (route) =>
        route
          .use(authMiddleware)
          .use(spaceGuard)
          .handler(() => ({ status: 200, body: { id: "1" } })),
    });
  });

  it("no-requirement defineMiddleware still works without explicit type params", () => {
    const middleware = defineMiddleware(({ extensions }) => {
      expectTypeOf(extensions).toEqualTypeOf<Record<string, unknown>>();
    });
    expectTypeOf(middleware).toBeFunction();
  });

  it("body requirement types the body property in the function body", () => {
    defineMiddleware<void, { body: { name: string } }>(({ body }) => {
      expectTypeOf(body).toEqualTypeOf<{ name: string }>();
    });
  });

  it("body-requiring middleware is accepted on a route with a matching request schema", () => {
    const withBody = defineMiddleware<
      { captured: string },
      { body: { name: string } }
    >(({ body }) => ({ captured: body.name }));

    createRouter(postPact).routes({
      create: (route) =>
        route.use(withBody).handler(({ extensions }) => ({
          status: 201,
          body: { id: "1", name: extensions.captured },
        })),
    });
  });

  it("body-requiring middleware is rejected on a route without a request schema", () => {
    const withBody = defineMiddleware<
      { captured: string },
      { body: { name: string } }
    >(({ body }) => ({ captured: body.name }));

    createRouter(getPact).routes({
      get: (route) =>
        route
          // @ts-expect-error the route declares no request schema
          .use(withBody)
          .handler(() => ({ status: 200, body: { id: "1", name: "Alice" } })),
    });
  });

  it("query requirement types the query property in the function body", () => {
    defineMiddleware<void, { query: { dry?: string } }>(({ query }) => {
      expectTypeOf(query).toEqualTypeOf<{ dry?: string }>();
    });
  });

  it("query-requiring middleware is rejected on a route without a query schema", () => {
    const withQuery = defineMiddleware<
      { captured: string },
      { query: { dry: string } }
    >(({ query }) => ({ captured: query.dry }));

    createRouter(getPact).routes({
      get: (route) =>
        route
          // @ts-expect-error the route declares no query schema
          .use(withQuery)
          .handler(() => ({ status: 200, body: { id: "1", name: "Alice" } })),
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

  it("unions every status body when multiple statuses are defined", () => {
    expectTypeOf<
      RouteResponse<(typeof multiStatusPact)["getById"]>
    >().toEqualTypeOf<{ id: string; name: string } | { error: string }>();
  });
});

// ---------------------------------------------------------------------------
// Multi-status handler return type
// ---------------------------------------------------------------------------

describe("handler return - multi-status", () => {
  it("accepts a body matching the schema for the returned status", () => {
    createRouter(multiStatusPact).routes({
      getById: (route) =>
        route.handler(() => ({
          status: 200,
          body: { id: "1", name: "Alice" },
        })),
    });

    createRouter(multiStatusPact).routes({
      getById: (route) =>
        route.handler(() => ({ status: 404, body: { error: "missing" } })),
    });
  });

  it("rejects a body that does not match the returned status schema", () => {
    createRouter(multiStatusPact).routes({
      getById: (route) =>
        // @ts-expect-error 200 requires { id, name }, not the 404 shape
        route.handler(() => ({ status: 200, body: { error: "missing" } })),
    });
  });

  it("rejects a status that is not declared in the response map", () => {
    createRouter(multiStatusPact).routes({
      getById: (route) =>
        // @ts-expect-error 500 is not a declared status
        route.handler(() => ({ status: 500, body: { error: "boom" } })),
    });
  });
});

// ---------------------------------------------------------------------------
// SSE handler context - sendEvent
// ---------------------------------------------------------------------------

describe("handler context - sendEvent", () => {
  it("types sendEvent data from the events schema", () => {
    createRouter(ssePact).routes({
      stream: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.sendEvent).parameter(0).toEqualTypeOf<{
            message: string;
          }>();
          expectTypeOf(ctx.signal).toEqualTypeOf<AbortSignal>();
        }),
    });
  });

  it("sendEvent is never on a non-sse route", () => {
    createRouter(getPact).routes({
      get: (route) =>
        route.handler((ctx) => {
          expectTypeOf(ctx.sendEvent).toBeNever();
          expectTypeOf(ctx.signal).toBeNever();
          return { status: 200, body: { id: "1", name: "Alice" } };
        }),
    });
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
