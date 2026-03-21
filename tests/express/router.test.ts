import { definePact } from "@routepact/core";
import {
  createEndpointMiddleware,
  createRouter,
  defineEndpoint,
  defineRouteGroup,
} from "@routepact/express";
import express from "express";
import supertest from "supertest";
import { describe, expect, it, vi } from "vitest";
import z from "zod/v4";

const getUsersPact = definePact({
  path: "/users/:id",
  method: "get",
  response: z.object({ name: z.string() }),
});
const createUserPact = definePact({
  path: "/users",
  method: "post",
  request: z.object({ name: z.string() }),
});
const getUserByIdPact = definePact({
  path: "/users/:id",
  method: "get",
  response: z.object({ name: z.string() }),
  query: z.object({
    test: z.string().optional(),
    test2: z.number(),
  }),
});
const searchUsersPact = definePact({
  path: "/users/search",
  method: "get",
  query: z.object({ q: z.string() }),
  response: z.object({ name: z.string() }),
});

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

describe("createRouter - config validation", () => {
  it("throws when routeGroups is empty", () => {
    expect(() =>
      createRouter({ basePath: "/api/v1", routeGroups: [] }),
    ).toThrow("at least one route group");
  });
});

describe("createRouter - HTTP requests", () => {
  it("responds 200 on GET /api/v1/users/:id", async () => {
    const router = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: getUsersPact,
              handler: () => ({ name: "user" }),
            }),
          ],
        }),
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
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: getUsersPact,
              handler: () => ({ name: "user" }),
            }),
          ],
        }),
      ],
    });

    const res = await supertest(makeApp(router)).get(
      "/api/v1/unknown/path/extra",
    );
    expect(res.status).toBe(404);
  });

  it("returns 400 when request body fails schema validation", async () => {
    const router = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: createUserPact,
              handler: ({ res }) => {
                res.send();
              },
            }),
          ],
        }),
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
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: getUserByIdPact,
              handler: ({ params, query }) => ({ name: params.id }),
            }),
          ],
        }),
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
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: searchUsersPact,
              handler: ({ query }) => ({ name: query.q }),
            }),
          ],
        }),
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
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: getUsersPact,
              handler: ({ res }) => {
                res.status(201).json({ name: "created" });
              },
            }),
          ],
        }),
      ],
    });

    const res = await supertest(makeApp(router)).get("/api/v1/users/1");
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ name: "created" });
  });

  it("runs endpoint middleware and exposes additions to the handler", async () => {
    const authMiddleware = createEndpointMiddleware(async () => ({
      userId: "u42",
    }));
    const router = createRouter({
      basePath: "/api/v1",
      routeGroups: [
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: getUsersPact,
              middlewares: [authMiddleware] as const,
              handler: (ctx) => ({ name: ctx.userId }),
            }),
          ],
        }),
      ],
    });

    const res = await supertest(makeApp(router)).get("/api/v1/users/1");
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("u42");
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
        defineRouteGroup({
          middlewares: [groupMiddleware],
          endpoints: [
            defineEndpoint({
              pact: getUsersPact,
              handler: () => {
                calls.push("handler");
                return { name: "user" };
              },
            }),
          ],
        }),
      ],
    });

    await supertest(makeApp(router)).get("/api/v1/users/1");
    expect(calls).toEqual(["group", "handler"]);
  });
});

describe("createRouter - duplicate route detection", () => {
  it("throws on duplicate method+path in the same group", () => {
    const endpoint = defineEndpoint({ pact: getUsersPact, handler: vi.fn() });
    expect(() =>
      createRouter({
        basePath: "/api/v1",
        routeGroups: [defineRouteGroup({ endpoints: [endpoint, endpoint] })],
      }),
    ).toThrow();
  });

  it("throws on duplicate method+path across groups", () => {
    const endpoint = defineEndpoint({ pact: getUsersPact, handler: vi.fn() });
    expect(() =>
      createRouter({
        basePath: "/api/v1",
        routeGroups: [
          defineRouteGroup({ endpoints: [endpoint] }),
          defineRouteGroup({ endpoints: [endpoint] }),
        ],
      }),
    ).toThrow();
  });

  it("allows same path with different HTTP methods", () => {
    expect(() =>
      createRouter({
        basePath: "/api/v1",
        routeGroups: [
          defineRouteGroup({
            endpoints: [
              defineEndpoint({ pact: getUsersPact, handler: vi.fn() }),
              defineEndpoint({ pact: createUserPact, handler: vi.fn() }),
            ],
          }),
        ],
      }),
    ).not.toThrow();
  });
});
