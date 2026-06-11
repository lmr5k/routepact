import type {
  AnyPactRoute,
  ResponseSchemaMap,
  RouteEvent,
  RouteOptions,
  RouteOptionsRequired,
} from "@routepact/core";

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

export interface RequestConfig<TDefaultResponse extends ResponseSchemaMap>
  extends FetchHooks {
  /** Forwarded verbatim to every fetch call — use for credentials, mode, cache, etc. */
  fetchInit?: Omit<RequestInit, "method" | "body" | "headers">;
  /** Default response schemas, which are used if the returned status has no corresponding response-schema in the pact */
  defaultResponses?: TDefaultResponse;
}
