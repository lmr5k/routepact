import type { AnyPactRoute, ExpectedParams, RouteOptions } from "./types.js";

export function buildEndpointUrl<TRoute extends AnyPactRoute>(
  pact: TRoute,
  options?: RouteOptions<TRoute>,
): string {
  const replacedEndpoint = pact.path.replace(/:(\w+)/g, (_match, key) => {
    if (!options?.params || !(key in options.params)) {
      throw new Error(`Missing required path parameter: ${key}`);
    }

    const value = options.params[key as keyof ExpectedParams<TRoute["path"]>];
    const encoded = encodeURIComponent(value);

    if (encoded === "" || encoded === "." || encoded === "..") {
      throw new Error(
        `Invalid path parameter "${key}": ${JSON.stringify(value)} is not an addressable path segment. ` +
          `The URL parser resolves it away, so the request would not go to ${pact.path}.`,
      );
    }

    return encoded;
  });

  // Array values are sent as a repeated key (`?tags=a&tags=b`) rather than
  // stringified into a single comma-joined value.
  const queryEntries = Object.entries(options?.query ?? {})
    .filter(([, value]) => value !== undefined)
    .flatMap(([key, value]): [string, string][] =>
      Array.isArray(value)
        ? value
            .filter((item) => item !== undefined)
            .map((item) => [key, String(item)])
        : [[key, String(value)]],
    );

  const queryString = new URLSearchParams(queryEntries).toString();

  return queryString ? `${replacedEndpoint}?${queryString}` : replacedEndpoint;
}
