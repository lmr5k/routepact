# @routepact/client

Typed `fetch` client for `@routepact/core` pacts. It infers request options and response types from each pact.

## Installation

```bash
npm install @routepact/client @routepact/core
```

Add a [Standard Schema](https://standardschema.dev/) library. Examples use Zod.

```bash
npm install zod
```

## Setup

Create a client for your API's base URL:

```ts
import { createClient } from "@routepact/client";

export const client = createClient("https://api.example.com");
```

## Making requests

Pass a pact to `client.request`. TypeScript checks the required `params`, `payload`, and `query`. Narrow the `{ status, body }` result on `status` to access its validated body:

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
const removed = await client.request(PostPacts.delete, {
  params: { id: "abc" },
});
// removed: { status: 204; body: undefined }
```

## Path parameters

Path parameters are percent-encoded as single segments: `{ id: "a/b" }` becomes `/posts/a%2Fb`. Values `"."`, `".."`, and `""` are rejected because URL parsing removes those segments. Use a query parameter if those values are valid input.

## Query parameters

The pact's `query` schema types query parameters. Required fields make the `query` option required:

```ts
// pact defined with: query: z.object({ page: z.string().optional(), sort: z.string() })
const posts = await client.request(PostPacts.list, {
  query: { sort: "createdAt", page: "2" },
});
// -> GET /posts?sort=createdAt&page=2
```

Without a `query` schema, TypeScript rejects the `query` option.

## Config

Pass optional `RequestConfig` fields as the second argument to `createClient`.

### `fetchInit`

`fetchInit` accepts `RequestInit` fields except `method`, `body`, and `headers`. Use it for credentials, cache, or a request signal.

```ts
import { createClient } from "@routepact/client";

export const client = createClient("https://api.example.com", {
  fetchInit: {
    credentials: "include", // send cookies on every request
    signal: AbortSignal.timeout(30_000), // 30 s timeout
  },
});
```

`stream` uses its own abort signal, so `fetchInit.signal` applies only to `request`.

### `fetchImpl`

`fetchImpl` replaces global `fetch` for both methods. It receives the request after `beforeRequest` hooks. In React Native, use `expo/fetch` for streaming; the built-in `fetch` buffers the response:

```ts
import { fetch as expoFetch } from "expo/fetch";
import { createClient, type FetchImpl } from "@routepact/client";

export const client = createClient("https://api.example.com", {
  fetchImpl: expoFetch as FetchImpl,
});
```

By default, the client uses global `fetch`.

### `defaultResponses`

`defaultResponses` defines fallback schemas for statuses shared across routes. A matching status returns a validated `{ status, body }` result:

```ts
import { z } from "zod";

export const client = createClient("https://api.example.com", {
  defaultResponses: {
    400: z.object({ error: z.string() }),
    500: z.object({ error: z.string() }),
  },
});

// For a pact declaring only { 200: User }, the result type now includes
// the default statuses too:
const res = await client.request(UserPacts.getById, { params: { id: "1" } });
// res: { status: 200; body: User }
//    | { status: 400; body: { error: string } }
//    | { status: 500; body: { error: string } }
if (res.status === 500) {
  console.error(res.body.error); // validated against the default 500 schema
}
```

The pact's schema takes precedence. Undeclared statuses throw `UnexpectedStatusError`. Use `null` for a bodyless status.

### Hooks

Hooks run around each fetch. Use them for auth, logging, or token refresh.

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

Hooks may be async. Return a new `Request` or `Response` to replace the current one.

## Response validation and statuses

The client validates the body for the received status. Declared error statuses, such as `404`, return typed results:

```ts
const res = await client.request(PostPacts.getById, { params: { id: "abc" } });
if (res.status === 404) {
  // res.body is the validated 404 schema — handled, not thrown
}
```

The client throws for:

- **`ClientValidationError`** — the body for a declared status fails its schema.
- **`UnexpectedStatusError`** — the status is absent from both the pact and [`defaultResponses`](#defaultresponses). It carries `.status` and the parsed `.body` (or `{}` for invalid JSON).

```ts
import {
  ClientValidationError,
  UnexpectedStatusError,
} from "@routepact/client";

try {
  const res = await client.request(PostPacts.getById, {
    params: { id: "abc" },
  });
  // ... narrow on res.status ...
} catch (error) {
  if (error instanceof ClientValidationError) {
    console.error(error.cause); // Standard Schema issues array
  } else if (error instanceof UnexpectedStatusError) {
    console.error(error.status, error.body); // undeclared status + raw body
  }
}
```

`afterResponse` hooks run even for undeclared statuses, before `UnexpectedStatusError` is thrown.

## Multiple API instances

Create separate clients for separate APIs:

```ts
export const internalApi = createClient("https://internal.example.com", {
  beforeRequest: [(req) => req.headers.set("X-Internal", "1")],
});
export const externalApi = createClient("https://api.partner.com");
```

## Server-Sent Events (SSE)

For `sse: true` routes, `stream` validates events and returns a function that closes the connection.

```ts
import { createClient } from "@routepact/client";

const client = createClient("https://api.example.com");

const close = client.stream(
  EventPacts.stream,
  { params: { roomId: "general" } },
  (event) => {
    // event is fully typed from the pact's events schema
    if (event.type === "message") console.log(event.text);
    if (event.type === "ping") console.log("ping", event.timestamp);
  },
  (error) => {
    // see "Stream failures" below
    console.error(error);
  },
);

// later — aborts the request and stops reading
close();
```

When the pact has no required params or query, pass `undefined` as the options argument:

```ts
const close = client.stream(NotificationPacts.stream, undefined, (event) =>
  console.log(event),
);
```

`stream` uses the same fetch implementation, credentials, and hooks as `request`. See [`fetchImpl`](#fetchimpl) for React Native.

### `get` and `post`

SSE routes support `get` and `post`. Use `post` when the subscription needs a payload:

```ts
const close = client.stream(
  AssistantPacts.ask, // { path: "/ask", method: "post", sse: true, request, events }
  { payload: { prompt: "why is the sky blue?" } },
  (event) => console.log(event),
);
```

The client validates the payload against the pact's `request` schema before sending it.

### Stream failures

`onError` receives stream failures:

| what happened                                                      | what `onError` receives                                                                                                                                 |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the server answered non-2xx before the stream began                | `StreamStatusError` with `.status` and the body validated against [`defaultResponses`](#defaultresponses) — an expired session arrives as a typed `401` |
| that status is declared by neither the pact nor `defaultResponses` | `UnexpectedStatusError`, as in `request`                                                                                                                |
| the response was 2xx but not `text/event-stream`                   | `StreamContentTypeError` with `.contentType` — usually a proxy or a login page in front of the endpoint                                                 |
| the payload or an event failed its schema                          | `ClientValidationError`                                                                                                                                 |
| an event was not valid JSON                                        | the `SyntaxError` from parsing it                                                                                                                       |
| the connection was cut mid-stream                                  | the transport's error — a truncated chunked response never reaches its terminating chunk, so the reader rejects rather than reporting a clean end       |

A malformed event reports an error but leaves the stream open. Other failures end the stream. Calling `close()` does not call `onError`.

`stream` does not reconnect automatically. Reconnect in `onError` if replaying the subscription is safe.

---

## API reference

### `createClient(baseUrl, config?)`

Returns `request` and `stream` methods. `defaultResponses` adds statuses to each request result:

```ts
{
  request: <TPact extends AnyPactRoute>(
    pact: TPact,
    // options is required only when the pact needs params, payload, or query
    ...[options]: RouteOptionsRequired<TPact> extends true
      ? [options: RouteOptions<TPact>]
      : [options?: RouteOptions<TPact>]
  ) => Promise<RouteClientResult<TPact, TDefaultResponse>>;

  stream: <TPact extends AnyPactRoute & { sse: true }>(
    pact: TPact,
    options: RouteOptions<TPact> | undefined,
    onEvent: (event: RouteEvent<TPact>) => void,
    onError?: (error: unknown) => void,
  ) => () => void;
}
```

- `pact` - a pact created with `definePact` from `@routepact/core`
- `options.params` - required when the path contains `:param` segments
- `options.payload` - required for `post`, `patch`, `put` when the pact has a `request` schema
- `options.query` - typed from the pact's `query` schema; required if the schema has required fields
- `request` returns `{ status, body }` for pact and default statuses; validation or undeclared status errors throw.
- `stream` validates SSE events and returns a cleanup function. Failures go to `onError`.

### `RequestConfig`

```ts
interface RequestConfig<TDefaultResponse extends ResponseSchemaMap> {
  /** Forwarded verbatim to every fetch call — use for credentials, mode, cache, signal, etc. */
  fetchInit?: Omit<RequestInit, "method" | "body" | "headers">;
  /** Fallback response schemas (status -> schema), used when the pact doesn't declare the returned status. */
  defaultResponses?: TDefaultResponse;
  /** Stand-in for the global fetch, used by both request and stream — e.g. `fetch` from `expo/fetch`. */
  fetchImpl?: (request: Request) => Promise<Response>;
  beforeRequest?: Array<
    (request: Request) => Request | void | Promise<Request | void>
  >;
  afterResponse?: Array<
    (
      request: Request,
      response: Response,
    ) => Response | void | Promise<Response | void>
  >;
}
```
