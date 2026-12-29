import {
  type BuiltRouter,
  exhaustiveGuard,
  type HttpMethod,
  prepareRoutes,
  type RouteInfo,
  type RouterOptions,
  resolveInput,
  resolveResponse,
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

/**
 * The routepact route this request matched, for native middleware.
 * `undefined` outside a routepact route, e.g. in middleware registered on the app.
 */
export function getRoute<TMeta = unknown>(
  req: express.Request,
): RouteInfo<TMeta> | undefined {
  const { _routepact }: RoutePactRequest = req;
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the caller vouches for TMeta
  return _routepact?.route as RouteInfo<TMeta> | undefined;
}

function scalarParams(req: RoutePactRequest): Record<string, string> {
  return Object.fromEntries(
    Object.entries(req.params).filter(
      (entry): entry is [string, string] => !Array.isArray(entry[1]),
    ),
  );
}

export function toExpressRouter(
  // biome-ignore lint/suspicious/noExplicitAny: extensions are not known here
  built: BuiltRouter<ExpressFrameworkContext, RequestHandler, any>,
  options?: RouterOptions,
): express.Router {
  const router = express.Router();

  try {
    for (const {
      route,
      method,
      info,
      routerMiddlewares,
      routeMiddlewares,
      handler,
    } of prepareRoutes(built, options)) {
      try {
        const routeMiddleware: express.RequestHandler = (
          req: RoutePactRequest,
          _res,
          next,
        ) => {
          req._routepact = { ...req._routepact, route: info };
          next();
        };

        const validationMiddleware: express.RequestHandler = async (
          req: RoutePactRequest,
          _res,
          next,
        ) => {
          try {
            const { query, body } = await resolveInput(route, {
              query: req.query,
              contentType: req.headers["content-type"],
              readBody: () => req.body,
            });

            req._routepact = { ...req._routepact, query, body };
            next();
          } catch (error) {
            next(error);
          }
        };

        const wrap = (
          middleware: (typeof routeMiddlewares)[number],
        ): express.RequestHandler => {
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

                const result = await middleware.fn({
                  extensions,
                  params: scalarParams(req),
                  query: req._routepact?.query ?? {},
                  body: req._routepact?.body,
                  route: info,
                  req,
                  res,
                  next,
                });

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
        };

        const beforeValidation = routerMiddlewares.map(wrap);
        const afterValidation = routeMiddlewares.map(wrap);

        if (route.sse) {
          registerHttpMethod(
            router,
            route.path,
            method,
            routeMiddleware,
            ...beforeValidation,
            validationMiddleware,
            ...afterValidation,
            async (req: RoutePactRequest, res, next) => {
              try {
                res.setHeader("Content-Type", "text/event-stream");
                res.setHeader("Cache-Control", "no-cache");
                res.setHeader("Connection", "keep-alive");

                // Express runs the GET route for these, but the stream has no reader.
                if (req.method === "HEAD") {
                  res.end();
                  return;
                }

                res.flushHeaders();

                const ended = new AbortController();
                res.on("close", () => ended.abort());

                const sendEvent = async (data: unknown) => {
                  const value = await validateResponse(route.events, data);
                  res.write(`data: ${JSON.stringify(value)}\n\n`);
                };

                await handler({
                  params: scalarParams(req),
                  query: req._routepact?.query ?? {},
                  body: req._routepact?.body,
                  extensions: req._routepact?.extensions ?? {},
                  route: info,
                  sendEvent,
                  signal: ended.signal,
                  req,
                  res,
                  next,
                });

                res.end();
              } catch (error) {
                if (res.headersSent) {
                  if (!res.writableEnded) {
                    res.end();
                  }
                  options?.onStreamError?.(error);
                  return;
                }
                next(error);
              }
            },
          );
        } else {
          registerHttpMethod(
            router,
            route.path,
            method,
            routeMiddleware,
            ...beforeValidation,
            validationMiddleware,
            ...afterValidation,
            async (req: RoutePactRequest, res, next) => {
              try {
                const handlerResult = await handler({
                  params: scalarParams(req),
                  query: req._routepact?.query ?? {},
                  body: req._routepact?.body,
                  extensions: req._routepact?.extensions ?? {},
                  route: info,
                  req,
                  res,
                  next,
                });

                const outcome = await resolveResponse(route, handlerResult);

                switch (outcome.kind) {
                  case "json":
                    res.status(outcome.status).json(outcome.body);
                    return;
                  case "empty":
                    res.status(outcome.status).send();
                    return;
                  default:
                    exhaustiveGuard(outcome);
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
