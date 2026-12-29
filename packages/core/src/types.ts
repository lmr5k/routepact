import type { StandardSchemaV1 } from "./standard-schema.js";
import type { Prettify } from "./type.utils.js";

// --- Standard-Schema alias ------------------------------------------------

export type StandardSchemaObject = StandardSchemaV1<Record<string, unknown>>;

// --- Primitives -----------------------------------------------------------

export const HTTP_METHODS = ["get", "post", "put", "patch", "delete"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];
export const BODY_METHODS = ["post", "put", "patch"] as const;
export type BodyMethod = (typeof BODY_METHODS)[number];
export const SSE_METHODS = ["get", "post"] as const;
export type SseMethod = Extract<HttpMethod, (typeof SSE_METHODS)[number]>;

export type QueryParam = Record<string, string | number | boolean | undefined>;

// --- Pact definition ------------------------------------------------------

// A `null` entry declares a status that carries no body (e.g. 204), so the
// adapters skip validation and send an empty response for it.
export type ResponseSchemaMap = { [S: number]: StandardSchemaObject | null };

// Request/query validation is shared by every route regardless of transport.
export type BaseRouteValidation = {
  request?: StandardSchemaObject;
  query?: StandardSchemaObject;
};

export type RouteAnnotations = {
  description?: string;
  /** Consumer-defined data. Use `createPactDefinition` to type and require it. */
  meta?: unknown;
};

// A standard request/response route must declare its responses (use a `null`
// entry for a status that carries no body). It cannot declare SSE `events`.
export type HttpPactRoute<
  TPath extends string,
  TMethod extends HttpMethod,
> = BaseRouteValidation &
  RouteAnnotations & {
    path: TPath;
    method: TMethod;
    sse?: false;
    response: ResponseSchemaMap;
    events?: never;
  };

// An SSE route must declare its `events` schema and cannot declare `response`.
export type SsePactRoute<
  TPath extends string,
  TMethod extends SseMethod,
> = BaseRouteValidation &
  RouteAnnotations & {
    path: TPath;
    method: TMethod;
    sse: true;
    events: StandardSchemaObject;
    response?: never;
  };

export type PactRoute<TPath extends string, TMethod extends HttpMethod> =
  | HttpPactRoute<TPath, TMethod>
  // `Extract` narrows to `never` for the three methods an SSE route cannot
  // use, leaving a variant no route object can satisfy.
  | SsePactRoute<TPath, Extract<TMethod, SseMethod>>;

export type AnyPactRoute = PactRoute<string, HttpMethod>;

export type AnyPact = Record<string, AnyPactRoute>;

export type PactWithMeta<TMeta> = Record<
  string,
  AnyPactRoute & { meta: TMeta }
>;

// --- Matched route ----------------------------------------------------------

export type RouteMeta<TRoute extends AnyPactRoute> = TRoute extends {
  meta: infer Meta;
}
  ? Meta
  : TRoute extends { meta?: infer Meta }
    ? Meta | undefined
    : undefined;

/** The route a request matched, as middleware and handlers see it. */
export type RouteInfo<TMeta = unknown> = {
  /** The route's key in its pact */
  key: string;
  /** The pact path, without any prefix the router is mounted under */
  path: string;
  method: HttpMethod;
  description: string | undefined;
  meta: TMeta;
};

export type PactRouteInfo<
  TRoute extends AnyPactRoute,
  TKey extends string = string,
> = TRoute extends AnyPactRoute
  ? {
      key: TKey;
      path: TRoute["path"];
      method: TRoute["method"];
      description: string | undefined;
      meta: RouteMeta<TRoute>;
    }
  : never;

export type PactRoutesInfo<TPact extends AnyPact> = {
  [K in keyof TPact & string]: PactRouteInfo<TPact[K], K>;
}[keyof TPact & string];

// --- Builder type defintions --------------------------------------------------------

export type MiddlewareRequirements = {
  extensions?: Record<string, unknown>;
  params?: Record<string, string>;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  meta?: unknown;
};

export type RequiredExtensions<T extends MiddlewareRequirements> = T extends {
  extensions: infer Extensions extends Record<string, unknown>;
}
  ? Extensions
  : Record<string, unknown>;

export type RequiredParams<T extends MiddlewareRequirements> = T extends {
  params: infer Params extends Record<string, string>;
}
  ? Params
  : Record<never, never>;

export type RequiredQuery<T extends MiddlewareRequirements> = T extends {
  query: infer Query extends Record<string, unknown>;
}
  ? Query
  : Record<never, never>;

