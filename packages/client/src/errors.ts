export class ClientValidationError extends Error {
  override readonly cause: unknown;

  constructor(field: "response", cause: unknown) {
    super(`${field} validation failed`);
    this.name = "ClientValidationError";
    this.cause = cause;
  }
}
