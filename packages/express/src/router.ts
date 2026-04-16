import {
  type BuiltRouter,
  exhaustiveGuard,
  type HttpMethod,
  isFinalizedRoute,
  ResponseValidationError,
  validateRequest,
  validateResponse,
} from "@routepact/core";
import express, { type RequestHandler, type Router } from "express";
import type {
  ExpressFrameworkContext,
  RoutePactRequest,
  RouterOptions,
} from "./types.js";

function registerHttpMethod(
  router: Router,
  path: string,
  method: HttpMethod,
  ...handlers: express.RequestHandler[]
): void {
  switch (method) {
    case "get":
      router.get(path, ...handlers);
      break;
    case "post":
      router.post(path, ...handlers);
      break;
    case "put":
      router.put(path, ...handlers);
      break;
    case "patch":
      router.patch(path, ...handlers);
      break;
    case "delete":
      router.delete(path, ...handlers);
      break;
    default:
      exhaustiveGuard(method);
  }
}

export function toExpressRouter(
  built: BuiltRouter<ExpressFrameworkContext, RequestHandler>,
  options: RouterOptions = {},
): express.Router {
  const { logger = console } = options;
  const router = express.Router();
  const registeredRoutes = new Set<string>();

  try {
    for (const [key, route] of Object.entries(built.pact)) {
      const rawHandler = built.handlers[key];
      if (!rawHandler) {
        throw new Error(`Missing handler for route "${key}"`);
      }

      const method = route.method.toLowerCase() as HttpMethod;
      const routeKey = `${route.path}:${method}`;

      if (registeredRoutes.has(routeKey)) {
        throw new Error(
          `Duplicate route detected: [${method.toUpperCase()}] ${route.path}. ` +
            `Each endpoint must have a unique combination of path and HTTP method.`,
        );
      }
      registeredRoutes.add(routeKey);

      if (!isFinalizedRoute(rawHandler)) {
        throw new Error(
          `Handler for route "${key}" is not a finalized route. Use RouteBuilder.handler() to finalize it.`,
        );
      }

      const routeMiddlewares = [
        ...built.middlewares,
        ...rawHandler._middlewares,
      ];
      const handlerFn = rawHandler._handler;

      try {
        const validationMiddleware: express.RequestHandler = async (
          req: RoutePactRequest,
          _res,
          next,
        ) => {
          try {
            const query = route.query
              ? await validateRequest(route.query, req.query)
              : req.query;

            const body = route.request
              ? await validateRequest(route.request, req.body)
              : req.body;

            req._routepact = { ...req._routepact, query, body };
            next();
          } catch (err) {
            next(err);
          }
        };

        const expressMiddlewares = routeMiddlewares.map((middleware) => {
          if (middleware.type === "native") {
            return middleware.fn;
          } else {
            return async (
              req: RoutePactRequest,
              res: express.Response,
              next: express.NextFunction,
            ) => {
              try {
                const extensions = req._routepact?.extensions ?? {};
                const params = Object.fromEntries(
                  Object.entries(req.params).filter(
                    (entry): entry is [string, string] =>
                      !Array.isArray(entry[1]),
                  ),
                );

                const query = req._routepact?.query ?? req.query;
                const body = req._routepact?.body ?? req.body;

                const result = await middleware.fn({
                  extensions,
                  params,
                  query,
                  body,
                  req,
                  res,
                  next,
                  // biome-ignore lint/suspicious/noExplicitAny: route type is erased in FinalizedRoute
                } as any);

                if (result != null) {
                  req._routepact = {
                    ...req._routepact,
                    extensions: { ...extensions, ...result },
                  };
                }
                next();
              } catch (err) {
                next(err);
              }
            };
          }
        });

        registerHttpMethod(
          router,
          route.path,
          method,
          validationMiddleware,
          ...expressMiddlewares,
          async (req: RoutePactRequest, res, next) => {
            try {
              const params = Object.fromEntries(
                Object.entries(req.params).filter(
                  (entry): entry is [string, string] =>
                    !Array.isArray(entry[1]),
                ),
              );

              const query = req._routepact?.query ?? req.query;
              const body = req._routepact?.body ?? req.body;

              const extensions = req._routepact?.extensions ?? {};

              const handlerResult = await handlerFn({
                params,
                query,
                body,
                extensions,
                req,
                res,
                next,
                // biome-ignore lint/suspicious/noExplicitAny: framework ctx cast
              } as any);

              if (handlerResult === undefined) {
                return;
              }

              const { status = 200, body: responseBody } = handlerResult as {
                status?: number;
                body: unknown;
              };

              if (route.response && responseBody !== undefined) {
                const validation = validateResponse(
                  route.response,
                  responseBody,
                );
                if ("issues" in validation) {
                  return next(new ResponseValidationError(validation.issues));
                }
                res.status(status).json(validation.value);
              } else if (responseBody !== undefined) {
                res.status(status).json(responseBody);
              } else {
                res.status(status).send();
              }
            } catch (err) {
              next(err);
            }
          },
        );
      } catch (error) {
        throw new Error(
          `Failed to register endpoint [${method.toUpperCase()}] ${route.path}`,
          { cause: error },
        );
      }
    }

    return router;
  } catch (error) {
    logger.error(
      `Failed to setup API routes: ${error instanceof Error ? error.message : String(error)}`,
    );
    throw new Error("API Router Setup Failed", { cause: error });
  }
}
