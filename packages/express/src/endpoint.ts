import type { AnyPactGroup, AnyRoutePact } from "@routepact/core";
import type {
  AnyRouteEndpoint,
  EndpointMiddleware,
  EndpointMiddlewareHandler,
  PactGroupDefiner,
  PactGroupDefinerConfig,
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
 *   handler: ({ params }) => db.users.findById(params.id),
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
 *     get: on.get({ handler: (ctx) => userController.get(ctx) }),
 *     create: on.create({
 *       middlewares: [withUser],
 *       handler: (ctx) => {
 *         ctx.extensions.user; // fully typed
 *         return userController.create(ctx);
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
  const on = Object.fromEntries(
    Object.keys(pactGroup).map((key) => [
      key,
      (config: PactGroupDefinerConfig<AnyRoutePact, EndpointMiddleware[]>) => ({
        pact: pactGroup[key],
        ...config,
      }),
    ]),
  ) as PactGroupDefiner<TGroup>;

  const endpointMap = factory(on);

  const endpoints = (Object.keys(endpointMap) as (keyof TGroup)[]).map(
    (key) => endpointMap[key],
  );

  return {
    description: options?.description,
    middlewares: options?.middlewares,
    endpoints,
  };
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

        req._routepact ??= {};
        req._routepact.extensions ??= {};

        if (additions) {
          Object.assign(req._routepact.extensions, additions);
        }
        next();
      } catch (error) {
        next(error);
      }
    },
  };
}
