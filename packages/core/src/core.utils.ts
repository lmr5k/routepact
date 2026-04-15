import type { AnyPact } from "./types.js";

export function definePact<const T extends AnyPact>(group: T): T {
  return group;
}

export function exhaustiveGuard(_value: never): never {
  throw new Error(
    `Reached forbidden guard function with unexpected value: ${JSON.stringify(_value)}`,
  );
}
