export function rethrowCleanupFailure(
  results: PromiseSettledResult<unknown>[],
): void {
  const failure = results.find(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (!failure) return;
  throw failure.reason instanceof Error
    ? failure.reason
    : new Error("test cleanup failed");
}
