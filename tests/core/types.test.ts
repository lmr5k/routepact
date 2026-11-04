import {
  type AnyPactRoute,
  definePact,
  type ExpectedParams,
  type ExtractParams,
  type HasParams,
  type PayloadOption,
  type QueryOption,
  type RouteClientResult,
  type RouteEvent,
  type RouteHandlerEvent,
  type RouteHandlerResult,
  type RouteOptionsRequired,
  type RouteParams,
  type RouteQuery,
  type RouteRequest,
  type RouteResponse,
} from "@routepact/core";
import { describe, expectTypeOf, it } from "vitest";
import z from "zod/v4";

// --- Test pacts ---------------------------------------------------------------

const getPact = definePact({
  get: {
    path: "/users",
    method: "get",
    response: { 200: z.object({ ok: z.boolean() }) },
  },
});

const getWithParamsPact = definePact({
  getById: {
    path: "/users/:id",
    method: "get",
    response: { 200: z.object({ id: z.string(), name: z.string() }) },
  },
});

const getWithMultiParamsPact = definePact({
  getByOrgAndUser: {
    path: "/orgs/:orgId/users/:userId",
    method: "get",
    response: { 200: z.object({ ok: z.boolean() }) },
  },
});

const postPact = definePact({
  create: {
    path: "/users",
    method: "post",
    request: z.object({ name: z.string(), email: z.string() }),
    response: { 200: z.object({ id: z.string(), name: z.string() }) },
  },
});

const getWithQueryPact = definePact({
  search: {
    path: "/users",
    method: "get",
    query: z.object({
      page: z.string().optional(),
      sort: z.string(),
    }),
    response: { 200: z.object({ ok: z.boolean() }) },
  },
});

const multiStatusPact = definePact({
  getById: {
    path: "/users/:id",
    method: "get",
    response: {
      200: z.object({ id: z.string(), name: z.string() }),
      404: z.object({ error: z.string() }),
    },
  },
});

const nullStatusPact = definePact({
  remove: {
    path: "/users/:id",
    method: "delete",
    response: {
      200: z.object({ id: z.string() }),
      204: null,
    },
  },
});

const ssePact = definePact({
  stream: {
    path: "/stream/:id",
    method: "get",
    sse: true,
    events: z.object({ message: z.string() }),
  },
});

const timestamp = z
  .union([z.date(), z.iso.datetime()])
  .transform((value) =>
    typeof value === "string" ? value : value.toISOString(),
  );

const transformPact = definePact({
  get: {
    path: "/runs/:id",
    method: "get",
    response: {
      200: z.object({
        startedAt: timestamp,
        note: z.string().nullable().default(null),
      }),
    },
  },
  stream: {
    path: "/runs/:id/events",
    method: "get",
    sse: true,
    events: z.object({ at: timestamp }),
  },
});

type EmptyFallback = Record<never, never>;
const fallbackResponses = { 500: z.object({ error: z.string() }) };
type FallbackResponses = typeof fallbackResponses;

const getWithOptionalQueryPact = definePact({
  list: {
    path: "/users",
    method: "get",
    query: z.object({
      page: z.string().optional(),
      limit: z.string().optional(),
    }),
    response: { 200: z.object({ ok: z.boolean() }) },
  },
});

// --- Path parameter extraction ------------------------------------------------

describe("ExtractParams", () => {
  it("extracts a single param", () => {
    expectTypeOf<ExtractParams<"/users/:id">>().toEqualTypeOf<"id">();
  });

  it("extracts multiple params", () => {
    expectTypeOf<ExtractParams<"/orgs/:orgId/users/:userId">>().toEqualTypeOf<
      "orgId" | "userId"
    >();
  });

  it("resolves to never when no params", () => {
    expectTypeOf<ExtractParams<"/users">>().toBeNever();
  });
});

describe("HasParams", () => {
  it("is true when path has params", () => {
    expectTypeOf<HasParams<"/users/:id">>().toEqualTypeOf<true>();
  });

  it("is false when path has no params", () => {
    expectTypeOf<HasParams<"/users">>().toEqualTypeOf<false>();
  });
});

describe("ExpectedParams", () => {
  it("maps param names to string values", () => {
    expectTypeOf<ExpectedParams<"/users/:id">>().toEqualTypeOf<{
      id: string;
    }>();
  });

  it("maps multiple params", () => {
    expectTypeOf<ExpectedParams<"/orgs/:orgId/users/:userId">>().toEqualTypeOf<{
      orgId: string;
      userId: string;
    }>();
  });
});

// --- Pact inferred types ------------------------------------------------------

describe("PactRequest", () => {
  it("infers request body type from schema", () => {
    expectTypeOf<RouteRequest<(typeof postPact)["create"]>>().toEqualTypeOf<{
      name: string;
      email: string;
    }>();
  });

  it("is undefined when no request schema", () => {
    expectTypeOf<
      RouteRequest<(typeof getPact)["get"]>
    >().toEqualTypeOf<undefined>();
  });
});

