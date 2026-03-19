import type z from "zod/v4";

// ─── Primitives ───────────────────────────────────────────────────────────────

export type HttpMethod = "get" | "post" | "patch" | "put" | "delete";
export type QueryParam = Record<string, string | number | boolean | undefined>;

// ─── Pact definition ──────────────────────────────────────────────────────────

export type AnyRouteValidation = {
  response?: z.ZodType<unknown>;
  request?: z.ZodType<unknown>;
  query?: z.ZodType<QueryParam>;
  params?: z.ZodType<Record<string, unknown>>;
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

// ─── Path parameter extraction ────────────────────────────────────────────────

export type ExtractParams<T extends string> =
  T extends `${string}/:${infer Param}/${infer Rest}`
    ? Param | ExtractParams<`/${Rest}`>
    : T extends `${string}:${infer Param}`
      ? Param
      : never;

export type ExpectedParams<T extends string> = {
  [Key in ExtractParams<T>]: string;
};

// ─── Route options (params / payload / queries) ───────────────────────────────

// biome-ignore lint/complexity/noBannedTypes: needed to find the required keys
type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];
type RequiredOnly<T> = Pick<T, RequiredKeys<T>>;

type HasParams<TPath extends string> = [ExtractParams<TPath>] extends [never]
  ? false
  : true;

type ParamsOption<TPath extends string> =
  HasParams<TPath> extends true
    ? { params: ExpectedParams<TPath> }
    : { params?: never };

type PayloadOption<TPact extends AnyRoutePact> = TPact["method"] extends
  | "post"
  | "patch"
  | "put"
  ? TPact["request"] extends z.ZodType<unknown>
    ? { payload: z.infer<TPact["request"]> }
    : { payload?: never }
  : { payload?: never };

export type QueryOption<TPact extends AnyRoutePact> =
  TPact["query"] extends z.ZodType<infer TQuery>
    ? // biome-ignore lint/complexity/noBannedTypes: only make queries required if one required query exists
      {} extends RequiredOnly<TQuery>
      ? { queries?: TQuery }
      : { queries: TQuery }
    : { queries?: never };

export type RouteOptions<TPact extends AnyRoutePact> = ParamsOption<
  TPact["path"]
> &
  PayloadOption<TPact> &
  QueryOption<TPact>;

export type RouteOptionsRequired<TPact extends AnyRoutePact> =
  // biome-ignore lint/complexity/noBannedTypes: do we have any required types
  {} extends RouteOptions<TPact> ? false : true;

// ─── Inferred response type ───────────────────────────────────────────────────

export type PactResponse<TPact extends AnyRoutePact> =
  TPact extends { response: z.ZodType<unknown> }
    ? z.infer<TPact["response"]>
    : undefined;
