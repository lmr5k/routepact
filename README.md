# routeweave

Type-safe, spec-driven route pipeline for Express + ky apps. Define a route once as a spec — the server and client share the same types, schemas, and validation automatically.

## Packages

| Package | Description |
|---|---|
| [`@routeweave/core`](./packages/core) | Shared types, route spec definitions, and utilities |
| [`@routeweave/server`](./packages/server) | Express adapter — endpoint builders, validation middleware, router setup |
| [`@routeweave/client`](./packages/client) | ky-based HTTP client — validates responses against your spec's Zod schemas |

## How it works

1. **Define a spec** in shared code using `@routeweave/core` types
2. **Register it on the server** using `createEndpoint` and `createRouter` from `@routeweave/server`
3. **Call it from the client** using `createRequest` from `@routeweave/client`

TypeScript enforces that the handler response type, request validation schema, and client return type all stay in sync with the spec.

## Installation

```bash
# Install the packages you need
npm install @routeweave/core zod
npm install @routeweave/server express
npm install @routeweave/client ky
```

## Quick example

```ts
// shared/specs/user.spec.ts
import { z } from "zod";
import type { RouteSpec } from "@routeweave/core";

export const UserSpecs = {
  getById: {
    method: "get",
    path: "/users/:id",
    validation: {
      response: z.object({ id: z.string(), name: z.string() }),
    },
  },
  create: {
    method: "post",
    path: "/users",
    validation: {
      request: z.object({ name: z.string() }),
      response: z.object({ id: z.string(), name: z.string() }),
    },
  },
} satisfies Record<string, RouteSpec>;
```

```ts
// server — register the endpoint
import { createEndpoint, createRouter } from "@routeweave/server";
import { UserSpecs } from "../shared/specs/user.spec";

const getUserById = createEndpoint({
  spec: UserSpecs.getById,
  handler: (req, res) => {
    res.json({ resource: { id: req.params.id, name: "Alice" } });
  },
});

export const userRouter = createRouter({
  version: 1,
  routeGroups: [{ endpoints: [getUserById] }],
});
```

```ts
// client — call it with full type safety
import { createRequest } from "@routeweave/client";
import ky from "ky";
import { UserSpecs } from "../shared/specs/user.spec";

const request = createRequest(ky, "https://api.example.com");

const { resource: user } = await request(UserSpecs.getById, {
  params: { id: "123" },
});
// user is typed as { id: string; name: string }
```

See each package's README for full documentation.

## Publishing to npm

### Prerequisites

1. **npm account** — create one at [npmjs.com](https://www.npmjs.com) if you don't have one.
2. **Log in** from the terminal:
   ```bash
   npm login
   ```
   Follow the prompts (username, password, OTP if 2FA is enabled).

### First-time publish

Run this from the `routeweave/` directory:

```bash
npm run publish:all
```

This builds and publishes the three packages in the correct order (`core` first, then `server` and `client` which depend on it).

### Updating a version

Before publishing a new version, bump the version field in the relevant `package.json` file(s). All three packages are versioned independently, but it is easiest to keep them in sync.

```bash
# from routeweave/
npm -w @routeweave/core version patch       # 0.1.0 → 0.1.1
npm -w @routeweave/server version patch
npm -w @routeweave/client version patch
```

Then publish as normal:

```bash
npm run publish:all
```

### Dry run (verify without publishing)

To see exactly what files would be uploaded without actually publishing:

```bash
npm -w @routeweave/core publish --dry-run
npm -w @routeweave/server publish --dry-run
npm -w @routeweave/client publish --dry-run
```

Each package should list `dist/` contents plus `package.json` and `README.md`, and report `public access`.
