import type z from "zod/v4";

export interface ApiResponse<TResource, TMeta = undefined> {
  resource: TResource;
  meta?: TMeta;
  message?: string;
}

export interface ApiRequest<TResource> {
  resource: TResource;
}

export type QueryParam = Record<string, string | number | boolean | undefined>;
export type HttpMethod = "get" | "post" | "patch" | "put" | "delete";

export type AnyRouteValidation = {
  response?: z.ZodType<unknown>;
  request?: z.ZodType<unknown>;
  meta?: z.ZodType<unknown>;
  query?: z.ZodType<QueryParam>;
  params?: z.ZodType<Record<string, string>>;
};

export type RouteValidation<TPath extends string> = AnyRouteValidation &
  ([ExtractParams<TPath>] extends [never]
    ? { params?: never }
    : { params: z.ZodType<ExpectedParams<TPath>> });

export type RoutePact<
  TPath extends string,
  TMethod extends HttpMethod,
  TValidation extends AnyRouteValidation,
> = {
  path: TPath;
  method: TMethod;
} & TValidation;

export type AnyRoutePact = RoutePact<string, HttpMethod, AnyRouteValidation>;

export type ExtractParams<T extends string> =
  T extends `${string}/:${infer Param}/${infer Rest}`
    ? Param | ExtractParams<`/${Rest}`>
    : T extends `${string}:${infer Param}`
      ? Param
      : never;

export type ExpectedParams<T extends string> = {
  [Key in ExtractParams<T>]: string;
};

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

export type PactResponse<TPact extends AnyRoutePact> = ApiResponse<
  TPact extends { response: z.ZodType<unknown> }
    ? z.infer<TPact["response"]>
    : undefined,
  TPact extends { response: z.ZodType<unknown>; meta: z.ZodType<unknown> }
    ? z.infer<TPact["meta"]>
    : undefined
>;

type RequiredKeys<T> = {
  // biome-ignore lint/complexity/noBannedTypes: needed to find the required keys
  [K in keyof T]-?: {} extends Pick<T, K> ? never : K;
}[keyof T];

type RequiredOnly<T> = Pick<T, RequiredKeys<T>>;
