# @routeweave/core

Shared types and utilities for defining type-safe route specs. This package is the contract between your server and client — import it in shared code that both sides depend on.

## Installation

```bash
npm install @routeweave/core zod
```

## Defining a route spec

A `RouteSpec` describes a single endpoint: its path, HTTP method, and optional Zod schemas for request body, response body, and response metadata.

```ts
import { z } from "zod";
import type { RouteSpec } from "@routeweave/core";

export const PostSpecs = {
  list: {
    method: "get",
    path: "/posts",
    validation: {
      response: z.object({ id: z.string(), title: z.string() }).array(),
      meta: z.object({ total: z.number(), page: z.number() }),
    },
  },
  getById: {
    method: "get",
    path: "/posts/:id",
    validation: {
      response: z.object({ id: z.string(), title: z.string(), body: z.string() }),
    },
  },
  create: {
    method: "post",
    path: "/posts",
    validation: {
      request: z.object({ title: z.string(), body: z.string() }),
      response: z.object({ id: z.string(), title: z.string(), body: z.string() }),
    },
  },
  update: {
    method: "patch",
    path: "/posts/:id",
    validation: {
      request: z.object({ title: z.string().optional(), body: z.string().optional() }),
      response: z.object({ id: z.string(), title: z.string(), body: z.string() }),
    },
  },
  delete: {
    method: "delete",
    path: "/posts/:id",
    validation: {},
  },
} satisfies Record<string, RouteSpec>;
```

Using `satisfies Record<string, RouteSpec>` lets TypeScript keep the literal types (exact path strings, exact method literals) while still validating the shape.

## Validation rules

| Field | Required | Description |
|---|---|---|
| `validation.request` | Only for `post`, `patch`, `put` | Zod schema for `req.body.resource` |
| `validation.response` | Optional | Zod schema for `res.json({ resource: ... })` |
| `validation.meta` | Optional | Zod schema for `res.json({ meta: ... })` |

## Path parameters

Parameters in the path are extracted as a type-safe object. If a path contains `:id`, the `params` option is required and typed as `{ id: string }`.

```ts
// TypeScript requires params when the path has parameters
await request(PostSpecs.getById, { params: { id: "abc" } });

// TypeScript forbids params when there are none
await request(PostSpecs.list);
```

## API response shape

All endpoints follow the same envelope:

```ts
// Response body sent from the server
interface ApiResponse<TResource, TMeta> {
  resource: TResource;
  meta?: TMeta;
  message?: string;
}

// Request body sent to the server
interface ApiRequest<TResource> {
  resource: TResource;
}
```

## Utilities

### `buildEndpoint(spec, options)`

Interpolates path params and appends a query string.

```ts
import { buildEndpoint } from "@routeweave/core";

buildEndpoint(PostSpecs.getById, { params: { id: "42" } });
// → "/posts/42"

buildEndpoint(PostSpecs.list, { queries: { page: "2", limit: "10" } });
// → "/posts?page=2&limit=10"
```

### `exhaustiveGuard(value)`

A compile-time exhaustiveness check for `switch` statements. Throws at runtime if an unhandled branch is reached.

```ts
import { exhaustiveGuard, type HttpMethod } from "@routeweave/core";

function handle(method: HttpMethod) {
  switch (method) {
    case "get": return "GET";
    case "post": return "POST";
    // ... etc
    default:
      exhaustiveGuard(method); // TypeScript errors if a case is missing
  }
}
```

## Type reference

| Type | Description |
|---|---|
| `RouteSpec` | Base type for a single endpoint definition |
| `RouteValidation` | The `validation` field of a spec |
| `HttpMethod` | `"get" \| "post" \| "patch" \| "put" \| "delete"` |
| `RouteOptions<TSpec>` | Inferred options (params, payload, queries) for a spec |
| `RouteOptionsRequired<TSpec>` | `true` if options are required (has params or request schema) |
| `RequestResult<TSpec>` | Inferred return type when calling a spec from the client |
| `ExtractParams<TPath>` | Extracts parameter names from a path string |
| `ExpectedParams<TPath>` | Maps extracted param names to `string` values |
| `ApiRequest<T>` | `{ resource: T }` — request body envelope |
| `ApiResponse<T, M>` | `{ resource: T; meta?: M; message?: string }` — response envelope |
