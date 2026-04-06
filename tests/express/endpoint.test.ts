import { definePact } from "@routepact/core";
import {
  createEndpointMiddleware,
  defineEndpoint,
  defineRouteGroup,
} from "@routepact/express";
import { describe, expect, it, vi } from "vitest";
import z from "zod/v4";

const simplePact = definePact({
  path: "/users",
  method: "get" as const,
});

const pactWithSchemas = definePact({
  path: "/users/:id",
  method: "post" as const,
  request: z.object({ name: z.string() }),
  response: z.object({ id: z.string() }),
  params: z.object({ id: z.string() }),
  query: z.object({ filter: z.string().optional() }),
});

function makeReqRes() {
  const req = { body: {}, parsedParams: {}, parsedQueries: {} } as never;
  const res = {} as never;
  return { req, res };
}

function makeNext() {
  return vi.fn();
}

describe("createEndpoint", () => {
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
    const config = {
      pact: simplePact,
      middlewares: [middleware] as const,
      handler,
    };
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
  it("returns the group object as-is", () => {
    const group = { description: "User routes", endpoints: [] };
    expect(defineRouteGroup(group)).toBe(group);
  });

  it("preserves all group properties", () => {
    const endpoints = [defineEndpoint({ pact: simplePact, handler: vi.fn() })];
    const middlewares = [vi.fn() as never];
    const group = { description: "test", middlewares, endpoints };
    const result = defineRouteGroup(group);
    expect(result.description).toBe("test");
    expect(result.middlewares).toBe(middlewares);
    expect(result.endpoints).toBe(endpoints);
  });

  it("works with an empty group", () => {
    const group = {};
    expect(defineRouteGroup(group)).toBe(group);
  });
});

describe("createEndpointMiddleware", () => {
  it("calls next() after handler returns", async () => {
    const middleware = createEndpointMiddleware(() => undefined);
    const { req, res } = makeReqRes();
    const next = makeNext();

    await middleware.handler(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
  });

  it("merges returned additions onto req", async () => {
    const middleware = createEndpointMiddleware(() => ({ userId: "abc" }));
    const req = { body: {} } as any & {
      _routepact: { middlewares: { userId?: string } };
    };
    const next = makeNext();

    await middleware.handler(req, {} as never, next);

    expect(req._routepact.middlewares.userId).toBe("abc");
    expect(next).toHaveBeenCalledWith();
  });

  it("merges async handler additions onto req", async () => {
    const middleware = createEndpointMiddleware(async () => ({
      role: "admin",
    }));
    const req = { body: {}, _routepact: {} } as any;
    const next = makeNext();

    await middleware.handler(req, {} as never, next);

    expect(req._routepact.middlewares.role).toBe("admin");
    expect(next).toHaveBeenCalledWith();
  });

  it("does not assign when handler returns undefined", async () => {
    const middleware = createEndpointMiddleware(() => undefined);
    const req = { body: {}, existing: "value" } as never;
    const next = makeNext();

    await middleware.handler(req, {} as never, next);

    expect((req as { existing: string }).existing).toBe("value");
    expect(next).toHaveBeenCalledWith();
  });

  it("calls next(error) when handler throws synchronously", async () => {
    const error = new Error("auth failed");
    const middleware = createEndpointMiddleware(() => {
      throw error;
    });
    const { req, res } = makeReqRes();
    const next = makeNext();

    await middleware.handler(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith(error);
  });

  it("calls next(error) when async handler rejects", async () => {
    const error = new Error("db error");
    const middleware = createEndpointMiddleware(async () => {
      throw error;
    });
    const { req, res } = makeReqRes();
    const next = makeNext();

    await middleware.handler(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith(error);
  });

  it("sets _type to 'endpoint'", () => {
    const middleware = createEndpointMiddleware(() => ({}));
    expect(middleware._type).toBe("endpoint");
  });

  it("merges multiple properties from handler return", async () => {
    const middleware = createEndpointMiddleware(() => ({
      userId: "u1",
      tenantId: "t1",
      role: "admin",
    }));
    const req = { body: {}, _routepact: {} } as any;
    const next = makeNext();

    await middleware.handler(req, {} as never, next);

    expect(req._routepact.middlewares).toMatchObject({
      userId: "u1",
      tenantId: "t1",
      role: "admin",
    });
    expect(next).toHaveBeenCalledWith();
  });
});
