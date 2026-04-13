import type { AnyPactGroup, AnyRoutePact } from "@routepact/core";
import { buildRouteGroupEndpoints } from "@routepact/core";
import type {
  AnyRouteEndpoint,
  EndpointMiddleware,
  EndpointMiddlewareHandler,
  PactGroupDefiner,
  PactGroupOptions,
  RouteEndpoint,
  RouteGroup,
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
  const TMiddlewares extends readonly EndpointMiddleware[] = [],
>(
  config: RouteEndpoint<TPact, TMiddlewares>,
): RouteEndpoint<TPact, TMiddlewares> {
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
  factory: (on: PactGroupDefiner<TGroup>) => {
    [K in keyof TGroup]: RouteEndpoint<TGroup[K], EndpointMiddleware[]>;
  },
  options?: PactGroupOptions,
): RouteGroup {
  return {
    description: options?.description,
    middlewares: options?.middlewares,
    endpoints: buildRouteGroupEndpoints(pactGroup, factory) as AnyRouteEndpoint[],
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
  handler: EndpointMiddlewareHandler<TAdds>,
): EndpointMiddleware<TAdds> {
  return {
    _type: "endpoint",
    handler,
  };
}
