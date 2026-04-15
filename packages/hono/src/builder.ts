import { type AnyPact, RouterBuilder } from "@routepact/core";
import type { HonoFrameworkContext } from "./types.js";

export function createRouter<TPact extends AnyPact>(pactGroup: TPact) {
  // biome-ignore lint/complexity/noBannedTypes: initial extensions are empty object
  return new RouterBuilder<TPact, {}, HonoFrameworkContext>(pactGroup);
}
