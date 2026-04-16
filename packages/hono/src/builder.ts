import {
  type AnyPact,
  RouterBuilder,
  type SharedMiddlewareContext,
} from "@routepact/core";
import type { MiddlewareHandler } from "hono";
import type { HonoFrameworkContext } from "./types.js";

export function createRouter<TPact extends AnyPact>(pact: TPact) {
  // biome-ignore lint/complexity/noBannedTypes: initial extensions are empty object
  return new RouterBuilder<TPact, {}, HonoFrameworkContext, MiddlewareHandler>(
    pact,
  );
}

export function defineMiddleware<TAdds extends object>(
  fn: (
    ctx: SharedMiddlewareContext<HonoFrameworkContext>,
  ) => TAdds | Promise<TAdds>,
): (
  ctx: SharedMiddlewareContext<HonoFrameworkContext>,
) => TAdds | Promise<TAdds>;
export function defineMiddleware(
  fn: (
    ctx: SharedMiddlewareContext<HonoFrameworkContext>,
  ) => void | Promise<void>,
): (ctx: SharedMiddlewareContext<HonoFrameworkContext>) => void | Promise<void>;
export function defineMiddleware(
  fn: (ctx: SharedMiddlewareContext<HonoFrameworkContext>) => unknown,
) {
  return fn;
}
