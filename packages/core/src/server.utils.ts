import { RouterBuilder } from "./builder.js";
import type { StandardSchemaV1 } from "./standard-schema.js";
import type {
  AnyPact,
  SharedMiddlewareContext,
  StandardSchemaObject,
} from "./types.js";
import { RequestValidationError } from "./validation-errors.js";

export async function validateRequest(
  schema: StandardSchemaObject,
  value: unknown,
): Promise<StandardSchemaV1.InferOutput<StandardSchemaObject>> {
  const result = await schema["~standard"].validate(value);
  if (result.issues) {
    throw new RequestValidationError(
      result.issues as readonly StandardSchemaV1.Issue[],
    );
  }
  return result.value;
}

export function validateResponse(
  schema: StandardSchemaObject,
  value: unknown,
):
  | { value: StandardSchemaV1.InferOutput<StandardSchemaObject> }
  | { issues: readonly StandardSchemaV1.Issue[] } {
  const result = schema["~standard"].validate(value);
  if (result instanceof Promise) {
    throw new Error(
      "Response schema validation must be synchronous. Async validation is not supported.",
    );
  }
  return result;
}
