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

Create a client bound to a base URL, then call its `request` method. You typically do this once and export it for use across your app.

```ts
import { createClient } from "@routepact/client";

export const client = createClient("https://api.example.com");
```

## Making requests

Pass a pact to `client.request`. TypeScript infers everything from the pact - what options are required, whether `params`, `payload`, or `query` are needed, and the return type.

The result is always `{ status, body }` — a discriminated union over the statuses declared in the pact's `response` map. Narrow on `status` to reach the matching, validated `body`:

```ts
import { PostPacts } from "../shared/pacts/post.pact";

// GET /posts/:id — response: { 200: Post, 404: { error: string } }
const res = await client.request(PostPacts.getById, { params: { id: "abc" } });
// res: { status: 200; body: Post } | { status: 404; body: { error: string } }
if (res.status === 200) {
  console.log(res.body.title); // body is Post here
} else {
  console.error(res.body.error); // body is { error: string } here
}

// GET /posts — when only one status is declared, body is directly accessible
const list = await client.request(PostPacts.list);
// list: { status: 200; body: { items: ...; total: number } }
list.body.items;

// POST /posts - payload is required, typed from the request schema
const created = await client.request(PostPacts.create, {
  payload: { title: "Hello", body: "World" },
});
// created: { status: 201; body: Post }

// PATCH /posts/:id - both params and payload
const updated = await client.request(PostPacts.update, {
  params: { id: "abc" },
  payload: { title: "Updated title" },
});

// DELETE /posts/:id — response: { 204: null }
const removed = await client.request(PostPacts.delete, { params: { id: "abc" } });
// removed: { status: 204; body: undefined }
```

## Query parameters

Query parameters are typed from the pact's `query` schema. If the schema has required fields, TypeScript will require `query` at the call site:

```ts
// pact defined with: query: z.object({ page: z.string().optional(), sort: z.string() })
const posts = await client.request(PostPacts.list, {
  query: { sort: "createdAt", page: "2" },
});
// -> GET /posts?sort=createdAt&page=2
```

If the pact has no `query` schema, `query` accepts `never` and TypeScript will prevent you from passing it.

## Config

Pass a `RequestConfig` object as the second argument to `createClient`. It accepts `fetchInit`, `beforeRequest` hooks, and `afterResponse` hooks — all optional and composable.

### `fetchInit`

Any standard `RequestInit` field (except `method`, `body`, and `headers` which are managed internally) is forwarded to every `fetch` call. This is the right place for `credentials`, `mode`, `cache`, `signal`, etc.

```ts
import { createClient } from "@routepact/client";

export const client = createClient("https://api.example.com", {
  fetchInit: {
    credentials: "include",             // send cookies on every request
    signal: AbortSignal.timeout(30_000), // 30 s timeout
  },
});
```

### Hooks

`beforeRequest` and `afterResponse` hook arrays run logic around each fetch. This is the place to add auth headers, log errors, or handle token refresh.

```ts
export const client = createClient("https://api.example.com", {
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

## Response validation and statuses

The client looks up the schema for the **actual** HTTP status it received and validates the body against it. This means declared error statuses (e.g. a `404`) come back as a normal, typed result — the client does **not** throw on non-2xx responses:

```ts
const res = await client.request(PostPacts.getById, { params: { id: "abc" } });
if (res.status === 404) {
  // res.body is the validated 404 schema — handled, not thrown
}
```

Two things are thrown instead:

- **`ClientValidationError`** — the body for a declared status fails its schema.
- **`UnexpectedStatusError`** — the server returned a status the pact's `response` map never declared. The contract can't describe its body, so it's surfaced as an error (carrying `.status` and the parsed JSON `.body`, or `{}` if the response wasn't valid JSON) rather than a mistyped value. This is what keeps the `{ status, body }` return type sound: every value the client returns has a declared status whose body matches.

```ts
import { ClientValidationError, UnexpectedStatusError } from "@routepact/client";

try {
  const res = await client.request(PostPacts.getById, { params: { id: "abc" } });
  // ... narrow on res.status ...
} catch (error) {
  if (error instanceof ClientValidationError) {
    console.error(error.cause); // Standard Schema issues array
  } else if (error instanceof UnexpectedStatusError) {
    console.error(error.status, error.body); // undeclared status + raw body
  }
}
```

> If you want to handle a status, declare it in the pact's `response` map (use `null` for a bodyless status like `204`). Anything you leave out becomes an `UnexpectedStatusError`. Note that `afterResponse` hooks still run for every response, including undeclared statuses, before this check — so you can observe e.g. a `401` in a hook even though the request itself will reject.

## Multiple API instances

You can create multiple clients pointing to different APIs:

```ts
export const internalApi = createClient("https://internal.example.com", {
  beforeRequest: [(req) => req.headers.set("X-Internal", "1")],
});
export const externalApi = createClient("https://api.partner.com");
```

## Server-Sent Events (SSE)

For SSE routes (marked with `sse: true` in the pact), use `createSSESubscription` instead of `createClient`. It opens an `EventSource` connection, validates each incoming event against the pact's `events` schema, and returns a cleanup function that closes the stream.

```ts
import { createSSESubscription } from "@routepact/client";

const close = createSSESubscription(
  EventPacts.stream,
  "https://api.example.com",
  { params: { roomId: "general" } },
  (event) => {
    // event is fully typed from the pact's events schema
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

### `createClient(baseUrl, config?)`

Returns a client object with a `request` method:

```ts
{
  request: <TPact extends AnyPactRoute>(
    pact: TPact,
    options?: ClientRequestOptions<TPact>,
  ) => Promise<RouteClientResult<TPact>>;
}
```

- `pact` - a pact created with `definePact` from `@routepact/core`
- `options.params` - required when the path contains `:param` segments
- `options.payload` - required for `post`, `patch`, `put` when the pact has a `request` schema
- `options.query` - typed from the pact's `query` schema; required if the schema has required fields
- Returns `RouteClientResult<TPact>` - a `{ status, body }` discriminated union over the pact's declared response statuses. Throws `ClientValidationError` if the body fails its status schema, or `UnexpectedStatusError` if the status was never declared.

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
| `createClient(baseUrl, config?)`   | Creates a typed client bound to a base URL with optional config — exposes a `request` method         |
| `createSSESubscription(...)`       | Opens a typed `EventSource` subscription for an SSE pact route — returns a cleanup `() => void`     |
| `ClientRequestOptions<TPact>`      | Options accepted by the request function — `params`, `payload`, `query`                              |
| `RequestConfig`                    | Config for `createClient` — `fetchInit`, `beforeRequest`, and `afterResponse`                        |
| `ClientValidationError`            | Thrown when response or payload validation fails — has `field` and `cause: StandardSchemaV1.Issue[]` |
| `UnexpectedStatusError`            | Thrown when the response status isn't declared in the pact's `response` map — has `status` and parsed `body` |
