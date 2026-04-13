import {
  createQueryValidationMiddleware,
  createRequestValidationMiddleware,
  RequestValidationError,
  ResponseValidationError,
  validateResponseBody,
} from "@routepact/hono";
import type { Context } from "hono";
import { describe, expect, it, vi } from "vitest";
import z from "zod/v4";

const schema = z.object({ name: z.string() });

// ---------------------------------------------------------------------------
// Minimal Hono context mock
// ---------------------------------------------------------------------------

function makeContext(body: unknown, query: Record<string, string> = {}) {
  const store = new Map<string, unknown>();
  return {
    req: {
      json: () => Promise.resolve(body),
      query: () => query,
    },
    set: (key: string, value: unknown) => store.set(key, value),
    get: (key: string) => store.get(key),
    _store: store,
  } as unknown as Context & { _store: Map<string, unknown> };
}

function makeNext() {
  return vi.fn().mockResolvedValue(undefined);
}

// ---------------------------------------------------------------------------
// createRequestValidationMiddleware
// ---------------------------------------------------------------------------

describe("createRequestValidationMiddleware", () => {
  it("passes valid body through and calls next()", async () => {
    const middleware = createRequestValidationMiddleware(schema);
    const ctx = makeContext({ name: "Alice" });
    const next = makeNext();

    await middleware(ctx, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
  });

  it("stores the parsed body via c.set", async () => {
    const middleware = createRequestValidationMiddleware(schema);
    const ctx = makeContext({ name: "Alice", extra: "ignored" });
    const next = makeNext();

    await middleware(ctx, next);

    expect(ctx._store.get("routepact.body")).toEqual({ name: "Alice" });
  });

  it("throws RequestValidationError when body fails schema", async () => {
    const middleware = createRequestValidationMiddleware(schema);
    const ctx = makeContext({ name: 42 });
    const next = makeNext();

    await expect(middleware(ctx, next)).rejects.toBeInstanceOf(
      RequestValidationError,
    );
    expect(next).not.toHaveBeenCalled();
  });

  it("throws RequestValidationError when body is absent (json() rejects)", async () => {
    const middleware = createRequestValidationMiddleware(schema);
    const store = new Map<string, unknown>();
    const ctx = {
      req: { json: () => Promise.reject(new SyntaxError("bad json")) },
      set: (key: string, value: unknown) => store.set(key, value),
    } as unknown as Context & { _store: Map<string, unknown> };
    const next = makeNext();

    await expect(middleware(ctx, next)).rejects.toBeInstanceOf(
      RequestValidationError,
    );
    expect(next).not.toHaveBeenCalled();
  });

  it("propagates non-schema errors from validate", async () => {
    const badSchema = {
      "~standard": {
        validate: () => {
          throw new TypeError("unexpected");
        },
      },
    } as unknown as z.ZodObject;
    const middleware = createRequestValidationMiddleware(badSchema);
    const ctx = makeContext({});
    const next = makeNext();

    await expect(middleware(ctx, next)).rejects.toBeInstanceOf(TypeError);
  });
});

// ---------------------------------------------------------------------------
// createQueryValidationMiddleware
// ---------------------------------------------------------------------------

describe("createQueryValidationMiddleware", () => {
  it("passes valid query through and calls next()", async () => {
    const querySchema = z.object({ q: z.string() });
    const middleware = createQueryValidationMiddleware(querySchema);
    const ctx = makeContext(null, { q: "alice" });
    const next = makeNext();

    await middleware(ctx, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
  });

  it("stores the parsed query via c.set", async () => {
    const querySchema = z.object({ q: z.string() });
    const middleware = createQueryValidationMiddleware(querySchema);
    const ctx = makeContext(null, { q: "alice" });
    const next = makeNext();

    await middleware(ctx, next);

    expect(ctx._store.get("routepact.query")).toEqual({ q: "alice" });
  });

  it("throws RequestValidationError when query fails schema", async () => {
    const querySchema = z.object({ q: z.string() });
    const middleware = createQueryValidationMiddleware(querySchema);
    const ctx = makeContext(null, {});
    const next = makeNext();

    await expect(middleware(ctx, next)).rejects.toBeInstanceOf(
      RequestValidationError,
    );
    expect(next).not.toHaveBeenCalled();
  });

  it("strips unknown query params via parse", async () => {
    const querySchema = z.object({ q: z.string() });
    const middleware = createQueryValidationMiddleware(querySchema);
    const ctx = makeContext(null, { q: "alice", extra: "ignored" });
    const next = makeNext();

    await middleware(ctx, next);

    expect(ctx._store.get("routepact.query")).toEqual({ q: "alice" });
  });
});

// ---------------------------------------------------------------------------
// validateResponseBody
// ---------------------------------------------------------------------------

describe("validateResponseBody", () => {
  it("returns the validated value for a valid body", async () => {
    const result = await validateResponseBody(schema, { name: "Alice" });
    expect(result).toEqual({ name: "Alice" });
  });

  it("strips unknown fields", async () => {
    const result = await validateResponseBody(schema, {
      name: "Alice",
      extra: "ignored",
    });
    expect(result).toEqual({ name: "Alice" });
  });

  it("throws ResponseValidationError for an invalid body", async () => {
    await expect(
      validateResponseBody(schema, { name: 42 }),
    ).rejects.toBeInstanceOf(ResponseValidationError);
  });

  it("throws ResponseValidationError when body is missing required fields", async () => {
    await expect(validateResponseBody(schema, {})).rejects.toBeInstanceOf(
      ResponseValidationError,
    );
  });
});
