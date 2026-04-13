import { ClientValidationError, createRequest } from "@routepact/client";
import { definePact, definePactGroup } from "@routepact/core";
import { describe, expect, it, vi } from "vitest";
import z from "zod/v4";

const userSchema = z.object({ id: z.string(), name: z.string() });

const UserPacts = definePactGroup({
  get: definePact({
    path: "/users/:id",
    method: "get",
    response: userSchema,
    query: z.object({ test: z.string().optional() }),
  }),
  create: definePact({
    path: "/users",
    method: "post",
    request: z.object({ name: z.string() }),
    response: z.object({ id: z.string(), name: z.string() }),
  }),
});

function makeKy(responseData: unknown, ok = true, status = 200) {
  const response: Response = {
    ok,
    status,
    statusText: ok ? "OK" : "Error",
    json: async () => responseData,
  } as Response;

  const method = vi.fn(async () => response);
  return {
    get: method,
    post: method,
    patch: method,
    put: method,
    delete: method,
  } as never;
}

describe("createRequest", () => {
  it("returns validated resource on success", async () => {
    const ky = makeKy({ id: "1", name: "Alice" });
    const request = createRequest(ky, "https://api.test");

    const result = await request(UserPacts.get, {
      params: { id: "1" },
      query: {},
    });

    expect(result).toEqual({ id: "1", name: "Alice" });
  });

  it("throws ClientValidationError when response fails schema", async () => {
    const ky = makeKy({ id: 999, name: "Alice" });
    const request = createRequest(ky, "https://api.test");

    await expect(
      request(UserPacts.get, { params: { id: "1" } }),
    ).rejects.toBeInstanceOf(ClientValidationError);
  });

  it("throws on non-2xx HTTP response", async () => {
    const ky = makeKy({ message: "Not found" }, false, 404);
    const request = createRequest(ky, "https://api.test");

    await expect(request(UserPacts.get, { params: { id: "1" } })).rejects.toThrow(
      "HTTP error 404",
    );
  });

  it("validates payload before sending", async () => {
    const ky = makeKy({ id: "2", name: "Bob" });
    const request = createRequest(ky, "https://api.test");

    await expect(
      request(UserPacts.create, { payload: { name: 123 } as never }),
    ).rejects.toThrow();
  });

  it("sends request with valid payload without throwing", async () => {
    const ky = makeKy({ id: "2", name: "Bob" });
    const request = createRequest(ky, "https://api.test");

    const result = await request(UserPacts.create, { payload: { name: "Bob" } });

    expect(result).toEqual({ id: "2", name: "Bob" });
  });
});
