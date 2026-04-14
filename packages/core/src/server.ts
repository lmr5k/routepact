import type { StandardSchemaV1 } from "./standard-schema.js";
import type {
  AnyPactGroup,
  AnyRoutePact,
  PactParams,
  PactQuery,
  PactRequest,
  PactResponse,
} from "./types.js";

// --- Validation errors -------------------------------------------------------

export class ValidationError extends Error {
  readonly status: number;
  override readonly cause: readonly StandardSchemaV1.Issue[];

  constructor(
    message: string,
    status: number,
    cause: readonly StandardSchemaV1.Issue[],
  ) {
    super(message);
    this.name = "ValidationError";
    this.status = status;
    this.cause = cause;
  }
}

export class RequestValidationError extends ValidationError {
  constructor(cause: readonly StandardSchemaV1.Issue[]) {
    super("Request validation failed", 400, cause);
    this.name = "RequestValidationError";
  }
}

export class ResponseValidationError extends ValidationError {
  constructor(cause: readonly StandardSchemaV1.Issue[]) {
    super("Response validation failed", 500, cause);
    this.name = "ResponseValidationError";
  }
}

// --- Endpoint middleware types -----------------------------------------------

/**
 * Generic endpoint middleware. `THandler` is specialized per adapter:
 * - Express: `(req, res, next) => Promise<TAdds | undefined> | TAdds | undefined`
 * - Hono:    `(c: Context) => Promise<TAdds | undefined> | TAdds | undefined`
 */
export interface CoreExtendingMiddleware<
  TAdds extends object,
  THandler = unknown,
> {
  _type: "endpoint";
  _adds?: TAdds;
  handler: THandler;
}

export type MergeMiddlewares<TChain extends readonly unknown[]> =
  TChain extends readonly [infer First, ...infer Rest]
    ? First extends CoreExtendingMiddleware<infer Adds, unknown>
      ? Adds & MergeMiddlewares<Rest>
      : MergeMiddlewares<Rest>
    : // biome-ignore lint/complexity/noBannedTypes: base case — empty tuple
      {};

// --- Handler context ---------------------------------------------------------

/**
 * Typed handler context shared by all adapters.
 *
 * `TFrameworkContext` is an adapter-specific extension intersected in:
 * - Express: `{ req: Request; res: Response; next: NextFunction }`
 * - Hono:    `{ c: Context }`
 */
export type CorePactHandlerContext<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly unknown[] = [],
  TFrameworkContext = unknown,
> = {
  body: PactRequest<TPact>;
  params: PactParams<TPact>;
  query: PactQuery<TPact>;
  extensions: MergeMiddlewares<TMiddlewares>;
} & TFrameworkContext;

// --- Route endpoint ----------------------------------------------------------

export type CoreRouteEndpoint<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly unknown[] = [],
  TFrameworkContext = unknown,
> = {
  pact: TPact;
  middlewares?: TMiddlewares;
  /**
   * Handle the request using a typed context.
   *
   * Return a value to send it as JSON (validated against the pact response
   * schema if one is defined). Return `void` / `undefined` to manage the
   * response yourself via the framework-specific context field.
   */
  handler(
    ctx: CorePactHandlerContext<TPact, TMiddlewares, TFrameworkContext>,
  ): PactResponse<TPact> | void | Promise<PactResponse<TPact>> | Promise<void>;
};

export type CoreAnyRouteEndpoint<
  TFrameworkContext = unknown,
  TFrameworkHandler = unknown,
> = CoreRouteEndpoint<
  AnyRoutePact,
  readonly (
    | CoreExtendingMiddleware<object, TFrameworkHandler>
    | TFrameworkHandler
  )[],
  TFrameworkContext
>;

// --- Route group / router config ---------------------------------------------

export interface CoreRouteGroup<
  TFrameworkContext extends object = object,
  TFrameworkHandler = unknown,
> {
  description?: string;
  middlewares?: TFrameworkHandler[];
  endpoints?: CoreAnyRouteEndpoint<TFrameworkContext, TFrameworkHandler>[];
}

export interface CoreRouterConfig<
  TFrameworkContext extends object = object,
  TFrameworkGlobalHandler = unknown,
> {
  basePath: string;
  routeGroups: CoreRouteGroup<TFrameworkContext, TFrameworkGlobalHandler>[];
}

// --- Pact group definer ------------------------------------------------------

export type CorePactGroupDefinerConfig<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly unknown[] = [],
  TFrameworkContext = unknown,
> = Omit<CoreRouteEndpoint<TPact, TMiddlewares, TFrameworkContext>, "pact">;

/**
 * Per-pact builder functions passed into the `defineRouteGroup` factory.
 * Each function infers `TMiddlewares` from the `middlewares` array at the
 * call site, enabling fully typed `ctx.extensions` without repeating the pact.
 *
 * `TFrameworkContextMap` is a mapped type `{ [K in keyof TGroup]: unknown }` supplied
 * by each adapter — this allows the framework context (e.g. `res` type) to vary
 * per-pact so that `ctx.res.json()` is enforced against each pact's response schema.
 */
export type CorePactGroupDefiner<
  TGroup extends AnyPactGroup,
  TFrameworkContextMap extends { [K in keyof TGroup]: unknown },
  TFrameworkHandler = unknown,
> = {
  [K in keyof TGroup]: <
    const TMiddlewares extends readonly (
      | CoreExtendingMiddleware<object, TFrameworkHandler>
      | TFrameworkHandler
    )[] = [],
  >(
    config: CorePactGroupDefinerConfig<
      TGroup[K],
      TMiddlewares,
      TFrameworkContextMap[K]
    >,
  ) => CoreRouteEndpoint<TGroup[K], TMiddlewares, TFrameworkContextMap[K]>;
};

export interface CorePactGroupOptions<TGlobalFrameworkHandler = unknown> {
  description?: string;
  middlewares?: TGlobalFrameworkHandler[];
}

// --- Route group builder -----------------------------------------------------

export function buildRouteGroupEndpoints<
  TGroup extends AnyPactGroup,
  TFrameworkContextMap extends { [K in keyof TGroup]: unknown },
  TFrameworkHandler,
>(
  pactGroup: TGroup,
  factory: (
    on: CorePactGroupDefiner<TGroup, TFrameworkContextMap, TFrameworkHandler>,
  ) => {
    [K in keyof TGroup]: CoreRouteEndpoint<
      TGroup[K],
      readonly unknown[],
      TFrameworkContextMap[K]
    >;
  },
): CoreAnyRouteEndpoint<unknown, TFrameworkHandler>[] {
  const on = Object.fromEntries(
    Object.keys(pactGroup).map((key) => [
      key,
      (config: object) => ({
        pact: pactGroup[key],
        ...config,
      }),
    ]),
  ) as CorePactGroupDefiner<TGroup, TFrameworkContextMap, TFrameworkHandler>;

  const endpointMap = factory(on);

  return (Object.keys(endpointMap) as (keyof TGroup)[]).map(
    (key) => endpointMap[key],
  ) as CoreAnyRouteEndpoint<unknown, TFrameworkHandler>[];
}
