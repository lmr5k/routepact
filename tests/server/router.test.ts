import { definePact } from "@routepact/core";
import {
  createEndpointMiddleware,
  createRouter,
  defineEndpoint,
  defineRouteGroup,
} from "@routepact/server";
import express from "express";
import supertest from "supertest";
import { describe, expect, it, vi } from "vitest";
import z from "zod/v4";

const getUsersPact = definePact({
  path: "/users",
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
  params: z.object({ id: z.string() }),
  response: z.object({ name: z.string() }),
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

describe("createRouter — config validation", () => {
  it("throws when version is 0", () => {
    expect(() =>
      createRouter({
        version: 0,
        routeGroups: [defineRouteGroup({ endpoints: [] })],
      }),
    ).toThrow("valid version number");
  });

  it("throws when routeGroups is empty", () => {
    expect(() => createRouter({ version: 1, routeGroups: [] })).toThrow(
      "at least one route group",
    );
  });
});

describe("createRouter — HTTP requests", () => {
  it("responds 200 on GET /api/v1/users", async () => {
    const router = createRouter({
      version: 1,
      routeGroups: [
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: getUsersPact,
              handler: (_req, res) => {
                res.json({ resource: { name: "user" }, meta: null });
              },
            }),
          ],
        }),
      ],
    });

    const res = await supertest(makeApp(router)).get("/api/v1/users");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ resource: { name: "user" }, meta: null });
  });

  it("responds 404 for unregistered paths", async () => {
    const router = createRouter({
      version: 1,
      routeGroups: [
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: getUsersPact,
              handler: (_req, res) => {
                res.json({ resource: { name: "user" }, meta: null });
              },
            }),
          ],
        }),
      ],
    });

    const res = await supertest(makeApp(router)).get("/api/v1/unknown");
    expect(res.status).toBe(404);
  });

  it("mounts routes under a custom prefix", async () => {
    const router = createRouter(
      {
        version: 3,
        routeGroups: [
          defineRouteGroup({
            endpoints: [
              defineEndpoint({
                pact: getUsersPact,
                handler: (_req, res) => {
                  res.json({ resource: { name: "user" } });
                },
              }),
            ],
          }),
        ],
      },
      { prefix: "rest" },
    );
    const agent = supertest(makeApp(router));

    await agent.get("/api/v3/users").expect(404);
    await agent.get("/rest/v3/users").expect(200);
  });

  it("returns 400 when request body fails schema validation", async () => {
    const router = createRouter({
      version: 1,
      routeGroups: [
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: createUserPact,
              handler: (_req, res) => {
                res.json({ resource: null });
              },
            }),
          ],
        }),
      ],
    });

    const res = await supertest(makeApp(router, true))
      .post("/api/v1/users")
      .send({ resource: { name: 123 } });

    expect(res.status).toBe(400);
  });

  it("makes parsedParams available to the handler", async () => {
    const router = createRouter({
      version: 1,
      routeGroups: [
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: getUserByIdPact,
              handler: (req, res) => {
                res.json({
                  resource: {
                    name: "user",
                  },
                });
              },
            }),
          ],
        }),
      ],
    });

    const res = await supertest(makeApp(router)).get("/api/v1/users/42");
    expect(res.status).toBe(200);
    expect(res.body.resource.id).toBe("42");
  });

  it("makes parsedQueries available to the handler", async () => {
    const router = createRouter({
      version: 1,
      routeGroups: [
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: searchUsersPact,
              handler: (req, res) => {
                res.json({
                  resource: {
                    name: req.parsedQueries.q,
                  },
                });
              },
            }),
          ],
        }),
      ],
    });

    const res = await supertest(makeApp(router)).get(
      "/api/v1/users/search?q=alice",
    );
    expect(res.status).toBe(200);
    expect(res.body.resource.q).toBe("alice");
  });

  it("runs endpoint middleware and exposes additions to the handler", async () => {
    const authMiddleware = createEndpointMiddleware(async () => ({
      userId: "u42",
    }));
    const router = createRouter({
      version: 1,
      routeGroups: [
        defineRouteGroup({
          endpoints: [
            defineEndpoint({
              pact: getUsersPact,
              middlewares: [authMiddleware] as const,
              handler: (req, res) => {
                res.json({
                  resource: { name: "user" },
                });
              },
            }),
          ],
        }),
      ],
    });

    const res = await supertest(makeApp(router)).get("/api/v1/users");
    expect(res.status).toBe(200);
    expect(res.body.resource.userId).toBe("u42");
  });

  it("runs group-level middlewares before the handler", async () => {
    const calls: string[] = [];
    const groupMiddleware: express.RequestHandler = (_req, _res, next) => {
      calls.push("group");
      next();
    };
    const router = createRouter({
      version: 1,
      routeGroups: [
        defineRouteGroup({
          middlewares: [groupMiddleware],
          endpoints: [
            defineEndpoint({
              pact: getUsersPact,
              handler: (_req, res) => {
                calls.push("handler");
                res.json({ resource: { name: "user" } });
              },
            }),
          ],
        }),
      ],
    });

    await supertest(makeApp(router)).get("/api/v1/users");
    expect(calls).toEqual(["group", "handler"]);
  });
});

describe("createRouter — duplicate route detection", () => {
  it("throws on duplicate method+path in the same group", () => {
    const endpoint = defineEndpoint({ pact: getUsersPact, handler: vi.fn() });
    expect(() =>
      createRouter({
        version: 1,
        routeGroups: [defineRouteGroup({ endpoints: [endpoint, endpoint] })],
      }),
    ).toThrow();
  });

  it("throws on duplicate method+path across groups", () => {
    const endpoint = defineEndpoint({ pact: getUsersPact, handler: vi.fn() });
    expect(() =>
      createRouter({
        version: 1,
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
        version: 1,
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
