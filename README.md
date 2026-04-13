# routepact

Type-safe, spec-driven route pipeline for Express + ky apps. Define a route once as a pact - the server and client share the same types, schemas, and validation automatically.

## Packages

| Package                                    | Description                                                                |
| ------------------------------------------ | -------------------------------------------------------------------------- |
| [`@routepact/core`](./packages/core)       | Shared types, pact definitions, and utilities                              |
| [`@routepact/express`](./packages/express) | Express adapter - endpoint builders, validation middleware, router setup   |
| [`@routepact/client`](./packages/client)   | ky-based HTTP client - validates responses against your pact's schemas     |

## How it works

1. **Define a pact** in shared code using `definePact` from `@routepact/core`
2. **Register it on the server** using `defineEndpoint` and `createRouter` from `@routepact/express`
3. **Call it from the client** using `createRequest` from `@routepact/client`

TypeScript enforces that the handler response type, request validation schema, and client return type all stay in sync with the pact. Schemas must implement the [Standard Schema](https://standardschema.dev/) interface - use any compatible library (Zod, Valibot, ArkType, etc.). All validation schemas must describe object types - routepact is opinionated that request bodies, responses, and query parameters are always objects.

## Installation

```bash
# Install the packages you need
npm install @routepact/core
npm install @routepact/express express
npm install @routepact/client ky

# Plus a Standard Schema-compatible validation library
npm install zod    # or valibot, arktype, etc.
```

## Quick example

```ts
// shared/pacts/user.pact.ts
import { z } from "zod";
import { definePact, definePactGroup } from "@routepact/core";

export const UserPacts = definePactGroup({
  getById: definePact({
    method: "get",
    path: "/users/:id",
    response: z.object({ id: z.string(), name: z.string() }),
  }),
  create: definePact({
    method: "post",
    path: "/users",
    request: z.object({ name: z.string() }),
    response: z.object({ id: z.string(), name: z.string() }),
  }),
});
```

```ts
// server - register the endpoints
import { createRouter, defineRouteGroup } from "@routepact/express";
import { UserPacts } from "../shared/pacts/user.pact";

export const userRouter = createRouter({
  basePath: "/api/v1",
  routeGroups: [
    defineRouteGroup(UserPacts, (on) => ({
      getById: on.getById({
        handler: ({ params }) => {
          // params is typed as { id: string }
          return { id: params.id, name: "Alice" };
        },
      }),
      create: on.create({
        handler: ({ body }) => {
          // body is typed as { name: string }
          return { id: "1", name: body.name };
        },
      }),
    })),
  ],
});
```

```ts
// client - call it with full type safety
import { createRequest } from "@routepact/client";
import ky from "ky";
import { UserPacts } from "../shared/pacts/user.pact";

const request = createRequest(ky, "https://api.example.com");

const user = await request(UserPacts.getById, { params: { id: "123" } });
// user is typed as { id: string; name: string }
```

See each package's README for full documentation.
