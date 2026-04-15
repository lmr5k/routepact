import type { Merge } from "./type.utils.js";
import type {
  AnyPact,
  AnyPactRoute,
  BuiltRouter,
  FinalizedRoute,
  HandlerContext,
  MiddlewareContext,
  MiddlewareHandler,
  RouteHandlerResult,
} from "./types.js";

export class RouteBuilder<
  TRoute extends AnyPactRoute,
  TExtension extends Record<string, unknown>,
  TFrameworkCtx,
> {
  _middlewares: MiddlewareHandler<TExtension, TFrameworkCtx, TRoute>[] = [];

  use<TAdds extends object>(
    fn: (
      ctx: MiddlewareContext<TFrameworkCtx, TExtension, TRoute>,
    ) => TAdds | Promise<TAdds>,
  ): RouteBuilder<TRoute, Merge<TExtension, TAdds>, TFrameworkCtx>;

  use(
    fn: (
      ctx: MiddlewareContext<TFrameworkCtx, TExtension, TRoute>,
    ) => void | Promise<void>,
  ): RouteBuilder<TRoute, TExtension, TFrameworkCtx>;

  use<TAdds extends object | never>(
    fn: (
      ctx: MiddlewareContext<TFrameworkCtx, TExtension, TRoute>,
    ) => void | Promise<void> | TAdds | Promise<TAdds>,
  ): RouteBuilder<TRoute, Merge<TExtension, TAdds>, TFrameworkCtx> {
    this._middlewares.push(fn);
    return this as RouteBuilder<
      TRoute,
      Merge<TExtension, TAdds>,
      TFrameworkCtx
    >;
  }

  handler(
    fn: (
      ctx: HandlerContext<TRoute, TExtension, TFrameworkCtx>,
    ) => RouteHandlerResult<TRoute> | Promise<RouteHandlerResult<TRoute>>,
  ): FinalizedRoute<TFrameworkCtx, TExtension> {
    return { _middlewares: this._middlewares, _handler: fn };
  }
}

export class RouterBuilder<
  TPact extends AnyPact,
  TExtension extends Record<string, unknown>,
  TFrameworkContext extends object = object,
> {
  private _middlewares: MiddlewareHandler<TExtension, TFrameworkContext>[] = [];
  private _pact: TPact;

  constructor(pact: TPact) {
    this._pact = pact;
  }

  public use<TAdds extends object>(
    fn: (
      ctx: MiddlewareContext<TFrameworkContext, TExtension>,
    ) => TAdds | Promise<TAdds>,
  ): RouterBuilder<TPact, Merge<TExtension, TAdds>, TFrameworkContext>;

  public use(
    fn: (ctx: MiddlewareContext<TFrameworkContext, TExtension>) => void,
  ): RouterBuilder<TPact, TExtension, TFrameworkContext>;

  public use<TAdds extends object | never>(
    fn: (
      ctx: MiddlewareContext<TFrameworkContext, TExtension>,
    ) => TAdds | Promise<TAdds> | void | Promise<void>,
  ): RouterBuilder<TPact, Merge<TExtension, TAdds>, TFrameworkContext> {
    this._middlewares.push(fn);

    return this as RouterBuilder<
      TPact,
      Merge<TExtension, TAdds>,
      TFrameworkContext
    >;
  }

  routes(
    handlers: {
      [K in keyof TPact]: (
        r: RouteBuilder<TPact[K], TExtension, TFrameworkContext>,
        // biome-ignore lint/suspicious/noExplicitAny: unknown how the route will extend the `extension`
      ) => FinalizedRoute<TFrameworkContext, any>;
    },
  ): BuiltRouter<TFrameworkContext, TExtension> {
    const finalizedHandlers = Object.fromEntries(
      Object.entries(handlers).map(([key, factory]) => [
        key,
        factory(new RouteBuilder()),
      ]),
    );

    return {
      pact: this._pact,
      _middlewares: this._middlewares,
      _handlers: finalizedHandlers,
    } as BuiltRouter<TFrameworkContext, TExtension>;
  }
}
