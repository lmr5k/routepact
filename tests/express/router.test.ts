import { definePact } from "@routepact/core";
import {
  createRouter,
  defineMiddleware,
  toExpressRouter,
} from "@routepact/express";
import express from "express";
import supertest from "supertest";
import { describe, expect, it } from "vitest";
import z from "zod/v4";

// ---------------------------------------------------------------------------
// Shared pact groups
// ---------------------------------------------------------------------------

const GetUserPacts = definePact({
  getById: {
    path: "/users/:id",
    method: "get",
    response: { 200: z.object({ name: z.string() }) },
  },
});

// Single route that can answer with one of several status codes, each with its
// own response schema — used to exercise per-status response validation.
const MultiStatusPacts = definePact({
  getById: {
    path: "/users/:id",
    method: "get",
    response: {
      200: z.object({ name: z.string() }),
      404: z.object({ error: z.string() }),
    },
  },
});

const CreateUserPacts = definePact({
  create: {
    path: "/users",
    method: "post",
    request: z.object({ name: z.string() }),
    response: { 201: null, 204: null },
  },
});

const SearchUsersPacts = definePact({
  search: {
    path: "/users/search",
    method: "get",
    query: z.object({ q: z.string() }),
    response: { 200: z.object({ name: z.string() }) },
  },
});

const FilterUsersPacts = definePact({
  filter: {
    path: "/users/filter",
    method: "get",
    query: z.object({ tags: z.array(z.string()), q: z.string() }),
    response: {
      200: z.object({ tags: z.array(z.string()), q: z.string() }),
    },
  },
});

const buildFilterRouter = () =>
  createRouter(FilterUsersPacts).routes({
    filter: (route) =>
      route.handler(({ query }) => ({ status: 200, body: query })),
  });

// Single pact group with two pacts sharing path+method — used for duplicate detection
const DupPacts = definePact({
  a: {
    path: "/users/:id",
    method: "get",
    response: { 200: z.object({ name: z.string() }) },
  },
  b: {
    path: "/users/:id",
    method: "get",
    response: { 200: z.object({ name: z.string() }) },
  },
});

// Pact with an async Standard Schema — tests that validateResponse supports async schemas
const asyncResponseSchema = {
  "~standard": {
    version: 1 as const,
    vendor: "test",
    validate: async (value: unknown) => {
      const obj = value as Record<string, unknown>;
      if (typeof obj.name === "string") {
        return { value: obj };
      }
      return { issues: [{ message: "name must be a string" }] };
    },
  },
};

const AsyncResponsePacts = definePact({
  getById: {
    path: "/users/:id",
    method: "get",
    response: { 200: asyncResponseSchema },
  },
});

const SseEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message"), text: z.string() }),
  z.object({ type: z.literal("ping"), timestamp: z.number() }),
]);

const SsePacts = definePact({
  stream: {
    path: "/stream/:id",
    method: "get",
    sse: true,
    events: SseEventSchema,
  },
});

const SsePostPacts = definePact({
  ask: {
    path: "/ask",
    method: "post",
    sse: true,
    request: z.object({ prompt: z.string() }),
    events: SseEventSchema,
  },
});

// Same path, different methods — verifies no false-positive duplicate detection
const GetAndPatchUserPacts = definePact({
  get: {
    path: "/users/:id",
    method: "get",
    response: { 200: z.object({ name: z.string() }) },
  },
  update: {
    path: "/users/:id",
    method: "patch",
    request: z.object({ name: z.string() }),
    response: { 204: null },
  },
});

const sseOptions = { onStreamError: () => {} };

const Timestamp = z
  .union([z.date(), z.iso.datetime()])
  .transform((value) =>
    typeof value === "string" ? value : value.toISOString(),
  );

const TransformPacts = definePact({
  get: {
    path: "/runs/:id",
    method: "get",
    response: { 200: z.object({ startedAt: Timestamp }) },
  },
  stream: {
    path: "/runs/:id/events",
    method: "get",
    sse: true,
    events: z.object({ at: Timestamp }),
  },
});

