import {
  type AnyRoutePact,
  definePact,
  type ExpectedParams,
  type ExtractParams,
  type HasParams,
  type PactParams,
  type PactQuery,
  type PactRequest,
  type PactResponse,
  type PayloadOption,
  type QueryOption,
  type RouteOptionsRequired,
} from "@routepact/core";
import { describe, expectTypeOf, it } from "vitest";
import z from "zod/v4";

// --- Test pacts ---------------------------------------------------------------

const getPact = definePact({
  path: "/users",
  method: "get",
});

const getWithParamsPact = definePact({
  path: "/users/:id",
  method: "get",
  response: z.object({ id: z.string(), name: z.string() }),
});

const getWithMultiParamsPact = definePact({
  path: "/orgs/:orgId/users/:userId",
  method: "get",
});

const postPact = definePact({
  path: "/users",
  method: "post",
  request: z.object({ name: z.string(), email: z.string() }),
  response: z.object({ id: z.string(), name: z.string() }),
});

const getWithQueryPact = definePact({
  path: "/users",
  method: "get",
  query: z.object({
    page: z.string().optional(),
    sort: z.string(),
  }),
});

const getWithOptionalQueryPact = definePact({
  path: "/users",
  method: "get",
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
  }),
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
    expectTypeOf<PactRequest<typeof postPact>>().toEqualTypeOf<{
      name: string;
      email: string;
    }>();
  });

  it("is never when no request schema", () => {
    expectTypeOf<PactRequest<typeof getPact>>().toBeNever();
  });
});

describe("PactResponse", () => {
  it("infers response type from schema", () => {
    expectTypeOf<PactResponse<typeof getWithParamsPact>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
  });

  it("is never when no response schema", () => {
    expectTypeOf<PactResponse<typeof getPact>>().toBeNever();
  });
});

describe("PactParams", () => {
  it("infers params from path", () => {
    expectTypeOf<PactParams<typeof getWithParamsPact>>().toEqualTypeOf<{
      id: string;
    }>();
  });

  it("infers multiple params", () => {
    expectTypeOf<PactParams<typeof getWithMultiParamsPact>>().toEqualTypeOf<{
      orgId: string;
      userId: string;
    }>();
  });

  it("is never when path has no params", () => {
    expectTypeOf<PactParams<typeof getPact>>().toBeNever();
  });
});

describe("PactQuery", () => {
  it("infers query type from schema", () => {
    expectTypeOf<PactQuery<typeof getWithQueryPact>>().toEqualTypeOf<{
      page?: string;
      sort: string;
    }>();
  });

  it("is never when no query schema", () => {
    expectTypeOf<PactQuery<typeof getPact>>().toBeNever();
  });
});

// --- Route options (client-side) ----------------------------------------------

describe("PayloadOption", () => {
  it("requires payload for post with request schema", () => {
    expectTypeOf<PayloadOption<typeof postPact>>().toEqualTypeOf<{
      payload: { name: string; email: string };
    }>();
  });

  it("forbids payload for get", () => {
    expectTypeOf<PayloadOption<typeof getPact>>().toEqualTypeOf<{
      payload?: never;
    }>();
  });
});

describe("QueryOption", () => {
  it("requires query when schema has required fields", () => {
    expectTypeOf<QueryOption<typeof getWithQueryPact>>().toEqualTypeOf<{
      query: { page?: string; sort: string };
    }>();
  });

  it("makes query optional when all fields are optional", () => {
    expectTypeOf<QueryOption<typeof getWithOptionalQueryPact>>().toEqualTypeOf<{
      query?: { page?: string; limit?: string };
    }>();
  });

  it("forbids query when no schema", () => {
    expectTypeOf<QueryOption<typeof getPact>>().toEqualTypeOf<{
      query?: never;
    }>();
  });
});

describe("RouteOptionsRequired", () => {
  it("is true when params are needed", () => {
    expectTypeOf<
      RouteOptionsRequired<typeof getWithParamsPact>
    >().toEqualTypeOf<true>();
  });

  it("is true when payload is needed", () => {
    expectTypeOf<RouteOptionsRequired<typeof postPact>>().toEqualTypeOf<true>();
  });

  it("is false when no options are required", () => {
    expectTypeOf<RouteOptionsRequired<typeof getPact>>().toEqualTypeOf<false>();
  });
});

// --- AnyRoutePact assignability -----------------------------------------------

describe("AnyRoutePact assignability", () => {
  it("accepts a pact with all schemas", () => {
    expectTypeOf(postPact).toExtend<AnyRoutePact>();
  });

  it("accepts a pact with no schemas", () => {
    expectTypeOf(getPact).toExtend<AnyRoutePact>();
  });

  it("accepts a pact with only response", () => {
    expectTypeOf(getWithParamsPact).toExtend<AnyRoutePact>();
  });

  it("accepts a pact with only query", () => {
    expectTypeOf(getWithQueryPact).toExtend<AnyRoutePact>();
  });
});
