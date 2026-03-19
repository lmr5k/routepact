export class ClientValidationError extends Error {
  readonly field: "resource" | "meta";
  override readonly cause: unknown;

  constructor(field: "resource" | "meta", cause: unknown) {
    super(`${field} validation failed`);
    this.name = "ClientValidationError";
    this.field = field;
    this.cause = cause;
  }
}
