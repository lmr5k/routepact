import type { AnyPactRoute, HandlerContext, RouteInfo } from "@routepact/core";
import type { NextFunction, Request, Response } from "express";

// --- Express-specific request/response types -------------------------------------------

export interface RoutePactRequest extends Request {
  /**
   * Internal namespace used by routepact to pass typed data (body, params,
   * query, middleware additions) between middleware and the route handler
   * without polluting the root Express request object.
   */
  _routepact?: {
    params?: Record<string, string>;
    body?: unknown;
    query?: Record<string, unknown>;
    extensions?: Record<string, unknown>;
    route?: RouteInfo;
  };
}

export type RoutePactRequestHandler = (
  req: RoutePactRequest,
  res: Response,
  next: NextFunction,
) => Promise<void> | void;

// --- Framework context (not exported — used only to build the aliases below) ---

export type ExpressFrameworkContext = {
  req: RoutePactRequest;
  res: Response;
  next: NextFunction;
};

export type ExpressHandlerContext<
  TRoute extends AnyPactRoute,
  TExtensions extends Record<string, unknown> = Record<never, never>,
> = HandlerContext<TRoute, TExtensions, ExpressFrameworkContext>;
