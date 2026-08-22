import type { StandardSchemaV1 } from "@routepact/core";

export class ClientValidationError extends Error {
  override readonly cause: unknown;

  constructor(
    field: "response" | "request",
    cause: readonly StandardSchemaV1.Issue[] | unknown,
  ) {
    super(`${field} validation failed`);
    this.name = "ClientValidationError";
    this.cause = cause;
  }
}

export class UnexpectedStatusError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown) {
    super(
      `Unexpected response status ${status}: not declared in the route's response map`,
    );
    this.name = "UnexpectedStatusError";
    this.status = status;
    this.body = body;
  }
}

export class StreamStatusError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown) {
    super(`Stream failed with status ${status} before any event was received`);
    this.name = "StreamStatusError";
    this.status = status;
    this.body = body;
  }
}

export class StreamContentTypeError extends Error {
  readonly contentType: string | null;

  constructor(contentType: string | null) {
    super(
      `Expected a "text/event-stream" response, received ${
        contentType === null ? "no content type" : JSON.stringify(contentType)
      }`,
    );
    this.name = "StreamContentTypeError";
    this.contentType = contentType;
  }
}
