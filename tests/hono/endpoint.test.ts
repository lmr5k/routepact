import { definePact, definePactGroup } from "@routepact/core";
import {
  createEndpointMiddleware,
  defineEndpoint,
  defineRouteGroup,
  ROUTEPACT_EXTENSIONS_KEY,
} from "@routepact/hono";
import { type Context, Hono, type Next } from "hono";
import { describe, expect, it, vi } from "vitest";
import z from "zod/v4";

const simplePact = definePact({
  path: "/users",
  method: "get",
});

const pactWithSchemas = definePact({
  path: "/users/:id",
  method: "post",
  request: z.object({ name: z.string() }),
  response: z.object({ id: z.string() }),
  query: z.object({ filter: z.string().optional() }),
});

const UserPacts = definePactGroup({
  list: simplePact,
  getById: pactWithSchemas,
});

async function makeContext() {
  let capturedCtx: Context | undefined;
  let capturedNext: Next | undefined;

  const app = new Hono().get("/", (c, next) => {
    capturedCtx = c;
    capturedNext = next;
    return c.json({});
  });

  await app.request("/");

  if (!capturedCtx || !capturedNext) {
    throw new Error("Hono setup failed");
  }

  return { c: capturedCtx, next: capturedNext };
}

describe("definePactGroup", () => {
  it("returns the group object as-is", () => {
    const group = { list: simplePact };
    expect(definePactGroup(group)).toBe(group);
  });
});

describe("defineEndpoint", () => {
  it("returns the config object as-is", () => {
    const handler = vi.fn();
    const config = { pact: simplePact, handler };
    const result = defineEndpoint(config);
    expect(result).toBe(config);
  });

  it("preserves the pact reference", () => {
    const handler = vi.fn();
    const config = { pact: pactWithSchemas, handler };
    const result = defineEndpoint(config);
    expect(result.pact).toBe(pactWithSchemas);
  });

  it("preserves middlewares array", () => {
    const handler = vi.fn();
    const middleware = createEndpointMiddleware(() => ({ userId: "123" }));
    const config = { pact: simplePact, middlewares: [middleware], handler };
    const result = defineEndpoint(config);
    expect(result.middlewares).toBe(config.middlewares);
  });

  it("works without optional middlewares", () => {
    const handler = vi.fn();
    const result = defineEndpoint({ pact: simplePact, handler });
    expect(result.middlewares).toBeUndefined();
  });
});

describe("defineRouteGroup", () => {
  it("produces an endpoint for each key with the pact from the group", () => {
    const result = defineRouteGroup(UserPacts, (on) => ({
      list: on.list({ handler: vi.fn() }),
      getById: on.getById({ handler: vi.fn() }),
    }));
    expect(result.endpoints).toHaveLength(2);
    expect(result.endpoints?.[0].pact).toBe(simplePact);
    expect(result.endpoints?.[1].pact).toBe(pactWithSchemas);
  });

  it("preserves description from options", () => {
    const result = defineRouteGroup(
      UserPacts,
      (on) => ({
        list: on.list({ handler: vi.fn() }),
        getById: on.getById({ handler: vi.fn() }),
      }),
      { description: "User routes" },
    );
    expect(result.description).toBe("User routes");
  });

  it("preserves group-level middlewares from options", () => {
    const middleware = vi.fn() as never;
    const result = defineRouteGroup(
      UserPacts,
      (on) => ({
        list: on.list({ handler: vi.fn() }),
        getById: on.getById({ handler: vi.fn() }),
      }),
      { middlewares: [middleware] },
    );
    expect(result.middlewares).toEqual([middleware]);
  });

  it("attaches endpoint-level middlewares to the correct entry", () => {
    const endpointMiddleware = createEndpointMiddleware(() => ({
      userId: "1",
    }));
    const result = defineRouteGroup(UserPacts, (on) => ({
      list: on.list({ middlewares: [endpointMiddleware], handler: vi.fn() }),
      getById: on.getById({ handler: vi.fn() }),
    }));
    expect(result.endpoints?.[0].middlewares).toEqual([endpointMiddleware]);
    expect(result.endpoints?.[1].middlewares).toBeUndefined();
  });

  it("produces an empty endpoints array for an empty pact group", () => {
    const EmptyPacts = definePactGroup({});
    const result = defineRouteGroup(EmptyPacts, () => ({}));
    expect(result.endpoints).toHaveLength(0);
  });
});

describe("createEndpointMiddleware", () => {
  it("sets _type to 'endpoint'", () => {
    const middleware = createEndpointMiddleware(() => ({}));
    expect(middleware._type).toBe("endpoint");
  });

  it("returns additions from sync handler", async () => {
    const middleware = createEndpointMiddleware(() => ({ userId: "abc" }));
    const { c, next } = await makeContext();

    await middleware.handler(c, next);

    expect(c.get(ROUTEPACT_EXTENSIONS_KEY)).toEqual({ userId: "abc" });
  });

  it("returns additions from async handler", async () => {
    const middleware = createEndpointMiddleware(async () => ({
      role: "admin",
    }));
    const { c, next } = await makeContext();

    await middleware.handler(c, next);

    expect(c.get(ROUTEPACT_EXTENSIONS_KEY)).toEqual({ role: "admin" });
  });

  it("returns undefined when handler returns undefined", async () => {
    const middleware = createEndpointMiddleware(() => undefined);
    const { c, next } = await makeContext();
    const result = await middleware.handler(c, next);
    expect(result).toBeUndefined();
  });

  it("propagates synchronous errors from the handler", async () => {
    const error = new Error("auth failed");
    const middleware = createEndpointMiddleware(() => {
      throw error;
    });

    const { c, next } = await makeContext();

    await expect(middleware.handler(c, next)).rejects.toThrow(error);
  });

  // async throw — same pattern
  it("propagates async errors from the handler", async () => {
    const error = new Error("db error");
    const middleware = createEndpointMiddleware(async () => {
      throw error;
    });

    const { c, next } = await makeContext();

    await expect(middleware.handler(c, next)).rejects.toThrow(error);
  });

  it("returns multiple properties from handler", async () => {
    const { c, next } = await makeContext();
    const middleware = createEndpointMiddleware(() => ({
      userId: "u1",
      tenantId: "t1",
      role: "admin",
    }));

    await middleware.handler(c, next);

    expect(c.get(ROUTEPACT_EXTENSIONS_KEY)).toMatchObject({
      userId: "u1",
      tenantId: "t1",
      role: "admin",
    });
  });

  it("passes the Hono context to the handler", async () => {
    const { c, next } = await makeContext();
    let received: Context | undefined;
    const middleware = createEndpointMiddleware((c) => {
      received = c;
      return {};
    });

    await middleware.handler(c, next);
    expect(received).toBe(c);
  });
});
