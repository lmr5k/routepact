import type { NextFunction } from "express";
import z from "zod/v4";
import { RequestValidationError, ResponseValidationError } from "./errors.js";
import type { PactServerRequest, PactServerResponse } from "./types.js";

export function createRequestValidationMiddleware(schema: z.ZodObject) {
  return async (
    req: PactServerRequest,
    _res: PactServerResponse,
    next: NextFunction,
  ): Promise<void> => {
    try {
      req._routepact ??= {};
      req._routepact.body = schema.parse(req.body);
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        next(new RequestValidationError(error));
      } else {
        next(error);
      }
    }
  };
}

export function createQueryValidationMiddleware(schema: z.ZodObject) {
  return async (
    req: PactServerRequest,
    _res: PactServerResponse,
    next: NextFunction,
  ): Promise<void> => {
    try {
      req._routepact ??= {};
      req._routepact.query = schema.parse(req.query);
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        next(new RequestValidationError(error));
      } else {
        next(error);
      }
    }
  };
}

export function createResponseValidationMiddleware(schema?: z.ZodObject) {
  return async (
    _req: PactServerRequest,
    res: PactServerResponse,
    next: NextFunction,
  ): Promise<void> => {
    const originalJson = res.json;

    res.json = function (body): ReturnType<typeof originalJson> | never {
      if (this.statusCode >= 400) {
        return originalJson.call(this, body);
      }

      try {
        const validated = schema ? schema.parse(body) : body;
        return originalJson.call(this, validated);
      } catch (error) {
        if (error instanceof z.ZodError) {
          next(new ResponseValidationError(error));
        } else {
          next(error);
        }

        return originalJson(body);
      }
    };

    next();
  };
}
