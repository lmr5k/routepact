import type {
  AnyRoutePact,
  ExpectedParams,
  HttpMethod,
  RouteOptions,
  RoutePact,
  RouteValidation,
} from "./types.js";

export function exhaustiveGuard(_value: never): never {
  throw new Error(
    `Reached forbidden guard function with unexpected value: ${JSON.stringify(_value)}`,
  );
}

/**
 * Builds a full endpoint path from a pact, substituting path parameters and
 * appending a query string. Path param values are URL-encoded automatically.
 * Throws if a required path parameter is missing from `options.params`.
 */
export function buildEndpoint<TPact extends AnyRoutePact>(
  pact: TPact,
  options?: RouteOptions<TPact>,
): string {
  const replacedEndpoint = pact.path.replace(/:(\w+)/g, (_match, key) => {
    if (options?.params && key in options.params) {
      return encodeURIComponent(
        options.params[key as keyof ExpectedParams<TPact["path"]>],
      );
    }
    throw new Error(`Missing required path parameter: ${key}`);
  });

  const queryEntries = Object.entries(options?.queries ?? {})
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, String(value)]);

  const queryString = new URLSearchParams(queryEntries).toString();

  return queryString ? `${replacedEndpoint}?${queryString}` : replacedEndpoint;
}

/**
 * Defines a type-safe route pact
 *
 * @example
 * const getUser = createRoutePact({
 *    path: "/users/:id",
 *    method: "get",
 *    validation: {
 *      response: z.object({ id: z.string(), name: z.string() }),
 *      params: z.object({ param: z.string() }),
 *      query: z.object({ query: z.string() }),
 *    },
 * });
 */
export function definePact<
  const TPath extends string,
  TMethod extends HttpMethod,
  TValidation extends RouteValidation<TPath>,
>(
  pact: RoutePact<TPath, TMethod, TValidation>,
): RoutePact<TPath, TMethod, TValidation> {
  return pact;
}
