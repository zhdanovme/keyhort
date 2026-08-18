import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { randomBytes } from "@keyhort/admin-core";
import {
  AlreadyInitializedError,
  FileAudit,
  FileMasterKeyStore,
  FileStore,
  StateConflictError,
  emptyState,
} from "./storage.js";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

describe("Vault file storage", () => {
  it("atomically persists and reopens an exact snapshot", () => {
    const directory = temporaryDirectory();
    const path = join(directory, "nested", "state.json");
    const store = new FileStore(path);
    const state = { ...emptyState(), revision: 1 };
    const body = JSON.stringify(state);
    store.replace(state, body);

    expect(readFileSync(path, "utf8")).toBe(body);
    expect(new FileStore(path).get()).toMatchObject({ state, body });
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(() => store.replace(state, body)).not.toThrow();
    expect(() =>
      store.replace(
        { ...state, revision: 3 },
        JSON.stringify({ ...state, revision: 3 }),
      ),
    ).toThrow(StateConflictError);
  });

  it("persists append-only audit and returns newest events first", () => {
    const directory = temporaryDirectory();
    const path = join(directory, "audit.jsonl");
    const audit = new FileAudit(path);
    for (let index = 1; index <= 3; index++) {
      audit.append({
        timestamp: new Date(index * 1000).toISOString(),
        request_id: `req_${index}`,
        actor_id: "api_test",
        actor_name: "test",
        actor_trusted: true,
        secret_id: "github",
        reason: "test recent audit",
        state_revision: index,
        result: "allowed",
      });
    }
    expect(audit.recent(2).map((event) => event.request_id)).toEqual([
      "req_3",
      "req_2",
    ]);
    expect(readFileSync(path, "utf8").split("\n").filter(Boolean)).toHaveLength(
      3,
    );
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("initializes the master public key exactly once", () => {
    const directory = temporaryDirectory();
    const path = join(directory, "master-public.key");
    const publicKey = randomBytes(32);
    const store = new FileMasterKeyStore(path);
    store.initialize(publicKey);
    expect(new FileMasterKeyStore(path).get()).toEqual(publicKey);
    expect(() => store.initialize(randomBytes(32))).toThrow(
      AlreadyInitializedError,
    );
  });
});

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "keyhort-vault-test-"));
  directories.push(directory);
  return directory;
}