describe("PactResponse", () => {
  it("infers response type from schema", () => {
    expectTypeOf<
      RouteResponse<(typeof getWithParamsPact)["getById"]>
    >().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
  });

  it("is never for an sse route, which declares events not responses", () => {
    expectTypeOf<RouteResponse<(typeof ssePact)["stream"]>>().toBeNever();
  });

  it("unions the bodies of every status when multiple are defined", () => {
    expectTypeOf<
      RouteResponse<(typeof multiStatusPact)["getById"]>
    >().toEqualTypeOf<{ id: string; name: string } | { error: string }>();
  });
});

describe("RouteHandlerResult", () => {
  it("is a single status/body pair for a single-status response", () => {
    expectTypeOf<
      RouteHandlerResult<(typeof getWithParamsPact)["getById"]>
    >().toEqualTypeOf<{
      status: 200;
      body: { id: string; name: string };
    }>();
  });

  it("is a discriminated union keyed by status for multiple statuses", () => {
    expectTypeOf<
      RouteHandlerResult<(typeof multiStatusPact)["getById"]>
    >().toEqualTypeOf<
      | { status: 200; body: { id: string; name: string } }
      | { status: 404; body: { error: string } }
    >();
  });

  it("is void for an sse route", () => {
    expectTypeOf<
      RouteHandlerResult<(typeof ssePact)["stream"]>
    >().toEqualTypeOf<void>();
  });

  it("takes the schema's input, not its output", () => {
    expectTypeOf<
      RouteHandlerResult<(typeof transformPact)["get"]>
    >().toEqualTypeOf<{
      status: 200;
      body: { startedAt: Date | string; note?: string | null | undefined };
    }>();
  });

  it("makes the body optional for a status declared as null", () => {
    expectTypeOf<
      RouteHandlerResult<(typeof nullStatusPact)["remove"]>
    >().toEqualTypeOf<
      { status: 200; body: { id: string } } | { status: 204; body?: undefined }
    >();
  });
});

describe("RouteClientResult", () => {
  it("is a discriminated union keyed by the received status", () => {
    expectTypeOf<
      RouteClientResult<(typeof multiStatusPact)["getById"], EmptyFallback>
    >().toEqualTypeOf<
      | { status: 200; body: { id: string; name: string } }
      | { status: 404; body: { error: string } }
    >();
  });

  it("has an undefined body for a status declared as null", () => {
    expectTypeOf<
      RouteClientResult<(typeof nullStatusPact)["remove"], EmptyFallback>
    >().toEqualTypeOf<
      { status: 200; body: { id: string } } | { status: 204; body: undefined }
    >();
  });

  it("merges client-wide fallback responses into the route's union", () => {
    expectTypeOf<
      RouteClientResult<(typeof getPact)["get"], FallbackResponses>
    >().toEqualTypeOf<
      | { status: 500; body: { error: string } }
      | { status: 200; body: { ok: boolean } }
    >();
  });

  it("is just the fallback union for an sse route (no route responses)", () => {
    expectTypeOf<
      RouteClientResult<(typeof ssePact)["stream"], FallbackResponses>
    >().toEqualTypeOf<{ status: 500; body: { error: string } }>();
  });

  it("is never for an sse route with no fallback responses", () => {
    expectTypeOf<
      RouteClientResult<(typeof ssePact)["stream"], EmptyFallback>
    >().toBeNever();
  });
});

describe("RouteEvent", () => {
  it("infers the event type from the events schema", () => {
    expectTypeOf<RouteEvent<(typeof ssePact)["stream"]>>().toEqualTypeOf<{
      message: string;
    }>();
  });

  it("is never when no events schema is defined", () => {
    expectTypeOf<RouteEvent<(typeof getPact)["get"]>>().toBeNever();
  });
});

describe("RouteHandlerEvent", () => {
  it("takes the input of the events schema while the client sees its output", () => {
    expectTypeOf<
      RouteHandlerEvent<(typeof transformPact)["stream"]>
    >().toEqualTypeOf<{ at: Date | string }>();
    expectTypeOf<RouteEvent<(typeof transformPact)["stream"]>>().toEqualTypeOf<{
      at: string;
    }>();
  });

  it("is never when no events schema is defined", () => {
    expectTypeOf<RouteHandlerEvent<(typeof getPact)["get"]>>().toBeNever();
  });
});

describe("PactParams", () => {
  it("infers params from path", () => {
    expectTypeOf<
      RouteParams<(typeof getWithParamsPact)["getById"]>
    >().toEqualTypeOf<{
      id: string;
    }>();
  });

  it("infers multiple params", () => {
    expectTypeOf<
      RouteParams<(typeof getWithMultiParamsPact)["getByOrgAndUser"]>
    >().toEqualTypeOf<{
      orgId: string;
      userId: string;
    }>();
  });

  it("is empty record when path has no params", () => {
    expectTypeOf<RouteParams<(typeof getPact)["get"]>>().toEqualTypeOf<
      Record<never, never>
    >();
  });
});

