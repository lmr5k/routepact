import type z from "zod/v4";
import type { ApiResponse } from "./api.js";

export type HttpMethod = "get" | "post" | "patch" | "put" | "delete";

export type RouteValidation = {
  response?: z.ZodType<unknown>;
  request?: z.ZodType<unknown>;
  meta?: z.ZodType<unknown>;
};

export type RouteSpec = {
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

type PayloadOption<TSpec extends RouteSpec> = TSpec["method"] extends
  | "post"
  | "patch"
  | "put"
  ? TSpec["validation"]["request"] extends z.ZodType<unknown>
    ? { payload: z.infer<TSpec["validation"]["request"]> }
    : { payload?: never }
  : { payload?: never };

export type RouteOptions<TSpec extends RouteSpec> = ParamsOption<
  TSpec["path"]
> &
  PayloadOption<TSpec> & {
    queries?: Record<string, string>;
  };

export type RouteOptionsRequired<TSpec extends RouteSpec> =
  TSpec["validation"]["request"] extends z.ZodType<unknown>
    ? true
    : [ExtractParams<TSpec["path"]>] extends [never]
      ? false
      : true;

export type RequestResult<TSpec extends RouteSpec> = ApiResponse<
  TSpec["validation"] extends { response: z.ZodType<unknown> }
    ? z.infer<TSpec["validation"]["response"]>
    : undefined,
  TSpec["validation"] extends {
    response: z.ZodType<unknown>;
    meta: z.ZodType<unknown>;
  }
    ? z.infer<TSpec["validation"]["meta"]>
    : undefined
>;
