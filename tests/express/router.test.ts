import { definePact, definePactGroup } from "@routepact/core";
import {
  createEndpointMiddleware,
  createRouter,
  defineRouteGroup,
} from "@routepact/express";
import express, { type RequestHandler } from "express";
import supertest from "supertest";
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
// Test helpers
// ---------------------------------------------------------------------------

function makeApp(router: express.Router, errorHandler = false) {
  const app = express();
  app.use(express.json());
  app.use(router);
  if (errorHandler) {
    app.use(
      (
        err: Error,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        res.status(400).json({ error: err.message });
      },
    );
  }
  return app;
}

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
    const router = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(GetUserPacts, (on) => ({
          getById: on.getById({ handler: () => ({ name: "user" }) }),
        })),
      ],
    });

    const res = await supertest(makeApp(router)).get("/api/v1/users/1");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ name: "user" });
  });

  it("responds 404 for unregistered paths", async () => {
    const router = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(GetUserPacts, (on) => ({
          getById: on.getById({ handler: () => ({ name: "user" }) }),
        })),
      ],
    });

    const res = await supertest(makeApp(router)).get("/api/v1/unknown/path");
    expect(res.status).toBe(404);
  });

  it("returns 400 when request body fails schema validation", async () => {
    const router = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(CreateUserPacts, (on) => ({
          create: on.create({
            handler: ({ res }) => {
              res.send();
            },
          }),
        })),
      ],
    });

    const res = await supertest(makeApp(router, true))
      .post("/api/v1/users")
      .send({ name: 123 });

    expect(res.status).toBe(400);
  });

  it("makes params available to the handler", async () => {
    const router = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(GetUserPacts, (on) => ({
          getById: on.getById({
            handler: ({ params }) => ({ name: params.id }),
          }),
        })),
      ],
    });

    const res = await supertest(makeApp(router)).get("/api/v1/users/42");
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("42");
  });

  it("makes queries available to the handler", async () => {
    const router = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(SearchUsersPacts, (on) => ({
          search: on.search({ handler: ({ query }) => ({ name: query.q }) }),
        })),
      ],
    });

    const res = await supertest(makeApp(router)).get(
      "/api/v1/users/search?q=alice",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("alice");
  });

  it("sends response via ctx.res when handler returns void", async () => {
    const router = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(GetUserPacts, (on) => ({
          getById: on.getById({
            handler: ({ res }) => {
              res.status(201).json({ name: "created" });
            },
          }),
        })),
      ],
    });

    const res = await supertest(makeApp(router)).get("/api/v1/users/1");
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ name: "created" });
  });

  it("runs endpoint middleware and exposes typed additions to the handler", async () => {
    const authMiddleware = createEndpointMiddleware(async () => ({
      userId: "u42",
    }));

    const router = createRouter({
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

    const res = await supertest(makeApp(router)).get("/api/v1/users/1");
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("u42");
  });

  it("allows express-, route-pact- and extending middlewares in route group definition", async () => {
    const extendingMiddleware = createEndpointMiddleware(async () => ({
      userId: "u42",
    }));

    let called = false;
    const expressMiddleware: RequestHandler = (req, res, next) => {
      called = true;
      next();
    };

    const router = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup(GetUserPacts, (on) => ({
          getById: on.getById({
            middlewares: [extendingMiddleware, expressMiddleware],
            handler: (ctx) => {
              ctx.res.json({ name: ctx.extensions.userId });
            },
          }),
        })),
      ],
    });

    const res = await supertest(makeApp(router)).get("/api/v1/users/1");
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("u42");
    expect(called).toBe(true);
  });

  it("runs group-level middlewares before the handler", async () => {
    const calls: string[] = [];
    const groupMiddleware: express.RequestHandler = (_req, _res, next) => {
      calls.push("group");
      next();
    };
    const router = createRouter({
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

    await supertest(makeApp(router)).get("/api/v1/users/1");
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
