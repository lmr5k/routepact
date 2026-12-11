import {
  createPactDefinition,
  definePact,
  type HttpMethod,
  type RouteInfo,
} from "@routepact/core";
import { createRouter, defineMiddleware } from "@routepact/hono";
import { describe, expect, expectTypeOf, it } from "vitest";
import z from "zod/v4";

type OperatorMeta = { operatorAccess: "none" | "read" | "configure" };

const defineCustomerPact = createPactDefinition<OperatorMeta>();

const CustomerPact = defineCustomerPact({
  list: {
    path: "/users",
    method: "get",
    description: "Lists users",
    meta: { operatorAccess: "read" },
    response: { 200: z.object({ ok: z.boolean() }) },
  },
  update: {
    path: "/users/:id",
    method: "put",
    meta: { operatorAccess: "configure" },
    request: z.object({ name: z.string() }),
    response: { 204: null },
  },
});

const PlainPact = definePact({
  list: {
    path: "/users",
    method: "get",
    response: { 200: z.object({ ok: z.boolean() }) },
  },
});

const requireOperatorAccess = defineMiddleware<void, { meta: OperatorMeta }>(
  ({ route }) => {
    expectTypeOf(route.meta).toEqualTypeOf<OperatorMeta>();
  },
);

describe("createPactDefinition", () => {
  it("returns the pact unchanged", () => {
    expect(CustomerPact.list.meta).toEqual({ operatorAccess: "read" });
    expect(CustomerPact.list.description).toBe("Lists users");
  });

  it("requires meta on every route", () => {
    defineCustomerPact({
      // @ts-expect-error meta is missing
      list: {
        path: "/users",
        method: "get",
        response: { 200: z.object({ ok: z.boolean() }) },
      },
    });
  });

  it("checks the meta shape", () => {
    defineCustomerPact({
      list: {
        path: "/users",
        method: "get",
        // @ts-expect-error "write" is not an operator access level
        meta: { operatorAccess: "write" },
        response: { 200: z.object({ ok: z.boolean() }) },
      },
    });
  });

  it("keeps the literal meta of each route", () => {
    expectTypeOf(CustomerPact.list.meta).toEqualTypeOf<{
      readonly operatorAccess: "read";
    }>();
  });

  it("leaves meta optional and untyped in definePact", () => {
    definePact({
      list: {
        path: "/users",
        method: "get",
        meta: 42,
        response: { 200: z.object({ ok: z.boolean() }) },
      },
    });
  });

  it("only accepts a string description", () => {
    definePact({
      list: {
        path: "/users",
        method: "get",
        // @ts-expect-error description is a plain string
        description: { text: "Lists users" },
        response: { 200: z.object({ ok: z.boolean() }) },
      },
    });
  });
});

describe("ctx.route types", () => {
  it("types route-level middleware and handlers from their route", () => {
    createRouter(CustomerPact).routes({
      list: (route) =>
        route
          .use(({ route }) => {
            expectTypeOf(route.key).toEqualTypeOf<"list">();
            expectTypeOf(route.path).toEqualTypeOf<"/users">();
            expectTypeOf(route.method).toEqualTypeOf<"get">();
            expectTypeOf(route.description).toEqualTypeOf<string | undefined>();
            expectTypeOf(route.meta).toEqualTypeOf<{
              readonly operatorAccess: "read";
            }>();
          })
          .handler(({ route }) => {
            expectTypeOf(route.meta.operatorAccess).toEqualTypeOf<"read">();
            return { status: 200, body: { ok: true } };
          }),
      update: (route) => route.handler(() => ({ status: 204 })),
    });
  });

  it("types router-level middleware as a union over the pact's routes", () => {
    createRouter(CustomerPact)
      .use(({ route }) => {
        expectTypeOf(route.key).toEqualTypeOf<"list" | "update">();
        expectTypeOf(route.meta.operatorAccess).toEqualTypeOf<
          "read" | "configure"
        >();
        if (route.key === "update") {
          expectTypeOf(route.method).toEqualTypeOf<"put">();
          expectTypeOf(route.meta.operatorAccess).toEqualTypeOf<"configure">();
        }
      })
      .routes({
        list: (route) =>
          route.handler(() => ({ status: 200, body: { ok: true } })),
        update: (route) => route.handler(() => ({ status: 204 })),
      });
  });

  it("types meta as undefined on routes that declare none", () => {
    createRouter(PlainPact)
      .use(({ route }) => {
        expectTypeOf(route.meta).toEqualTypeOf<undefined>();
      })
      .routes({
        list: (route) =>
          route.handler(() => ({ status: 200, body: { ok: true } })),
      });
  });

  it("accepts middleware requiring meta on a pact that has it", () => {
    createRouter(CustomerPact)
      .use(requireOperatorAccess)
      .routes({
        list: (route) =>
          route
            .use(requireOperatorAccess)
            .handler(() => ({ status: 200, body: { ok: true } })),
        update: (route) => route.handler(() => ({ status: 204 })),
      });
  });

  it("rejects middleware requiring meta on a pact without it", () => {
    createRouter(PlainPact)
      // @ts-expect-error the pact's routes declare no meta
      .use(requireOperatorAccess)
      .routes({
        list: (route) =>
          route
            // @ts-expect-error the route declares no meta
            .use(requireOperatorAccess)
            .handler(() => ({ status: 200, body: { ok: true } })),
      });
  });

  it("gives reusable middleware without a meta requirement a generic route", () => {
    defineMiddleware(({ route }) => {
      expectTypeOf(route).toEqualTypeOf<RouteInfo<unknown>>();
      expectTypeOf(route.method).toEqualTypeOf<HttpMethod>();
    });
  });
});
