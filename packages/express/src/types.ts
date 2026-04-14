import type {
  AnyPactGroup,
  AnyRoutePact,
  CoreAnyRouteEndpoint,
  CoreExtendingMiddleware,
  CorePactGroupDefiner,
  CorePactGroupDefinerConfig,
  CorePactGroupOptions,
  CorePactHandlerContext,
  CoreRouteEndpoint,
  CoreRouteGroup,
  CoreRouterConfig,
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

// --- Extending middlewares ------------------------------------------------------

export type ExpressExtendingMiddleware<TAdds extends object = object> =
  CoreExtendingMiddleware<TAdds, PactServerRequestHandler>;

export type ExtendingMiddlewareHandler<TAdds extends object = object> = (
  req: PactServerRequest,
  res: Response,
  next: NextFunction,
) => Promise<TAdds | undefined> | TAdds | undefined;

// --- Framework context (not exported — used only to build the aliases below) ---

type ExpressFrameworkContext<TPact extends AnyRoutePact = AnyRoutePact> = {
  req: PactServerRequest;
  res: PactServerResponse<TPact>;
  next: NextFunction;
};

// --- Handler context / route endpoint aliases (all derived from core) ----------

export type ExpressAnyRequestHandler =
  | RequestHandler
  | PactServerRequestHandler;

export type ExpressAnyEndpointMiddleware =
  | ExpressAnyRequestHandler
  | ExpressExtendingMiddleware;

export type ExpressPactHandlerContext<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly ExpressAnyEndpointMiddleware[] = [],
> = CorePactHandlerContext<TPact, TMiddlewares, ExpressFrameworkContext<TPact>>;

export type ExpressRouteEndpoint<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly ExpressAnyEndpointMiddleware[] = [],
> = CoreRouteEndpoint<TPact, TMiddlewares, ExpressFrameworkContext<TPact>>;

export type ExpressAnyRouteEndpoint = CoreAnyRouteEndpoint<
  ExpressFrameworkContext,
  ExpressAnyRequestHandler
>;

export type ExpressRouteGroup = CoreRouteGroup<
  ExpressFrameworkContext,
  ExpressAnyRequestHandler
>;

export type ExpressRouterConfig = CoreRouterConfig<
  ExpressFrameworkContext,
  ExpressAnyRequestHandler
>;

/**
 * Per-pact builder functions passed into the `defineRouteGroup` factory.
 * Each function infers `TMiddlewares` from the `middlewares` array at the
 * call site, enabling fully typed `ctx.extensions` without repeating the pact.
 */
export type ExpressPactGroupDefiner<TGroup extends AnyPactGroup> =
  CorePactGroupDefiner<
    TGroup,
    { [K in keyof TGroup]: ExpressFrameworkContext<TGroup[K]> },
    ExpressAnyRequestHandler
  >;

export type ExpressPactGroupDefinerConfig<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly ExpressAnyEndpointMiddleware[] = [],
> = CorePactGroupDefinerConfig<
  TPact,
  TMiddlewares,
  ExpressFrameworkContext<TPact>
>;

export type ExpressPactGroupOptions = CorePactGroupOptions<RequestHandler>;

export type Logger = Pick<Console, "error">;

export interface RouterOptions {
  logger?: Logger;
}
