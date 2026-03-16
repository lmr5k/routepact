import {
  buildEndpoint,
  exhaustiveGuard,
  type RequestResult,
  type RouteOptions,
  type RouteOptionsRequired,
  type RoutePact,
} from "@routepact/core";
import type { KyInstance, ResponsePromise } from "ky";
import type z from "zod/v4";

/**
 * Creates a type-safe request function bound to a ky instance and base URL.
 *
 * The returned function accepts a route pact and infers the required options
 * (params, payload, queries) and return type from the pact's Zod schemas.
 *
 * @example
 * const request = createRequest(kyInstance, "https://api.example.com");
 * const result = await request(UserPacts.getById, { params: { id: "123" } });
 */
export function createRequest(apiInstance: KyInstance, baseUrl: string) {
  return async <TPact extends RoutePact>(
    pact: TPact,
    ...[options]: RouteOptionsRequired<TPact> extends true
      ? [options: RouteOptions<TPact>]
      : [options?: RouteOptions<TPact>]
  ): Promise<RequestResult<TPact>> => {
    const endpoint = `${baseUrl}${buildEndpoint(pact, options)}`;

    const responseSchema = pact.validation.response;
    const responseMetaSchema = pact.validation.meta;

    let response: ResponsePromise<unknown>;
    switch (pact.method) {
      case "get":
        response = apiInstance.get(endpoint);
        break;
      case "post":
        response = apiInstance.post(endpoint, {
          json: { resource: options?.payload ?? {} },
        });
        break;
      case "patch":
        response = apiInstance.patch(endpoint, {
          json: { resource: options?.payload ?? {} },
        });
        break;
      case "put":
        response = apiInstance.put(endpoint, {
          json: { resource: options?.payload ?? {} },
        });
        break;
      case "delete":
        response = apiInstance.delete(endpoint);
        break;
      default:
        exhaustiveGuard(pact.method);
    }

    const data = await response.json<{ resource?: unknown; meta?: unknown }>();

    if (data.resource && responseSchema) {
      const dataParseResult = responseSchema.safeParse(data.resource);
      if (!dataParseResult.success) {
        throw new Error("resource validation failed", {
          cause: dataParseResult.error,
        });
      }

      let meta: z.infer<TPact["validation"]["meta"]> | undefined;
      if (responseMetaSchema && data.meta) {
        const metaParseResult = responseMetaSchema.safeParse(data.meta);
        if (!metaParseResult.success) {
          throw new Error("meta validation failed", {
            cause: metaParseResult.error,
          });
        }
        meta = metaParseResult.data as z.infer<TPact["validation"]["meta"]>;
      }

      return {
        resource: dataParseResult.data,
        meta,
      } as RequestResult<TPact>;
    }

    return { resource: undefined } as RequestResult<TPact>;
  };
}
