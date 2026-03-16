# @routepact/client

ky-based HTTP client for `@routepact/core` pacts. Pass a spec and get back a fully-typed response — params, payload, and return type are all inferred automatically.

## Installation

```bash
npm install @routepact/client @routepact/core ky zod
```

## Setup

Create a request function by binding a ky instance and a base URL. You typically do this once and export it for use across your app.

```ts
import ky from "ky";
import { createRequest } from "@routepact/client";

const api = ky.create({
  headers: { "Content-Type": "application/json" },
  credentials: "include",
});

export const request = createRequest(api, "https://api.example.com");
```

## Making requests

Pass a spec to `request`. TypeScript infers everything from the spec — what options are required, what the return type is, and whether `params` or `payload` are needed.

```ts
import { PostPacts } from "../shared/pacts/post.spec";

// GET /posts — no options needed
const { resource: posts, meta } = await request(PostPacts.list);
// posts: { id: string; title: string }[]
// meta: { total: number; page: number } | undefined

// GET /posts/:id — params are required
const { resource: post } = await request(PostPacts.getById, {
  params: { id: "abc" },
});
// post: { id: string; title: string; body: string }

// POST /posts — payload is required, typed from the request schema
const { resource: created } = await request(PostPacts.create, {
  payload: { title: "Hello", body: "World" },
});
// created: { id: string; title: string; body: string }

// PATCH /posts/:id — both params and payload
const { resource: updated } = await request(PostPacts.update, {
  params: { id: "abc" },
  payload: { title: "Updated title" },
});

// DELETE /posts/:id — params required, no response body
await request(PostPacts.delete, { params: { id: "abc" } });
```

## Query parameters

Pass arbitrary query params via the `queries` option. They are appended as a query string.

```ts
const { resource: posts } = await request(PostPacts.list, {
  queries: { page: "2", limit: "20", sort: "createdAt" },
});
// → GET /posts?page=2&limit=20&sort=createdAt
```

## Customising the ky instance

Since `createRequest` accepts any `KyInstance`, you can configure ky however you like before passing it in — hooks, auth headers, retry logic, etc.

```ts
import ky from "ky";
import { createRequest } from "@routepact/client";

const api = ky.create({
  prefixUrl: "https://api.example.com",
  retry: { limit: 2 },
  hooks: {
    beforeRequest: [
      (request) => {
        request.headers.set("Authorization", `Bearer ${getToken()}`);
      },
    ],
  },
});

export const request = createRequest(api, "");
// baseUrl is empty because prefixUrl is set on the ky instance
```

## Response validation

If the spec defines a `response` or `meta` Zod schema, the client validates the data before returning it. If validation fails, an error is thrown:

```
Error: resource validation failed
```

The raw `ZodError` is available as `error.cause`.

If the spec has no response schema, `resource` is typed as `undefined` and no validation runs.

## Multiple API instances

You can create multiple request functions pointing to different APIs:

```ts
export const internalRequest = createRequest(
  internalKy,
  "https://internal.example.com",
);
export const externalRequest = createRequest(
  externalKy,
  "https://api.partner.com",
);
```

## API reference

### `createRequest(kyInstance, baseUrl)`

Returns an async function with the signature:

```ts
<TPact extends RoutePact>(pact: TPact, options?: RouteOptions<TPact>) =>
  Promise<RequestResult<TPact>>;
```

- `pact` — a `RoutePact` from `@routepact/core`
- `options.params` — required when the path contains `:param` segments
- `options.payload` — required for `post`, `patch`, `put` when the spec has a request schema
- `options.queries` — optional `Record<string, string>` appended as a query string
- Returns `{ resource, meta? }` typed from the spec's response and meta schemas
