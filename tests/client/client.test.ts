import {
  ClientValidationError,
  createClient,
  UnexpectedStatusError,
} from "@routepact/client";
import { definePact } from "@routepact/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import z from "zod/v4";

const userSchema = z.object({ id: z.string(), name: z.string() });

const UserPacts = definePact({
  get: {
    path: "/users/:id",
    method: "get",
    response: {
      200: userSchema,
      404: z.object({ error: z.string() }),
    },
    query: z.object({ test: z.string().optional() }),
  },
  create: {
    path: "/users",
    method: "post",
    request: z.object({ name: z.string() }),
    response: { 200: z.object({ id: z.string(), name: z.string() }) },
  },
});

const NoContentPacts = definePact({
  remove: {
    path: "/users/:id",
    method: "delete",
    response: { 204: null },
  },
});

function makeFetch(responseData: unknown, status = 200) {
  const response = new Response(JSON.stringify(responseData), {
    status,
    headers: { "Content-Type": "application/json" },
  });

  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response),
  );
  return vi.mocked(fetch);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createRequest", () => {
  it("returns the status and validated body on success", async () => {
    makeFetch({ id: "1", name: "Alice" });
    const client = createClient("https://api.test", {
      defaultResponses: { 400: z.object({ error: z.string() }) },
    });

    const result = await client.request(UserPacts.get, {
      params: { id: "1" },
      query: {},
    });

    expect(result).toEqual({ status: 200, body: { id: "1", name: "Alice" } });
  });

  it("sends an array query param as a repeated key", async () => {
    const SearchPacts = definePact({
      search: {
        path: "/users",
        method: "get",
        query: z.object({ tags: z.array(z.string()) }),
        response: { 200: userSchema },
      },
    });
    const mockFetch = makeFetch({ id: "1", name: "Alice" });

    await createClient("https://api.test").request(SearchPacts.search, {
      query: { tags: ["a", "b"] },
    });

    const sent = mockFetch.mock.calls[0][0] as Request;
    expect(sent.url).toBe("https://api.test/users?tags=a&tags=b");
  });

  it("throws ClientValidationError when the body fails the status schema", async () => {
    makeFetch({ id: 999, name: "Alice" });
    const client = createClient("https://api.test");

    await expect(
      client.request(UserPacts.get, { params: { id: "1" } }),
    ).rejects.toBeInstanceOf(ClientValidationError);
  });

  it("validates a declared error status against its own schema", async () => {
    makeFetch({ error: "not found" }, 404);
    const client = createClient("https://api.test");

    const result = await client.request(UserPacts.get, { params: { id: "1" } });

    expect(result).toEqual({ status: 404, body: { error: "not found" } });
  });

  it("throws UnexpectedStatusError for a status not declared on the route", async () => {
    makeFetch({ anything: "goes" }, 503);
    const client = createClient("https://api.test");

    await expect(
      client.request(UserPacts.get, { params: { id: "1" } }),
    ).rejects.toBeInstanceOf(UnexpectedStatusError);
  });

  it("attaches the status and parsed body to UnexpectedStatusError", async () => {
    makeFetch({ anything: "goes" }, 503);
    const client = createClient("https://api.test");

    const error = await client
      .request(UserPacts.get, { params: { id: "1" } })
      .catch((e) => e as UnexpectedStatusError);
    expect(error.status).toBe(503);
    expect(error.body).toEqual({ anything: "goes" });
  });

  it("returns no body for a status declared as null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    const client = createClient("https://api.test");

    const result = await client.request(NoContentPacts.remove, {
      params: { id: "1" },
    });

    expect(result).toEqual({ status: 204, body: undefined });
  });

  it("validates payload before sending", async () => {
    makeFetch({ id: "2", name: "Bob" });
    const client = createClient("https://api.test");

    await expect(
      client.request(UserPacts.create, { payload: { name: 123 } as never }),
    ).rejects.toThrow();
  });

  it("sends request with valid payload without throwing", async () => {
    makeFetch({ id: "2", name: "Bob" });
    const client = createClient("https://api.test");

    const result = await client.request(UserPacts.create, {
      payload: { name: "Bob" },
    });

    expect(result).toEqual({ status: 200, body: { id: "2", name: "Bob" } });
  });
});

