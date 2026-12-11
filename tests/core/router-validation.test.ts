import { createRouter, toExpressRouter } from "@routepact/express";
import {
  createRouter as createHonoRouter,
  toHonoRouter,
} from "@routepact/hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const schema = z.object({ id: z.string() });

function buildBoth(
  pact: object,
  options?: { onStreamError: (error: unknown) => void },
): { express: () => void; hono: () => void } {
  const handlers = Object.fromEntries(
    Object.keys(pact).map((key) => [
      key,
      (route: { handler: (fn: unknown) => unknown }) =>
        route.handler(() => ({ status: 200, body: { id: "x" } })),
    ]),
  );

  return {
    express: () =>
      toExpressRouter(
        createRouter(pact as never).routes(handlers as never) as never,
        options,
      ),
    hono: () =>
      toHonoRouter(
        createHonoRouter(pact as never).routes(handlers as never) as never,
        options,
      ),
  };
}

function expectRejected(pact: object, message: string | RegExp) {
  const { express, hono } = buildBoth(pact);

  for (const build of [express, hono]) {
    expect(build).toThrow("API Router Setup Failed");
    try {
      build();
      expect.unreachable("expected the router build to throw");
    } catch (error) {
      expect(String((error as Error).cause)).toMatch(message);
    }
  }
}

describe("pact validation - response map", () => {
  it("rejects a response schema that is undefined", () => {
    expectRejected(
      { a: { method: "get", path: "/a", response: { 200: undefined } } },
      "response[200] must be a Standard Schema or null",
    );
  });

  it("rejects a response value that is not a Standard Schema", () => {
    expectRejected(
      { a: { method: "get", path: "/a", response: { 200: { shape: {} } } } },
      "response[200] must be a Standard Schema or null",
    );
  });

  it("rejects status keys that are not status codes", () => {
    expectRejected(
      { a: { method: "get", path: "/a", response: { "2OO": schema } } },
      'response key "2OO" is not a status code between 100 and 599',
    );
    expectRejected(
      { a: { method: "get", path: "/a", response: { 700: schema } } },
      'response key "700" is not a status code between 100 and 599',
    );
  });

  it("rejects an empty response map", () => {
    expectRejected(
      { a: { method: "get", path: "/a", response: {} } },
      "`response` map is empty",
    );
  });

  it("rejects a non-sse route with no response map", () => {
    expectRejected(
      { a: { method: "get", path: "/a" } },
      "must declare a `response` map",
    );
  });

  it("accepts null entries and valid schemas", () => {
    const { express, hono } = buildBoth({
      a: { method: "get", path: "/a", response: { 200: schema, 204: null } },
    });
    expect(express).not.toThrow();
    expect(hono).not.toThrow();
  });
});

describe("pact validation - sse routes", () => {
  it("rejects an sse route with no events schema", () => {
    expectRejected(
      { a: { method: "get", path: "/a", sse: true } },
      "sse routes must declare an `events` Standard Schema",
    );
  });

  it("rejects an sse route that also declares response", () => {
    expectRejected(
      {
        a: {
          method: "get",
          path: "/a",
          sse: true,
          events: schema,
          response: { 200: schema },
        },
      },
      "sse routes declare `events`, not `response`",
    );
  });

  it("rejects an sse route on a method other than get or post", () => {
    for (const method of ["put", "patch", "delete"]) {
      expectRejected(
        { a: { method, path: "/a", sse: true, events: schema } },
        "sse routes are get, post only",
      );
    }
  });

  it("accepts an sse route on post", () => {
    const { express, hono } = buildBoth(
      { a: { method: "post", path: "/a", sse: true, events: schema } },
      { onStreamError: () => {} },
    );

    expect(express).not.toThrow();
    expect(hono).not.toThrow();
  });

  it("rejects events on a non-sse route", () => {
    expectRejected(
      {
        a: {
          method: "get",
          path: "/a",
          events: schema,
          response: { 200: schema },
        },
      },
      "`events` is only valid on a route with `sse: true`",
    );
  });
});

describe("pact validation - request and query", () => {
  it("rejects a request schema that failed to import", () => {
    expectRejected(
      {
        a: {
          method: "post",
          path: "/a",
          request: undefined,
          response: { 200: schema },
        },
      },
      "request must be a Standard Schema",
    );
  });

  it("rejects a query schema that failed to import", () => {
    expectRejected(
      {
        a: {
          method: "get",
          path: "/a",
          query: undefined,
          response: { 200: schema },
        },
      },
      "query must be a Standard Schema",
    );
  });

  it("rejects a request schema on a method that carries no body", () => {
    expectRejected(
      {
        a: {
          method: "get",
          path: "/a",
          request: schema,
          response: { 200: schema },
        },
      },
      "only post, put, patch carry a body",
    );
  });
});

describe("pact validation - method and path", () => {
  it("rejects an unsupported method", () => {
    expectRejected(
      { a: { method: "head", path: "/a", response: { 200: schema } } },
      "method must be one of get, post, put, patch, delete",
    );
  });

  it("rejects a path without a leading slash", () => {
    expectRejected(
      { a: { method: "get", path: "users/:id", response: { 200: schema } } },
      'path must be a string starting with "/"',
    );
  });

  it("rejects a path that declares the same parameter twice", () => {
    expectRejected(
      {
        a: { method: "get", path: "/a/:id/b/:id", response: { 200: schema } },
      },
      'path declares the parameter ":id" twice',
    );
  });
});

describe("pact validation - reporting", () => {
  it("reports every problem in the pact at once", () => {
    const { express } = buildBoth({
      a: { method: "get", path: "a", response: { 999: undefined } },
      b: { method: "post", path: "/b", sse: true },
    });

    try {
      express();
      expect.unreachable("expected the router build to throw");
    } catch (error) {
      const report = String((error as Error).cause);
      expect(report).toContain('route "a": path must be a string');
      expect(report).toContain('route "a": response key "999"');
      expect(report).toContain('route "b": sse routes must declare');
    }
  });
});

describe("pact validation - annotations", () => {
  it("rejects a description that is not a string", () => {
    expectRejected(
      {
        a: {
          method: "get",
          path: "/a",
          description: 42,
          response: { 200: schema },
        },
      },
      'route "a": description must be a string',
    );
  });
});
