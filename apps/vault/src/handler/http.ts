import type { IncomingMessage, ServerResponse } from "node:http";

export async function readBody(
  request: IncomingMessage,
  limit: number,
): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > limit) throw new Error("body too large");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

export function header(request: IncomingMessage, name: string): string {
  const value = request.headers[name.toLowerCase()];
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export function writeJSON(
  response: ServerResponse,
  status: number,
  value: unknown,
): void {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(`${JSON.stringify(value)}\n`);
}

export function writeError(
  response: ServerResponse,
  status: number,
  error: string,
): void {
  writeJSON(response, status, { error });
}

export function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
