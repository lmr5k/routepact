# routepact

Type-safe, spec-driven route pipeline for Express and Hono apps. Define a route once as a pact — the server and client share the same types, schemas, and validation automatically.

## Packages

| Package                                    | Description                                                                |
| ------------------------------------------ | -------------------------------------------------------------------------- |
| [`@routepact/core`](./packages/core)       | Shared types, pact definitions, and utilities                              |
| [`@routepact/express`](./packages/express) | Express adapter — router builder, validation, native middleware support    |
| [`@routepact/hono`](./packages/hono)       | Hono adapter — router builder, validation, native middleware support       |
| [`@routepact/client`](./packages/client)   | fetch-based HTTP client — validates responses against your pact's schemas  |

## How it works

1. **Define a pact** in shared code using `definePact` from `@routepact/core`
2. **Build a router** on the server using `createRouter` and `toExpressRouter` / `toHonoRouter` from an adapter
3. **Call it from the client** using `createClient` from `@routepact/client`

TypeScript enforces that the handler response type, request validation schema, and client return type all stay in sync with the pact. Schemas must implement the [Standard Schema](https://standardschema.dev/) interface — use any compatible library (Zod, Valibot, ArkType, etc.). All validation schemas must describe object types — routepact is opinionated that request bodies, responses, and query parameters are always objects.

Every non-SSE route declares a `response` map keyed by HTTP status code (`{ 200: schema, 404: schema }`), so each status has its own validated body type. The handler return and the client result are a discriminated union over those statuses — narrow on `status` to access the matching `body`. Use `null` for a status that carries no body (e.g. `{ 204: null }`). The client can also be given `defaultResponses` — fallback schemas for statuses shared across your whole API (a common error envelope, `401`, `429`) — so each pact doesn't have to redeclare them.

The pact is also the boundary at runtime for the two inputs it can describe. A route with no `query` schema sees `{}` even if the client sent parameters, and a route with no `request` schema sees `body` as `undefined` even if the client sent a payload — so a payload you never declared can't reach your code by accident. The raw request stays available on the framework object (`ctx.req` / `ctx.c`) when you deliberately want it.

Path parameters are not part of that: a pact declares them through the path string, not a schema, so `params` holds whatever the router matched — percent-decoded, and typed `string`.

Routes marked with `sse: true` become Server-Sent Event endpoints, on `get` or `post`. Instead of `response`, they declare an `events` schema; the handler receives a `sendEvent` function and streams validated events to the client — discriminated union schemas are a natural fit for typed event streams. The client subscribes with `client.stream(...)`, which goes through `fetch` and therefore through the same hooks, headers, and credentials as every other call.

## Installation

```bash
# Core is always required
npm install @routepact/core

# Pick an adapter
npm install @routepact/express express
npm install @routepact/hono hono

# Optional: type-safe client
npm install @routepact/client

# Plus a Standard Schema-compatible validation library
npm install zod    # or valibot, arktype, etc.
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
  afterResponse: [(_req, res) => { if (res.status === 401) logout(); }],
  // Fallback schemas for statuses shared across the whole API, so every
  // pact doesn't have to redeclare them. These widen each result's union.
  defaultResponses: { 500: z.object({ error: z.string() }) },
});

const res = await client.request(UserPacts.getById, { params: { id: "123" } });
// res is a discriminated union over the declared statuses (+ defaultResponses):
//   { status: 200; body: { id: string; name: string } }
// | { status: 404; body: { error: string } }
// | { status: 500; body: { error: string } }
if (res.status === 200) {
  console.log(res.body.name);
}
// A status declared by neither the pact nor defaultResponses throws UnexpectedStatusError.
```

See each package's README for full documentation.
