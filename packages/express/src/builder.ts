import {
  type AnyPact,
  type MiddlewareRequirements,
  type MiddlewareRequirementsContext,
  type RequiredBody,
  type RequiredExtensions,
  type RequiredMeta,
  type RequiredParams,
  type RequiredQuery,
  RouterBuilder,
} from "@routepact/core";
import type { RequestHandler } from "express";
import type { ExpressFrameworkContext } from "./types.js";

export function createRouter<TPact extends AnyPact>(pact: TPact) {
  // biome-ignore lint/complexity/noBannedTypes: initial extensions are empty object
  return new RouterBuilder<TPact, {}, ExpressFrameworkContext, RequestHandler>(
    pact,
  );
}

export function defineMiddleware<
  TAdds extends object | void = void,
  TRequirements extends MiddlewareRequirements = {},
>(
  fn: (
    ctx: MiddlewareRequirementsContext<
      ExpressFrameworkContext,
      RequiredExtensions<TRequirements>,
      RequiredParams<TRequirements>,
      RequiredQuery<TRequirements>,
      RequiredBody<TRequirements>,
      RequiredMeta<TRequirements>
    >,
  ) => TAdds | Promise<TAdds>,
): (
  ctx: MiddlewareRequirementsContext<
    ExpressFrameworkContext,
    RequiredExtensions<TRequirements>,
    RequiredParams<TRequirements>,
    RequiredQuery<TRequirements>,
    RequiredBody<TRequirements>,
    RequiredMeta<TRequirements>
  >,
) => TAdds | Promise<TAdds> {
  return fn;
}
