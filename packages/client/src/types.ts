import type { AnyRoutePact, RouteOptions } from "@routepact/core";
import type { Hooks } from "ky";

export type ClientRequestOptions<TPact extends AnyRoutePact> =
  RouteOptions<TPact> & { hooks?: Hooks };
