import {
  type BuiltRouter,
  exhaustiveGuard,
  type HttpMethod,
  isFinalizedRoute,
  validateQuery,
  validateRequest,
  validateResponse,
} from "@routepact/core";
import express, { type RequestHandler, type Router } from "express";
import type { ExpressFrameworkContext, RoutePactRequest } from "./types.js";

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
  // biome-ignore lint/suspicious/noExplicitAny: extensions are not known here
  built: BuiltRouter<ExpressFrameworkContext, RequestHandler, any>,
): express.Router {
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
              ? await validateQuery(route.query, req.query)
              : req.query;

            const body = route.request
              ? await validateRequest(route.request, req.body)
              : req.body;

            req._routepact = { ...req._routepact, query, body };
            next();
          } catch (error) {
            next(error);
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
              } catch (error) {
                next(error);
              }
            };
          }
        });

        if (route.sse) {
          registerHttpMethod(
            router,
            route.path,
            method,
            validationMiddleware,
            ...expressMiddlewares,
            async (req: RoutePactRequest, res, next) => {
              try {
                res.setHeader("Content-Type", "text/event-stream");
                res.setHeader("Cache-Control", "no-cache");
                res.setHeader("Connection", "keep-alive");
                res.flushHeaders();

                const params = Object.fromEntries(
                  Object.entries(req.params).filter(
                    (entry): entry is [string, string] =>
                      !Array.isArray(entry[1]),
                  ),
                );
                const query = req._routepact?.query ?? req.query;
                const body = req._routepact?.body ?? req.body;
                const extensions = req._routepact?.extensions ?? {};

                const sendEvent = async (data: unknown) => {
                  const value = await validateResponse(route.events, data);
                  res.write(`data: ${JSON.stringify(value)}\n\n`);
                };

                await handlerFn({
                  params,
                  query,
                  body,
                  extensions,
                  sendEvent,
                  req,
                  res,
                  next,
                  // biome-ignore lint/suspicious/noExplicitAny: framework ctx cast
                } as any);

                res.end();
              } catch (error) {
                next(error);
              }
            },
          );
        } else {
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
                  res.status(204).send();
                  return;
                }

                const { status, body: responseBody } = handlerResult as {
                  status: number;
                  body: unknown;
                };

                if (responseBody !== undefined && route.response) {
                  const schema = route.response[status];
                  if (schema) {
                    const value = await validateResponse(schema, responseBody);
                    res.status(status).json(value);
                    return;
                  }
                }

                if (responseBody !== undefined) {
                  res.status(status).json(responseBody);
                } else {
                  res.status(status).send();
                }
              } catch (error) {
                next(error);
              }
            },
          );
        }
      } catch (error) {
        throw new Error(
          `Failed to register endpoint [${method.toUpperCase()}] ${route.path}`,
          { cause: error },
        );
      }
    }

    return router;
  } catch (error) {
    throw new Error("API Router Setup Failed", { cause: error });
  }
}
