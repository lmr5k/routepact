import type { AnyPact, PactWithMeta } from "./types.js";

export function definePact<const T extends AnyPact>(group: T): T {
  return group;
}

/** Returns a `definePact` whose routes must declare a `meta` of type `TMeta`. */
export function createPactDefinition<TMeta>() {
  return <const T extends PactWithMeta<TMeta>>(group: T): T => group;
}

export function exhaustiveGuard(_value: never): never {
  throw new Error(
    `Reached forbidden guard function with unexpected value: ${JSON.stringify(_value)}`,
  );
}
