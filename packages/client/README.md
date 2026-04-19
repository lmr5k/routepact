# @routepact/client

Type-safe HTTP client for `@routepact/core` pacts built on native `fetch`. Pass a pact and get back a fully-typed response — params, payload, queries, and return type are all inferred automatically.

## Installation

```bash
npm install @routepact/client @routepact/core
```

You also need a schema library that implements the [Standard Schema](https://standardschema.dev/) interface (e.g. Zod, Valibot, ArkType) for defining your pacts. Examples below use Zod but any Standard Schema-compatible library works.

```bash
npm install zod    # or valibot, arktype, etc.
```

## Setup

Create a request function bound to a base URL. You typically do this once and export it for use across your app.

```ts
import { createRequest } from "@routepact/client";

export const request = createRequest("https://api.example.com");
```

## Making requests

Pass a pact to `request`. TypeScript infers everything from the pact - what options are required, what the return type is, and whether `params`, `payload`, or `query` are needed.

```ts
import { PostPacts } from "../shared/pacts/post.pact";

// GET /posts - no options needed
const posts = await request(PostPacts.list);
// posts: { id: string; title: string }[]

// GET /posts/:id - params are required
const post = await request(PostPacts.getById, {
  params: { id: "abc" },
});
// post: { id: string; title: string; body: string }

// POST /posts - payload is required, typed from the request schema
const created = await request(PostPacts.create, {
  payload: { title: "Hello", body: "World" },
});
// created: { id: string; title: string; body: string }

// PATCH /posts/:id - both params and payload
const updated = await request(PostPacts.update, {
  params: { id: "abc" },
  payload: { title: "Updated title" },
});

// DELETE /posts/:id - params required, no response body
await request(PostPacts.delete, { params: { id: "abc" } });
```

## Query parameters

Query parameters are typed from the pact's `query` schema. If the schema has required fields, TypeScript will require `query` at the call site:

```ts
// pact defined with: query: z.object({ page: z.string().optional(), sort: z.string() })
const posts = await request(PostPacts.list, {
  query: { sort: "createdAt", page: "2" },
});
// -> GET /posts?sort=createdAt&page=2
```

If the pact has no `query` schema, `query` accepts `never` and TypeScript will prevent you from passing it.

## Config

Pass a `RequestConfig` object as the second argument to `createRequest`. It accepts `fetchInit`, `beforeRequest` hooks, and `afterResponse` hooks — all optional and composable.

### `fetchInit`

Any standard `RequestInit` field (except `method`, `body`, and `headers` which are managed internally) is forwarded to every `fetch` call. This is the right place for `credentials`, `mode`, `cache`, `signal`, etc.

```ts
import { createRequest } from "@routepact/client";

export const request = createRequest("https://api.example.com", {
  fetchInit: {
    credentials: "include",             // send cookies on every request
    signal: AbortSignal.timeout(30_000), // 30 s timeout
  },
});
```

### Hooks

`beforeRequest` and `afterResponse` hook arrays run logic around each fetch. This is the place to add auth headers, log errors, or handle token refresh.

```ts
export const request = createRequest("https://api.example.com", {
  fetchInit: { credentials: "include" },
  beforeRequest: [
    (req) =>
      new Request(req, {
        headers: {
          ...Object.fromEntries(req.headers),
          Authorization: `Bearer ${getToken()}`,
        },
      }),
  ],
  afterResponse: [
    (_req, res) => {
      if (res.status === 401) {
        logout();
      }
    },
  ],
});
```

Both hook types support async functions. A `beforeRequest` hook can return a new `Request` object to replace the outgoing request entirely, and an `afterResponse` hook can return a new `Response` to replace what the client sees.

## Response validation

If the pact defines a `response` schema, the client validates the data before returning it. If validation fails, a `ClientValidationError` is thrown:

```ts
import { ClientValidationError } from "@routepact/client";

try {
  const post = await request(PostPacts.getById, {
    params: { id: "abc" },
  });
} catch (error) {
  if (error instanceof ClientValidationError) {
    console.error(error.cause); // Standard Schema issues array
  }
}
```

If the pact has no response schema, the return type is `never` and no validation runs.

## Multiple API instances

You can create multiple request functions pointing to different APIs:

```ts
export const internalRequest = createRequest("https://internal.example.com", {
  beforeRequest: [(req) => req.headers.set("X-Internal", "1")],
});
export const externalRequest = createRequest("https://api.partner.com");
```

## Server-Sent Events (SSE)

For SSE routes (marked with `sse: true` in the pact), use `createSSESubscription` instead of `createRequest`. It opens an `EventSource` connection, validates each incoming event against the response schema, and returns a cleanup function that closes the stream.

```ts
import { createSSESubscription } from "@routepact/client";

const close = createSSESubscription(
  EventPacts.stream,
  "https://api.example.com",
  { params: { roomId: "general" } },
  (event) => {
    // event is fully typed from the pact's response schema
    if (event.type === "message") console.log(event.text);
    if (event.type === "ping") console.log("ping", event.timestamp);
  },
  (error) => {
    // called on connection errors (Event) or validation failures (ClientValidationError)
    console.error(error);
  },
);

// later — closes the EventSource
close();
```

When the pact has no required params or query, pass `undefined` as the options argument:

```ts
const close = createSSESubscription(
  NotificationPacts.stream,
  "https://api.example.com",
  undefined,
  (event) => console.log(event),
);
```

`createSSESubscription` uses the browser's native `EventSource` API under the hood. It is intended for browser environments — for Node.js SSE clients, use `fetch` with a readable stream instead.

---

## API reference

### `createRequest(baseUrl, config?)`

Returns an async function with the signature:

```ts
<TPact extends AnyRoutePact>(
  pact: TPact,
  options?: ClientRequestOptions<TPact>,
) => Promise<PactResponse<TPact>>;
```

- `pact` - a pact created with `definePact` from `@routepact/core`
- `options.params` - required when the path contains `:param` segments
- `options.payload` - required for `post`, `patch`, `put` when the pact has a `request` schema
- `options.query` - typed from the pact's `query` schema; required if the schema has required fields
- Returns `PactResponse<TPact>` - the schema's output type when a response schema is defined, `undefined` otherwise

### `RequestConfig`

```ts
interface RequestConfig {
  /** Forwarded verbatim to every fetch call — use for credentials, mode, cache, signal, etc. */
  fetchInit?: Omit<RequestInit, "method" | "body" | "headers">;
  beforeRequest?: Array<(request: Request) => Request | void | Promise<Request | void>>;
  afterResponse?: Array<(request: Request, response: Response) => Response | void | Promise<Response | void>>;
}
```

## Type reference

| Export                             | Description                                                                                          |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `createRequest(baseUrl, config?)`  | Creates a typed request function bound to a base URL with optional config                            |
| `createSSESubscription(...)`       | Opens a typed `EventSource` subscription for an SSE pact route — returns a cleanup `() => void`     |
| `ClientRequestOptions<TPact>`      | Options accepted by the request function — `params`, `payload`, `query`                              |
| `RequestConfig`                    | Config for `createRequest` — `fetchInit`, `beforeRequest`, and `afterResponse`                       |
| `ClientValidationError`            | Thrown when response or payload validation fails — has `field` and `cause: StandardSchemaV1.Issue[]` |
