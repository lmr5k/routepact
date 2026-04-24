import {
  type AnyPact,
  type MiddlewareRequirementsContext,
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
  TRequiredExtensions extends Record<string, unknown> = Record<string, unknown>,
  TRequiredParams extends Record<string, string> | never = never,
>(
  fn: (
    ctx: MiddlewareRequirementsContext<
      ExpressFrameworkContext,
      TRequiredExtensions,
      TRequiredParams
    >,
  ) => TAdds | Promise<TAdds>,
): (
  ctx: MiddlewareRequirementsContext<
    ExpressFrameworkContext,
    TRequiredExtensions,
    TRequiredParams
  >,
) => TAdds | Promise<TAdds> {
  return fn;
}
