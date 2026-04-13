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
} from "@routepact/core";
import type { Context, MiddlewareHandler } from "hono";

// --- Context variable keys ---------------------------------------------------

/** Key used with c.set/c.get to pass the validated request body through middleware. */
export const ROUTEPACT_BODY_KEY = "routepact.body" as const;

/** Key used with c.set/c.get to pass the validated query params through middleware. */
export const ROUTEPACT_QUERY_KEY = "routepact.query" as const;

/** Key used with c.set/c.get to accumulate endpoint middleware extensions. */
export const ROUTEPACT_EXTENSIONS_KEY = "routepact.extensions" as const;

// --- Endpoint middlewares ----------------------------------------------------

/**
 * The handler signature for Hono endpoint middlewares.
 * The function receives the Hono context and returns the typed additions
 * that will be merged into `ctx.extensions`.
 */
export type EndpointMiddlewareHandler<TAdds extends object> = (
  c: Context,
) => Promise<TAdds | undefined> | TAdds | undefined;

/**
 * Hono-specific endpoint middleware. Specializes the generic core
 * `EndpointMiddleware` with Hono's context-based handler signature.
 */
export type EndpointMiddleware<TAdds extends object = object> =
  CoreEndpointMiddleware<TAdds, EndpointMiddlewareHandler<TAdds>>;

// --- Framework context (not exported — used only to build the aliases below) ---

type HonoFrameworkCtx = { c: Context };

// --- Handler context / route endpoint aliases (all derived from core) ---------

/**
 * The typed context passed to every Hono route handler.
 *
 * - `body`        - parsed & validated request body (never when no request schema)
 * - `params`      - path parameters extracted from the URL
 * - `query`       - parsed & validated query parameters (never when no query schema)
 * - `extensions`  - typed additions returned by endpoint middlewares
 * - `c`           - raw Hono Context (headers, cookies, custom responses, etc.)
 */
export type PactHandlerContext<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly EndpointMiddleware[] = [],
> = CorePactHandlerContext<TPact, TMiddlewares, HonoFrameworkCtx>;

export type RouteEndpoint<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly EndpointMiddleware[] = [],
> = CoreRouteEndpoint<TPact, TMiddlewares, HonoFrameworkCtx>;

export type AnyRouteEndpoint = CoreAnyRouteEndpoint<
  EndpointMiddleware,
  HonoFrameworkCtx
>;

export type RouteGroup = CoreRouteGroup<MiddlewareHandler>;

export type RouterConfig = CoreRouterConfig<MiddlewareHandler>;

/**
 * Per-pact builder functions passed into the `defineRouteGroup` factory.
 * Each function infers `TMiddlewares` from the `middlewares` array at the
 * call site, enabling fully typed `ctx.extensions` without repeating the pact.
 */
export type PactGroupDefiner<TGroup extends AnyPactGroup> =
  CorePactGroupDefiner<TGroup, EndpointMiddleware, HonoFrameworkCtx>;

export type PactGroupDefinerConfig<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly EndpointMiddleware[] = [],
> = CorePactGroupDefinerConfig<TPact, TMiddlewares, HonoFrameworkCtx>;

export type PactGroupOptions = CorePactGroupOptions<MiddlewareHandler>;

export type Logger = Pick<Console, "error">;

export interface RouterOptions {
  logger?: Logger;
}
