import type { ApiRequest, ApiResponse, RouteSpec } from "@routeweave/core";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type z from "zod/v4";

export interface BackendApiResponse<TRes = null, TMeta = null>
  extends Response {
  json: (body: ApiResponse<TRes, TMeta>) => this;
}

export interface BaseRequest<T = null> extends Request {
  body: ApiRequest<T>;
}

export type BaseContext<TReq = null, TRes = null, TMeta = null> = {
  req: BaseRequest<TReq>;
  res: BackendApiResponse<TRes, TMeta>;
  next: NextFunction;
};

export interface EndpointMiddleware<TAdds extends object = object> {
  _type: "endpoint";
  _adds?: TAdds;
  handler: RequestHandler;
}

export type MergeMiddlewares<T extends readonly EndpointMiddleware<object>[]> =
  T extends readonly [infer First, ...infer Rest]
    ? First extends EndpointMiddleware<infer Adds>
      ? Rest extends readonly EndpointMiddleware<object>[]
        ? Adds & MergeMiddlewares<Rest>
        : Adds
      : // biome-ignore lint/complexity/noBannedTypes: needed to extract the middlewares correctly
        {}
    : // biome-ignore lint/complexity/noBannedTypes: needed to extract the middlewares correctly
      {};

export type EndpointMiddlewareHandler<TAdds extends object> = (
  req: BaseRequest<RouteSpec>,
  res: BackendApiResponse<RouteSpec>,
  next: NextFunction,
) => Promise<TAdds | undefined> | TAdds | undefined;

export type RouteEndpoint<
  TSpec extends RouteSpec,
  TMiddlewares extends readonly EndpointMiddleware<object>[] = [],
> = {
  spec: TSpec;
  middlewares?: TMiddlewares;
  handler: (
    req: BaseRequest<
      TSpec["validation"] extends { request: z.ZodType<unknown> }
        ? z.infer<TSpec["validation"]["request"]>
        : null
    > &
      MergeMiddlewares<TMiddlewares>,
    res: BackendApiResponse<
      TSpec["validation"] extends { response: z.ZodType<unknown> }
        ? z.infer<TSpec["validation"]["response"]>
        : null,
      TSpec["validation"] extends { meta: z.ZodType<unknown> }
        ? z.infer<TSpec["validation"]["meta"]>
        : null
    >,
    next: () => void,
  ) => void | Promise<void>;
};

export type UnspecifiedRouteEndpoint = RouteEndpoint<
  RouteSpec,
  readonly EndpointMiddleware<object>[]
>;

export interface RouteGroup {
  description?: string;
  middlewares?: RequestHandler[];
  endpoints?: RouteEndpoint<RouteSpec, readonly EndpointMiddleware<object>[]>[];
}

export function createEndpoint<
  TSpec extends RouteSpec,
  TMiddlewares extends readonly EndpointMiddleware<object>[] = [],
>(
  config: RouteEndpoint<TSpec, TMiddlewares>,
): RouteEndpoint<TSpec, TMiddlewares> {
  return config;
}

/**
 * Creates a type-safe augmenting middleware that adds properties to the request object.
 *
 * The middleware function must return the properties it adds to the request.
 * TypeScript enforces that the return type matches the declared type parameter.
 *
 * @example
 * const authMiddleware = createEndpointMiddleware(async (req) => {
 *   const session = await getSession(req);
 *   return { user: session.user };
 * });
 */
export function createEndpointMiddleware<TAdds extends object>(
  handler: EndpointMiddlewareHandler<TAdds>,
): EndpointMiddleware<TAdds> {
  return {
    _type: "endpoint",
    handler: async (req, res, next) => {
      try {
        const additions = await handler(req, res, next);
        if (additions) {
          Object.assign(req, additions);
        }
        next();
      } catch (error) {
        next(error);
      }
    },
  };
}
