import type { NextFunction, Request, Response } from "express";
import z from "zod/v4";
import { RequestValidationError, ResponseValidationError } from "./errors.js";
import type { RoutePactRequest } from "./types.js";

export function createRequestValidationMiddleware(schema: z.ZodType) {
  return async (
    req: RoutePactRequest,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      req._routepact ??= {};
      req._routepact.body = schema.parse(req.body);
      next();
    } catch (error) {
      console.log(error);

      if (error instanceof z.ZodError) {
        next(new RequestValidationError(error));
      } else {
        next(error);
      }
    }
  };
}

export function createQueryValidationMiddleware(
  schema: z.ZodType<Record<string, unknown>>,
) {
  return async (
    req: RoutePactRequest,
    _res: Response,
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

export function createResponseValidationMiddleware(schema?: z.ZodType) {
  return async (
    _req: Request,
    res: Response,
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
