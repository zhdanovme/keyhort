import { createHash, randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { validateStateShape } from "@keyhort/admin-core";
import type { State } from "@keyhort/vault-api";
import { message } from "./common.js";
import { StateConflictError } from "./errors.js";

export interface Snapshot {
  state: State;
  body: string;
  hash: string;
}

export interface StateStore {
  get(): Snapshot;
  replace(next: State, exactBody: string): void;
}

export class MemoryStore implements StateStore {
  private snapshot = newSnapshot(emptyState(), JSON.stringify(emptyState()));

  get(): Snapshot {
    return cloneSnapshot(this.snapshot);
  }

  replace(next: State, exactBody: string): void {
    this.snapshot = replaceSnapshot(this.snapshot, next, exactBody);
  }
}

export class FileStore implements StateStore {
  private snapshot: Snapshot;

  constructor(private readonly path: string) {
    if (!path) throw new Error("state path is required");
    if (!existsSync(path)) {
      const state = emptyState();
      this.snapshot = newSnapshot(state, JSON.stringify(state));
      return;
    }
    let body: string;
    try {
      body = readFileSync(path, "utf8");
    } catch (cause) {
      throw new Error(`read state: ${message(cause)}`);
    }
    const state = decodeState(body, "decode state");
    this.snapshot = newSnapshot(state, body);
  }

  get(): Snapshot {
    return cloneSnapshot(this.snapshot);
  }

  replace(next: State, exactBody: string): void {
    const previous = this.snapshot;
    const replacement = replaceSnapshot(previous, next, exactBody);
    if (replacement.hash === previous.hash) return;
    try {
      writeAtomic(this.path, exactBody);
      this.snapshot = replacement;
    } catch (cause) {
      throw new Error(`write state: ${message(cause)}`);
    }
  }
}

export function emptyState(): State {
  return { format: "keyhort-state-v1", revision: 0, api_keys: [], secrets: [] };
}

function decodeState(body: string, prefix: string): State {
  let state: State;
  try {
    state = JSON.parse(body) as State;
    validateStateShape(state);
  } catch (cause) {
    throw new Error(`${prefix}: ${message(cause)}`);
  }
  return state;
}

function replaceSnapshot(
  current: Snapshot,
  next: State,
  exactBody: string,
): Snapshot {
  const nextSnapshot = newSnapshot(next, exactBody);
  if (
    next.revision === current.state.revision &&
    nextSnapshot.hash === current.hash
  )
    return current;
  if (next.revision !== current.state.revision + 1)
    throw new StateConflictError("state revision conflict");
  return nextSnapshot;
}

function newSnapshot(state: State, body: string): Snapshot {
  return {
    state: structuredClone(state),
    body,
    hash: createHash("sha256").update(body).digest("hex"),
  };
}

function cloneSnapshot(snapshot: Snapshot): Snapshot {
  return { ...snapshot, state: structuredClone(snapshot.state) };
}

function writeAtomic(path: string, body: string): void {
  const directory = dirname(path);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporary = join(
    directory,
    `.keyhort-state-${process.pid}-${randomBytes(8).toString("hex")}`,
  );
  let descriptor: number | undefined;
  try {
    descriptor = openSync(temporary, "wx", 0o600);
    writeFileSync(descriptor, body, "utf8");
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    renameSync(temporary, path);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}
