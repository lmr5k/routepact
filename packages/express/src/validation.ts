import type { StandardSchemaObject } from "@routepact/core";
import { runValidation } from "@routepact/core";
import type { NextFunction } from "express";
import { RequestValidationError, ResponseValidationError } from "./errors.js";
import type { PactServerRequest, PactServerResponse } from "./types.js";

export function createRequestValidationMiddleware(
  schema: StandardSchemaObject,
) {
  return async (
    req: PactServerRequest,
    _res: PactServerResponse,
    next: NextFunction,
  ): Promise<void> => {
    try {
      req._routepact ??= {};

      const validationResult = await runValidation(schema, req.body);
      if (validationResult.issues) {
        throw new RequestValidationError(validationResult.issues);
      }

      req._routepact.body = validationResult.value;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function createQueryValidationMiddleware(schema: StandardSchemaObject) {
  return async (
    req: PactServerRequest,
    _res: PactServerResponse,
    next: NextFunction,
  ): Promise<void> => {
    try {
      req._routepact ??= {};

      const validationResult = await runValidation(schema, req.query);
      if (validationResult.issues) {
        throw new RequestValidationError(validationResult.issues);
      }

      req._routepact.query = validationResult.value;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function createResponseValidationMiddleware(
  schema?: StandardSchemaObject,
) {
  return async (
    _req: PactServerRequest,
    res: PactServerResponse,
    next: NextFunction,
  ): Promise<void> => {
    const originalJson = res.json;
    res.json = function (body): ReturnType<typeof originalJson> | never {
      if (this.statusCode >= 400 || !schema) {
        return originalJson.call(this, body);
      }

      const result = schema["~standard"].validate(body);

      if (result instanceof Promise) {
        throw new Error(
          "Response schema validation must be synchronous. Async validation is not supported in res.json().",
        );
      }

      if (result.issues) {
        next(new ResponseValidationError(result.issues));
        return this;
      }

      return originalJson.call(this, result.value);
    };

    next();
  };
}
