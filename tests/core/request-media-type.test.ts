import { definePact, ValidationError } from "@routepact/core";
import { createRouter, toExpressRouter } from "@routepact/express";
import {
  createRouter as createHonoRouter,
  toHonoRouter,
} from "@routepact/hono";
import express from "express";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { request } from "../support/http.js";

const TransferPacts = definePact({
  transfer: {
    method: "post",
    path: "/transfer",
    request: z.object({ to: z.string(), amount: z.number() }),
    response: { 200: z.object({ ok: z.boolean() }) },
  },
});

let handlerRuns = 0;

beforeEach(() => {
  handlerRuns = 0;
});

const transferHandlers = {
  transfer: (route: { handler: (fn: () => unknown) => unknown }) =>
    route.handler(() => {
      handlerRuns += 1;
      return { status: 200, body: { ok: true } };
    }),
};

function expressApp() {
  const app = express();
  // Deliberately parses every media type, so the 415 below is routepact's own
  // gate rather than a side effect of express.json()'s default type filter.
  app.use(express.json({ type: () => true }));
  app.use(
    toExpressRouter(
      createRouter(TransferPacts).routes(transferHandlers as never),
    ),
  );
  app.use(
    (
      error: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res.status(error instanceof ValidationError ? error.status : 500).end();
    },
  );
  return app;
}

function honoApp() {
  const app = toHonoRouter(
    createHonoRouter(TransferPacts).routes(transferHandlers as never),
  );
  app.onError((error, c) =>
    c.body(
      null,
      (error instanceof ValidationError ? error.status : 500) as never,
    ),
  );
  return app;
}

const payload = JSON.stringify({ to: "someone", amount: 100 });

async function postBoth(contentType?: string) {
  const expressReq = request(expressApp()).post("/transfer");
  if (contentType) {
    expressReq.set("Content-Type", contentType);
  }
  const expressRes = await expressReq.send(payload);

  const honoRes = await honoApp().request("/transfer", {
    method: "POST",
    body: payload,
    headers: contentType ? { "Content-Type": contentType } : {},
  });

  return { express: expressRes.status, hono: honoRes.status };
}

describe("request media type - accepted", () => {
  it.each([
    ["application/json", "plain"],
    ["application/json; charset=utf-8", "with parameters"],
    ["application/JSON", "case-insensitive"],
    ["application/vnd.api+json", "+json structured suffix"],
  ])("accepts %s (%s)", async (contentType) => {
    expect(await postBoth(contentType)).toEqual({ express: 200, hono: 200 });
    expect(handlerRuns).toBe(2);
  });
});

describe("request media type - rejected", () => {
  it.each([
    ["text/plain", "CORS-safelisted"],
    ["text/plain;charset=UTF-8", "CORS-safelisted with parameters"],
    ["application/x-www-form-urlencoded", "CORS-safelisted"],
    ["multipart/form-data", "CORS-safelisted"],
    ["application/jsonx", "not a JSON media type"],
  ])("rejects %s (%s) with 415", async (contentType) => {
    expect(await postBoth(contentType)).toEqual({ express: 415, hono: 415 });
  });

  it("rejects a missing Content-Type with 415", async () => {
    expect(await postBoth()).toEqual({ express: 415, hono: 415 });
  });

  it("never reaches the handler for a rejected media type", async () => {
    await postBoth("text/plain");
    expect(handlerRuns).toBe(0);
  });
});

describe("request media type - scope", () => {
  it("does not apply to routes that declare no request body", async () => {
    const ReadPacts = definePact({
      list: {
        method: "get",
        path: "/list",
        response: { 200: z.object({ ok: z.boolean() }) },
      },
    });
    const handlers = {
      list: (route: { handler: (fn: () => unknown) => unknown }) =>
        route.handler(() => ({ status: 200, body: { ok: true } })),
    };

    const expressRes = await request(
      express().use(
        toExpressRouter(createRouter(ReadPacts).routes(handlers as never)),
      ),
    ).get("/list");
    const honoRes = await toHonoRouter(
      createHonoRouter(ReadPacts).routes(handlers as never),
    ).request("/list");

    expect(expressRes.status).toBe(200);
    expect(honoRes.status).toBe(200);
  });

  it("reports malformed JSON under a correct content type as 400", async () => {
    const res = await honoApp().request("/transfer", {
      method: "POST",
      body: "}{ not json",
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(400);
    expect(handlerRuns).toBe(0);
  });
});
