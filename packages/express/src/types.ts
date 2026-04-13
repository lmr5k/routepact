import type {
  AnyPactGroup,
  AnyRoutePact,
  CoreAnyRouteEndpoint,
  CoreEndpointMiddleware,
  CorePactGroupDefiner,
  CorePactGroupDefinerConfig,
  CorePactGroupOptions,
  CorePactHandlerContext,
  CoreRouteEndpoint,
  CoreRouteGroup,
  CoreRouterConfig,
  MergeMiddlewares,
  StandardSchemaObject,
  StandardSchemaV1,
} from "@routepact/core";
import type { NextFunction, Request, RequestHandler, Response } from "express";

// --- Express-specific request/response types -------------------------------------------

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
  res: Response,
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

export type ExpressEndpointMiddleware<TAdds extends object = object> =
  CoreEndpointMiddleware<TAdds, PactServerRequestHandler>;

export type EndpointMiddlewareHandler<TAdds extends object = object> = (
  req: PactServerRequest,
  res: Response,
  next: NextFunction,
) => Promise<TAdds | undefined> | TAdds | undefined;

// --- Framework context (not exported — used only to build the aliases below) ---

type ExpressFrameworkCtx = {
  req: Request;
  res: Response;
  next: NextFunction;
};

// --- Handler context / route endpoint aliases (all derived from core) ----------

/**
 * The typed context passed to every route handler.
 *
 * - `body`        - parsed & validated request body (never when no request schema)
 * - `params`      - path parameters extracted from the URL
 * - `query`       - parsed & validated query parameters (never when no query schema)
 * - `extensions`  - typed additions returned by endpoint middlewares
 * - `req`         - raw Express Request (headers, cookies, etc.)
 * - `res`         - raw Express Response (status codes, redirects, etc.)
 * - `next`        - Express NextFunction (pass errors, call next middleware)
 */
export type ExpressPactHandlerContext<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly ExpressEndpointMiddleware[] = [],
> = CorePactHandlerContext<TPact, TMiddlewares, ExpressFrameworkCtx>;

export type ExpressRouteEndpoint<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly ExpressEndpointMiddleware[] = [],
> = CoreRouteEndpoint<TPact, TMiddlewares, ExpressFrameworkCtx>;

export type ExpressAnyRouteEndpoint = CoreAnyRouteEndpoint<
  PactServerRequestHandler,
  ExpressFrameworkCtx
>;

export type ExpressRouteGroup = CoreRouteGroup<
  ExpressFrameworkCtx,
  RequestHandler,
  PactServerRequestHandler
>;

export type ExpressRouterConfig = CoreRouterConfig<
  ExpressFrameworkCtx,
  RequestHandler,
  PactServerRequestHandler
>;

/**
 * Per-pact builder functions passed into the `defineRouteGroup` factory.
 * Each function infers `TMiddlewares` from the `middlewares` array at the
 * call site, enabling fully typed `ctx.extensions` without repeating the pact.
 */
export type ExpressPactGroupDefiner<TGroup extends AnyPactGroup> =
  CorePactGroupDefiner<TGroup, PactServerRequestHandler, ExpressFrameworkCtx>;

export type { MergeMiddlewares };

export type ExpressPactGroupDefinerConfig<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly ExpressEndpointMiddleware[] = [],
> = CorePactGroupDefinerConfig<TPact, TMiddlewares, ExpressFrameworkCtx>;

export type ExpressPactGroupOptions = CorePactGroupOptions<RequestHandler>;

export type Logger = Pick<Console, "error">;

export interface RouterOptions {
  logger?: Logger;
}
