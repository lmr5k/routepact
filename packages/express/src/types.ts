import type { AnyRoutePact, ExpectedParams, HasParams } from "@routepact/core";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type z from "zod/v4";

export interface AnyServerRequest<TBody = unknown> extends Request {
  body: TBody;
  parsedParams?: Record<string, unknown>;
  parsedQueries?: Record<string, unknown>;
}

type PactParamsField<TPact extends AnyRoutePact> =
  TPact["params"] extends z.ZodType<infer TParams>
    ? {
        parsedParams: Omit<ExpectedParams<TPact["path"]>, keyof TParams> &
          TParams;
      }
    : HasParams<TPact["path"]> extends true
      ? { parsedParams: ExpectedParams<TPact["path"]> }
      : { parsedParams?: never };

type PactQueriesField<TPact extends AnyRoutePact> =
  TPact["query"] extends z.ZodType<infer TQuery>
    ? { parsedQueries: TQuery }
    : { parsedQueries?: never };

export type PactServerRequest<TPact extends AnyRoutePact> = Omit<
  AnyServerRequest<
    TPact["request"] extends z.ZodType<unknown>
      ? z.infer<TPact["request"]>
      : null
  >,
  "parsedParams" | "parsedQueries"
> &
  PactParamsField<TPact> &
  PactQueriesField<TPact>;

export interface AnyServerResponse<TBody = unknown> extends Response {
  json: (body: TBody) => this;
}

export type PactServerResponse<TPact extends AnyRoutePact> = AnyServerResponse<
  TPact extends { response: z.ZodType<unknown> }
    ? z.infer<TPact["response"]>
    : null
>;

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
  req: AnyServerRequest,
  res: AnyServerResponse,
  next: NextFunction,
) => Promise<TAdds | undefined> | TAdds | undefined;

export type RouteEndpoint<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly EndpointMiddleware<object>[] = [],
> = {
  pact: TPact;
  middlewares?: TMiddlewares;
  handler: (
    req: PactServerRequest<TPact> & MergeMiddlewares<TMiddlewares>,
    res: PactServerResponse<TPact>,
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

//  Router options

export type Logger = Pick<Console, "error">;

export interface RouterOptions {
  logger?: Logger;
}
