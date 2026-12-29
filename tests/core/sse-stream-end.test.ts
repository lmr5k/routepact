import { createServer } from "node:http";
import { definePact } from "@routepact/core";
import { createRouter, toExpressRouter } from "@routepact/express";
import {
  createRouter as createHonoRouter,
  toHonoRouter,
} from "@routepact/hono";
import express from "express";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { listenOnLoopback } from "../support/http.js";

const StreamPacts = definePact({
  events: {
    method: "get",
    path: "/sse",
    sse: true,
    events: z.object({ n: z.number() }),
  },
});

const options = { onStreamError: () => {} };

/** Sends one event and then waits for the end of the stream. */
function createWaiting() {
  const seen = { started: 0, ended: 0 };
  const wait = async (
    sendEvent: (data: { n: number }) => void | Promise<void>,
    signal: AbortSignal,
  ) => {
    seen.started += 1;
    await sendEvent({ n: 1 });
    await new Promise<void>((resolve) => {
      if (signal.aborted) {
        resolve();
      }
      signal.addEventListener("abort", () => resolve(), { once: true });
    });
    seen.ended += 1;
  };
  return { seen, wait };
}

async function serveExpress() {
  const { seen, wait } = createWaiting();
  const built = createRouter(StreamPacts).routes({
    events: (route) =>
      route.handler(({ sendEvent, signal }) => wait(sendEvent, signal)),
  });
  const app = express().use(toExpressRouter(built, options));
  const server = await listenOnLoopback(createServer(app));
  const { port } = server.address() as { port: number };
  const close = () => {
    server.close();
    server.closeAllConnections();
  };
  return { seen, url: `http://127.0.0.1:${port}/sse`, close };
}

function createHono() {
  const { seen, wait } = createWaiting();
  const built = createHonoRouter(StreamPacts).routes({
    events: (route) =>
      route.handler(({ sendEvent, signal }) => wait(sendEvent, signal)),
  });
  return { seen, app: toHonoRouter(built, options) };
}

describe("the signal of an sse handler", () => {
  it("express: aborts when the client disconnects", async () => {
    const { seen, url, close } = await serveExpress();
    try {
      const client = new AbortController();
      const res = await fetch(url, { signal: client.signal });
      await res.body?.getReader().read();
      expect(seen).toEqual({ started: 1, ended: 0 });
      client.abort();
      await vi.waitFor(() => expect(seen.ended).toBe(1));
    } finally {
      close();
    }
  });

  it("hono: aborts when the response body is cancelled", async () => {
    const { seen, app } = createHono();
    const res = await app.request("/sse");
    const reader = res.body?.getReader();
    await reader?.read();
    expect(seen).toEqual({ started: 1, ended: 0 });
    await reader?.cancel();
    await vi.waitFor(() => expect(seen.ended).toBe(1));
  });

  it("hono: aborts with the request", async () => {
    const { seen, app } = createHono();
    const client = new AbortController();
    await app.request("/sse", { signal: client.signal });
    expect(seen).toEqual({ started: 1, ended: 0 });
    client.abort();
    await vi.waitFor(() => expect(seen.ended).toBe(1));
  });
});

describe("a HEAD request to an sse route", () => {
  it("express: answers without running the handler", async () => {
    const { seen, url, close } = await serveExpress();
    try {
      const res = await fetch(url, {
        method: "HEAD",
        signal: AbortSignal.timeout(2000),
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/event-stream");
      expect(seen.started).toBe(0);
    } finally {
      close();
    }
  });

  it("hono: answers without running the handler", async () => {
    const { seen, app } = createHono();
    const res = await app.request("/sse", { method: "HEAD" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(seen.started).toBe(0);
  });
});
