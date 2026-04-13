import type { StandardSchemaV1 } from "./standard-schema.js";
import type {
  AnyPactGroup,
  AnyRoutePact,
  PactParams,
  PactQuery,
  PactRequest,
  PactResponse,
  StandardSchemaObject,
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
export interface CoreEndpointMiddleware<
  TAdds extends object = object,
  THandler = unknown,
> {
  _type: "endpoint";
  _adds?: TAdds;
  handler: THandler;
}

export type MergeMiddlewares<
  T extends readonly CoreEndpointMiddleware<object, unknown>[],
> = T extends readonly [infer First, ...infer Rest]
  ? First extends CoreEndpointMiddleware<infer Adds>
    ? Rest extends readonly CoreEndpointMiddleware<object, unknown>[]
      ? Adds & MergeMiddlewares<Rest>
      : Adds
    : // biome-ignore lint/complexity/noBannedTypes: needed to extract the middlewares correctly
      {}
  : // biome-ignore lint/complexity/noBannedTypes: needed to extract the middlewares correctly
    {};

// --- Shared validation runner ------------------------------------------------

export async function runValidation(
  schema: StandardSchemaObject,
  value: unknown,
): Promise<StandardSchemaV1.Result<Record<string, unknown>>> {
  return schema["~standard"].validate(value);
}

// --- Handler context ---------------------------------------------------------

/**
 * Typed handler context shared by all adapters.
 *
 * `TFrameworkCtx` is an adapter-specific extension intersected in:
 * - Express: `{ req: Request; res: Response; next: NextFunction }`
 * - Hono:    `{ c: Context }`
 */
export type CorePactHandlerContext<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly CoreEndpointMiddleware<object, unknown>[] = [],
  TFrameworkCtx extends object = object,
> = {
  body: PactRequest<TPact>;
  params: PactParams<TPact>;
  query: PactQuery<TPact>;
  extensions: MergeMiddlewares<TMiddlewares>;
} & TFrameworkCtx;

// --- Route endpoint ----------------------------------------------------------

export type CoreRouteEndpoint<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly CoreEndpointMiddleware<object, unknown>[] = [],
  TFrameworkCtx extends object = object,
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
  handler: (
    ctx: CorePactHandlerContext<TPact, TMiddlewares, TFrameworkCtx>,
  ) =>
    | PactResponse<TPact>
    | void
    | Promise<PactResponse<TPact>>
    | Promise<void>;
};

export type CoreAnyRouteEndpoint<
  TFrameworkHandler = unknown,
  TFrameworkContext extends object = object,
> = CoreRouteEndpoint<
  AnyRoutePact,
  readonly CoreEndpointMiddleware<object, TFrameworkHandler>[],
  TFrameworkContext
>;

// --- Route group / router config ---------------------------------------------

export interface CoreRouteGroup<
  TFrameworkContext extends object = object,
  TFrameworkHandler = unknown,
> {
  description?: string;
  middlewares?: TFrameworkHandler[];
  endpoints?: CoreAnyRouteEndpoint<TFrameworkHandler, TFrameworkContext>[];
}

export interface CoreRouterConfig<
  TFrameworkHandler = unknown,
  TFrameworkContext extends object = object,
> {
  basePath: string;
  routeGroups: CoreRouteGroup<TFrameworkContext, TFrameworkHandler>[];
}

// --- Pact group definer ------------------------------------------------------

export type CorePactGroupDefinerConfig<
  TPact extends AnyRoutePact,
  TMiddlewares extends readonly CoreEndpointMiddleware<object, unknown>[] = [],
  TFrameworkCtx extends object = object,
> = Omit<CoreRouteEndpoint<TPact, TMiddlewares, TFrameworkCtx>, "pact">;

/**
 * Per-pact builder functions passed into the `defineRouteGroup` factory.
 * Each function infers `TMiddlewares` from the `middlewares` array at the
 * call site, enabling fully typed `ctx.extensions` without repeating the pact.
 *
 * `TEndpointMiddleware` and `TFrameworkCtx` are supplied by each adapter.
 */
export type CorePactGroupDefiner<
  TGroup extends AnyPactGroup,
  TFrameworkHandler,
  TFrameworkCtx extends object = object,
> = {
  [K in keyof TGroup]: <
    const TMiddlewares extends readonly CoreEndpointMiddleware<
      object,
      TFrameworkHandler
    >[] = [],
  >(
    config: CorePactGroupDefinerConfig<TGroup[K], TMiddlewares, TFrameworkCtx>,
  ) => CoreRouteEndpoint<TGroup[K], TMiddlewares, TFrameworkCtx>;
};

export interface CorePactGroupOptions<TMiddlewareHandler = unknown> {
  description?: string;
  middlewares?: TMiddlewareHandler[];
}

// --- Route group builder -----------------------------------------------------

export function buildRouteGroupEndpoints<
  TGroup extends AnyPactGroup,
  TFrameworkHandler,
  TFrameworkCtx extends object,
>(
  pactGroup: TGroup,
  factory: (
    on: CorePactGroupDefiner<TGroup, TFrameworkHandler, TFrameworkCtx>,
  ) => {
    [K in keyof TGroup]: CoreRouteEndpoint<
      TGroup[K],
      readonly CoreEndpointMiddleware<object, TFrameworkHandler>[],
      TFrameworkCtx
    >;
  },
): CoreAnyRouteEndpoint<TFrameworkHandler, TFrameworkCtx>[] {
  const on = Object.fromEntries(
    Object.keys(pactGroup).map((key) => [
      key,
      (config: object) => ({
        pact: pactGroup[key],
        ...config,
      }),
    ]),
  ) as CorePactGroupDefiner<TGroup, TFrameworkHandler, TFrameworkCtx>;

  const endpointMap = factory(on);

  return (Object.keys(endpointMap) as (keyof TGroup)[]).map(
    (key) => endpointMap[key],
  ) as CoreAnyRouteEndpoint<TFrameworkHandler, TFrameworkCtx>[];
}
