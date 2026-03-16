import type { ExpectedParams, RouteOptions, RoutePact } from "./types.js";

export function exhaustiveGuard(_value: never): never {
  throw new Error(
    `Reached forbidden guard function with unexpected value: ${JSON.stringify(_value)}`,
  );
}

export function buildEndpoint<TPact extends RoutePact>(
  pact: TPact,
  options?: RouteOptions<TPact>,
): string {
  const replacedEndpoint = pact.path.replace(/:(\w+)/g, (match, key) => {
    if (options?.params && key in options.params) {
      return options.params[key as keyof ExpectedParams<TPact["path"]>];
    }
    return match;
  });

  const queryString = new URLSearchParams(options?.queries).toString();
  return queryString ? `${replacedEndpoint}?${queryString}` : replacedEndpoint;
}
