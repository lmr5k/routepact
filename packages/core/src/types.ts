import type z from "zod/v4";

// --- Primitives -----------------------------------------------------------

export type HttpMethod = "get" | "post" | "patch" | "put" | "delete";
export type QueryParam = Record<string, string | number | boolean | undefined>;

// --- Pact definition ------------------------------------------------------

export type AnyRouteValidation = {
  response?: z.ZodType<unknown>;
  request?: z.ZodType<unknown>;
  query?: z.ZodType<QueryParam>;
};

export type RoutePact<
  TPath extends string,
  TMethod extends HttpMethod,
  TValidation extends AnyRouteValidation,
> = {
  path: TPath;
  method: TMethod;
} & TValidation;

export type AnyRoutePact = RoutePact<string, HttpMethod, AnyRouteValidation>;

// --- Path parameter extraction ------------------------------------------------------

export type ExtractParams<T extends string> =
  T extends `${string}/:${infer Param}/${infer Rest}`
    ? Param | ExtractParams<`/${Rest}`>
    : T extends `${string}:${infer Param}`
      ? Param
      : never;

export type ExpectedParams<T extends string> = {
  [Key in ExtractParams<T>]: string;
};

// --- Inferred types -----------------------------------------------------------

export type PactRequest<TPact extends AnyRoutePact> =
  TPact["request"] extends z.ZodType<unknown>
    ? z.infer<TPact["request"]>
    : never;

export type PactInputRequest<TPact extends AnyRoutePact> =
  TPact["request"] extends z.ZodType<unknown>
    ? z.input<TPact["request"]>
    : never;

export type PactParams<TPact extends AnyRoutePact> =
  HasParams<TPact["path"]> extends true ? ExpectedParams<TPact["path"]> : never;

export type PactQuery<TPact extends AnyRoutePact> =
  TPact["query"] extends z.ZodType<infer TQuery> ? TQuery : never;

export type PactInputQuery<TPact extends AnyRoutePact> =
  TPact["query"] extends z.ZodType<unknown> ? z.input<TPact["query"]> : never;

export type PactResponse<TPact extends AnyRoutePact> =
  TPact["response"] extends z.ZodType<infer TResponse> ? TResponse : never;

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

export type PayloadOption<TPact extends AnyRoutePact> = TPact["method"] extends
  | "post"
  | "patch"
  | "put"
  ? TPact["request"] extends z.ZodType<unknown>
    ? { payload: PactInputRequest<TPact> }
    : { payload?: never }
  : { payload?: never };

export type QueryOption<TPact extends AnyRoutePact> =
  TPact["query"] extends z.ZodType<unknown>
    ? // biome-ignore lint/complexity/noBannedTypes: only make query required if one required query exists
      {} extends RequiredOnly<PactInputQuery<TPact>>
      ? { query?: PactInputQuery<TPact> }
      : { query: PactInputQuery<TPact> }
    : { query?: never };

export type RouteOptions<TPact extends AnyRoutePact> = ParamsOption<
  TPact["path"]
> &
  PayloadOption<TPact> &
  QueryOption<TPact>;

export type RouteOptionsRequired<TPact extends AnyRoutePact> =
  // biome-ignore lint/complexity/noBannedTypes: do we have any required types
  {} extends RouteOptions<TPact> ? false : true;
