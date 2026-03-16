# @routepact/server

Express adapter for `@routepact/core` pacts. Provides type-safe endpoint builders, request/response validation middleware, and a versioned router factory.

## Installation

```bash
npm install @routepact/server @routepact/core express zod
npm install -D @types/express
```

## Core concepts

### `createEndpoint`

Wraps a handler with a spec, giving the `req` and `res` objects types inferred directly from the spec's Zod schemas.

```ts
import { createEndpoint } from "@routepact/server";
import { PostPacts } from "../shared/pacts/post.spec";

const createPost = createEndpoint({
  pact: PostPacts.create,
  handler: async (req, res) => {
    // req.body.resource is typed as { title: string; body: string }
    const { title, body } = req.body.resource;

    const post = await db.posts.insert({ title, body });

    // res.json only accepts { resource: { id, title, body } }
    res.status(201).json({ resource: post });
  },
});
```

### `createRouter`

Takes a versioned config of route groups and returns an Express router mounted at `/<prefix>/v<version>`.

```ts
import { createRouter } from "@routepact/server";
import {
  createPost,
  getPostById,
  listPosts,
  updatePost,
  deletePost,
} from "./post.endpoints";

export const postRouter = createRouter({
  version: 1,
  routeGroups: [
    {
      description: "Posts",
      endpoints: [listPosts, getPostById, createPost, updatePost, deletePost],
    },
  ],
});

// Mount in your Express app
app.use(postRouter);
// Routes are now available at /api/v1/posts, /api/v1/posts/:id, etc.
```

**Options:**

```ts
createRouter(config, {
  prefix: "api", // default — results in /api/v1/...
  logger: myLogger, // default: console — must have an `error` method
});
```

The router detects and throws on duplicate route registrations (`[method] path` pairs) at startup rather than silently shadowing them.

## Middleware

### Group middleware

Apply Express middleware to every endpoint in a route group. Common use case: protecting a group of routes with an auth check.

```ts
import { createRouter } from "@routepact/server";
import { requireAuth } from "./middlewares/auth";
import { listPosts, createPost } from "./post.endpoints";

const router = createRouter({
  version: 1,
  routeGroups: [
    {
      description: "Public routes",
      endpoints: [listPosts],
    },
    {
      description: "Protected routes",
      middlewares: [requireAuth],
      endpoints: [createPost],
    },
  ],
});
```

### Endpoint middleware (`createEndpointMiddleware`)

Type-safe middleware that augments the `req` object. The properties it returns are merged into the request type seen by the handler.

```ts
import { createEndpointMiddleware, createEndpoint } from "@routepact/server";
import { PostPacts } from "../shared/pacts/post.spec";
import { getSessionFromRequest } from "./auth";

// Declare what this middleware adds to req
const withUser = createEndpointMiddleware(async (req) => {
  const session = await getSessionFromRequest(req);
  if (!session) throw new Error("Unauthorized");
  return { user: session.user }; // TypeScript infers { user: User }
});

const createPost = createEndpoint({
  pact: PostPacts.create,
  middlewares: [withUser] as const, // `as const` needed to preserve tuple type
  handler: async (req, res) => {
    // req.user is now typed as User — no casting needed
    const post = await db.posts.insert({
      ...req.body.resource,
      authorId: req.user.id,
    });
    res.status(201).json({ resource: post });
  },
});
```

Multiple middlewares are supported and their added types are merged:

```ts
const getPost = createEndpoint({
  pact: PostPacts.getById,
  middlewares: [withUser, withRateLimit] as const,
  handler: async (req, res) => {
    // req has both .user (from withUser) and .rateLimit (from withRateLimit)
  },
});
```

## Validation middleware

Request and response validation is applied automatically when a spec has the corresponding Zod schemas. You don't need to call these manually unless you want to use them outside of `createRouter`.

```ts
import {
  createRequestValidationMiddleware,
  createResponseValidationMiddleware,
} from "@routepact/server";
import { z } from "zod";

// Validates req.body.resource against the schema
app.use(createRequestValidationMiddleware(z.object({ name: z.string() })));

// Validates res.json({ resource }) and res.json({ meta }) before sending
app.use(
  createResponseValidationMiddleware(
    z.object({ id: z.string(), name: z.string() }), // resource schema
    z.object({ total: z.number() }), // meta schema (optional)
  ),
);
```

### Validation errors

When validation fails, the middleware calls `next(error)` with one of these:

| Error class               | Status | When                                               |
| ------------------------- | ------ | -------------------------------------------------- |
| `RequestValidationError`  | 400    | `req.body.resource` fails the request schema       |
| `ResponseValidationError` | 500    | `res.json({ resource })` fails the response schema |

Both expose a `cause` property with the raw `ZodError`. Register an error handler in your Express app to format them:

```ts
import {
  ValidationError,
  RequestValidationError,
  ResponseValidationError,
} from "@routepact/server";

app.use((err, req, res, next) => {
  if (err instanceof RequestValidationError) {
    return res
      .status(400)
      .json({ message: "Invalid request", errors: err.cause.errors });
  }
  if (err instanceof ResponseValidationError) {
    console.error("Response validation failed:", err.cause.errors);
    return res.status(500).json({ message: "Internal server error" });
  }
  // Or catch any validation error regardless of type:
  if (err instanceof ValidationError) {
    return res.status(err.status).json({ message: err.message });
  }
  next(err);
});
```

## Type reference

| Export                                                 | Description                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------- |
| `createEndpoint(config)`                               | Creates a typed endpoint from a spec + handler                            |
| `createEndpointMiddleware(handler)`                    | Creates a type-augmenting middleware                                      |
| `createRouter(config, options?)`                       | Builds a versioned Express router                                         |
| `createRequestValidationMiddleware(schema)`            | Validates `req.body.resource`                                             |
| `createResponseValidationMiddleware(resource?, meta?)` | Validates `res.json(...)` output                                          |
| `ValidationError`                                      | Base class for all validation errors — has `status` and `cause: ZodError` |
| `RequestValidationError`                               | Extends `ValidationError` — thrown on bad request body (status 400)       |
| `ResponseValidationError`                              | Extends `ValidationError` — thrown on bad response body (status 500)      |
| `BaseRequest<T>`                                       | Express `Request` with typed `body.resource`                              |
| `BackendApiResponse<TRes, TMeta>`                      | Express `Response` with typed `json()`                                    |
| `BaseContext<TReq, TRes, TMeta>`                       | Convenience type bundling `req`, `res`, `next`                            |
| `EndpointMiddleware<TAdds>`                            | A middleware that augments `req` with `TAdds`                             |
| `RouteEndpoint<TPact, TMiddlewares>`                   | Full endpoint type including handler and middlewares                      |
| `RouteGroup`                                           | A group of endpoints with optional shared middleware                      |
| `RouterConfig`                                         | Config passed to `createRouter`                                           |
