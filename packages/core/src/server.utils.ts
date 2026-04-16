import type { StandardSchemaV1 } from "./standard-schema.js";
import type { StandardSchemaObject } from "./types.js";
import {
  RequestValidationError,
  ResponseValidationError,
} from "./validation-errors.js";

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

export async function validateResponse(
  schema: StandardSchemaObject,
  value: unknown,
): Promise<StandardSchemaV1.InferOutput<StandardSchemaObject>> {
  const result = await schema["~standard"].validate(value);
  if (result.issues) {
    throw new ResponseValidationError(
      result.issues as readonly StandardSchemaV1.Issue[],
    );
  }
  return result.value;
}
