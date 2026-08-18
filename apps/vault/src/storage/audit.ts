import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";
import type { RetrievalEvent } from "@keyhort/vault-api";
import { message } from "./common.js";

export interface AuditLog {
  append(event: RetrievalEvent): void;
  recent(limit: number): RetrievalEvent[];
}

export class MemoryAudit implements AuditLog {
  readonly events: RetrievalEvent[] = [];
  error?: Error;

  append(event: RetrievalEvent): void {
    if (this.error) throw this.error;
    this.events.push(structuredClone(event));
  }

  recent(limit: number): RetrievalEvent[] {
    if (this.error) throw this.error;
    if (limit <= 0) return [];
    return this.events
      .slice(-limit)
      .reverse()
      .map((event) => structuredClone(event));
  }
}

export class FileAudit implements AuditLog {
  constructor(private readonly path: string) {
    if (!path) throw new Error("audit path is required");
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  }

  append(event: RetrievalEvent): void {
    let descriptor: number | undefined;
    try {
      descriptor = openSync(this.path, "a", 0o600);
      writeSync(descriptor, `${JSON.stringify(event)}\n`);
      fsyncSync(descriptor);
      closeSync(descriptor);
    } catch (cause) {
      if (descriptor !== undefined) closeSync(descriptor);
      throw new Error(`write audit: ${message(cause)}`);
    }
  }

  recent(limit: number): RetrievalEvent[] {
    if (limit <= 0 || !existsSync(this.path)) return [];
    let source: string;
    try {
      source = readFileSync(this.path, "utf8");
    } catch (cause) {
      throw new Error(`read audit: ${message(cause)}`);
    }
    const lines = source.split("\n").filter(Boolean);
    const events: RetrievalEvent[] = [];
    for (const line of lines) {
      try {
        events.push(JSON.parse(line) as RetrievalEvent);
      } catch (cause) {
        throw new Error(`decode audit event: ${message(cause)}`);
      }
    }
    return events.slice(-limit).reverse();
  }
}
