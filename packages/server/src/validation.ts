import type { NextFunction, Request, Response } from "express";
import z from "zod/v4";
import { RequestValidationError, ResponseValidationError } from "./errors.js";
import type { BackendApiResponse, BaseRequest } from "./types.js";

export function createRequestValidationMiddleware(schema: z.ZodType) {
  return async (
    req: BaseRequest<unknown>,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const validatedData = schema.parse(req.body?.resource);
      if (req.body) {
        req.body.resource = validatedData;
      }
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

export function createParamsValidationMiddleware(
  schema: z.ZodType<Record<string, unknown>>,
) {
  return async (
    req: BaseRequest<unknown>,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      req.parsedParams = schema.parse(req.params);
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

export function createQueryValidationMiddleware(
  schema: z.ZodType<Record<string, unknown>>,
) {
  return async (
    req: BaseRequest<unknown>,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      req.parsedQueries = schema.parse(req.query);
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

export function createResponseValidationMiddleware(
  resourceSchema?: z.ZodType,
  metaSchema?: z.ZodType,
) {
  return async (
    _req: Request,
    // biome-ignore lint/suspicious/noExplicitAny: response and meta not known
    res: BackendApiResponse<any, any>,
    next: NextFunction,
  ): Promise<void> => {
    const originalJson = res.json;

    res.json = function (body): ReturnType<typeof originalJson> | never {
      if (this.statusCode >= 400) {
        return originalJson.call(this, body);
      }

      try {
        if (body.resource && resourceSchema) {
          body.resource = resourceSchema.parse(body.resource);
        }

        if (body.meta && metaSchema) {
          body.meta = metaSchema.parse(body.meta);
        }

        return originalJson.call(this, body);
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
