import type { AnyPactRoute, HandlerContext } from "@routepact/core";
import type { Context } from "hono";

export type HonoFrameworkContext = { c: Context };

export type HonoHandlerContext<
  TRoute extends AnyPactRoute,
  TExtensions extends Record<string, unknown> = Record<never, never>,
> = HandlerContext<TRoute, TExtensions, HonoFrameworkContext>;