const AT = new Date("2026-11-03T10:00:00.000Z");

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
        err: Error & { status?: number },
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        res.status(err.status ?? 400).json({ error: err.message });
      },
    );
  }
  return app;
}

// ---------------------------------------------------------------------------
// Config validation
// ---------------------------------------------------------------------------

describe("toExpressRouter - config validation", () => {
  it("throws when a handler is missing for a pact key", () => {
    const built = {
      pactGroup: GetUserPacts,
      _middlewares: [],
      _handlers: {}, // "getById" is absent
    };
    expect(() => toExpressRouter(built as any)).toThrow(
      "API Router Setup Failed",
    );
  });
});

// ---------------------------------------------------------------------------
// HTTP requests
// ---------------------------------------------------------------------------

describe("toExpressRouter - HTTP requests", () => {
  it("responds 200 on GET /users/:id", async () => {
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route.handler(() => ({ status: 200, body: { name: "user" } })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ name: "user" });
  });

  it("sends the output of a transforming response schema", async () => {
    const built = createRouter(TransformPacts).routes({
      get: (route) =>
        route.handler(() => ({ status: 200, body: { startedAt: AT } })),
      stream: (route) => route.handler(() => {}),
    });

    const res = await supertest(
      makeApp(toExpressRouter(built, sseOptions)),
    ).get("/runs/1");
    expect(res.body).toEqual({ startedAt: AT.toISOString() });
  });

  it("responds with a non-200 status defined in the response map", async () => {
    const built = createRouter(MultiStatusPacts).routes({
      getById: (route) =>
        route.handler(() => ({ status: 404, body: { error: "not found" } })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "not found" });
  });

  it("responds 404 for unregistered paths", async () => {
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route.handler(() => ({ status: 200, body: { name: "user" } })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/unknown/path",
    );
    expect(res.status).toBe(404);
  });

  it("returns 400 when request body fails schema validation", async () => {
    const built = createRouter(CreateUserPacts).routes({
      create: (route) =>
        route.handler(() => ({ status: 204, body: undefined })),
    });

    const res = await supertest(makeApp(toExpressRouter(built), true))
      .post("/users")
      .send({ name: 123 });

    expect(res.status).toBe(400);
  });

  it("makes params available to the handler", async () => {
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route.handler(({ params }) => ({
          status: 200,
          body: { name: params.id },
        })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/42",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("42");
  });

  it("makes queries available to the handler", async () => {
    const built = createRouter(SearchUsersPacts).routes({
      search: (route) =>
        route.handler(({ query }) => ({
          status: 200,
          body: { name: query.q },
        })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/search?q=alice",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("alice");
  });

  it("makes repeated query keys available as an array", async () => {
    const res = await supertest(
      makeApp(toExpressRouter(buildFilterRouter())),
    ).get("/users/filter?tags=a&tags=b&q=alice");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tags: ["a", "b"], q: "alice" });
  });

  it("keeps a single value as an array when the pact declares one", async () => {
    const res = await supertest(
      makeApp(toExpressRouter(buildFilterRouter())),
    ).get("/users/filter?tags=a&q=alice");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tags: ["a"], q: "alice" });
  });

  it("returns 400 when a query param fails schema validation", async () => {
    const res = await supertest(
      makeApp(toExpressRouter(buildFilterRouter()), true),
    ).get("/users/filter?tags=a");
    expect(res.status).toBe(400);
  });

  it("returns 204 when handler returns status 204 with no body", async () => {
    const built = createRouter(CreateUserPacts).routes({
      create: (route) =>
        route.handler(() => ({ status: 204, body: undefined })),
    });

    const res = await supertest(makeApp(toExpressRouter(built)))
      .post("/users")
      .send({ name: "test" });

    expect(res.status).toBe(204);
  });

  it("responds 204 when handler returns undefined", async () => {
    const built = createRouter(GetUserPacts).routes({
      // biome-ignore lint/suspicious/noExplicitAny: testing undefined return at runtime
      getById: (route) => route.handler(() => undefined as any),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(204);
  });

  it("makes params available to route-level middleware", async () => {
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route
          .use(({ params }) => ({ capturedId: params.id }))
          .handler(({ extensions }) => ({
            status: 200,
            body: { name: extensions.capturedId },
          })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/99",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("99");
  });

  it("makes validated body available to route-level middleware", async () => {
    const built = createRouter(CreateUserPacts).routes({
      create: (route) =>
        route
          .use(({ body }) => ({ capturedName: body.name }))
          .handler(({ extensions }) => ({
            status: 201,
            body: undefined,
          })),
    });

    const res = await supertest(makeApp(toExpressRouter(built)))
      .post("/users")
      .send({ name: "alice" });

    expect(res.status).toBe(201);
  });

  it("makes validated query available to route-level middleware", async () => {
    const built = createRouter(SearchUsersPacts).routes({
      search: (route) =>
        route
          .use(({ query }) => ({ capturedQ: query.q }))
          .handler(({ extensions }) => ({
            status: 200,
            body: { name: extensions.capturedQ },
          })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/search?q=bob",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("bob");
  });

  it("runs route-level middleware and exposes typed additions to the handler", async () => {
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route
          .use(async () => ({ userId: "u42" }))
          .handler(({ extensions }) => ({
            status: 200,
            body: { name: extensions.userId },
          })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("u42");
  });

  it("runs router-level middleware before route-level middleware and handler", async () => {
    const calls: string[] = [];

    const built = createRouter(GetUserPacts)
      .use(() => {
        calls.push("router");
      })
      .routes({
        getById: (route) =>
          route
            .use(() => {
              calls.push("route");
            })
            .handler(() => {
              calls.push("handler");
              return { status: 200, body: { name: "user" } };
            }),
      });

    await supertest(makeApp(toExpressRouter(built))).get("/users/1");
    expect(calls).toEqual(["router", "route", "handler"]);
  });

  it("exposes extensions from router-level middleware to the handler", async () => {
    const built = createRouter(GetUserPacts)
      .use(() => ({ role: "admin" }))
      .routes({
        getById: (route) =>
          route.handler(({ extensions }) => ({
            status: 200,
            body: { name: extensions.role },
          })),
      });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("admin");
  });

  it("merges extensions from router-level and route-level middleware in the handler", async () => {
    const built = createRouter(GetUserPacts)
      .use(() => ({ role: "admin" }))
      .routes({
        getById: (route) =>
          route
            .use(() => ({ userId: "u99" }))
            .handler(({ extensions }) => ({
              status: 200,
              body: { name: `${extensions.role}:${extensions.userId}` },
            })),
      });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("admin:u99");
  });

  it("makes router-level middleware extensions available to route-level middleware", async () => {
    const built = createRouter(GetUserPacts)
      .use(() => ({ role: "admin" }))
      .routes({
        getById: (route) =>
          route
            .use(({ extensions }) => ({
              combined: `${extensions.role}-checked`,
            }))
            .handler(({ extensions }) => ({
              status: 200,
              body: { name: extensions.combined },
            })),
      });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("admin-checked");
  });

  it("runs multiple router-level middlewares in registration order", async () => {
    const calls: string[] = [];

    const built = createRouter(GetUserPacts)
      .use(() => {
        calls.push("router-1");
      })
      .use(() => {
        calls.push("router-2");
      })
      .routes({
        getById: (route) =>
          route.handler(() => {
            calls.push("handler");
            return { status: 200, body: { name: "user" } };
          }),
      });

    await supertest(makeApp(toExpressRouter(built))).get("/users/1");
    expect(calls).toEqual(["router-1", "router-2", "handler"]);
  });
});

// ---------------------------------------------------------------------------
// defineMiddleware
// ---------------------------------------------------------------------------

describe("toExpressRouter - defineMiddleware", () => {
  it("can be used at route level and exposes extensions to the handler", async () => {
    const withUser = defineMiddleware(() => ({ userId: "u1" }));

    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route.use(withUser).handler(({ extensions }) => ({
          status: 200,
          body: { name: extensions.userId },
        })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("u1");
  });

  it("can be used at router level and runs for every route", async () => {
    const calls: string[] = [];
    const trackCall = defineMiddleware(() => {
      calls.push("middleware");
    });

    const built = createRouter(GetUserPacts)
      .use(trackCall)
      .routes({
        getById: (route) =>
          route.handler(() => ({ status: 200, body: { name: "user" } })),
      });

    await supertest(makeApp(toExpressRouter(built))).get("/users/1");
    expect(calls).toEqual(["middleware"]);
  });

  it("exposes extensions to the handler when used at router level", async () => {
    const withRole = defineMiddleware(() => ({ role: "admin" }));

    const built = createRouter(GetUserPacts)
      .use(withRole)
      .routes({
        getById: (route) =>
          route.handler(({ extensions }) => ({
            status: 200,
            body: { name: extensions.role },
          })),
      });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("admin");
  });

  it("can be shared across multiple routes", async () => {
    const withRole = defineMiddleware(() => ({ role: "admin" }));

    const built = createRouter(GetAndPatchUserPacts).routes({
      get: (route) =>
        route.use(withRole).handler(({ extensions }) => ({
          status: 200,
          body: { name: extensions.role },
        })),
      update: (route) =>
        route.use(withRole).handler(() => ({ status: 204, body: undefined })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("admin");
  });

  it("has access to the Express request via framework context", async () => {
    const withHeader = defineMiddleware(({ req }) => ({
      xCustom: req.headers["x-custom"] as string,
    }));

    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route.use(withHeader).handler(({ extensions }) => ({
          status: 200,
          body: { name: extensions.xCustom },
        })),
    });

    const res = await supertest(makeApp(toExpressRouter(built)))
      .get("/users/1")
      .set("x-custom", "hello");
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("hello");
  });
});

// ---------------------------------------------------------------------------
// defineMiddleware with requirements
// ---------------------------------------------------------------------------

describe("toExpressRouter - defineMiddleware with requirements", () => {
  it("accesses a required extension at runtime", async () => {
    const withUser = defineMiddleware(() => ({ user: { id: "u1" } }));
    const checkUser = defineMiddleware<
      { checkedId: string },
      { extensions: { user: { id: string } } }
    >(({ extensions }) => ({ checkedId: extensions.user.id }));

    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route
          .use(withUser)
          .use(checkUser)
          .handler(({ extensions }) => ({
            status: 200,
            body: { name: extensions.checkedId },
          })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("u1");
  });

  it("accesses a required body at runtime", async () => {
    const captureName = defineMiddleware<
      { capturedName: string },
      { body: { name: string } }
    >(({ body }) => ({ capturedName: body.name }));

    let seen: string | undefined;
    const built = createRouter(CreateUserPacts).routes({
      create: (route) =>
        route.use(captureName).handler(({ extensions }) => {
          seen = extensions.capturedName;
          return { status: 204 };
        }),
    });

    const res = await supertest(makeApp(toExpressRouter(built)))
      .post("/users")
      .send({ name: "rick" });
    expect(res.status).toBe(204);
    expect(seen).toBe("rick");
  });

  it("accesses a required query at runtime", async () => {
    const captureQ = defineMiddleware<
      { capturedQ: string },
      { query: { q: string } }
    >(({ query }) => ({ capturedQ: query.q }));

    const built = createRouter(SearchUsersPacts).routes({
      search: (route) =>
        route.use(captureQ).handler(({ extensions }) => ({
          status: 200,
          body: { name: extensions.capturedQ },
        })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/search?q=rick",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("rick");
  });

  it("accesses a required param at runtime", async () => {
    const captureId = defineMiddleware<
      { capturedParamId: string },
      { params: { id: string } }
    >(({ params }) => ({ capturedParamId: params.id }));

    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route.use(captureId).handler(({ extensions }) => ({
          status: 200,
          body: { name: extensions.capturedParamId },
        })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/99",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("99");
  });

  it("can guard access based on both a required extension and a required param", async () => {
    const withUser = defineMiddleware(() => ({ user: { id: "u42" } }));
    const ownerGuard = defineMiddleware<
      void,
      { extensions: { user: { id: string } }; params: { id: string } }
    >(({ extensions, params }) => {
      if (extensions.user.id !== params.id) {
        throw Object.assign(new Error("Forbidden"), { status: 403 });
      }
    });

    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route
          .use(withUser)
          .use(ownerGuard)
          .handler(() => ({ status: 200, body: { name: "ok" } })),
    });

    const ok = await supertest(makeApp(toExpressRouter(built), true)).get(
      "/users/u42",
    );
    expect(ok.status).toBe(200);

    const forbidden = await supertest(
      makeApp(toExpressRouter(built), true),
    ).get("/users/other");
    expect(forbidden.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// useNative
// ---------------------------------------------------------------------------

describe("toExpressRouter - useNative", () => {
  it("runs a native route-level middleware before the handler", async () => {
    const calls: string[] = [];

    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route
          .useNative((_req, _res, next) => {
            calls.push("native");
            next();
          })
          .handler(() => {
            calls.push("handler");
            return { status: 200, body: { name: "user" } };
          }),
    });

    await supertest(makeApp(toExpressRouter(built))).get("/users/1");
    expect(calls).toEqual(["native", "handler"]);
  });

  it("runs a native router-level middleware for every route", async () => {
    const calls: string[] = [];

    const built = createRouter(GetUserPacts)
      .useNative((_req, _res, next) => {
        calls.push("native-router");
        next();
      })
      .routes({
        getById: (route) =>
          route.handler(() => {
            calls.push("handler");
            return { status: 200, body: { name: "user" } };
          }),
      });

    await supertest(makeApp(toExpressRouter(built))).get("/users/1");
    expect(calls).toEqual(["native-router", "handler"]);
  });

  it("runs middlewares in order: router-level native then route-level native", async () => {
    const calls: string[] = [];

    const built = createRouter(GetUserPacts)
      .useNative((_req, _res, next) => {
        calls.push("native-router");
        next();
      })
      .routes({
        getById: (route) =>
          route
            .useNative((_req, _res, next) => {
              calls.push("native-route");
              next();
            })
            .handler(() => {
              calls.push("handler");
              return { status: 200, body: { name: "user" } };
            }),
      });

    await supertest(makeApp(toExpressRouter(built))).get("/users/1");
    expect(calls).toEqual(["native-router", "native-route", "handler"]);
  });

  it("runs internal and native middlewares in registration order", async () => {
    const calls: string[] = [];

    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route
          .use(() => {
            calls.push("internal-1");
          })
          .useNative((_req, _res, next) => {
            calls.push("native");
            next();
          })
          .use(() => {
            calls.push("internal-2");
          })
          .handler(() => {
            calls.push("handler");
            return { status: 200, body: { name: "user" } };
          }),
    });

    await supertest(makeApp(toExpressRouter(built))).get("/users/1");
    expect(calls).toEqual(["internal-1", "native", "internal-2", "handler"]);
  });

  it("runs router-level native middleware before route-level internal middleware", async () => {
    const calls: string[] = [];

    const built = createRouter(GetUserPacts)
      .useNative((_req, _res, next) => {
        calls.push("native-router");
        next();
      })
      .routes({
        getById: (route) =>
          route
            .use(() => {
              calls.push("internal-route");
            })
            .handler(() => {
              calls.push("handler");
              return { status: 200, body: { name: "user" } };
            }),
      });

    await supertest(makeApp(toExpressRouter(built))).get("/users/1");
    expect(calls).toEqual(["native-router", "internal-route", "handler"]);
  });

  it("allows native middleware to modify the request before the handler", async () => {
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route
          .useNative((req, _res, next) => {
            req.headers["x-injected"] = "injected-value";
            next();
          })
          .handler(({ req }) => ({
            status: 200,
            body: { name: req.headers["x-injected"] as string },
          })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("injected-value");
  });
});

// ---------------------------------------------------------------------------
// Duplicate route detection
// ---------------------------------------------------------------------------

describe("toExpressRouter - duplicate route detection", () => {
  it("throws on duplicate method+path within a pact group", () => {
    const built = createRouter(DupPacts).routes({
      a: (route) => route.handler(() => ({ status: 200, body: { name: "a" } })),
      b: (route) => route.handler(() => ({ status: 200, body: { name: "b" } })),
    });

    expect(() => toExpressRouter(built)).toThrow();
  });

  it("allows same path with different HTTP methods", () => {
    const built = createRouter(GetAndPatchUserPacts).routes({
      get: (route) =>
        route.handler(() => ({ status: 200, body: { name: "user" } })),
      update: (route) =>
        route.handler(() => ({ status: 204, body: undefined })),
    });

    expect(() => toExpressRouter(built)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Response validation
// ---------------------------------------------------------------------------

describe("toExpressRouter - response validation", () => {
  it("refuses to send a body for a status the pact does not declare", async () => {
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        // GetUserPacts only defines a 200 schema; 503 has none
        route.handler(() => ({
          status: 503 as never,
          body: { secret: "must not leak" } as never,
        })),
    });

    const res = await supertest(makeApp(toExpressRouter(built), true)).get(
      "/users/1",
    );
    expect(res.status).toBe(500);
    expect(res.text).not.toContain("must not leak");
  });

  it("rejects a malformed handler result instead of serializing it", async () => {
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route.handler(() => ({ statusCode: 200, data: "oops" }) as never),
    });

    const res = await supertest(makeApp(toExpressRouter(built), true)).get(
      "/users/1",
    );
    expect(res.status).toBe(500);
  });

  it("sends no body for a bodiless status even if the handler returns one", async () => {
    const built = createRouter(CreateUserPacts).routes({
      create: (route) =>
        route.handler(() => ({ status: 204, body: { leak: true } }) as never),
    });

    const res = await supertest(makeApp(toExpressRouter(built)))
      .post("/users")
      .send({ name: "test" });

    expect(res.status).toBe(204);
    expect(res.text).toBeFalsy();
  });

  it("responds 500 when response body fails schema validation", async () => {
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        // biome-ignore lint/suspicious/noExplicitAny: intentionally wrong type to trigger validation failure
        route.handler(() => ({ status: 200, body: { name: 123 } as any })),
    });

    const res = await supertest(makeApp(toExpressRouter(built), true)).get(
      "/users/1",
    );
    expect(res.status).toBe(500);
  });

  it("supports async response schema validation", async () => {
    const built = createRouter(AsyncResponsePacts).routes({
      getById: (route) =>
        route.handler(() => ({ status: 200, body: { name: "alice" } })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ name: "alice" });
  });

  it("responds 500 when async response schema validation fails", async () => {
    const built = createRouter(AsyncResponsePacts).routes({
      getById: (route) =>
        // biome-ignore lint/suspicious/noExplicitAny: intentionally wrong type to trigger validation failure
        route.handler(() => ({ status: 200, body: { name: 123 } as any })),
    });

    const res = await supertest(makeApp(toExpressRouter(built), true)).get(
      "/users/1",
    );
    expect(res.status).toBe(500);
  });
});

// ---------------------------------------------------------------------------
// Multi-status responses
// ---------------------------------------------------------------------------

describe("toExpressRouter - multi-status responses", () => {
  it("validates the body against the schema for the returned status", async () => {
    const built = createRouter(MultiStatusPacts).routes({
      getById: (route) =>
        route.handler(() => ({ status: 200, body: { name: "alice" } })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ name: "alice" });
  });

  it("picks the schema matching the returned status, not just the first one", async () => {
    const built = createRouter(MultiStatusPacts).routes({
      getById: (route) =>
        route.handler(() => ({ status: 404, body: { error: "missing" } })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).get(
      "/users/1",
    );
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "missing" });
  });

  it("responds 500 when the body fails the schema for that specific status", async () => {
    const built = createRouter(MultiStatusPacts).routes({
      getById: (route) =>
        // `{ error }` is valid for 404 but must fail for status 200
        // biome-ignore lint/suspicious/noExplicitAny: intentionally wrong body for status 200
        route.handler(() => ({ status: 200, body: { error: "x" } as any })),
    });

    const res = await supertest(makeApp(toExpressRouter(built), true)).get(
      "/users/1",
    );
    expect(res.status).toBe(500);
  });

  it("sends an empty body for a status declared as null", async () => {
    const NoContentPacts = definePact({
      remove: {
        path: "/users/:id",
        method: "delete",
        response: { 204: null },
      },
    });

    const built = createRouter(NoContentPacts).routes({
      remove: (route) => route.handler(() => ({ status: 204 })),
    });

    const res = await supertest(makeApp(toExpressRouter(built))).delete(
      "/users/1",
    );
    expect(res.status).toBe(204);
    expect(res.text).toBe("");
  });
});

// ---------------------------------------------------------------------------
// SSE
// ---------------------------------------------------------------------------

describe("toExpressRouter - SSE", () => {
  it("responds with text/event-stream content type", async () => {
    const built = createRouter(SsePacts).routes({
      stream: (route) =>
        route.handler(async ({ sendEvent }) => {
          await sendEvent({ type: "message", text: "hello" });
        }),
    });

    const res = await supertest(
      makeApp(toExpressRouter(built, sseOptions)),
    ).get("/stream/1");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
  });

  it("sends the output of a transforming events schema", async () => {
    const built = createRouter(TransformPacts).routes({
      get: (route) =>
        route.handler(() => ({ status: 200, body: { startedAt: AT } })),
      stream: (route) =>
        route.handler(async ({ sendEvent }) => {
          await sendEvent({ at: AT });
        }),
    });

    const res = await supertest(
      makeApp(toExpressRouter(built, sseOptions)),
    ).get("/runs/1/events");
    expect(res.text).toContain(`data: {"at":"${AT.toISOString()}"}`);
  });

  it("serializes and validates an event through the discriminated union schema", async () => {
    const built = createRouter(SsePacts).routes({
      stream: (route) =>
        route.handler(async ({ sendEvent }) => {
          await sendEvent({ type: "message", text: "hello" });
        }),
    });

    const res = await supertest(
      makeApp(toExpressRouter(built, sseOptions)),
    ).get("/stream/1");
    expect(res.text).toContain('data: {"type":"message","text":"hello"}');
  });

  it("makes params available in SSE handler", async () => {
    const built = createRouter(SsePacts).routes({
      stream: (route) =>
        route.handler(async ({ params, sendEvent }) => {
          await sendEvent({ type: "message", text: params.id });
        }),
    });

    const res = await supertest(
      makeApp(toExpressRouter(built, sseOptions)),
    ).get("/stream/42");
    expect(res.text).toContain('data: {"type":"message","text":"42"}');
  });

  it("makes the request body available in a post SSE handler", async () => {
    const built = createRouter(SsePostPacts).routes({
      ask: (route) =>
        route.handler(async ({ body, sendEvent }) => {
          await sendEvent({ type: "message", text: body.prompt });
        }),
    });

    const res = await supertest(makeApp(toExpressRouter(built, sseOptions)))
      .post("/ask")
      .send({ prompt: "why" });

    expect(res.headers["content-type"]).toContain("text/event-stream");
    expect(res.text).toContain('data: {"type":"message","text":"why"}');
  });

  it("validates the request body of a post SSE route before streaming", async () => {
    const built = createRouter(SsePostPacts).routes({
      ask: (route) =>
        route.handler(async ({ sendEvent }) => {
          await sendEvent({ type: "message", text: "never sent" });
        }),
    });

    const res = await supertest(makeApp(toExpressRouter(built, sseOptions)))
      .post("/ask")
      .send({ prompt: 42 });

    expect(res.status).toBe(400);
    expect(res.headers["content-type"]).not.toContain("text/event-stream");
  });

  it("sends different event types from the discriminated union in a single stream", async () => {
    const built = createRouter(SsePacts).routes({
      stream: (route) =>
        route.handler(async ({ sendEvent }) => {
          await sendEvent({ type: "message", text: "hello" });
          await sendEvent({ type: "ping", timestamp: 1234 });
        }),
    });

    const res = await supertest(
      makeApp(toExpressRouter(built, sseOptions)),
    ).get("/stream/1");
    expect(res.text).toContain('data: {"type":"message","text":"hello"}');
    expect(res.text).toContain('data: {"type":"ping","timestamp":1234}');
  });

  it("sends multiple events in registration order", async () => {
    const built = createRouter(SsePacts).routes({
      stream: (route) =>
        route.handler(async ({ sendEvent }) => {
          await sendEvent({ type: "message", text: "first" });
          await sendEvent({ type: "ping", timestamp: 1 });
          await sendEvent({ type: "message", text: "last" });
        }),
    });

    const res = await supertest(
      makeApp(toExpressRouter(built, sseOptions)),
    ).get("/stream/1");
    const firstIdx = res.text.indexOf('"text":"first"');
    const pingIdx = res.text.indexOf('"type":"ping"');
    const lastIdx = res.text.indexOf('"text":"last"');
    expect(firstIdx).toBeLessThan(pingIdx);
    expect(pingIdx).toBeLessThan(lastIdx);
  });

  it("makes extensions from middleware available in SSE handler", async () => {
    const built = createRouter(SsePacts)
      .use(() => ({ label: "welcome" }))
      .routes({
        stream: (route) =>
          route.handler(async ({ extensions, sendEvent }) => {
            await sendEvent({ type: "message", text: extensions.label });
          }),
      });

    const res = await supertest(
      makeApp(toExpressRouter(built, sseOptions)),
    ).get("/stream/1");
    expect(res.text).toContain('data: {"type":"message","text":"welcome"}');
  });
});

// ---------------------------------------------------------------------------
// Undeclared request data is not passed through
// ---------------------------------------------------------------------------

describe("toExpressRouter - undeclared request data", () => {
  it("drops query params when the pact declares no query schema", async () => {
    let seen: unknown;
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route.handler(({ query }) => {
          seen = query;
          return { status: 200, body: { name: "user" } };
        }),
    });

    const res = await supertest(
      makeApp(toExpressRouter(built, sseOptions)),
    ).get("/users/1?sneaky=value");
    expect(res.status).toBe(200);
    expect(seen).toEqual({});
  });

  it("exposes the raw query on req for deliberate access", async () => {
    let raw: unknown;
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route.handler(({ req }) => {
          raw = req.query;
          return { status: 200, body: { name: "user" } };
        }),
    });

    await supertest(makeApp(toExpressRouter(built, sseOptions))).get(
      "/users/1?sneaky=value",
    );
    expect(raw).toEqual({ sneaky: "value" });
  });

  it("drops the body when the pact declares no request schema", async () => {
    let seen: unknown = "untouched";
    const built = createRouter(GetUserPacts).routes({
      getById: (route) =>
        route.handler((ctx) => {
          seen = (ctx as { body?: unknown }).body;
          return { status: 200, body: { name: "user" } };
        }),
    });

    const res = await supertest(makeApp(toExpressRouter(built, sseOptions)))
      .get("/users/1")
      .send({ sneaky: "value" });
    expect(res.status).toBe(200);
    expect(seen).toBeUndefined();
  });

  it("strips undeclared keys from a validated query", async () => {
    let seen: unknown;
    const built = createRouter(SearchUsersPacts).routes({
      search: (route) =>
        route.handler(({ query }) => {
          seen = query;
          return { status: 200, body: { name: "user" } };
        }),
    });

    await supertest(makeApp(toExpressRouter(built, sseOptions))).get(
      "/users/search?q=rick&sneaky=value",
    );
    expect(seen).toEqual({ q: "rick" });
  });
});
