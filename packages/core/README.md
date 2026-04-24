# @routepact/core

Shared types and utilities for defining type-safe route pacts. This package is the contract between your server and client — import it in shared code that both sides depend on.

## Installation

```bash
npm install @routepact/core
```

You also need a schema library that implements the [Standard Schema](https://standardschema.dev/) interface (e.g. Zod, Valibot, ArkType). Examples below use Zod but any Standard Schema-compatible library works.

```bash
npm install zod    # or valibot, arktype, etc.
```

## Defining a pact

`definePact` takes an object where each key is a route name and each value is a route definition with a `path`, `method`, and optional validation schemas.

```ts
import { definePact } from "@routepact/core";
import { z } from "zod";

export const PostPacts = definePact({
  list: {
    method: "get",
    path: "/posts",
    response: z.object({
      items: z.object({ id: z.string(), title: z.string() }).array(),
      total: z.number(),
    }),
    query: z.object({
      page: z.string().optional(),
      limit: z.string().optional(),
    }),
  },
  getById: {
    method: "get",
    path: "/posts/:id",
    response: z.object({ id: z.string(), title: z.string(), body: z.string() }),
  },
  create: {
    method: "post",
    path: "/posts",
    request: z.object({ title: z.string(), body: z.string() }),
    response: z.object({ id: z.string(), title: z.string(), body: z.string() }),
  },
  update: {
    method: "patch",
    path: "/posts/:id",
    request: z.object({ title: z.string().optional(), body: z.string().optional() }),
    response: z.object({ id: z.string(), title: z.string(), body: z.string() }),
  },
  delete: {
    method: "delete",
    path: "/posts/:id",
  },
});
```

## Validation schemas

| Field      | Required for                    | Description                                                         |
| ---------- | ------------------------------- | ------------------------------------------------------------------- |
| `request`  | Only for `post`, `patch`, `put` | Object schema for the request body on the server                    |
| `response` | Optional                        | Object schema for the response body (or SSE event shape)            |
| `query`    | Optional                        | Object schema for query parameters — typed on both server and client |

All validation schemas must describe object types (e.g. `z.object(...)` in Zod). Primitive or array schemas are not supported at the pact level.

## Server-Sent Events (SSE)

Add `sse: true` to a route definition to mark it as a streaming endpoint. The server adapter will set up the SSE response and inject a `sendEvent` function into the handler context. A discriminated union is the natural `response` schema for SSE, letting you send different event shapes in a single stream:

```ts
export const NotificationPacts = definePact({
  stream: {
    method: "get",
    path: "/notifications/:userId",
    sse: true,
    response: z.discriminatedUnion("type", [
      z.object({ type: z.literal("message"), text: z.string() }),
      z.object({ type: z.literal("ping"), timestamp: z.number() }),
    ]),
  },
});
```

The handler return type becomes `void` for SSE routes — use `sendEvent` instead of returning `{ status, body }`. See the adapter READMEs for the full handler example and connection lifetime details.

## Path parameters

Parameters in the path (`:param`) are extracted as a type-safe object. The server adapter automatically populates `params` and types it as `{ [key: string]: string }` based on the path string — no schema needed.

```ts
// TypeScript requires params when the path has parameters
await request(PostPacts.getById, { params: { id: "abc" } });

// TypeScript forbids params when there are none
await request(PostPacts.list);
```

On the server, `ctx.params` is typed as `{ id: string }` when the path is `/posts/:id`.

## Query parameters

Add a `query` schema to make query parameters type-safe on both server and client. If any field in the schema is required, TypeScript will require the `query` option at the call site:

```ts
const list = {
  method: "get",
  path: "/posts",
  query: z.object({ page: z.string().optional(), sort: z.string() }), // sort is required
};

// TypeScript requires query.sort
await request(PostPacts.list, { query: { sort: "createdAt" } });
```

## Validation errors

| Error class               | Status | When                                          |
| ------------------------- | ------ | --------------------------------------------- |
| `RequestValidationError`  | 400    | Request body or query fails schema validation |
| `ResponseValidationError` | 500    | Response body fails schema validation         |

Both extend `ValidationError` and expose a `cause` property with the Standard Schema issues array.

## Type reference

| Type                            | Description                                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `AnyPact`                       | `Record<string, AnyPactRoute>` — a map of named route definitions                                   |
| `AnyPactRoute`                  | Widened route type — `PactRoute<string, HttpMethod, AnyRouteValidation>`                             |
| `PactRoute`                     | Generic type for a single route definition                                                           |
| `AnyRouteValidation`            | The set of optional Standard Schema-compatible schemas that can be attached to a route               |
| `HttpMethod`                    | `"get" \| "post" \| "patch" \| "put" \| "delete"`                                                   |
| `BuiltRouter`                   | The result of calling `.routes()` on a `RouterBuilder` — passed to `toExpressRouter` / `toHonoRouter` |
| `FinalizedRoute`                | The result of calling `.handler()` on a `RouteBuilder`                                               |
| `MiddlewareContext`             | Context object passed to `.use()` callbacks — includes `params`, `query`, `body`, `extensions`, plus framework properties |
| `MiddlewareRequirementsContext` | Context type used by `defineMiddleware` — narrows `extensions` and optionally adds `params` based on declared requirements |
| `HandlerContext`                | Context object passed to `.handler()` callbacks — same shape as `MiddlewareContext`, plus `sendEvent` (typed to the `response` schema) when `sse: true` |
| `RouteHandlerResult`            | Return type of a handler function — `{ status: number; body: RouteResponse<TPact, undefined> }` for regular routes, `void` for SSE routes |
| `RouteRequest<TPact>`           | Inferred output type of the request schema — `never` if the pact has no `request` schema            |
| `RouteParams<TPact>`            | Inferred path parameter record — `never` if the path has no `:param` segments                       |
| `RouteQuery<TPact>`             | Inferred output type of the query schema — `never` if the pact has no `query` schema                |
| `RouteResponse<TPact>`          | Inferred output type of the response schema — falls back to a configurable default if absent         |
| `ExtractParams<TPath>`          | Extracts parameter names from a path string                                                          |
| `ExpectedParams<TPath>`         | Maps extracted param names to `string` values                                                        |
| `RouteOptions<TRoute>`          | Inferred call-site options (`params`, `payload`, `query`) for the client                             |
| `ValidationError`               | Base class for all validation errors — has `status` and `cause: StandardSchemaV1.Issue[]`            |
| `RequestValidationError`        | Extends `ValidationError` — thrown on bad request body or query (400)                               |
| `ResponseValidationError`       | Extends `ValidationError` — thrown on bad response body (500)                                       |
