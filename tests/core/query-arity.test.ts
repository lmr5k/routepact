import { type ValidationError, validateQuery } from "@routepact/core";
import { describe, expect, it } from "vitest";
import { z } from "zod";

function counted(inner: z.ZodType) {
  let calls = 0;
  return {
    schema: {
      "~standard": {
        version: 1 as const,
        vendor: "test",
        validate: (value: unknown) => {
          calls += 1;
          return inner["~standard"].validate(value);
        },
      },
    } as never,
    calls: () => calls,
  };
}

describe("query arity", () => {
  it("widens a lone value for a key declared as an array", async () => {
    const schema = z.object({ tags: z.array(z.string()) });
    expect(await validateQuery(schema, { tags: "a" })).toEqual({
      tags: ["a"],
    });
    expect(await validateQuery(schema, { tags: ["a", "b"] })).toEqual({
      tags: ["a", "b"],
    });
  });

  it("narrows a one-element list for a key declared as a scalar", async () => {
    const schema = z.object({ id: z.string() });
    expect(await validateQuery(schema, { id: ["a"] })).toEqual({ id: "a" });
  });

  it("flips only the keys that failed", async () => {
    const schema = z.object({
      tags: z.array(z.string()),
      q: z.string(),
    });
    expect(await validateQuery(schema, { tags: "a", q: "alice" })).toEqual({
      tags: ["a"],
      q: "alice",
    });
  });
});

describe("query arity is not remembered across requests", () => {
  it("costs the same for every request regardless of what came before", async () => {
    const { schema, calls } = counted(z.object({ id: z.string() }));

    await validateQuery(schema, { id: "ok" });
    const baseline = calls();
    expect(baseline).toBe(1);

    // Previously this taught the schema to pre-flip `id`, permanently doubling
    // the cost of every later request that sent it as a plain string.
    await validateQuery(schema, { id: ["poison"] });

    const before = calls();
    for (let i = 0; i < 5; i++) {
      await validateQuery(schema, { id: `ok${i}` });
    }
    expect(calls() - before).toBe(5);
  });

  it("reports issues describing what the client actually sent", async () => {
    const schema = z.object({ id: z.string(), other: z.number() });

    // A request that would previously have poisoned `id`.
    await validateQuery(schema, { id: ["poison"], other: 1 });

    let paths: unknown[] = [];
    try {
      await validateQuery(schema, { id: "abc", other: "not a number" });
      expect.unreachable("expected validation to fail");
    } catch (error) {
      paths = (error as ValidationError).cause.map((issue) => issue.path?.[0]);
    }

    // `id` was a valid string, so nothing should be reported against it.
    expect(paths).toContain("other");
    expect(paths).not.toContain("id");
  });

  it("validates identically whatever order requests arrive in", async () => {
    const schema = z.object({ tags: z.array(z.string()), q: z.string() });
    const requests = [
      { tags: "a", q: "x" },
      { tags: ["a", "b"], q: "x" },
      { tags: ["c"], q: "x" },
    ];

    const forward = [];
    for (const request of requests) {
      forward.push(await validateQuery(schema, request));
    }

    const reversed = [];
    for (const request of [...requests].reverse()) {
      reversed.push(await validateQuery(schema, request));
    }

    expect(forward).toEqual([
      { tags: ["a"], q: "x" },
      { tags: ["a", "b"], q: "x" },
      { tags: ["c"], q: "x" },
    ]);
    expect(reversed.reverse()).toEqual(forward);
  });

  it("does not revalidate when no key can be flipped", async () => {
    const { schema, calls } = counted(
      z.object({ a: z.string() }).refine(() => false, "always fails"),
    );

    await validateQuery(schema, { a: "fine" }).catch(() => {});

    // The refinement fails at the object level, so there is no key to flip and
    // a retry would repeat the identical validation.
    expect(calls()).toBe(1);
  });
});
