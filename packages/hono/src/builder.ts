import {
  createRouter as _createRouter,
  defineMiddleware as _defineMiddleware,
  type AnyPact,
} from "@routepact/core";
import type { MiddlewareHandler } from "hono";
import type { HonoFrameworkContext } from "./types.js";

export const createRouter = <TPact extends AnyPact>(pact: TPact) =>
  _createRouter<TPact, HonoFrameworkContext, MiddlewareHandler>(pact);

export const defineMiddleware = _defineMiddleware<HonoFrameworkContext>();
