import {
  type AnyPact,
  type MiddlewareRequirementsContext,
  RouterBuilder,
} from "@routepact/core";
import type { MiddlewareHandler } from "hono";
import type { HonoFrameworkContext } from "./types.js";

export function createRouter<TPact extends AnyPact>(pact: TPact) {
  // biome-ignore lint/complexity/noBannedTypes: initial extensions are empty object
  return new RouterBuilder<TPact, {}, HonoFrameworkContext, MiddlewareHandler>(
    pact,
  );
}

export function defineMiddleware<
  TAdds extends object | void = void,
  TRequiredExtensions extends Record<string, unknown> = Record<string, unknown>,
  TRequiredParams extends Record<string, string> | never = never,
>(
  fn: (
    ctx: MiddlewareRequirementsContext<
      HonoFrameworkContext,
      TRequiredExtensions,
      TRequiredParams
    >,
  ) => TAdds | Promise<TAdds>,
): (
  ctx: MiddlewareRequirementsContext<
    HonoFrameworkContext,
    TRequiredExtensions,
    TRequiredParams
  >,
) => TAdds | Promise<TAdds> {
  return fn;
}
