import {
  type AnyPact,
  RouterBuilder,
  type SharedMiddlewareContext,
} from "@routepact/core";
import type { RequestHandler } from "express";
import type { ExpressFrameworkContext } from "./types.js";

export function createRouter<TPact extends AnyPact>(pact: TPact) {
  // biome-ignore lint/complexity/noBannedTypes: initial extensions are empty object
  return new RouterBuilder<TPact, {}, ExpressFrameworkContext, RequestHandler>(
    pact,
  );
}

export function defineMiddleware<TAdds extends object>(
  fn: (
    ctx: SharedMiddlewareContext<ExpressFrameworkContext>,
  ) => TAdds | Promise<TAdds>,
): (
  ctx: SharedMiddlewareContext<ExpressFrameworkContext>,
) => TAdds | Promise<TAdds>;
export function defineMiddleware(
  fn: (
    ctx: SharedMiddlewareContext<ExpressFrameworkContext>,
  ) => void | Promise<void>,
): (
  ctx: SharedMiddlewareContext<ExpressFrameworkContext>,
) => void | Promise<void>;
export function defineMiddleware(
  fn: (ctx: SharedMiddlewareContext<ExpressFrameworkContext>) => unknown,
) {
  return fn;
}
