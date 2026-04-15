import type { AnyPactRoute, ExpectedParams, RouteOptions } from "./types.js";

export function buildEndpointUrl<TRoute extends AnyPactRoute>(
  pact: TRoute,
  options?: RouteOptions<TRoute>,
): string {
  const replacedEndpoint = pact.path.replace(/:(\w+)/g, (_match, key) => {
    if (options?.params && key in options.params) {
      return encodeURIComponent(
        options.params[key as keyof ExpectedParams<TRoute["path"]>],
      );
    }
    throw new Error(`Missing required path parameter: ${key}`);
  });

  const queryEntries = Object.entries(options?.query ?? {})
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, String(value)]);

  const queryString = new URLSearchParams(queryEntries).toString();

  return queryString ? `${replacedEndpoint}?${queryString}` : replacedEndpoint;
}
