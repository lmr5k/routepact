import { definePact, definePactGroup } from "@routepact/core";
import {
  createEndpointMiddleware,
  defineEndpoint,
  defineRouteGroup,
} from "@routepact/express";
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

function makeReqRes() {
  const req = { body: {}, parsedParams: {}, parsedQueries: {} } as never;
  const res = {} as never;
  return { req, res };
}

function makeNext() {
  return vi.fn();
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
      _routepact: { extensions: { userId?: string } };
    };
    const next = makeNext();

    await middleware.handler(req, {} as never, next);

    expect(req._routepact.extensions.userId).toBe("abc");
    expect(next).toHaveBeenCalledWith();
  });

  it("merges async handler additions onto req", async () => {
    const middleware = createEndpointMiddleware(async () => ({
      role: "admin",
    }));
    const req = { body: {}, _routepact: {} } as any;
    const next = makeNext();

    await middleware.handler(req, {} as never, next);

    expect(req._routepact.extensions.role).toBe("admin");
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

    expect(req._routepact.extensions).toMatchObject({
      userId: "u1",
      tenantId: "t1",
      role: "admin",
    });
    expect(next).toHaveBeenCalledWith();
  });
});
