import { definePact, definePactGroup } from "@routepact/core";
import {
  createEndpointMiddleware,
  createRouter,
  defineRouteGroup,
} from "@routepact/hono";
import type { MiddlewareHandler } from "hono";
import { describe, expect, it, vi } from "vitest";
import z from "zod/v4";

// ---------------------------------------------------------------------------
// Shared pact groups
// ---------------------------------------------------------------------------

const GetUserPacts = definePactGroup({
  getById: definePact({
    path: "/users/:id",
    method: "get",
    response: z.object({ name: z.string() }),
  }),
});

const CreateUserPacts = definePactGroup({
  create: definePact({
    path: "/users",
    method: "post",
    request: z.object({ name: z.string() }),
  }),
});

const SearchUsersPacts = definePactGroup({
  search: definePact({
    path: "/users/search",
    method: "get",
    query: z.object({ q: z.string() }),
    response: z.object({ name: z.string() }),
  }),
});

// Two separate groups with the same method + path - used for duplicate detection
const DupPactsA = definePactGroup({
  getById: definePact({
    path: "/users/:id",
    method: "get",
    response: z.object({ name: z.string() }),
  }),
});
const DupPactsB = definePactGroup({
  getById: definePact({
    path: "/users/:id",
    method: "get",
    response: z.object({ name: z.string() }),
  }),
});

// Same path, different methods - verifies no false-positive duplicate detection
const GetAndPatchUserPacts = definePactGroup({
  get: definePact({
    path: "/users/:id",
    method: "get",
    response: z.object({ name: z.string() }),
  }),
  update: definePact({
    path: "/users/:id",
    method: "patch",
    request: z.object({ name: z.string() }),
  }),
});

// ---------------------------------------------------------------------------
// Config validation
// ---------------------------------------------------------------------------

describe("createRouter - config validation", () => {
  it("throws when routeGroups is empty", () => {
    expect(() =>
      createRouter({ basePath: "/api/v1", routeGroups: [] }),
    ).toThrow("at least one route group");
  });
});

// ---------------------------------------------------------------------------
// HTTP requests
// ---------------------------------------------------------------------------

describe("createRouter - HTTP requests", () => {
  it("responds 200 on GET /api/v1/users/:id", async () => {
    const app = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(GetUserPacts, (on) => ({
          getById: on.getById({
            handler: () => {
              return { name: "user" };
            },
          }),
        })),
      ],
    });

    const res = await app.request("/api/v1/users/1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "user" });
  });

  it("responds 404 for unregistered paths", async () => {
    const app = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(GetUserPacts, (on) => ({
          getById: on.getById({ handler: () => ({ name: "user" }) }),
        })),
      ],
    });

    const res = await app.request("/api/v1/unknown/path");
    expect(res.status).toBe(404);
  });

  it("returns 400 when request body fails schema validation", async () => {
    const app = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(CreateUserPacts, (on) => ({
          create: on.create({ handler: () => {} }),
        })),
      ],
    });
    app.onError((_err, c) => c.json({ error: "validation error" }, 400));

    const res = await app.request("/api/v1/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: 123 }),
    });

    expect(res.status).toBe(400);
  });

  it("makes params available to the handler", async () => {
    const app = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(GetUserPacts, (on) => ({
          getById: on.getById({
            handler: ({ params }) => ({ name: params.id }),
          }),
        })),
      ],
    });

    const res = await app.request("/api/v1/users/42");
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).name).toBe("42");
  });

  it("makes queries available to the handler", async () => {
    const app = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(SearchUsersPacts, (on) => ({
          search: on.search({ handler: ({ query }) => ({ name: query.q }) }),
        })),
      ],
    });

    const res = await app.request("/api/v1/users/search?q=alice");
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).name).toBe("alice");
  });

  it("returns 204 when handler returns void", async () => {
    const app = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(GetUserPacts, (on) => ({
          getById: on.getById({
            handler: () => {},
          }),
        })),
      ],
    });

    const res = await app.request("/api/v1/users/1");
    expect(res.status).toBe(204);
  });

  it.only("runs endpoint middleware and exposes typed additions to the handler", async () => {
    const authMiddleware = createEndpointMiddleware(async () => ({
      userId: "u42",
    }));

    const app = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(GetUserPacts, (on) => ({
          getById: on.getById({
            middlewares: [authMiddleware],
            handler: (ctx) => ({ name: ctx.extensions.userId }),
          }),
        })),
      ],
    });

    const res = await app.request("/api/v1/users/1");
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).name).toBe("u42");
  });

  it("allows hono-, route-pact- and extending middlewares in route group definition", async () => {
    const extendingMiddleware = createEndpointMiddleware(async () => ({
      userId: "u42",
    }));

    let called = false;
    const honoMiddleware: MiddlewareHandler = async (_c, next) => {
      called = true;
      await next();
    };

    const app = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(GetUserPacts, (on) => ({
          getById: on.getById({
            middlewares: [extendingMiddleware, honoMiddleware],
            handler: (ctx) => {
              ctx.c.json({ name: ctx.extensions.userId }, 200);
            },
          }),
        })),
      ],
    });

    const res = await app.request("/api/v1/users/1");
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).name).toBe("u42");
    expect(called).toBe(true);
  });

  it("runs group-level middlewares before the handler", async () => {
    const calls: string[] = [];
    const groupMiddleware: MiddlewareHandler = async (_c, next) => {
      calls.push("group");
      await next();
    };
    const app = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(
          GetUserPacts,
          (on) => ({
            getById: on.getById({
              handler: () => {
                calls.push("handler");
                return { name: "user" };
              },
            }),
          }),
          { middlewares: [groupMiddleware] },
        ),
      ],
    });

    await app.request("/api/v1/users/1");
    expect(calls).toEqual(["group", "handler"]);
  });
});

// ---------------------------------------------------------------------------
// Duplicate route detection
// ---------------------------------------------------------------------------

describe("createRouter - duplicate route detection", () => {
  it("throws on duplicate method+path across groups", () => {
    expect(() =>
      createRouter({
        basePath: "/api/v1",
        routeGroups: [
          defineRouteGroup(DupPactsA, (on) => ({
            getById: on.getById({ handler: vi.fn() }),
          })),
          defineRouteGroup(DupPactsB, (on) => ({
            getById: on.getById({ handler: vi.fn() }),
          })),
        ],
      }),
    ).toThrow();
  });

  it("allows same path with different HTTP methods", () => {
    expect(() =>
      createRouter({
        basePath: "/api/v1",
        routeGroups: [
          defineRouteGroup(GetAndPatchUserPacts, (on) => ({
            get: on.get({ handler: vi.fn() }),
            update: on.update({ handler: vi.fn() }),
          })),
        ],
      }),
    ).not.toThrow();
  });
});
