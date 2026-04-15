import { type AnyPact, RouterBuilder } from "@routepact/core";
import type { ExpressFrameworkContext } from "./types.js";

export function createRouter<TPact extends AnyPact>(pactGroup: TPact) {
  // biome-ignore lint/complexity/noBannedTypes: inital extensions are empty object
  return new RouterBuilder<TPact, {}, ExpressFrameworkContext>(pactGroup);
}
