import {
  createRequestValidationMiddleware,
  RequestValidationError,
} from "@routepact/express";
import { describe, expect, it, vi } from "vitest";
import z from "zod/v4";

const schema = z.object({ name: z.string() });

function makeNext() {
  return vi.fn();
}

describe("createRequestValidationMiddleware", () => {
  it("passes valid resource through and calls next()", async () => {
    const middleware = createRequestValidationMiddleware(schema);
    const req = { body: { name: "Alice" }, _routepact: { body: {} } };
    const next = makeNext();

    await middleware(req as never, {} as never, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
    expect(req.body).toEqual({ name: "Alice" });
  });

  it("strips unknown fields via parse", async () => {
    const middleware = createRequestValidationMiddleware(schema);
    const req = {
      body: { name: "Alice", extra: "ignored" },
      _routepact: { body: {} },
    };
    const next = makeNext();

    await middleware(req as never, {} as never, next);

    expect(req._routepact.body).toEqual({ name: "Alice" });
  });

  it("calls next(RequestValidationError) when resource fails schema", async () => {
    const middleware = createRequestValidationMiddleware(schema);
    const req = { body: { name: 42 }, _routepact: { body: {} } };
    const next = makeNext();

    await middleware(req as never, {} as never, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next.mock.calls[0][0]).toBeInstanceOf(RequestValidationError);
  });

  it("calls next(RequestValidationError) when body is absent", async () => {
    const middleware = createRequestValidationMiddleware(schema);
    const req = {};
    const next = makeNext();

    await middleware(req as never, {} as never, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next.mock.calls[0][0]).toBeInstanceOf(RequestValidationError);
  });

  it("calls next(error) for non-Zod errors", async () => {
    const badSchema = {
      parse: () => {
        throw new TypeError("unexpected");
      },
    } as unknown as z.ZodObject;
    const middleware = createRequestValidationMiddleware(badSchema);
    const req = { body: {}, _routepact: { body: {} } };
    const next = makeNext();

    await middleware(req as never, {} as never, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next.mock.calls[0][0]).toBeInstanceOf(TypeError);
  });
});
