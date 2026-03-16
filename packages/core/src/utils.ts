import type { ExpectedParams, RouteOptions, RouteSpec } from "./types.js";

export function exhaustiveGuard(_value: never): never {
  throw new Error(
    `Reached forbidden guard function with unexpected value: ${JSON.stringify(_value)}`,
  );
}

export function buildEndpoint<TSpec extends RouteSpec>(
  spec: TSpec,
  options?: RouteOptions<TSpec>,
): string {
  const replacedEndpoint = spec.path.replace(/:(\w+)/g, (match, key) => {
    if (options?.params && key in options.params) {
      return options.params[key as keyof ExpectedParams<TSpec["path"]>];
    }
    return match;
  });

  const queryString = new URLSearchParams(options?.queries).toString();
  return queryString ? `${replacedEndpoint}?${queryString}` : replacedEndpoint;
}
