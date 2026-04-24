import {
  type AnyPactRoute,
  definePact,
  type ExpectedParams,
  type ExtractParams,
  type HasParams,
  type PayloadOption,
  type QueryOption,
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
  },
});

const getWithParamsPact = definePact({
  getById: {
    path: "/users/:id",
    method: "get",
    response: z.object({ id: z.string(), name: z.string() }),
  },
});

const getWithMultiParamsPact = definePact({
  getByOrgAndUser: {
    path: "/orgs/:orgId/users/:userId",
    method: "get",
  },
});

const postPact = definePact({
  create: {
    path: "/users",
    method: "post",
    request: z.object({ name: z.string(), email: z.string() }),
    response: z.object({ id: z.string(), name: z.string() }),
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
  },
});

const getWithOptionalQueryPact = definePact({
  list: {
    path: "/users",
    method: "get",
    query: z.object({
      page: z.string().optional(),
      limit: z.string().optional(),
    }),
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

  it("is never when no request schema", () => {
    expectTypeOf<RouteRequest<(typeof getPact)["get"]>>().toBeNever();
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

  it("is never when no response schema", () => {
    expectTypeOf<RouteResponse<(typeof getPact)["get"]>>().toBeNever();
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
    expectTypeOf(postPact["create"]).toExtend<AnyPactRoute>();
  });

  it("accepts a pact with no schemas", () => {
    expectTypeOf(getPact["get"]).toExtend<AnyPactRoute>();
  });

  it("accepts a pact with only response", () => {
    expectTypeOf(getWithParamsPact["getById"]).toExtend<AnyPactRoute>();
  });

  it("accepts a pact with only query", () => {
    expectTypeOf(getWithQueryPact["search"]).toExtend<AnyPactRoute>();
  });
});
