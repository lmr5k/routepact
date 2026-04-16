import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@routepact/core": resolve(__dirname, "../packages/core/src/index.ts"),
      "@routepact/express": resolve(
        __dirname,
        "../packages/express/src/index.ts",
      ),
      "@routepact/hono": resolve(
        __dirname,
        "../packages/hono/src/index.ts",
      ),
      "@routepact/client": resolve(
        __dirname,
        "../packages/client/src/index.ts",
      ),
    },
  },
  test: {
    include: ["./**/*.test.ts"],
    environment: "node",
  },
});