describe("PactQuery", () => {
  it("infers query type from schema", () => {
    expectTypeOf<
      RouteQuery<(typeof getWithQueryPact)["search"]>
    >().toEqualTypeOf<{
      page?: string;
      sort: string;
    }>();
  });

  it("is never when no query schema", () => {
    expectTypeOf<RouteQuery<(typeof getPact)["get"]>>().toEqualTypeOf<
      Record<never, never>
    >;
  });
});

// --- Route options (client-side) ----------------------------------------------

describe("PayloadOption", () => {
  it("requires payload for post with request schema", () => {
    expectTypeOf<PayloadOption<(typeof postPact)["create"]>>().toEqualTypeOf<{
      payload: { name: string; email: string };
    }>();
  });

  it("forbids payload for get", () => {
    expectTypeOf<PayloadOption<(typeof getPact)["get"]>>().toEqualTypeOf<{
      payload?: never;
    }>();
  });
});

describe("QueryOption", () => {
  it("requires query when schema has required fields", () => {
    expectTypeOf<
      QueryOption<(typeof getWithQueryPact)["search"]>
    >().toEqualTypeOf<{
      query: { page?: string; sort: string };
    }>();
  });

  it("makes query optional when all fields are optional", () => {
    expectTypeOf<
      QueryOption<(typeof getWithOptionalQueryPact)["list"]>
    >().toEqualTypeOf<{
      query?: { page?: string; limit?: string };
    }>();
  });

  it("forbids query when no schema", () => {
    expectTypeOf<QueryOption<(typeof getPact)["get"]>>().toEqualTypeOf<{
      query?: never;
    }>();
  });
});

describe("RouteOptionsRequired", () => {
  it("is true when params are needed", () => {
    expectTypeOf<
      RouteOptionsRequired<(typeof getWithParamsPact)["getById"]>
    >().toEqualTypeOf<true>();
  });

  it("is true when payload is needed", () => {
    expectTypeOf<
      RouteOptionsRequired<(typeof postPact)["create"]>
    >().toEqualTypeOf<true>();
  });

  it("is false when no options are required", () => {
    expectTypeOf<
      RouteOptionsRequired<(typeof getPact)["get"]>
    >().toEqualTypeOf<false>();
  });
});

// --- AnyRoutePact assignability -----------------------------------------------

describe("AnyRoutePact assignability", () => {
  it("accepts a pact with all schemas", () => {
    expectTypeOf(postPact.create).toExtend<AnyPactRoute>();
  });

  it("accepts a minimal pact with only a response", () => {
    expectTypeOf(getPact.get).toExtend<AnyPactRoute>();
  });

  it("accepts a pact with params and a response", () => {
    expectTypeOf(getWithParamsPact.getById).toExtend<AnyPactRoute>();
  });

  it("accepts a pact with a query and a response", () => {
    expectTypeOf(getWithQueryPact.search).toExtend<AnyPactRoute>();
  });

  it("accepts an sse pact with events", () => {
    expectTypeOf(ssePact.stream).toExtend<AnyPactRoute>();
  });
});

// --- Route shape discrimination -----------------------------------------------

const okSchema = z.object({ ok: z.boolean() });
const eventSchema = z.object({ message: z.string() });

describe("route shape discrimination", () => {
  it("rejects a non-sse route with no response", () => {
    expectTypeOf<{
      path: "/x";
      method: "get";
    }>().not.toExtend<AnyPactRoute>();
  });

  it("rejects a non-sse route that declares events", () => {
    expectTypeOf<{
      path: "/x";
      method: "get";
      response: { 200: typeof okSchema };
      events: typeof eventSchema;
    }>().not.toExtend<AnyPactRoute>();
  });

  it("rejects an sse route that declares a response", () => {
    expectTypeOf<{
      path: "/x";
      method: "get";
      sse: true;
      events: typeof eventSchema;
      response: { 200: typeof okSchema };
    }>().not.toExtend<AnyPactRoute>();
  });

  it("rejects an sse route with no events", () => {
    expectTypeOf<{
      path: "/x";
      method: "get";
      sse: true;
    }>().not.toExtend<AnyPactRoute>();
  });

  it("accepts an sse route on post", () => {
    expectTypeOf<{
      path: "/x";
      method: "post";
      sse: true;
      events: typeof eventSchema;
    }>().toExtend<AnyPactRoute>();
  });

  it("rejects an sse route on put", () => {
    expectTypeOf<{
      path: "/x";
      method: "put";
      sse: true;
      events: typeof eventSchema;
    }>().not.toExtend<AnyPactRoute>();
  });

  it("rejects an sse route on patch", () => {
    expectTypeOf<{
      path: "/x";
      method: "patch";
      sse: true;
      events: typeof eventSchema;
    }>().not.toExtend<AnyPactRoute>();
  });

  it("rejects an sse route on delete", () => {
    expectTypeOf<{
      path: "/x";
      method: "delete";
      sse: true;
      events: typeof eventSchema;
    }>().not.toExtend<AnyPactRoute>();
  });
});
