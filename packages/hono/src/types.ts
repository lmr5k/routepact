import type { Context } from "hono";

export type HonoFrameworkContext = { c: Context };

export type Logger = Pick<Console, "error">;

export interface RouterOptions {
  logger?: Logger;
}