export type RequiredBody<T extends MiddlewareRequirements> = T extends {
  body: infer Body extends Record<string, unknown>;
}
  ? Body
  : unknown;

export type RequiredMeta<T extends MiddlewareRequirements> = T extends {
  meta: infer Meta;
}
  ? Meta
  : unknown;

export type MiddlewareRequirementsContext<
  TFrameworkContext,
  TRequiredExtensions extends Record<string, unknown>,
  TRequiredParams extends Record<string, string>,
  TRequiredQuery extends Record<string, unknown>,
  TRequiredBody extends Record<string, unknown> | unknown = unknown,
  TRequiredMeta = unknown,
> = Prettify<
  {
    extensions: TRequiredExtensions;
    params: TRequiredParams;
    query: TRequiredQuery;
    body: TRequiredBody;
    route: RouteInfo<TRequiredMeta>;
  } & TFrameworkContext
>;

export type MiddlewareContext<
  TFrameworkContext,
  TExtension extends Record<string, unknown> = Record<string, unknown>,
  TRoute extends AnyPactRoute = AnyPactRoute,
  TRouteInfo = PactRouteInfo<TRoute>,
> = Prettify<
  {
    extensions: TExtension;
    params: RouteParams<TRoute>;
    query: RouteQuery<TRoute>;
    body: RouteRequest<TRoute>;
    route: TRouteInfo;
  } & TFrameworkContext
>;

export type InternalMiddlewareHandler<
  TFrameworkContext,
  TExtension extends Record<string, unknown>,
  TRoute extends AnyPactRoute = AnyPactRoute,
> = {
  type: "internal";
  fn: (
    ctx: MiddlewareContext<TFrameworkContext, TExtension, TRoute>,
  ) => object | Promise<object> | void | Promise<void>;
};

export type NativeMiddlewareHandler<TNativeMiddleware> = {
  type: "native";
  fn: TNativeMiddleware;
};

export type AnyMiddlewareHandler<
  TFrameworkContext extends object,
  TNativeMiddleware,
  TExtension extends Record<string, unknown>,
  TRoute extends AnyPactRoute = AnyPactRoute,
> =
  | InternalMiddlewareHandler<TFrameworkContext, TExtension, TRoute>
  | NativeMiddlewareHandler<TNativeMiddleware>;

export type HandlerContext<
  TRoute extends AnyPactRoute,
  TExtensions extends Record<string, unknown>,
  TFrameworkCtx,
  TKey extends string = string,
> = Prettify<
  {
    params: RouteParams<TRoute>;
    query: RouteQuery<TRoute>;
    body: RouteRequest<TRoute>;
    extensions: TExtensions;
    route: PactRouteInfo<TRoute, TKey>;
    sendEvent: [TRoute] extends [{ sse: true }]
      ? (data: RouteHandlerEvent<TRoute>) => void | Promise<void>
      : never;
    /** Aborts when the stream has ended, e.g. because the client is gone. */
    signal: [TRoute] extends [{ sse: true }] ? AbortSignal : never;
  } & TFrameworkCtx
>;

export interface FinalizedRoute<
  TFrameworkContext extends object,
  TNativeMiddleware,
  TExtension extends Record<string, unknown>,
> {
  _middlewares: AnyMiddlewareHandler<
    TFrameworkContext,
    TNativeMiddleware,
    TExtension
  >[];
  _handler: (
    // biome-ignore lint/suspicious/noExplicitAny: route type is erased once finalized
    ctx: any,
  ) => unknown;
}

export interface BuiltRouter<
  TFrameworkContext extends object,
  TNativeMiddleware,
  TExtension extends Record<string, unknown>,
> {
  pact: AnyPact;
  middlewares: AnyMiddlewareHandler<
    TFrameworkContext,
    TNativeMiddleware,
    TExtension
  >[];
  handlers: Record<
    string,
    FinalizedRoute<TFrameworkContext, TNativeMiddleware, TExtension>
  >;
}

// --- Path parameter extraction ------------------------------------------------------

export type ExtractParams<T extends string> =
  T extends `${string}/:${infer Param}/${infer Rest}`
    ? Param | ExtractParams<`/${Rest}`>
    : T extends `${string}:${infer Param}`
      ? Param
      : never;

export type ExpectedParams<T extends string> = Prettify<{
  [Key in ExtractParams<T>]: string;
}>;

// --- Inferred types -----------------------------------------------------------

export type RouteRequest<TPact extends AnyPactRoute> =
  TPact["request"] extends StandardSchemaObject
    ? StandardSchemaV1.InferOutput<TPact["request"]>
    : undefined;

