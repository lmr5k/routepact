import type { AnyPactRoute, RouteOptions } from "@routepact/core";
import type { Hooks } from "ky";

export type ClientRequestOptions<TPact extends AnyPactRoute> =
  RouteOptions<TPact> & { hooks?: Hooks };
