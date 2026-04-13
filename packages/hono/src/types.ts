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
  MergeMiddlewares,
} from "@routepact/core";
import type { Context, MiddlewareHandler } from "hono";

// --- Context variable keys ---------------------------------------------------

/** Key used with c.set/c.get to pass the validated request body through middleware. */
export const ROUTEPACT_BODY_KEY = "routepact.body" as const;

/** Key used with c.set/c.get to pass the validated query params through middleware. */
export const ROUTEPACT_QUERY_KEY = "routepact.query" as const;

/** Key used with c.set/c.get to accumulate endpoint middleware extensions. */
export const ROUTEPACT_EXTENSIONS_KEY = "routepact.extensions" as const;

// --- Hono-specific handler types ---------------------------------------------

/**
 * The concrete base handler type for Hono endpoint middlewares
 */
export type HonoEndpointRequestHandler = (
  c: Context,
) => Promise<object | undefined> | object | undefined;

/**
 * The generic handler signature for Hono endpoint middlewares.
 * The function receives the Hono context and returns the typed additions
 * that will be merged into `ctx.extensions`.
 */
export type HonoExtendingMiddlewareHandler<TAdds extends object> = (
  c: Context,
) => Promise<TAdds | undefined> | TAdds | undefined;

/**
 * Hono-specific endpoint middleware. Specializes the generic core
 * `CoreEndpointMiddleware` with Hono's context-based handler signature.
 */
export type HonoExtendingMiddleware<TAdds extends object = object> =
  CoreExtendingMiddleware<TAdds, HonoEndpointRequestHandler>;

export type { MergeMiddlewares };

// --- Framework context (not exported — used only to build the aliases below) ---

type HonoFrameworkContext = { c: Context };

// --- Handler context / route endpoint aliases (all derived from core) ---------

export type HonoAnyEndpointMiddleware =
  | HonoExtendingMiddleware
  | MiddlewareHandler;

/**
 * The typed context passed to every Hono route handler.
 *
 * - `body`        - parsed & validated request body (never when no request schema)
 * - `params`      - path parameters extracted from the URL
 * - `query`       - parsed & validated query parameters (never when no query schema)
 * - `extensions`  - typed additions returned by endpoint middlewares
 * - `c`           - raw Hono Context (headers, cookies, custom responses, etc.)
 */
export type HonoPactHandlerContext<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly HonoAnyEndpointMiddleware[] = [],
> = CorePactHandlerContext<TPact, TMiddlewares, HonoFrameworkContext>;

export type HonoRouteEndpoint<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly HonoAnyEndpointMiddleware[] = [],
> = CoreRouteEndpoint<TPact, TMiddlewares, HonoFrameworkContext>;

export type HonoAnyRouteEndpoint = CoreAnyRouteEndpoint<
  HonoFrameworkContext,
  MiddlewareHandler
>;

export type HonoRouteGroup = CoreRouteGroup<
  HonoFrameworkContext,
  MiddlewareHandler
>;

export type HonoRouterConfig = CoreRouterConfig<
  HonoFrameworkContext,
  MiddlewareHandler
>;

/**
 * Per-pact builder functions passed into the `defineRouteGroup` factory.
 * Each function infers `TMiddlewares` from the `middlewares` array at the
 * call site, enabling fully typed `ctx.extensions` without repeating the pact.
 */
export type HonoPactGroupDefiner<TGroup extends AnyPactGroup> =
  CorePactGroupDefiner<TGroup, HonoFrameworkContext, MiddlewareHandler>;

export type HonoPactGroupDefinerConfig<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly HonoAnyEndpointMiddleware[] = [],
> = CorePactGroupDefinerConfig<TPact, TMiddlewares, HonoFrameworkContext>;

export type HonoPactGroupOptions = CorePactGroupOptions<MiddlewareHandler>;

export type Logger = Pick<Console, "error">;

export interface RouterOptions {
  logger?: Logger;
}
