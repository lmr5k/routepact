import { buildEndpoint, definePact } from "@routepact/core";
import { describe, expect, it } from "vitest";
import z from "zod/v4";

const pact = definePact({
  path: "/users/:id",
  method: "get" as const,
  params: z.object({ id: z.string() }),
});

const simplePact = definePact({
  path: "/users",
  method: "get" as const,
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    active: z.string().optional(),
  }),
});

describe("buildEndpoint", () => {
  it("replaces a single path param", () => {
    expect(buildEndpoint(pact, { params: { id: "123" } })).toBe("/users/123");
  });

  it("URL-encodes path param values", () => {
    expect(buildEndpoint(pact, { params: { id: "hello world" } })).toBe(
      "/users/hello%20world",
    );
  });

  it("URL-encodes special characters in path params", () => {
    expect(buildEndpoint(pact, { params: { id: "a/b&c=d" } })).toBe(
      "/users/a%2Fb%26c%3Dd",
    );
  });

  it("throws when a required path param is missing", () => {
    // biome-ignore lint/suspicious/noExplicitAny: for test
    expect(() => buildEndpoint(pact, {} as any)).toThrow(
      "Missing required path parameter: id",
    );
  });

  it("appends a query string from string values", () => {
    const result = buildEndpoint(simplePact, {
      queries: { page: "1", limit: "10" },
    });
    expect(result).toContain("page=1");
    expect(result).toContain("limit=10");
  });

  it("coerces boolean query params to strings", () => {
    const result = buildEndpoint(simplePact, { queries: { active: "true" } });
    expect(result).toContain("active=true");
  });

  it("returns bare path when no queries are provided", () => {
    expect(buildEndpoint(simplePact)).toBe("/users");
  });

  it("replaces multiple path params", () => {
    const multiPact = definePact({
      path: "/orgs/:org/users/:id",
      method: "get",
      params: z.object({ id: z.string(), org: z.string() }),
    });
    expect(
      buildEndpoint(multiPact, { params: { org: "acme", id: "42" } }),
    ).toBe("/orgs/acme/users/42");
  });
});
