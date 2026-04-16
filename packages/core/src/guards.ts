import type { FinalizedRoute } from "./types.js";

export function isFinalizedRoute(
  v: unknown,
): v is FinalizedRoute<object, unknown, Record<string, unknown>> {
  return (
    typeof v === "object" &&
    v !== null &&
    "_middlewares" in v &&
    "_handler" in v
  );
}
