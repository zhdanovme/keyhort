export function assertNoSensitiveText(
  text: string,
  forbidden: readonly string[],
  context: string,
): void {
  if (forbidden.some((value) => value !== "" && text.includes(value)))
    throw new Error(context);
}

export function assertNoSensitivePattern(
  text: string,
  forbidden: RegExp,
  context: string,
): void {
  if (forbidden.test(text)) throw new Error(context);
}
