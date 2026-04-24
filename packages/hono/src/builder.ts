import {
  type AnyPact,
  type MiddlewareRequirements,
  type MiddlewareRequirementsContext,
  type RequiredExtensions,
  type RequiredParams,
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
  TRequirements extends MiddlewareRequirements = {},
>(
  fn: (
    ctx: MiddlewareRequirementsContext<
      HonoFrameworkContext,
      RequiredExtensions<TRequirements>,
      RequiredParams<TRequirements>
    >,
  ) => TAdds | Promise<TAdds>,
): (
  ctx: MiddlewareRequirementsContext<
    HonoFrameworkContext,
    RequiredExtensions<TRequirements>,
    RequiredParams<TRequirements>
  >,
) => TAdds | Promise<TAdds> {
  return fn;
}
