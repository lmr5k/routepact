import type { AnyRoutePact } from "@routepact/core";
import type {
  EndpointMiddleware,
  EndpointMiddlewareHandler,
  RouteEndpoint,
  RouteGroup,
} from "./types.js";

/**
 * Defines a type-safe route endpoint with a pact, optional middlewares, and
 * a handler whose request/response types are inferred from the pact schemas.
 *
 * @example
 * const getUser = createEndpoint({
 *   pact: UserPacts.getById,
 *   handler: (req, res) => { res.json({ req.body }); },
 * });
 */
export function defineEndpoint<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly EndpointMiddleware<object>[] = [],
>(
  config: RouteEndpoint<TPact, TMiddlewares>,
): RouteEndpoint<TPact, TMiddlewares> {
  return config;
}

/**
 * Defines a type-safe route group with endpoints and optional middlewares
 *
 * @example
 * const userRouteGroup = defineRouteGroup({
 *  description: "User management routes",
 *  middlewares: [] as const,
 *  endpoints: [
 *    createEndpoint({
 *      pact: UserPacts.getById,
 *      handler: (req, res) => { res.json({ req.body.resource }); }
 *    })
 * });
 */
export function defineRouteGroup(group: RouteGroup): RouteGroup {
  return group;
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
        req._routepact.middlewares ??= {};

        if (additions) {
          Object.assign(req._routepact.middlewares, additions);
        }
        next();
      } catch (error) {
        next(error);
      }
    },
  };
}
