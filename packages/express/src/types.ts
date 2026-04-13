import type {
  AnyPactGroup,
  AnyRoutePact,
  PactParams,
  PactQuery,
  PactRequest,
  PactResponse,
  StandardSchemaObject,
  StandardSchemaV1,
} from "@routepact/core";
import type { NextFunction, Request, RequestHandler, Response } from "express";

// --- Extended request/response types -------------------------------------------

export interface PactServerRequest extends Request {
  /**
   * Internal namespace used by routepact to pass typed data (body, params,
   * query, middleware additions) between middleware and the route handler
   * without polluting the root Express request object.
   */
  _routepact?: {
    params?: Record<string, string>;
    body?: unknown;
    query?: Record<string, unknown>;
    extensions?: Record<string, unknown>;
  };
}

export type PactServerRequestHandler = (
  req: PactServerRequest,
  res: PactServerResponse,
  next: NextFunction,
) => Promise<void> | void;

export interface TypedServerResponse<TBody> extends Response {
  json: (body: TBody) => this;
}

export type PactServerResponse<TPact extends AnyRoutePact = AnyRoutePact> =
  TypedServerResponse<
    TPact extends { response?: StandardSchemaObject }
      ? TPact["response"] extends StandardSchemaObject
        ? StandardSchemaV1.InferOutput<TPact["response"]>
        : unknown
      : never
  >;

// --- Endpoint middlewares ------------------------------------------------------

export interface EndpointMiddleware<TAdds extends object = object> {
  _type: "endpoint";
  _adds?: TAdds;
  handler: PactServerRequestHandler;
}

export type MergeMiddlewares<T extends readonly EndpointMiddleware[]> =
  T extends readonly [infer First, ...infer Rest]
    ? First extends EndpointMiddleware<infer Adds>
      ? Rest extends readonly EndpointMiddleware[]
        ? Adds & MergeMiddlewares<Rest>
        : Adds
      : // biome-ignore lint/complexity/noBannedTypes: needed to extract the middlewares correctly
        {}
    : // biome-ignore lint/complexity/noBannedTypes: needed to extract the middlewares correctly
      {};

export type EndpointMiddlewareHandler<TAdds extends object> = (
  req: PactServerRequest,
  res: PactServerResponse,
  next: NextFunction,
) => Promise<TAdds | undefined> | TAdds | undefined;

// --- Handler context ----------------------------------------------------------

/**
 * The typed context passed to every route handler.
 *
 * - `body`        - parsed & validated request body (null when no request schema)
 * - `params`      - path parameters extracted from the URL
 * - `query`       - parsed & validated query parameters
 * - `extensions`  - typed additions returned by endpoint middlewares
 * - `req`         - raw Express Request (headers, cookies, etc.)
 * - `res`         - raw Express Response (status codes, redirects, etc.)
 * - `next`        - Express NextFunction (pass errors, call next middleware)
 */
export type PactHandlerContext<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly EndpointMiddleware[] = [],
> = {
  body: PactRequest<TPact>;
  params: PactParams<TPact>;
  query: PactQuery<TPact>;
  extensions: MergeMiddlewares<TMiddlewares>;
  req: Request;
  res: PactServerResponse<TPact>;
  next: NextFunction;
};

// --- Route endpoint -----------------------------------------------------------

export type RouteEndpoint<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly EndpointMiddleware[] = [],
> = {
  pact: TPact;
  middlewares?: TMiddlewares;
  /**
   * Handle the request using a typed context.
   *
   * Return a value to send it as JSON (validated against the pact response
   * schema if one is defined). Return `void` / `undefined` to manage the
   * response yourself via `ctx.res`.
   */
  handler: (
    ctx: PactHandlerContext<TPact, TMiddlewares>,
  ) =>
    | PactResponse<TPact>
    | void
    | Promise<PactResponse<TPact>>
    | Promise<void>;
};

export type AnyRouteEndpoint = RouteEndpoint<
  AnyRoutePact,
  readonly EndpointMiddleware[]
>;

// --- Route group / router config ---------------------------------------------

export interface RouteGroup {
  description?: string;
  middlewares?: RequestHandler[];
  endpoints?: RouteEndpoint<AnyRoutePact, readonly EndpointMiddleware[]>[];
}

export interface RouterConfig {
  basePath: string;
  routeGroups: RouteGroup[];
}

// --- Pact group definer -------------------------------------------------------

export type PactGroupDefinerConfig<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly EndpointMiddleware[] = [],
> = Omit<RouteEndpoint<TPact, TMiddlewares>, "pact">;

/**
 * Per-pact builder functions passed into the `defineRouteGroup` factory.
 * Each function infers `TMiddlewares` from the `middlewares` array at the
 * call site, enabling fully typed `ctx.extensions` without repeating the pact.
 */
export type PactGroupDefiner<TGroup extends AnyPactGroup> = {
  [K in keyof TGroup]: <
    const TMiddlewares extends readonly EndpointMiddleware[] = [],
  >(
    config: PactGroupDefinerConfig<TGroup[K], TMiddlewares>,
  ) => RouteEndpoint<TGroup[K], TMiddlewares>;
};

export interface PactGroupOptions {
  description?: string;
  middlewares?: RequestHandler[];
}

export type Logger = Pick<Console, "error">;

export interface RouterOptions {
  logger?: Logger;
}
