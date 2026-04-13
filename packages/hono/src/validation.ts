import type { StandardSchemaObject } from "@routepact/core";
import { runValidation } from "@routepact/core";
import type { MiddlewareHandler } from "hono";
import { RequestValidationError, ResponseValidationError } from "./errors.js";
import {
  ROUTEPACT_BODY_KEY,
  ROUTEPACT_QUERY_KEY,
} from "./types.js";

export function createRequestValidationMiddleware(
  schema: StandardSchemaObject,
): MiddlewareHandler {
  return async (c, next) => {
    // c.req.json() is async — await it and treat parse failures as invalid input
    const rawBody = await c.req.json().catch(() => undefined);

    const result = await runValidation(schema, rawBody);
    if (result.issues) {
      throw new RequestValidationError(result.issues);
    }

    c.set(ROUTEPACT_BODY_KEY as never, result.value);
    await next();
  };
}

export function createQueryValidationMiddleware(
  schema: StandardSchemaObject,
): MiddlewareHandler {
  return async (c, next) => {
    // c.req.query() returns Record<string, string> — matches Express req.query shape
    const rawQuery = c.req.query();

    const result = await runValidation(schema, rawQuery);
    if (result.issues) {
      throw new RequestValidationError(result.issues);
    }

    c.set(ROUTEPACT_QUERY_KEY as never, result.value);
    await next();
  };
}

/**
 * Validates a response body against a schema.
 * Called inline in wrapHandler after the user handler returns — no monkey-patching needed.
 */
export async function validateResponseBody(
  schema: StandardSchemaObject,
  body: unknown,
): Promise<unknown> {
  const result = await runValidation(schema, body);
  if (result.issues) {
    throw new ResponseValidationError(result.issues);
  }
  return result.value;
}