export type RouteInputRequest<TPact extends AnyPactRoute> =
  TPact["request"] extends StandardSchemaObject
    ? StandardSchemaV1.InferInput<TPact["request"]>
    : undefined;

export type RouteParams<TPact extends AnyPactRoute> =
  HasParams<TPact["path"]> extends true
    ? ExpectedParams<TPact["path"]>
    : Record<never, never>;

export type RouteQuery<TPact extends AnyPactRoute> =
  TPact["query"] extends StandardSchemaObject
    ? StandardSchemaV1.InferOutput<TPact["query"]>
    : Record<never, never>;

export type RouteInputQuery<TPact extends AnyPactRoute> =
  TPact["query"] extends StandardSchemaObject
    ? StandardSchemaV1.InferInput<TPact["query"]>
    : Record<never, never>;

export type RouteResponse<TPact extends AnyPactRoute> = TPact extends {
  response: ResponseSchemaMap;
}
  ? {
      [Status in keyof TPact["response"]]: TPact["response"][Status] extends StandardSchemaObject
        ? StandardSchemaV1.InferOutput<TPact["response"][Status]>
        : undefined;
    }[keyof TPact["response"]]
  : never;

export type RouteEvent<TPact extends AnyPactRoute> = TPact extends {
  events: StandardSchemaObject;
}
  ? StandardSchemaV1.InferOutput<TPact["events"]>
  : never;

export type RouteHandlerEvent<TPact extends AnyPactRoute> = TPact extends {
  events: StandardSchemaObject;
}
  ? StandardSchemaV1.InferInput<TPact["events"]>
  : never;

export type RouteHandlerResult<TPact extends AnyPactRoute> = TPact extends {
  sse: true;
}
  ? // biome-ignore lint/suspicious/noConfusingVoidType: this is a function return type
    void
  : TPact extends { response: ResponseSchemaMap }
    ? {
        [Status in keyof TPact["response"] &
          number]: TPact["response"][Status] extends StandardSchemaObject
          ? {
              status: Status;
              body: StandardSchemaV1.InferInput<TPact["response"][Status]>;
            }
          : { status: Status; body?: undefined };
      }[keyof TPact["response"] & number]
    : never;

type StatusResultUnion<TResponses extends ResponseSchemaMap> = {
  [Status in keyof TResponses &
    number]: TResponses[Status] extends StandardSchemaObject
    ? {
        status: Status;
        body: StandardSchemaV1.InferOutput<TResponses[Status]>;
      }
    : { status: Status; body: undefined };
}[keyof TResponses & number];

export type RouteClientResult<
  TPact extends AnyPactRoute,
  TDefaultResponse extends ResponseSchemaMap,
> =
  | StatusResultUnion<TDefaultResponse>
  | ([TPact] extends [{ response: ResponseSchemaMap }]
      ? StatusResultUnion<TPact["response"]>
      : never);

// --- Route options (params / payload / query) for clients -----------------------------

type RequiredKeys<T> = {
  // biome-ignore lint/complexity/noBannedTypes: needed to find the required keys
  [K in keyof T]-?: {} extends Pick<T, K> ? never : K;
}[keyof T];
type RequiredOnly<T> = Pick<T, RequiredKeys<T>>;

export type HasParams<TPath extends string> = [ExtractParams<TPath>] extends [
  never,
]
  ? false
  : true;

export type ParamsOption<TPath extends string> =
  HasParams<TPath> extends true
    ? { params: ExpectedParams<TPath> }
    : { params?: never };

export type PayloadOption<TPact extends AnyPactRoute> = TPact["method"] extends
  | "post"
  | "patch"
  | "put"
  ? TPact["request"] extends StandardSchemaObject
    ? { payload: RouteInputRequest<TPact> }
    : { payload?: never }
  : { payload?: never };

export type QueryOption<TPact extends AnyPactRoute> =
  TPact["query"] extends StandardSchemaObject
    ? // biome-ignore lint/complexity/noBannedTypes: only make query required if one required query exists
      {} extends RequiredOnly<RouteInputQuery<TPact>>
      ? { query?: RouteInputQuery<TPact> }
      : { query: RouteInputQuery<TPact> }
    : { query?: never };

export type RouteOptions<TRoute extends AnyPactRoute> = ParamsOption<
  TRoute["path"]
> &
  PayloadOption<TRoute> &
  QueryOption<TRoute>;

export type RouteOptionsRequired<TRoute extends AnyPactRoute> =
  // biome-ignore lint/complexity/noBannedTypes: do we have any required types
  {} extends RouteOptions<TRoute> ? false : true;
