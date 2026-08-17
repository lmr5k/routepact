import {
  type BuiltRouter,
  exhaustiveGuard,
  type HttpMethod,
  isFinalizedRoute,
  validateQuery,
  validateRequest,
  validateResponse,
} from "@routepact/core";
import { Hono, type HonoRequest, type MiddlewareHandler } from "hono";
import { every } from "hono/combine";
import { streamSSE } from "hono/streaming";
import type { ContentfulStatusCode, StatusCode } from "hono/utils/http-status";
import type { HonoFrameworkContext } from "./types.js";

const ROUTEPACT_QUERY = "routepact_query";
const ROUTEPACT_BODY = "routepact_body";
const ROUTEPACT_EXTENSIONS = "routepact_extensions";

/**
 * `queries()` keeps every value of a repeated key, which `query()` drops, but it
 * also arrays every scalar param — a shape most pacts reject. Collapsing lone
 * values matches what Express' parser produces, so the common contract
 * validates in a single pass; validateQuery re-wraps the keys declared as
 * arrays, so `?tags=a` still reaches the handler as `["a"]`.
 */
function collapseSingleValues(req: HonoRequest): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(req.queries()).map(([key, values]) => [
      key,
      values.length === 1 ? values[0] : values,
    ]),
  );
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
): Hono {
  const app = new Hono();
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
        const validationMiddleware: MiddlewareHandler = async (c, next) => {
          const query = route.query
            ? await validateQuery(route.query, collapseSingleValues(c.req))
            : c.req.query();

          const rawBody = route.request
            ? await c.req.json().catch(() => undefined)
            : undefined;
          const body = route.request
            ? await validateRequest(route.request, rawBody)
            : rawBody;

          c.set(ROUTEPACT_QUERY, query);
          c.set(ROUTEPACT_BODY, body);
          await next();
        };

        const honoMiddlewares = routeMiddlewares.map(
          (middleware): MiddlewareHandler => {
            if (middleware.type === "native") {
              return middleware.fn;
            } else {
              return async (c, next) => {
                const extensions =
                  (c.get(ROUTEPACT_EXTENSIONS) as Record<string, unknown>) ??
                  {};
                const params = c.req.param();
                const query =
                  (c.get(ROUTEPACT_QUERY) as Record<string, unknown>) ??
                  c.req.query();
                const body = c.get(ROUTEPACT_BODY);
                const result = await middleware.fn({
                  extensions,
                  params,
                  query,
                  body,
                  c,
                  // biome-ignore lint/suspicious/noExplicitAny: route type is erased in FinalizedRoute
                } as any);
                if (result != null) {
                  c.set(ROUTEPACT_EXTENSIONS, { ...extensions, ...result });
                }
                await next();
              };
            }
          },
        );

        if (route.sse) {
          registerHttpMethod(
            app,
            route.path,
            method,
            validationMiddleware,
            every(...honoMiddlewares),
            async (c) =>
              streamSSE(c, async (stream) => {
                const params = c.req.param();
                const query = c.get(ROUTEPACT_QUERY) ?? c.req.query();
                const body = c.get(ROUTEPACT_BODY);
                const extensions = c.get(ROUTEPACT_EXTENSIONS) ?? {};

                const sendEvent = async (data: unknown) => {
                  const value = await validateResponse(route.events, data);
                  await stream.writeSSE({ data: JSON.stringify(value) });
                };

                await handlerFn({
                  params,
                  query,
                  body,
                  extensions,
                  sendEvent,
                  c,
                  // biome-ignore lint/suspicious/noExplicitAny: framework ctx cast
                } as any);
              }),
          );
        } else {
          registerHttpMethod(
            app,
            route.path,
            method,
            validationMiddleware,
            every(...honoMiddlewares),
            async (c) => {
              const params = c.req.param();
              const query = c.get(ROUTEPACT_QUERY) ?? c.req.query();
              const body = c.get(ROUTEPACT_BODY);
              const extensions = c.get(ROUTEPACT_EXTENSIONS) ?? {};

              const handlerResult = await handlerFn({
                params,
                query,
                body,
                extensions,
                c,
                // biome-ignore lint/suspicious/noExplicitAny: framework ctx cast
              } as any);

              if (handlerResult === undefined) {
                return c.body(null, 204);
              }

              const { status, body: responseBody } = handlerResult as {
                status: StatusCode;
                body: unknown;
              };

              if (responseBody !== undefined && route.response) {
                const schema = route.response[status];
                if (schema) {
                  const value = await validateResponse(schema, responseBody);
                  return c.json(value, status as ContentfulStatusCode);
                }
              }

              if (responseBody !== undefined) {
                return c.json(responseBody, status as ContentfulStatusCode);
              }

              return c.body(null, status as StatusCode);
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
