import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@routepact/core": resolve(__dirname, "packages/core/src/index.ts"),
      "@routepact/server": resolve(__dirname, "packages/server/src/index.ts"),
      "@routepact/client": resolve(__dirname, "packages/client/src/index.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
