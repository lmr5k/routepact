import type { AnyPactGroup, AnyRoutePact } from "@routepact/core";
import { buildRouteGroupEndpoints } from "@routepact/core";
import {
  type HonoAnyEndpointMiddleware,
  type HonoExtendingMiddleware,
  type HonoExtendingMiddlewareHandler,
  type HonoPactGroupDefiner,
  type HonoPactGroupOptions,
  type HonoRouteEndpoint,
  type HonoRouteGroup,
  ROUTEPACT_EXTENSIONS_KEY,
} from "./types.js";

/**
 * Defines a type-safe route endpoint with a pact, optional middlewares, and
 * a handler whose request/response types are inferred from the pact schemas.
 *
 * @example
 * const getUser = defineEndpoint({
 *   pact: UserPacts.getById,
 *   handler: ({ params, c }) => db.users.findById(params.id),
 * });
 */
export function defineEndpoint<
  TPact extends AnyRoutePact,
  const TMiddlewares extends readonly HonoAnyEndpointMiddleware[] = [],
>(
  config: HonoRouteEndpoint<TPact, TMiddlewares>,
): HonoRouteEndpoint<TPact, TMiddlewares> {
  return config;
}

/**
 * Defines a type-safe route group from a pact group and a factory that
 * receives per-pact builder functions.
 *
 * @example
 * export const userRouteGroup = defineRouteGroup(
 *   UserPacts,
 *   (on) => ({
 *     get: on.get({ handler: ({ params, c }) => db.users.findById(params.id) }),
 *     create: on.create({
 *       middlewares: [withUser],
 *       handler: ({ body, extensions }) => {
 *         extensions.user; // fully typed
 *         return db.users.create(body);
 *       },
 *     }),
 *   }),
 *   { middlewares: [rateLimitMiddleware], description: "User routes" },
 * );
 */
export function defineRouteGroup<TGroup extends AnyPactGroup>(
  pactGroup: TGroup,
  factory: (on: HonoPactGroupDefiner<TGroup>) => {
    [K in keyof TGroup]: HonoRouteEndpoint<
      TGroup[K],
      readonly HonoAnyEndpointMiddleware[]
    >;
  },
  options?: HonoPactGroupOptions,
): HonoRouteGroup {
  return {
    description: options?.description,
    middlewares: options?.middlewares,
    endpoints: buildRouteGroupEndpoints(pactGroup, factory),
  };
}

/**
 * Creates a type-safe augmenting middleware that adds properties to the handler context.
 *
 * The middleware function receives the Hono context and must return the typed
 * additions that will be merged into `ctx.extensions`.
 *
 * @example
 * const withUser = createEndpointMiddleware(async (c) => {
 *   const session = await getSession(c);
 *   return { user: session.user };
 * });
 */
export function createEndpointMiddleware<TAdds extends object>(
  handler: HonoExtendingMiddlewareHandler<TAdds>,
): HonoExtendingMiddleware<TAdds> {
  return {
    _type: "endpoint",
    handler: async (c, next) => {
      const additions = await handler(c, next);

      if (additions) {
        const existing = c.get(ROUTEPACT_EXTENSIONS_KEY) ?? {};

        c.set(ROUTEPACT_EXTENSIONS_KEY, {
          ...existing,
          ...additions,
        });
      }
      await next();
    },
  };
}