describe("createRequest — beforeRequest hooks", () => {
  it("attaches an auth header to every outgoing request", async () => {
    const mockFetch = makeFetch({ id: "1", name: "Alice" });

    const client = createClient("https://api.test", {
      beforeRequest: [
        (req) =>
          new Request(req, {
            headers: {
              ...Object.fromEntries(req.headers),
              Authorization: "Bearer secret-token",
            },
          }),
      ],
    });

    await client.request(UserPacts.get, { params: { id: "1" } });

    const sent = mockFetch.mock.calls[0][0] as Request;
    expect(sent.headers.get("Authorization")).toBe("Bearer secret-token");
  });

  it("runs multiple beforeRequest hooks in order", async () => {
    const mockFetch = makeFetch({ id: "1", name: "Alice" });
    const order: string[] = [];

    const client = createClient("https://api.test", {
      beforeRequest: [
        (req) => {
          order.push("first");
          return new Request(req, {
            headers: { ...Object.fromEntries(req.headers), "X-First": "1" },
          });
        },
        (req) => {
          order.push("second");
          return new Request(req, {
            headers: { ...Object.fromEntries(req.headers), "X-Second": "2" },
          });
        },
      ],
    });

    await client.request(UserPacts.get, { params: { id: "1" } });

    const sent = mockFetch.mock.calls[0][0] as Request;
    expect(order).toEqual(["first", "second"]);
    expect(sent.headers.get("X-First")).toBe("1");
    expect(sent.headers.get("X-Second")).toBe("2");
  });

  it("a hook that returns void leaves the request unchanged", async () => {
    const mockFetch = makeFetch({ id: "1", name: "Alice" });
    const spy = vi.fn();

    const client = createClient("https://api.test", {
      beforeRequest: [
        (req) => {
          spy(req.url);
          // no return — request passes through unmodified
        },
      ],
    });

    await client.request(UserPacts.get, { params: { id: "1" } });

    expect(spy).toHaveBeenCalledWith("https://api.test/users/1");
    const sent = mockFetch.mock.calls[0][0] as Request;
    expect(sent.headers.get("Authorization")).toBeNull();
  });
});

describe("createRequest — fetchInit", () => {
  it("forwards credentials: include to every fetch call", async () => {
    const mockFetch = makeFetch({ id: "1", name: "Alice" });

    const client = createClient("https://api.test", {
      fetchInit: { credentials: "include" },
    });

    await client.request(UserPacts.get, { params: { id: "1" } });

    const sent = mockFetch.mock.calls[0][0] as Request;
    expect(sent.credentials).toBe("include");
  });

  it("combines fetchInit with beforeRequest hooks", async () => {
    const mockFetch = makeFetch({ id: "1", name: "Alice" });

    const client = createClient("https://api.test", {
      fetchInit: { credentials: "include" },
      beforeRequest: [
        (req) =>
          new Request(req, {
            headers: {
              ...Object.fromEntries(req.headers),
              Authorization: "Bearer token",
            },
          }),
      ],
    });

    await client.request(UserPacts.get, { params: { id: "1" } });

    const sent = mockFetch.mock.calls[0][0] as Request;
    expect(sent.credentials).toBe("include");
    expect(sent.headers.get("Authorization")).toBe("Bearer token");
  });
});

describe("createRequest — afterResponse hooks", () => {
  it("receives the original request and the response for logging", async () => {
    makeFetch({ id: "1", name: "Alice" });
    const log = vi.fn();

    const client = createClient("https://api.test", {
      afterResponse: [
        (req, res) => {
          log(`${req.method} ${req.url} -> ${res.status}`);
        },
      ],
    });

    await client.request(UserPacts.get, { params: { id: "1" } });

    expect(log).toHaveBeenCalledWith("GET https://api.test/users/1 -> 200");
  });

  it("can observe 401 responses for auth failure tracking", async () => {
    makeFetch({ message: "Unauthorized" }, 401);
    const onUnauthorized = vi.fn();

    const client = createClient("https://api.test", {
      afterResponse: [
        (_req, res) => {
          if (res.status === 401) {
            onUnauthorized();
          }
        },
      ],
    });

    // 401 is not declared on the pact, so the request throws — but the
    // afterResponse hook still runs and is what observes the failure.
    await expect(
      client.request(UserPacts.get, { params: { id: "1" } }),
    ).rejects.toBeInstanceOf(UnexpectedStatusError);

    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it("can replace the response object returned to the client", async () => {
    makeFetch({ id: "1", name: "Alice" });

    const client = createClient("https://api.test", {
      afterResponse: [
        (_req, res) =>
          new Response(res.body, {
            status: res.status,
            headers: {
              ...Object.fromEntries(res.headers),
              "X-Intercepted": "true",
            },
          }),
      ],
    });

    // the hook replaces the response — the request should still succeed
    const result = await client.request(UserPacts.get, { params: { id: "1" } });
    expect(result).toEqual({ status: 200, body: { id: "1", name: "Alice" } });
  });

  it("runs multiple afterResponse hooks in order", async () => {
    makeFetch({ id: "1", name: "Alice" });
    const order: string[] = [];

    const client = createClient("https://api.test", {
      afterResponse: [
        () => {
          order.push("first");
        },
        () => {
          order.push("second");
        },
      ],
    });

    await client.request(UserPacts.get, { params: { id: "1" } });

    expect(order).toEqual(["first", "second"]);
  });
});
