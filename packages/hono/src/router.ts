import {
  type AnyRoutePact,
  exhaustiveGuard,
  type HttpMethod,
} from "@routepact/core";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import type {
  AnyRouteEndpoint,
  PactHandlerContext,
  RouteGroup,
  RouterConfig,
  RouterOptions,
} from "./types.js";
import {
  ROUTEPACT_BODY_KEY,
  ROUTEPACT_EXTENSIONS_KEY,
  ROUTEPACT_QUERY_KEY,
} from "./types.js";
import {
  createQueryValidationMiddleware,
  createRequestValidationMiddleware,
  validateResponseBody,
} from "./validation.js";

function validateRouteConfig(config: RouterConfig): void {
  if (!config.basePath || !config.basePath.startsWith("/")) {
    throw new Error(
      "Router configuration must have a basePath starting with '/'",
    );
  }

  if (!config.routeGroups || config.routeGroups.length === 0) {
    throw new Error("Router configuration must have at least one route group");
  }
}

function isEndpointMiddleware(middleware: unknown): middleware is {
  _type: "endpoint";
  handler: (c: Context) => Promise<object | undefined>;
} {
  return (
    typeof middleware === "object" &&
    middleware !== null &&
    "_type" in middleware &&
    middleware._type === "endpoint" &&
    "handler" in middleware
  );
}

function buildMiddlewareChain(endpoint: AnyRouteEndpoint): MiddlewareHandler[] {
  const middlewares: MiddlewareHandler[] = [];

  for (const middleware of endpoint.middlewares ?? []) {
    if (isEndpointMiddleware(middleware)) {
      // Wrap the endpoint middleware: call its handler and merge additions into
      // the ROUTEPACT_EXTENSIONS_KEY context variable.
      const endpointHandler = middleware.handler;
      middlewares.push(async (c, next) => {
        const additions = await endpointHandler(c);
        if (additions) {
          const existing =
            (c.get(ROUTEPACT_EXTENSIONS_KEY as never) as Record<
              string,
              unknown
            >) ?? {};
          c.set(ROUTEPACT_EXTENSIONS_KEY as never, {
            ...existing,
            ...additions,
          });
        }
        await next();
      });
    } else {
      middlewares.push(middleware as MiddlewareHandler);
    }
  }

  if (endpoint.pact?.query) {
    middlewares.push(createQueryValidationMiddleware(endpoint.pact.query));
  }

  if (endpoint.pact?.request) {
    middlewares.push(createRequestValidationMiddleware(endpoint.pact.request));
  }

  return middlewares;
}

function wrapHandler(endpoint: AnyRouteEndpoint): MiddlewareHandler {
  return async (c) => {
    const body = c.get(ROUTEPACT_BODY_KEY as never);
    const query = c.get(ROUTEPACT_QUERY_KEY as never);
    const extensions =
      (c.get(ROUTEPACT_EXTENSIONS_KEY as never) as Record<string, unknown>) ??
      {};
    const params = c.req.param() as Record<string, string>;

    const ctx = {
      body: body ?? undefined,
      params: params ?? {},
      query: query ?? {},
      extensions,
      c,
    } as PactHandlerContext<AnyRoutePact>;

    const result = await endpoint.handler(ctx);

    if (result !== undefined) {
      if (endpoint.pact?.response) {
        const validated = await validateResponseBody(
          endpoint.pact.response,
          result,
        );
        return c.json(validated as Record<string, unknown>);
      }
      return c.json(result as Record<string, unknown>);
    }

    // Handler returned void — it managed the response directly via ctx.c
    return c.body(null, 204);
  };
}

function registerHttpMethod(
  app: Hono,
  path: string,
  method: HttpMethod,
  middlewares: MiddlewareHandler[],
  handler: MiddlewareHandler,
): void {
  switch (method) {
    case "get":
      app.get(path, ...middlewares, handler);
      break;
    case "post":
      app.post(path, ...middlewares, handler);
      break;
    case "put":
      app.put(path, ...middlewares, handler);
      break;
    case "patch":
      app.patch(path, ...middlewares, handler);
      break;
    case "delete":
      app.delete(path, ...middlewares, handler);
      break;
    default:
      exhaustiveGuard(method);
  }
}

function processEndpoint(
  endpoint: AnyRouteEndpoint,
  app: Hono,
  registeredRoutes: Set<string>,
  groupMiddlewares: MiddlewareHandler[] = [],
): void {
  const path = endpoint.pact.path;
  const method = endpoint.pact.method.toLowerCase() as HttpMethod;
  const routeKey = `${path}:${method}`;

  if (registeredRoutes.has(routeKey)) {
    throw new Error(
      `Duplicate route detected: [${method.toUpperCase()}] ${path}. ` +
        `Each endpoint must have a unique combination of path and HTTP method.`,
    );
  }
  registeredRoutes.add(routeKey);

  const middlewareChain = [
    ...groupMiddlewares,
    ...buildMiddlewareChain(endpoint),
  ];

  try {
    registerHttpMethod(
      app,
      path,
      method,
      middlewareChain,
      wrapHandler(endpoint),
    );
  } catch (error) {
    throw new Error(
      `Failed to register endpoint [${method.toUpperCase()}] ${path}`,
      { cause: error },
    );
  }
}

function processRouteGroup(
  group: RouteGroup,
  app: Hono,
  registeredRoutes: Set<string>,
): void {
  const groupMiddlewares: MiddlewareHandler[] = group.middlewares ?? [];

  for (const endpoint of group.endpoints ?? []) {
    try {
      processEndpoint(endpoint, app, registeredRoutes, groupMiddlewares);
    } catch (error) {
      throw new Error("Error processing endpoint", { cause: error });
    }
  }
}

/**
 * Sets up API routes based on the provided configuration.
 *
 * @param config - Router configuration containing basePath and route groups
 * @param options - Optional configuration: logger (default: console)
 * @returns Hono app with all configured routes mounted at `config.basePath`
 */
export function createRouter(
  config: RouterConfig,
  options: RouterOptions = {},
): Hono {
  const { logger = console } = options;

  validateRouteConfig(config);

  const rootApp = new Hono();
  const versionApp = new Hono();

  const registeredRoutes = new Set<string>();

  try {
    for (const group of config.routeGroups) {
      processRouteGroup(group, versionApp, registeredRoutes);
    }

    rootApp.route(config.basePath, versionApp);

    return rootApp;
  } catch (error) {
    logger.error(
      `Failed to setup API routes: ${error instanceof Error ? error.message : String(error)}`,
    );
    throw new Error("API Router Setup Failed", { cause: error });
  }
}
