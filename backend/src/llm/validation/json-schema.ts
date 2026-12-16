/**
 * The small subset of JSON Schema the gateway needs. Written here instead of
 * pulling in a validator, because the schema is also printed into the prompt and
 * must stay readable. Objects are always closed: an unexpected key is an error.
 */
export type JsonSchema =
  | { type: 'string'; minLength?: number; maxLength?: number; enum?: readonly string[]; description?: string }
  | { type: 'number' | 'integer'; minimum?: number; maximum?: number; description?: string }
  | { type: 'array'; items: JsonSchema; minItems?: number; maxItems?: number; description?: string }
  | {
    type: 'object';
    properties: Record<string, JsonSchema>;
    required: readonly string[];
    additionalProperties: false;
    description?: string;
  };

const MAX_ERRORS = 10;

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

/**
 * Returns what is wrong with `value`, or an empty list when it matches. Messages
 * name the path and the rule only. They never include the offending value, so an
 * error can be logged without leaking model output.
 */
export function validateAgainstSchema(value: unknown, schema: JsonSchema, path = '$'): string[] {
  const errors: string[] = [];
  check(value, schema, path, errors);
  return errors.slice(0, MAX_ERRORS);
}

function check(value: unknown, schema: JsonSchema, path: string, errors: string[]): void {
  if (errors.length >= MAX_ERRORS) return;
  switch (schema.type) {
    case 'string': {
      if (typeof value !== 'string') {
        errors.push(`${path}: expected a string`);
        return;
      }
      if (schema.minLength !== undefined && value.trim().length < schema.minLength) {
        errors.push(`${path}: shorter than ${schema.minLength}`);
      }
      if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        errors.push(`${path}: longer than ${schema.maxLength}`);
      }
      if (schema.enum && !schema.enum.includes(value)) {
        errors.push(`${path}: not one of the allowed values`);
      }
      return;
    }
    case 'number':
    case 'integer': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        errors.push(`${path}: expected a number`);
        return;
      }
      if (schema.type === 'integer' && !Number.isInteger(value)) {
        errors.push(`${path}: expected an integer`);
      }
      if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below ${schema.minimum}`);
      if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above ${schema.maximum}`);
      return;
    }
    case 'array': {
      if (!Array.isArray(value)) {
        errors.push(`${path}: expected an array`);
        return;
      }
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        errors.push(`${path}: fewer than ${schema.minItems} items`);
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        errors.push(`${path}: more than ${schema.maxItems} items`);
      }
      value.slice(0, schema.maxItems ?? value.length).forEach((item, i) =>
        check(item, schema.items, `${path}[${i}]`, errors),
      );
      return;
    }
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        errors.push(`${path}: expected an object`);
        return;
      }
      const record = value as Record<string, unknown>;
      for (const key of schema.required) {
        if (!hasOwn(record, key)) errors.push(`${path}.${key}: missing`);
      }
      for (const key of Object.keys(record)) {
        if (!hasOwn(schema.properties, key)) {
          // The key is model output, so it is not echoed into an error that may be logged.
          errors.push(`${path}: unexpected key`);
        }
      }
      for (const [key, child] of Object.entries(schema.properties)) {
        if (hasOwn(record, key)) check(record[key], child, `${path}.${key}`, errors);
      }
    }
  }
}
