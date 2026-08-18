const secretIDPattern = /^[a-z][a-z0-9_-]{0,63}$/;

export function validateSecretID(id: string): void {
  if (!secretIDPattern.test(id))
    throw new Error(`invalid secret id ${JSON.stringify(id)}`);
}

export function validateRevision(value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0)
    throw new Error("revision must be positive");
}

export function sortedUnique(values: string[]): string[] {
  if (values.some((value) => value === "")) throw new Error("empty recipient");
  return [...new Set(values)].sort();
}

export function validProtocolPath(path: string): boolean {
  if (path === "/v1/state" || path === "/v1/audit" || path === "/v1/secrets")
    return true;
  return (
    path.startsWith("/v1/secrets/") && secretIDPattern.test(path.slice(12))
  );
}
