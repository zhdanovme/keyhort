export const URL_VARIABLE = "KEYHORT_URL";
export const CREDENTIAL_VARIABLE = "KEYHORT_API_KEY";

const environmentNamePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function validateEnvironmentName(name: string): void {
  if (!environmentNamePattern.test(name))
    throw new Error(`invalid env name ${JSON.stringify(name)}`);
  if (name === URL_VARIABLE || name === CREDENTIAL_VARIABLE)
    throw new Error(`env name ${JSON.stringify(name)} is reserved`);
}

export function validateURL(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`invalid ${URL_VARIABLE}`);
  }
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    (parsed.pathname !== "" && parsed.pathname !== "/")
  ) {
    throw new Error(
      `${URL_VARIABLE} must be an HTTP(S) origin without path, query, or fragment`,
    );
  }
  return parsed.origin;
}
