/**
 * Reads tool arguments the way a model means them. Small models often send `"3"` or `"[3]"` for a
 * number and `"true"` for a boolean, and rejecting that costs a whole extra turn.
 */

/** An error whose message is written for the model. */
export class ToolError extends Error {}

type Args = Record<string, unknown>;

export function optionalInteger(args: Args, name: string): number | undefined {
  const value = args[name];
  if (value === undefined || value === null || value === '') return undefined;
  const number = typeof value === 'number' ? value : Number(String(value).replace(/[[\]\s]/g, ''));
  if (!Number.isInteger(number)) {
    throw new ToolError(`"${name}" must be a whole number, not ${JSON.stringify(value)}.`);
  }
  return number;
}

export function integer(args: Args, name: string): number {
  const value = optionalInteger(args, name);
  if (value === undefined) throw new ToolError(`"${name}" is missing.`);
  return value;
}

export function optionalText(args: Args, name: string): string | undefined {
  const value = args[name];
  return value === undefined || value === null ? undefined : String(value);
}

export function text(args: Args, name: string): string {
  const value = optionalText(args, name);
  if (value === undefined) throw new ToolError(`"${name}" is missing.`);
  return value;
}

export function flag(args: Args, name: string): boolean {
  return args[name] === true || args[name] === 'true';
}

export function oneOf<T extends string>(args: Args, name: string, allowed: readonly T[]): T {
  const value = text(args, name);
  const match = allowed.find((option) => option.toLowerCase() === value.toLowerCase());
  if (!match) throw new ToolError(`"${name}" must be one of: ${allowed.join(', ')}.`);
  return match;
}
