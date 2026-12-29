import {
  type BuiltRouter,
  exhaustiveGuard,
  type HttpMethod,
  prepareRoutes,
  RequestValidationError,
  type RouteInfo,
  type RouterOptions,
  resolveInput,
  resolveResponse,
  validateResponse,
} from "@routepact/core";
import {
  type Context,
  Hono,
  type HonoRequest,
  type MiddlewareHandler,
} from "hono";
import { every } from "hono/combine";
import { streamSSE } from "hono/streaming";
import type { ContentfulStatusCode, StatusCode } from "hono/utils/http-status";
import type { HonoFrameworkContext } from "./types.js";

const ROUTEPACT_QUERY = "routepact_query";
const ROUTEPACT_BODY = "routepact_body";
const ROUTEPACT_EXTENSIONS = "routepact_extensions";
const ROUTEPACT_ROUTE = "routepact_route";

/**
 * The routepact route this request matched, for native middleware.
 * `undefined` outside a routepact route, e.g. in middleware registered on the app.
 */
export function getRoute<TMeta = unknown>(
  c: Context,
): RouteInfo<TMeta> | undefined {
  return c.get(ROUTEPACT_ROUTE);
}

function collapseSingleValues(req: HonoRequest): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  for (const [key, values] of Object.entries(req.queries())) {
    if (values !== undefined) {
      query[key] = values.length === 1 ? values[0] : values;
    }
  }
  return query;
}

function registerHttpMethod(
  app: Hono,
  path: string,
  method: HttpMethod,
  ...handlers: MiddlewareHandler[]
): void {
  switch (method) {
    case "get":
      app.get(path, every(...handlers));
      break;
    case "post":
      app.post(path, every(...handlers));
      break;
    case "put":
      app.put(path, every(...handlers));
      break;
    case "patch":
      app.patch(path, every(...handlers));
      break;
    case "delete":
      app.delete(path, every(...handlers));
      break;
    default:
      exhaustiveGuard(method);
  }
}

export function toHonoRouter(
  // biome-ignore lint/suspicious/noExplicitAny: extensions are not known here
  built: BuiltRouter<HonoFrameworkContext, MiddlewareHandler, any>,
  options?: RouterOptions,
): Hono {
  const app = new Hono();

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
        const routeMiddleware: MiddlewareHandler = async (c, next) => {
          c.set(ROUTEPACT_ROUTE, info);
          await next();
        };

        const validationMiddleware: MiddlewareHandler = async (c, next) => {
          const { query, body } = await resolveInput(route, {
            query: collapseSingleValues(c.req),
            contentType: c.req.header("content-type"),
            readBody: async () => {
              try {
                return await c.req.json();
              } catch {
                throw new RequestValidationError([
                  { message: "Request body is not valid JSON" },
                ]);
              }
            },
          });

          c.set(ROUTEPACT_QUERY, query);
          c.set(ROUTEPACT_BODY, body);
          await next();
        };

        const wrap = (
          middleware: (typeof routeMiddlewares)[number],
        ): MiddlewareHandler => {
          if (middleware.type === "native") {
            return middleware.fn;
          } else {
            return async (c, next) => {
              const extensions: Record<string, unknown> =
                c.get(ROUTEPACT_EXTENSIONS) ?? {};

              const result = await middleware.fn({
                extensions,
                params: c.req.param(),
                query: c.get(ROUTEPACT_QUERY) ?? {},
                body: c.get(ROUTEPACT_BODY),
                route: info,
                c,
              });

              if (result != null) {
                c.set(ROUTEPACT_EXTENSIONS, { ...extensions, ...result });
              }
              await next();
            };
          }
        };

        const beforeValidation = routerMiddlewares.map(wrap);
        const afterValidation = routeMiddlewares.map(wrap);

        if (route.sse) {
          registerHttpMethod(
            app,
            route.path,
            method,
            routeMiddleware,
            every(...beforeValidation),
            validationMiddleware,
            every(...afterValidation),
            async (c) => {
              // Hono runs the GET route for these, but the stream has no reader.
              if (c.req.method === "HEAD") {
                return c.body(null, 200, {
                  "Content-Type": "text/event-stream",
                  "Cache-Control": "no-cache",
                });
              }

              return streamSSE(
                c,
                async (stream) => {
                  const ended = new AbortController();
                  const end = () => ended.abort();
                  stream.onAbort(end);
                  c.req.raw.signal.addEventListener("abort", end, {
                    once: true,
                  });
                  if (c.req.raw.signal.aborted) {
                    end();
                  }

                  const sendEvent = async (data: unknown) => {
                    const value = await validateResponse(route.events, data);
                    await stream.writeSSE({ data: JSON.stringify(value) });
                  };

                  await handler({
                    params: c.req.param(),
                    query: c.get(ROUTEPACT_QUERY) ?? {},
                    body: c.get(ROUTEPACT_BODY),
                    extensions: c.get(ROUTEPACT_EXTENSIONS) ?? {},
                    route: info,
                    sendEvent,
                    signal: ended.signal,
                    c,
                  });
                },
                async (error, stream) => {
                  options?.onStreamError?.(error);
                  await stream.abort();
                },
              );
            },
          );
        } else {
          registerHttpMethod(
            app,
            route.path,
            method,
            routeMiddleware,
            every(...beforeValidation),
            validationMiddleware,
            every(...afterValidation),
            async (c) => {
              const handlerResult = await handler({
                params: c.req.param(),
                query: c.get(ROUTEPACT_QUERY) ?? {},
                body: c.get(ROUTEPACT_BODY),
                extensions: c.get(ROUTEPACT_EXTENSIONS) ?? {},
                route: info,
                c,
              });

              const outcome = await resolveResponse(route, handlerResult);

              switch (outcome.kind) {
                case "json":
                  return c.json(
                    outcome.body,
                    // biome-ignore lint/nursery/noUnsafeTypeAssertion: Hono lists its statuses as literals, a pact may declare any
                    outcome.status as ContentfulStatusCode,
                  );
                case "empty":
                  // biome-ignore lint/nursery/noUnsafeTypeAssertion: Hono lists its statuses as literals, a pact may declare any
                  return c.body(null, outcome.status as StatusCode);
                default:
                  return exhaustiveGuard(outcome);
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

    return app;
  } catch (error) {
    throw new Error("API Router Setup Failed", { cause: error });
  }
}
