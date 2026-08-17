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

export async function validateQuery(
  schema: StandardSchemaObject,
  value: Record<string, unknown>,
): Promise<StandardSchemaV1.InferOutput<StandardSchemaObject>> {
  const result = await schema["~standard"].validate(value);
  if (!result.issues) {
    return result.value;
  }

  const issues = result.issues as readonly StandardSchemaV1.Issue[];

  const rejectedKeys = new Set(
    issues.flatMap((issue) => {
      const segment = issue.path?.[0];
      const key = typeof segment === "object" ? segment.key : segment;
      return typeof key === "string" ? [key] : [];
    }),
  );

  if (rejectedKeys.size === 0) {
    throw new RequestValidationError(issues);
  }

  const retry = await schema["~standard"].validate(
    flipKeys(value, rejectedKeys),
  );
  if (retry.issues) {
    throw new RequestValidationError(issues);
  }

  return retry.value;
}

function flipKeys(
  value: Record<string, unknown>,
  keys: ReadonlySet<string>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      keys.has(key) ? flipArity(entry) : entry,
    ]),
  );
}

function flipArity(value: unknown): unknown {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value) && value.length === 1) {
    return value[0];
  }
  return value;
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
