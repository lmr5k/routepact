# routepact

Define routes once and share their types and validation between Express or Hono servers and a `fetch` client.

## Packages

| Package                                    | Description                                                               |
| ------------------------------------------ | ------------------------------------------------------------------------- |
| [`@routepact/core`](./packages/core)       | Shared types, pact definitions, and utilities                             |
| [`@routepact/express`](./packages/express) | Express adapter — router builder, validation, native middleware support   |
| [`@routepact/hono`](./packages/hono)       | Hono adapter — router builder, validation, native middleware support      |
| [`@routepact/client`](./packages/client)   | fetch-based HTTP client — validates responses against your pact's schemas |

## How it works

1. **Define a pact** in shared code using `definePact` from `@routepact/core`
2. **Build a router** on the server using `createRouter` and `toExpressRouter` / `toHonoRouter` from an adapter
3. **Call it from the client** using `createClient` from `@routepact/client`

Pacts use object schemas from any [Standard Schema](https://standardschema.dev/) library, such as Zod, Valibot, or ArkType. TypeScript checks handlers and client calls against the pact.

HTTP routes declare a `response` schema for each status. Narrow on `status` to access its typed `body`; use `null` for a bodyless status. Client `defaultResponses` cover statuses shared across routes.

Handlers return what a response or event schema accepts, clients receive what it produces. A schema that transforms, say a `Date` into an ISO string, takes the `Date` in the handler and gives the client the string. `z.coerce` and `z.preprocess` accept anything, so the handler may return anything there.

Undeclared query parameters and request bodies do not reach handlers. Path parameters come from the route path. The raw request remains available through `ctx.req` or `ctx.c`.

SSE routes use `sse: true` and an `events` schema. Handlers send validated events with `sendEvent`; clients subscribe with `client.stream(...)`.

Routes can carry a `description` and a `meta` field for your own data, such as the access level a route needs. `createPactDefinition` makes a typed `meta` required on every route of a pact. Middleware and handlers see the matched route, including its `meta`, as `ctx.route`; native middleware reads it with `getRoute`.

## Installation

```bash
npm install @routepact/core

# Pick one adapter
npm install @routepact/express express
# or
npm install @routepact/hono hono

# Optional client
npm install @routepact/client

# Add a Standard Schema library
npm install zod
```

## Quick example

```ts
// shared/pacts/user.pact.ts
import { definePact } from "@routepact/core";
import { z } from "zod";

export const UserPacts = definePact({
  getById: {
    method: "get",
    path: "/users/:id",
    response: {
      200: z.object({ id: z.string(), name: z.string() }),
      404: z.object({ error: z.string() }),
    },
  },
  create: {
    method: "post",
    path: "/users",
    request: z.object({ name: z.string() }),
    response: { 201: z.object({ id: z.string(), name: z.string() }) },
  },
});
```

```ts
// server (Express)
import { createRouter, toExpressRouter } from "@routepact/express";
import { UserPacts } from "../shared/pacts/user.pact";
import express from "express";

const built = createRouter(UserPacts).routes({
  getById: (route) =>
    route.handler(({ params }) => ({
      status: 200,
      body: { id: params.id, name: "Alice" },
    })),
  create: (route) =>
    route.handler(({ body }) => ({
      status: 201,
      body: { id: "1", name: body.name },
    })),
});

const app = express();
app.use(express.json());
app.use(toExpressRouter(built));
app.listen(3000);
```

```ts
// client
import { createClient } from "@routepact/client";
import { UserPacts } from "../shared/pacts/user.pact";
import { z } from "zod";

const client = createClient("https://api.example.com", {
  fetchInit: { credentials: "include" },
  afterResponse: [
    (_req, res) => {
      if (res.status === 401) logout();
    },
  ],
  defaultResponses: { 500: z.object({ error: z.string() }) },
});

const res = await client.request(UserPacts.getById, { params: { id: "123" } });
// res is a union of pact and default statuses:
//   { status: 200; body: { id: string; name: string } }
// | { status: 404; body: { error: string } }
// | { status: 500; body: { error: string } }
if (res.status === 200) {
  console.log(res.body.name);
}
// Other statuses throw UnexpectedStatusError.
```

See the package READMEs for API details.
