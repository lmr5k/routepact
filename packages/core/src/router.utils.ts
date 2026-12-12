import { isFinalizedRoute } from "./guards.js";
import {
  validateQuery,
  validateRequest,
  validateResponse,
} from "./server.utils.js";
import {
  type AnyPactRoute,
  BODY_METHODS,
  type BuiltRouter,
  HTTP_METHODS,
  type HttpMethod,
  type MiddlewareRequirementsContext,
  type NativeMiddlewareHandler,
  type RouteInfo,
  SSE_METHODS,
} from "./types.js";
import {
  ResponseContractError,
  UnsupportedMediaTypeError,
} from "./validation-errors.js";

// --- Pact validation ------------------------------------------------------

const HTTP_METHODS_SET = new Set<string>(HTTP_METHODS);
const BODY_METHODS_SET = new Set<string>(BODY_METHODS);
const SSE_METHODS_SET = new Set<string>(SSE_METHODS);

export function isStandardSchema(value: unknown): boolean {
  if (typeof value !== "object" || value === null || !("~standard" in value)) {
    return false;
  }
  const spec = value["~standard"];
  return (
    typeof spec === "object" &&
    spec !== null &&
    "validate" in spec &&
    typeof spec.validate === "function"
  );
}

function collectRouteIssues(key: string, route: AnyPactRoute): string[] {
  const issues: string[] = [];
  const at = (message: string) => `route "${key}": ${message}`;

  if (typeof route !== "object" || route === null) {
    return [at("must be a pact route object")];
  }

  if (typeof route.path !== "string" || !route.path.startsWith("/")) {
    issues.push(
      at(
        `path must be a string starting with "/", received ${JSON.stringify(route.path)}`,
      ),
    );
  } else {
    const names = [...route.path.matchAll(/:(\w+)/g)].map(([, name]) => name);
    const duplicate = names.find((name, i) => names.indexOf(name) !== i);
    if (duplicate) {
      issues.push(at(`path declares the parameter ":${duplicate}" twice`));
    }
  }

  const method =
    typeof route.method === "string" ? route.method.toLowerCase() : undefined;

  if (!method || !HTTP_METHODS_SET.has(method)) {
    issues.push(
      at(
        `method must be one of ${[...HTTP_METHODS_SET].join(", ")}, received ${JSON.stringify(route.method)}`,
      ),
    );
  }

  for (const field of ["request", "query"] as const) {
    if (Object.hasOwn(route, field) && !isStandardSchema(route[field])) {
      issues.push(
        at(
          `${field} must be a Standard Schema — received ${JSON.stringify(route[field]) ?? "undefined"}. Omit the key entirely if this route takes no ${field}.`,
        ),
      );
    }
  }

  if (
    route.description !== undefined &&
    typeof route.description !== "string"
  ) {
    issues.push(at("description must be a string"));
  }

  if (route.request !== undefined && method && !BODY_METHODS_SET.has(method)) {
    issues.push(
      at(
        `declares a request schema but method is "${method}" — only ${[...BODY_METHODS_SET].join(", ")} carry a body`,
      ),
    );
  }

  if (route.sse) {
    if (method && !SSE_METHODS_SET.has(method)) {
      issues.push(
        at(
          `sse routes are ${[...SSE_METHODS_SET].join(", ")} only — received "${method}"`,
        ),
      );
    }
    if (!isStandardSchema(route.events)) {
      issues.push(at("sse routes must declare an `events` Standard Schema"));
    }
    if (route.response !== undefined) {
      issues.push(at("sse routes declare `events`, not `response`"));
    }
    return issues;
  }

  if (route.events !== undefined) {
    issues.push(at("`events` is only valid on a route with `sse: true`"));
  }

  if (typeof route.response !== "object" || route.response === null) {
    issues.push(at("must declare a `response` map keyed by status code"));
    return issues;
  }

  const entries = Object.entries(route.response);
  if (entries.length === 0) {
    issues.push(
      at("`response` map is empty, so no handler result can ever be sent"),
    );
  }

  for (const [status, schema] of entries) {
    const code = Number(status);
    if (!/^\d+$/.test(status) || code < 100 || code > 599) {
      issues.push(
        at(`response key "${status}" is not a status code between 100 and 599`),
      );
    } else if (schema !== null && !isStandardSchema(schema)) {
      issues.push(at(`response[${status}] must be a Standard Schema or null`));
    }
  }

  return issues;
}

// --- Route preparation ----------------------------------------------------

/** A middleware whose context no longer knows the route and extensions it was typed for. */
type PreparedMiddleware<TFrameworkContext extends object, TNativeMiddleware> =
  | {
      type: "internal";
      fn: (
        ctx: MiddlewareRequirementsContext<
          TFrameworkContext,
          Record<string, unknown>,
          Record<string, string>,
          Record<string, unknown>
        >,
      ) => object | Promise<object> | void | Promise<void>;
    }
  | NativeMiddlewareHandler<TNativeMiddleware>;

type PreparedMiddlewares<
  TFrameworkContext extends object,
  TNativeMiddleware,
> = PreparedMiddleware<TFrameworkContext, TNativeMiddleware>[];

export interface PreparedRoute<
  TFrameworkContext extends object,
  TNativeMiddleware,
> {
  key: string;
  route: AnyPactRoute;
  method: HttpMethod;
  /** What middleware and handlers receive as `ctx.route` */
  info: RouteInfo;
  /** Registered on the router, run before any validation */
  routerMiddlewares: PreparedMiddlewares<TFrameworkContext, TNativeMiddleware>;
  /**
   * Registered on the route, so typed against its own pact.
   * Know their pact context and run *after* validation.
   */
  routeMiddlewares: PreparedMiddlewares<TFrameworkContext, TNativeMiddleware>;
  // biome-ignore lint/suspicious/noExplicitAny: route type is erased once finalized
  handler: (ctx: any) => unknown;
}

