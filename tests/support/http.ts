import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import supertest from "supertest";

// On macOS a server bound to `::` can share its port with another process's
// 127.0.0.1 listener, which then answers requests sent to 127.0.0.1.
export function listenOnLoopback(server: Server): Promise<Server> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

type Method = "get" | "post" | "put" | "patch" | "delete" | "head";

/** `supertest(app)`, with each request served on 127.0.0.1. */
export function request(
  app: RequestListener,
): Record<Method, (path: string) => supertest.Test> {
  const open = (method: Method) => (path: string) => {
    const test = supertest("http://127.0.0.1")[method](path);
    const end = test.end.bind(test);

    test.end = (callback) => {
      void listenOnLoopback(createServer(app)).then((server) => {
        const { port } = server.address() as AddressInfo;
        test.url = `http://127.0.0.1:${port}${path}`;
        end((error, response) => {
          server.close();
          callback?.(error, response);
        });
      });
      return test;
    };

    return test;
  };

  return {
    get: open("get"),
    post: open("post"),
    put: open("put"),
    patch: open("patch"),
    delete: open("delete"),
    head: open("head"),
  };
}
