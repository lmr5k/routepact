import type { NextFunction, Request, Response } from "express";
import z from "zod/v4";
import type { BackendApiResponse, BaseRequest } from "./endpoint.js";
import { RequestValidationError, ResponseValidationError } from "./errors.js";

export function createRequestValidationMiddleware(schema: z.ZodType) {
  return async (
    req: BaseRequest<unknown>,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (req.body) {
        const validatedData = schema.parse(req.body.resource);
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

        throw error;
      }
    };

    next();
  };
}
