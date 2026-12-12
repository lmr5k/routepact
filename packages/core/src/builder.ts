import type { Merge } from "./type.utils.js";
import type {
  AnyMiddlewareHandler,
  AnyPact,
  AnyPactRoute,
  BuiltRouter,
  FinalizedRoute,
  HandlerContext,
  InternalMiddlewareHandler,
  MiddlewareContext,
  PactRouteInfo,
  PactRoutesInfo,
  RouteHandlerResult,
} from "./types.js";

export class RouteBuilder<
  TRoute extends AnyPactRoute,
  TExtension extends Record<string, unknown>,
  TFrameworkContext extends object,
  TNativeMiddleware,
  TKey extends string = string,
> {
  _middlewares: AnyMiddlewareHandler<
    TFrameworkContext,
    TNativeMiddleware,
    TExtension,
    TRoute
  >[] = [];

  use<TAdds extends object>(
    fn: (
      ctx: MiddlewareContext<
        TFrameworkContext,
        TExtension,
        TRoute,
        PactRouteInfo<TRoute, TKey>
      >,
    ) => TAdds | Promise<TAdds>,
  ): RouteBuilder<
    TRoute,
    Merge<TExtension, TAdds>,
    TFrameworkContext,
    TNativeMiddleware,
    TKey
  >;

  use(
    fn: (
      ctx: MiddlewareContext<
        TFrameworkContext,
        TExtension,
        TRoute,
        PactRouteInfo<TRoute, TKey>
      >,
    ) => void | Promise<void>,
  ): RouteBuilder<
    TRoute,
    TExtension,
    TFrameworkContext,
    TNativeMiddleware,
    TKey
  >;

  use<TAdds extends object | never>(
    fn: (
      ctx: MiddlewareContext<
        TFrameworkContext,
        TExtension,
        TRoute,
        PactRouteInfo<TRoute, TKey>
      >,
    ) => void | Promise<void> | TAdds | Promise<TAdds>,
  ): RouteBuilder<
    TRoute,
    Merge<TExtension, TAdds>,
    TFrameworkContext,
    TNativeMiddleware,
    TKey
  > {
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: the stored handler drops the key of its route
    const middleware = { type: "internal", fn } as InternalMiddlewareHandler<
      TFrameworkContext,
      TExtension,
      TRoute
    >;
    this._middlewares.push(middleware);
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: same builder, its type gains what the middleware adds
    return this as RouteBuilder<
      TRoute,
      Merge<TExtension, TAdds>,
      TFrameworkContext,
      TNativeMiddleware,
      TKey
    >;
  }

  useNative(
    fn: TNativeMiddleware,
  ): RouteBuilder<
    TRoute,
    TExtension,
    TFrameworkContext,
    TNativeMiddleware,
    TKey
  > {
    this._middlewares.push({ type: "native", fn });
    return this;
  }

  handler(
    fn: (
      ctx: HandlerContext<TRoute, TExtension, TFrameworkContext, TKey>,
    ) => RouteHandlerResult<TRoute> | Promise<RouteHandlerResult<TRoute>>,
  ): FinalizedRoute<TFrameworkContext, TNativeMiddleware, TExtension> {
    return { _middlewares: this._middlewares, _handler: fn };
  }
}

export class RouterBuilder<
  TPact extends AnyPact,
  TExtension extends Record<string, unknown>,
  TFrameworkContext extends object,
  TNativeMiddleware,
> {
  private _middlewares: AnyMiddlewareHandler<
    TFrameworkContext,
    TNativeMiddleware,
    TExtension
  >[] = [];
  private _pact: TPact;

  constructor(pact: TPact) {
    this._pact = pact;
  }

  public use<TAdds extends object>(
    fn: (
      ctx: MiddlewareContext<
        TFrameworkContext,
        TExtension,
        AnyPactRoute,
        PactRoutesInfo<TPact>
      >,
    ) => TAdds | Promise<TAdds>,
  ): RouterBuilder<
    TPact,
    Merge<TExtension, TAdds>,
    TFrameworkContext,
    TNativeMiddleware
  >;

  public use(
    fn: (
      ctx: MiddlewareContext<
        TFrameworkContext,
        TExtension,
        AnyPactRoute,
        PactRoutesInfo<TPact>
      >,
    ) => void,
  ): RouterBuilder<TPact, TExtension, TFrameworkContext, TNativeMiddleware>;

  public use<TAdds extends object | never>(
    fn: (
      ctx: MiddlewareContext<
        TFrameworkContext,
        TExtension,
        AnyPactRoute,
        PactRoutesInfo<TPact>
      >,
    ) => TAdds | Promise<TAdds> | void | Promise<void>,
  ): RouterBuilder<
    TPact,
    Merge<TExtension, TAdds>,
    TFrameworkContext,
    TNativeMiddleware
  > {
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: the stored handler drops the pact it was typed for
    const middleware = { type: "internal", fn } as InternalMiddlewareHandler<
      TFrameworkContext,
      TExtension
    >;
    this._middlewares.push(middleware);

    // biome-ignore lint/nursery/noUnsafeTypeAssertion: same builder, its type gains what the middleware adds
    return this as RouterBuilder<
      TPact,
      Merge<TExtension, TAdds>,
      TFrameworkContext,
      TNativeMiddleware
    >;
  }

  useNative(
    fn: TNativeMiddleware,
  ): RouterBuilder<TPact, TExtension, TFrameworkContext, TNativeMiddleware> {
    this._middlewares.push({ type: "native", fn });
    return this;
  }

  routes(
    handlers: {
      [K in keyof TPact]: (
        route: RouteBuilder<
          TPact[K],
          TExtension,
          TFrameworkContext,
          TNativeMiddleware,
          K & string
        >,
        // biome-ignore lint/suspicious/noExplicitAny: unknown how the route will extend the `extension`
      ) => FinalizedRoute<TFrameworkContext, TNativeMiddleware, any>;
    },
  ): BuiltRouter<TFrameworkContext, TNativeMiddleware, TExtension> {
    const finalizedHandlers = Object.fromEntries(
      Object.entries(handlers).map(([key, factory]) => [
        key,
        factory(new RouteBuilder()),
      ]),
    );

    return {
      pact: this._pact,
      middlewares: this._middlewares,
      handlers: finalizedHandlers,
    };
  }
}
