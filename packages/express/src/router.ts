import {
  type AnyRoutePact,
  exhaustiveGuard,
  type HttpMethod,
} from "@routepact/core";
import express, { type RequestHandler, type Router } from "express";
import type {
  ExpressAnyRouteEndpoint,
  ExpressPactHandlerContext,
  ExpressRouteGroup,
  ExpressRouterConfig,
  PactServerRequest,
  PactServerRequestHandler,
  RouterOptions,
} from "./types.js";
import {
  createQueryValidationMiddleware,
  createRequestValidationMiddleware,
  createResponseValidationMiddleware,
} from "./validation.js";

function validateRouteConfig(config: ExpressRouterConfig): void {
  if (!config.basePath || !config.basePath.startsWith("/")) {
    throw new Error(
      "Router configuration must have a basePath starting with '/'",
    );
  }

  if (!config.routeGroups || config.routeGroups.length === 0) {
    throw new Error("Router configuration must have at least one route group");
  }
}

function isEndpointMiddleware(
  middleware: unknown,
): middleware is { _type: "endpoint"; handler: RequestHandler } {
  return (
    typeof middleware === "object" &&
    middleware !== null &&
    "_type" in middleware &&
    middleware._type === "endpoint" &&
    "handler" in middleware
  );
}

function buildMiddlewareChain(
  endpoint: ExpressAnyRouteEndpoint,
): PactServerRequestHandler[] {
  const middlewares: PactServerRequestHandler[] = [];

  for (const middleware of endpoint.middlewares ?? []) {
    if (isEndpointMiddleware(middleware)) {
      middlewares.push(middleware.handler);
    } else {
      middlewares.push(middleware);
    }
  }

  middlewares.push((req: PactServerRequest, _res, next) => {
    req._routepact ??= {};
    req._routepact.params = Object.fromEntries(
      Object.entries(req.params).filter(
        (entry): entry is [string, string] => !Array.isArray(entry[1]),
      ),
    );
    next();
  });

  if (endpoint.pact?.query) {
    middlewares.push(createQueryValidationMiddleware(endpoint.pact.query));
  }

  if (endpoint.pact?.request) {
    middlewares.push(createRequestValidationMiddleware(endpoint.pact.request));
  }

  if (endpoint.pact?.response) {
    middlewares.push(
      createResponseValidationMiddleware(endpoint.pact.response),
    );
  }

  return middlewares;
}

function wrapHandler(
  endpoint: ExpressAnyRouteEndpoint,
): PactServerRequestHandler {
  return async (req, res, next) => {
    try {
      const { body, params, query, extensions } = req._routepact ?? {};

      const ctx = {
        // body: prefer _routepact.body (schema-validated), fall back to raw req.body
        body: "body" in (req._routepact ?? {}) ? body : req.body,
        params: params ?? {},
        query: query ?? {},
        extensions: extensions ?? {},
        req,
        res,
        next,
      } as ExpressPactHandlerContext<AnyRoutePact>;

      const result = await endpoint.handler(ctx);

      if (result !== undefined && !res.headersSent) {
        res.json(result);
      }
    } catch (error) {
      next(error);
    }
  };
}

function registerHttpMethod(
  router: Router,
  path: string,
  method: HttpMethod,
  middlewares: RequestHandler[],
  handler: RequestHandler,
): void {
  switch (method) {
    case "get":
      router.get(path, ...middlewares, handler);
      break;
    case "post":
      router.post(path, ...middlewares, handler);
      break;
    case "put":
      router.put(path, ...middlewares, handler);
      break;
    case "patch":
      router.patch(path, ...middlewares, handler);
      break;
    case "delete":
      router.delete(path, ...middlewares, handler);
      break;
    default:
      exhaustiveGuard(method);
  }
}

function processEndpoint(
  endpoint: ExpressAnyRouteEndpoint,
  router: Router,
  registeredRoutes: Set<string>,
  groupMiddlewares: RequestHandler[] = [],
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
      router,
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
  group: ExpressRouteGroup,
  router: Router,
  registeredRoutes: Set<string>,
): void {
  const groupMiddlewares: RequestHandler[] = group.middlewares ?? [];

  for (const endpoint of group.endpoints ?? []) {
    try {
      processEndpoint(endpoint, router, registeredRoutes, groupMiddlewares);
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
 * @returns Express router with all configured routes mounted at `config.basePath`
 */
export function createRouter(
  config: ExpressRouterConfig,
  options: RouterOptions = {},
): express.Router {
  const { logger = console } = options;

  validateRouteConfig(config);

  const apiRouter = express.Router();
  const versionPath = config.basePath;
  const versionRouter = express.Router();

  const registeredRoutes = new Set<string>();

  try {
    for (const group of config.routeGroups) {
      processRouteGroup(group, versionRouter, registeredRoutes);
    }

    apiRouter.use(versionPath, versionRouter);

    return apiRouter;
  } catch (error) {
    logger.error(
      `Failed to setup API routes: ${error instanceof Error ? error.message : String(error)}`,
    );
    throw new Error("API Router Setup Failed", { cause: error });
  }
}
