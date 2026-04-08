import { buildEndpointUrl, definePact } from "@routepact/core";
import { describe, expect, it } from "vitest";
import z from "zod/v4";

const pact = definePact({
  path: "/users/:id",
  method: "get",
});

const simplePact = definePact({
  path: "/users",
  method: "get",
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    active: z.string().optional(),
  }),
});

describe("buildEndpoint", () => {
  it("replaces a single path param", () => {
    expect(buildEndpointUrl(pact, { params: { id: "123" } })).toBe(
      "/users/123",
    );
  });

  it("URL-encodes path param values", () => {
    expect(buildEndpointUrl(pact, { params: { id: "hello world" } })).toBe(
      "/users/hello%20world",
    );
  });

  it("URL-encodes special characters in path params", () => {
    expect(buildEndpointUrl(pact, { params: { id: "a/b&c=d" } })).toBe(
      "/users/a%2Fb%26c%3Dd",
    );
  });

  it("throws when a required path param is missing", () => {
    // biome-ignore lint/suspicious/noExplicitAny: for test
    expect(() => buildEndpointUrl(pact, {} as any)).toThrow(
      "Missing required path parameter: id",
    );
  });

  it("appends a query string from string values", () => {
    const result = buildEndpointUrl(simplePact, {
      query: { page: "1", limit: "10" },
    });
    expect(result).toContain("page=1");
    expect(result).toContain("limit=10");
  });

  it("coerces boolean query params to strings", () => {
    const result = buildEndpointUrl(simplePact, { query: { active: "true" } });
    expect(result).toContain("active=true");
  });

  it("returns bare path when no queries are provided", () => {
    expect(buildEndpointUrl(simplePact)).toBe("/users");
  });

  it("replaces multiple path params", () => {
    const multiPact = definePact({
      path: "/orgs/:org/users/:id",
      method: "get",
    });
    expect(
      buildEndpointUrl(multiPact, { params: { org: "acme", id: "42" } }),
    ).toBe("/orgs/acme/users/42");
  });
});