/**
 * Validates a built router and flattens it into the entries an adapter needs to
 * register.
 */
export function prepareRoutes<
  TFrameworkContext extends object,
  TNativeMiddleware,
>(
  // biome-ignore lint/suspicious/noExplicitAny: extensions are not known here
  built: BuiltRouter<TFrameworkContext, TNativeMiddleware, any>,
  options?: RouterOptions,
): PreparedRoute<TFrameworkContext, TNativeMiddleware>[] {
  if (typeof built?.pact !== "object" || built.pact === null) {
    throw new Error(
      "Built router has no `pact` — pass the result of createRouter(pact).routes(...)",
    );
  }

  const issues: string[] = [];
  const registeredRoutes = new Set<string>();
  const prepared: PreparedRoute<TFrameworkContext, TNativeMiddleware>[] = [];

  for (const [key, route] of Object.entries(built.pact)) {
    issues.push(...collectRouteIssues(key, route));

    const rawHandler = built.handlers?.[key];
    if (!rawHandler) {
      issues.push(`route "${key}": no handler registered`);
      continue;
    }

    if (!isFinalizedRoute(rawHandler)) {
      issues.push(
        `route "${key}": handler is not finalized — use RouteBuilder.handler() to finalize it`,
      );
      continue;
    }

    // biome-ignore lint/nursery/noUnsafeTypeAssertion: an unknown method is already an issue, which throws below
    const method = String(route.method).toLowerCase() as HttpMethod;
    const routeKey = `${route.path}:${method}`;

    if (registeredRoutes.has(routeKey)) {
      issues.push(
        `Duplicate route detected: [${method.toUpperCase()}] ${route.path}. ` +
          `Each endpoint must have a unique combination of path and HTTP method.`,
      );
      continue;
    }
    registeredRoutes.add(routeKey);

    prepared.push({
      key,
      route,
      method,
      info: Object.freeze({
        key,
        path: route.path,
        method,
        description: route.description,
        meta: route.meta,
      }),
      // biome-ignore lint/nursery/noUnsafeTypeAssertion: route type is erased once finalized
      routerMiddlewares: built.middlewares as PreparedMiddlewares<
        TFrameworkContext,
        TNativeMiddleware
      >,
      // biome-ignore lint/nursery/noUnsafeTypeAssertion: route type is erased once finalized
      routeMiddlewares: rawHandler._middlewares as PreparedMiddlewares<
        TFrameworkContext,
        TNativeMiddleware
      >,
      handler: rawHandler._handler,
    });
  }

  if (!options?.onStreamError && prepared.some(({ route }) => route.sse)) {
    issues.push("this router has SSE routes but no `onStreamError` option.");
  }

  if (issues.length > 0) {
    throw new Error(
      `Invalid pact router:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`,
    );
  }

  return prepared;
}

// --- Stream failures ------------------------------------------------------

export interface RouterOptions {
  /**
   * Called when an SSE handler fails after the response has already begun.
   *
   * Required for a router with SSE routes.
   */
  onStreamError?: (error: unknown) => void;
}

// --- Inbound boundary -----------------------------------------------------

export interface ResolvedInput {
  query: Record<string, unknown>;
  body: unknown;
}

export interface RawInput {
  query: Record<string, unknown>;
  contentType?: string | null;
  readBody: () => unknown | Promise<unknown>;
}

export function isJsonContentType(
  contentType: string | null | undefined,
): boolean {
  if (!contentType) {
    return false;
  }
  const type = contentType.split(";")[0].trim().toLowerCase();
  return type === "application/json" || type.endsWith("+json");
}

export async function resolveInput(
  route: AnyPactRoute,
  raw: RawInput,
): Promise<ResolvedInput> {
  if (route.request && !isJsonContentType(raw.contentType)) {
    throw new UnsupportedMediaTypeError(raw.contentType);
  }

  return {
    query: route.query ? await validateQuery(route.query, raw.query) : {},
    body: route.request
      ? await validateRequest(route.request, await raw.readBody())
      : undefined,
  };
}

// --- Outbound boundary ----------------------------------------------------

export type ResponseOutcome =
  | { kind: "json"; status: number; body: unknown }
  | { kind: "empty"; status: number };

const BODILESS_STATUSES = new Set([204, 304]);

function isHandlerResult(
  value: unknown,
): value is { status: number; body?: unknown } {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    Number.isInteger(value.status)
  );
}

/**
 * Resolves a handler's return value into the response to send, validating the
 * body against the schema declared for its status.
 */
export async function resolveResponse(
  route: AnyPactRoute,
  result: unknown,
): Promise<ResponseOutcome> {
  if (result === undefined) {
    return { kind: "empty", status: 204 };
  }

  if (!isHandlerResult(result)) {
    throw new ResponseContractError(
      "Handler did not return a { status, body } result",
    );
  }

  const { status, body } = result;

  if (!route.response || !Object.hasOwn(route.response, status)) {
    throw new ResponseContractError(
      `Handler returned status ${status}, which this route's response map does not declare`,
    );
  }

  if (BODILESS_STATUSES.has(status)) {
    return { kind: "empty", status };
  }

  const schema = route.response[status];
  if (schema === null) {
    return { kind: "empty", status };
  }

  return { kind: "json", status, body: await validateResponse(schema, body) };
}
