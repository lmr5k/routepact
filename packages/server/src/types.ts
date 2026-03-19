import type { AnyRoutePact, ExpectedParams, ExtractParams } from "@routepact/core";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type z from "zod/v4";

export interface BackendApiResponse<TRes = null> extends Response {
  json: (body: TRes) => this;
}

export interface BaseRequest<T = null> extends Request {
  body: T;
  parsedParams?: Record<string, unknown>;
  parsedQueries?: Record<string, unknown>;
}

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
  req: BaseRequest<unknown>,
  res: BackendApiResponse<unknown>,
  next: NextFunction,
) => Promise<TAdds | undefined> | TAdds | undefined;

export type RouteEndpoint<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly EndpointMiddleware<object>[] = [],
> = {
  pact: TPact;
  middlewares?: TMiddlewares;
  handler: (
    req: BaseRequest<
      TPact extends { request: z.ZodType<unknown> }
        ? z.infer<TPact["request"]>
        : null
    > &
      (TPact extends { params: z.ZodType<infer TParams> }
        ? { parsedParams: Omit<ExpectedParams<TPact["path"]>, keyof TParams> & TParams }
        : [ExtractParams<TPact["path"]>] extends [never]
          ? { parsedParams?: never }
          : { parsedParams: ExpectedParams<TPact["path"]> }) &
      (TPact extends { query: z.ZodType<infer TQuery> }
        ? { parsedQueries: TQuery }
        : { parsedQueries?: never }) &
      MergeMiddlewares<TMiddlewares>,
    res: BackendApiResponse<
      TPact extends { response: z.ZodType<unknown> }
        ? z.infer<TPact["response"]>
        : null
    >,
    next: () => void,
  ) => void | Promise<void>;
};

export type AnyRouteEndpoint = RouteEndpoint<
  AnyRoutePact,
  readonly EndpointMiddleware<object>[]
>;

export interface RouteGroup {
  description?: string;
  middlewares?: RequestHandler[];
  endpoints?: RouteEndpoint<
    AnyRoutePact,
    readonly EndpointMiddleware<object>[]
  >[];
}

export interface RouterConfig {
  basePath: string;
  routeGroups: RouteGroup[];
}

// ─── Router options ───────────────────────────────────────────────────────────

export type Logger = Pick<Console, "error">;

export interface RouterOptions {
  logger?: Logger;
}
