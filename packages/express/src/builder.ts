import {
  createRouter as _createRouter,
  defineMiddleware as _defineMiddleware,
  type AnyPact,
} from "@routepact/core";
import type { ExpressFrameworkContext } from "./types.js";

export const createRouter = <TPact extends AnyPact>(pact: TPact) =>
  _createRouter<TPact, ExpressFrameworkContext>(pact);

export const defineMiddleware = _defineMiddleware<ExpressFrameworkContext>();
