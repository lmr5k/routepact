import { buildEndpointUrl, definePact } from "@routepact/core";
import { describe, expect, it } from "vitest";
import z from "zod/v4";

const Pacts = definePact({
  profile: {
    path: "/users/:id/profile",
    method: "get",
    response: { 200: z.object({ ok: z.boolean() }) },
  },
  nested: {
    path: "/orgs/:org/repos/:repo",
    method: "get",
    response: { 200: z.object({ ok: z.boolean() }) },
  },
});

describe("path parameter encoding", () => {
  it("keeps a value with separators inside one segment", () => {
    expect(buildEndpointUrl(Pacts.profile, { params: { id: "a/b" } })).toBe(
      "/users/a%2Fb/profile",
    );
    expect(
      buildEndpointUrl(Pacts.profile, { params: { id: "../../admin" } }),
    ).toBe("/users/..%2F..%2Fadmin/profile");
  });

  it("does not double-decode an already-encoded value", () => {
    expect(
      buildEndpointUrl(Pacts.profile, { params: { id: "..%2f..%2fadmin" } }),
    ).toBe("/users/..%252f..%252fadmin/profile");
  });

  it("leaves ordinary values alone", () => {
    expect(buildEndpointUrl(Pacts.profile, { params: { id: "123" } })).toBe(
      "/users/123/profile",
    );
    expect(
      buildEndpointUrl(Pacts.nested, {
        params: { org: "acme", repo: "api.v2" },
      }),
    ).toBe("/orgs/acme/repos/api.v2");
  });
});

describe("path parameters that are not addressable segments", () => {
  it.each([
    ["..", "parent segment"],
    [".", "current segment"],
    ["", "empty"],
  ])("rejects %o (%s)", (id) => {
    expect(() =>
      buildEndpointUrl(Pacts.profile, { params: { id } }),
    ).toThrowError(/Invalid path parameter "id"/);
  });

  it("rejects the offending parameter in a multi-parameter path", () => {
    expect(() =>
      buildEndpointUrl(Pacts.nested, { params: { org: "acme", repo: ".." } }),
    ).toThrowError(/Invalid path parameter "repo"/);
  });

  it("still reports a missing parameter separately", () => {
    expect(() =>
      buildEndpointUrl(Pacts.nested, { params: { org: "acme" } as never }),
    ).toThrowError("Missing required path parameter: repo");
  });
});

describe("a value that merely looks like a dot segment is safe", () => {
  // `encodeURIComponent` escapes the `%`, so these travel as their literal
  // characters in one distinct segment rather than collapsing.
  it.each(["%2e%2e", "%2E%2E", ".%2e", "%2e", "..."])(
    "transmits %o as a literal segment",
    (id) => {
      const path = buildEndpointUrl(Pacts.profile, { params: { id } });
      const { pathname } = new URL(`https://api.test${path}`);

      expect(pathname).toBe(`/users/${encodeURIComponent(id)}/profile`);
      expect(decodeURIComponent(pathname.split("/")[2])).toBe(id);
    },
  );
});

describe("the URLs the rejected values would have produced", () => {
  it.each([
    ["..", "/profile"],
    [".", "/users/profile"],
    ["", "/users//profile"],
  ])(
    "%o would have resolved to %s instead of /users/:id/profile",
    (id, resolved) => {
      // Rejecting is the only option: the WHATWG parser reads `%2e` as `.`, so
      // escaping `..` into `%2e%2e` would collapse just the same. There is
      // nothing to encode these into.
      const wouldBe = new URL(
        `https://api.test/users/${encodeURIComponent(id)}/profile`,
      );
      expect(wouldBe.pathname).toBe(resolved);
      expect(() =>
        buildEndpointUrl(Pacts.profile, { params: { id } }),
      ).toThrow();
    },
  );

  it("confirms escaping would not have helped", () => {
    // The reason the fix is a rejection rather than an encoding.
    expect(new URL("https://api.test/users/%2e%2e/profile").pathname).toBe(
      "/profile",
    );
  });
});
