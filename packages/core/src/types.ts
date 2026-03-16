import type z from "zod/v4";
import type { ApiResponse } from "./api.js";

export type HttpMethod = "get" | "post" | "patch" | "put" | "delete";

export type RouteValidation = {
  response?: z.ZodType<unknown>;
  request?: z.ZodType<unknown>;
  meta?: z.ZodType<unknown>;
};

export type RoutePact = {
  path: string;
  method: HttpMethod;
  validation: RouteValidation;
};

export type ExtractParams<T extends string> =
  T extends `${string}/:${infer Param}/${infer Rest}`
    ? Param | ExtractParams<`/${Rest}`>
    : T extends `${string}:${infer Param}`
      ? Param
      : never;

export type ExpectedParams<T extends string> = {
  [Key in ExtractParams<T>]: string;
};

type ParamsOption<TPath extends string> = [ExtractParams<TPath>] extends [never]
  ? { params?: never }
  : { params: ExpectedParams<TPath> };

type PayloadOption<TPact extends RoutePact> = TPact["method"] extends
  | "post"
  | "patch"
  | "put"
  ? TPact["validation"]["request"] extends z.ZodType<unknown>
    ? { payload: z.infer<TPact["validation"]["request"]> }
    : { payload?: never }
  : { payload?: never };

export type RouteOptions<TPact extends RoutePact> = ParamsOption<
  TPact["path"]
> &
  PayloadOption<TPact> & {
    queries?: Record<string, string>;
  };

export type RouteOptionsRequired<TPact extends RoutePact> =
  TPact["validation"]["request"] extends z.ZodType<unknown>
    ? true
    : [ExtractParams<TPact["path"]>] extends [never]
      ? false
      : true;

export type RequestResult<TPact extends RoutePact> = ApiResponse<
  TPact["validation"] extends { response: z.ZodType<unknown> }
    ? z.infer<TPact["validation"]["response"]>
    : undefined,
  TPact["validation"] extends {
    response: z.ZodType<unknown>;
    meta: z.ZodType<unknown>;
  }
    ? z.infer<TPact["validation"]["meta"]>
    : undefined
>;
