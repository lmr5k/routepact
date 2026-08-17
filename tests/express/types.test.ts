import {
  type AnyPactRoute,
  definePact,
  type RouteResponse,
} from "@routepact/core";
import { createRouter, defineMiddleware } from "@routepact/express";
import type { NextFunction, Request, Response } from "express";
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

  // An all-optional query requirement is satisfiable by a route with no query
  // schema, because such a route still receives an empty object at runtime.
  it("all-optional query requirement is accepted on a route without a query schema", () => {
    const optQuery = defineMiddleware<
      { captured: string | undefined },
      { query: { dry?: string } }
    >(({ query }) => ({ captured: query.dry }));

    createRouter(getPact).routes({
      get: (route) =>
        route
          .use(optQuery)
          .handler(() => ({ status: 200, body: { id: "1", name: "Alice" } })),
    });
  });

  // Body is the opposite case: a route with no request schema receives no body
  // at all, so even an all-optional requirement cannot be met — reading `a`
  // off `undefined` would throw at runtime.
  it("all-optional body requirement is still rejected on a route without a request schema", () => {
    const optBody = defineMiddleware<
      { captured: string | undefined },
      { body: { a?: string } }
    >(({ body }) => ({ captured: body.a }));

    createRouter(getPact).routes({
      get: (route) =>
        route
          // @ts-expect-error the route has no body, not an empty one
          .use(optBody)
          .handler(() => ({ status: 200, body: { id: "1", name: "Alice" } })),
    });
  });

  // The way to read the body opportunistically across every route: declare no
  // body requirement and narrow the resulting `unknown`.
  it("a middleware with no body requirement can narrow the body itself", () => {
    const peek = defineMiddleware(({ body }) => {
      if (typeof body === "object" && body !== null && "a" in body) {
        return { seen: body.a };
      }
      return { seen: undefined };
    });

    createRouter(getPact).routes({
      get: (route) =>
        route
          .use(peek)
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
