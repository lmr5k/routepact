import type { AnyPactRoute, RouteOptions } from "@routepact/core";

export type BeforeRequestHook = (
  request: Request,
) => Request | void | Promise<Request> | Promise<void>;

export type AfterResponseHook = (
  request: Request,
  response: Response,
) => Response | void | Promise<Response> | Promise<void>;

export interface FetchHooks {
  beforeRequest?: BeforeRequestHook[];
  afterResponse?: AfterResponseHook[];
}

export interface RequestConfig extends FetchHooks {
  /** Forwarded verbatim to every fetch call — use for credentials, mode, cache, etc. */
  fetchInit?: Omit<RequestInit, "method" | "body" | "headers">;
}

export type ClientRequestOptions<TPact extends AnyPactRoute> =
  RouteOptions<TPact>;
