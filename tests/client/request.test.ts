import { ClientValidationError, createRequest, type RequestConfig } from "@routepact/client";
import { definePact } from "@routepact/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import z from "zod/v4";

const userSchema = z.object({ id: z.string(), name: z.string() });

const UserPacts = definePact({
  get: {
    path: "/users/:id",
    method: "get",
    response: userSchema,
    query: z.object({ test: z.string().optional() }),
  },
  create: {
    path: "/users",
    method: "post",
    request: z.object({ name: z.string() }),
    response: z.object({ id: z.string(), name: z.string() }),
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
  it("returns validated resource on success", async () => {
    makeFetch({ id: "1", name: "Alice" });
    const request = createRequest("https://api.test");

    const result = await request(UserPacts.get, {
      params: { id: "1" },
      query: {},
    });

    expect(result).toEqual({ id: "1", name: "Alice" });
  });

  it("throws ClientValidationError when response fails schema", async () => {
    makeFetch({ id: 999, name: "Alice" });
    const request = createRequest("https://api.test");

    await expect(
      request(UserPacts.get, { params: { id: "1" } }),
    ).rejects.toBeInstanceOf(ClientValidationError);
  });

  it("throws on non-2xx HTTP response", async () => {
    makeFetch({ message: "Not found" }, 404);
    const request = createRequest("https://api.test");

    await expect(
      request(UserPacts.get, { params: { id: "1" } }),
    ).rejects.toThrow("HTTP error 404");
  });

  it("validates payload before sending", async () => {
    makeFetch({ id: "2", name: "Bob" });
    const request = createRequest("https://api.test");

    await expect(
      request(UserPacts.create, { payload: { name: 123 } as never }),
    ).rejects.toThrow();
  });

  it("sends request with valid payload without throwing", async () => {
    makeFetch({ id: "2", name: "Bob" });
    const request = createRequest("https://api.test");

    const result = await request(UserPacts.create, {
      payload: { name: "Bob" },
    });

    expect(result).toEqual({ id: "2", name: "Bob" });
  });
});

describe("createRequest — beforeRequest hooks", () => {
  it("attaches an auth header to every outgoing request", async () => {
    const mockFetch = makeFetch({ id: "1", name: "Alice" });

    const request = createRequest("https://api.test", {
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

    await request(UserPacts.get, { params: { id: "1" } });

    const sent = mockFetch.mock.calls[0][0] as Request;
    expect(sent.headers.get("Authorization")).toBe("Bearer secret-token");
  });

  it("runs multiple beforeRequest hooks in order", async () => {
    const mockFetch = makeFetch({ id: "1", name: "Alice" });
    const order: string[] = [];

    const request = createRequest("https://api.test", {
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

    await request(UserPacts.get, { params: { id: "1" } });

    const sent = mockFetch.mock.calls[0][0] as Request;
    expect(order).toEqual(["first", "second"]);
    expect(sent.headers.get("X-First")).toBe("1");
    expect(sent.headers.get("X-Second")).toBe("2");
  });

  it("a hook that returns void leaves the request unchanged", async () => {
    const mockFetch = makeFetch({ id: "1", name: "Alice" });
    const spy = vi.fn();

    const request = createRequest("https://api.test", {
      beforeRequest: [
        (req) => {
          spy(req.url);
          // no return — request passes through unmodified
        },
      ],
    });

    await request(UserPacts.get, { params: { id: "1" } });

    expect(spy).toHaveBeenCalledWith("https://api.test/users/1");
    const sent = mockFetch.mock.calls[0][0] as Request;
    expect(sent.headers.get("Authorization")).toBeNull();
  });
});

describe("createRequest — fetchInit", () => {
  it("forwards credentials: include to every fetch call", async () => {
    const mockFetch = makeFetch({ id: "1", name: "Alice" });

    const request = createRequest("https://api.test", {
      fetchInit: { credentials: "include" },
    });

    await request(UserPacts.get, { params: { id: "1" } });

    const sent = mockFetch.mock.calls[0][0] as Request;
    expect(sent.credentials).toBe("include");
  });

  it("combines fetchInit with beforeRequest hooks", async () => {
    const mockFetch = makeFetch({ id: "1", name: "Alice" });

    const request = createRequest("https://api.test", {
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

    await request(UserPacts.get, { params: { id: "1" } });

    const sent = mockFetch.mock.calls[0][0] as Request;
    expect(sent.credentials).toBe("include");
    expect(sent.headers.get("Authorization")).toBe("Bearer token");
  });
});

describe("createRequest — afterResponse hooks", () => {
  it("receives the original request and the response for logging", async () => {
    makeFetch({ id: "1", name: "Alice" });
    const log = vi.fn();

    const request = createRequest("https://api.test", {
      afterResponse: [
        (req, res) => {
          log(`${req.method} ${req.url} -> ${res.status}`);
        },
      ],
    });

    await request(UserPacts.get, { params: { id: "1" } });

    expect(log).toHaveBeenCalledWith("GET https://api.test/users/1 -> 200");
  });

  it("can observe 401 responses for auth failure tracking", async () => {
    makeFetch({ message: "Unauthorized" }, 401);
    const onUnauthorized = vi.fn();

    const request = createRequest("https://api.test", {
      afterResponse: [
        (_req, res) => {
          if (res.status === 401) onUnauthorized();
        },
      ],
    });

    await expect(
      request(UserPacts.get, { params: { id: "1" } }),
    ).rejects.toThrow("HTTP error 401");

    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it("can replace the response object returned to the client", async () => {
    makeFetch({ id: "1", name: "Alice" });

    const request = createRequest("https://api.test", {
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
    const result = await request(UserPacts.get, { params: { id: "1" } });
    expect(result).toEqual({ id: "1", name: "Alice" });
  });

  it("runs multiple afterResponse hooks in order", async () => {
    makeFetch({ id: "1", name: "Alice" });
    const order: string[] = [];

    const request = createRequest("https://api.test", {
      afterResponse: [
        () => {
          order.push("first");
        },
        () => {
          order.push("second");
        },
      ],
    });

    await request(UserPacts.get, { params: { id: "1" } });

    expect(order).toEqual(["first", "second"]);
  });
});
