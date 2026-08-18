export function isErrorCode(cause: unknown, code: string): boolean {
  return isRecord(cause) && cause.code === code;
}

export function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
