import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";
import { isErrorCode, message } from "./common.js";

interface PathLease {
  lockPath: string;
  token: string;
}

export class StorageLease {
  private released = false;

  private constructor(private readonly leases: PathLease[]) {}

  static acquire(paths: string[]): StorageLease {
    const leases: PathLease[] = [];
    try {
      for (const path of [...new Set(paths)].sort())
        leases.push(acquirePathLease(path));
      return new StorageLease(leases);
    } catch (cause) {
      releasePathLeases(leases);
      throw cause;
    }
  }

  release(): void {
    if (this.released) return;
    this.released = true;
    releasePathLeases(this.leases);
  }
}

function acquirePathLease(path: string): PathLease {
  const lockPath = `${path}.keyhort-lock`;
  const token = randomBytes(16).toString("hex");
  mkdirSync(dirname(lockPath), { recursive: true, mode: 0o700 });
  let descriptor: number | undefined;
  try {
    descriptor = openSync(lockPath, "wx", 0o600);
    writeFileSync(
      descriptor,
      `${JSON.stringify({ pid: process.pid, token })}\n`,
      "utf8",
    );
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    return { lockPath, token };
  } catch (cause) {
    if (descriptor !== undefined) closeSync(descriptor);
    if (isErrorCode(cause, "EEXIST")) {
      throw new Error(
        `storage path is already owned; remove ${JSON.stringify(lockPath)} only after confirming no Vault process uses it`,
      );
    }
    try {
      const record = JSON.parse(readFileSync(lockPath, "utf8")) as {
        token?: unknown;
      };
      if (record.token === token) unlinkSync(lockPath);
    } catch {
      // Preserve an unknown lock fail closed.
    }
    throw new Error(`acquire storage lease: ${message(cause)}`);
  }
}

function releasePathLeases(leases: PathLease[]): void {
  for (const lease of [...leases].reverse()) {
    try {
      const record = JSON.parse(readFileSync(lease.lockPath, "utf8")) as {
        token?: unknown;
      };
      if (record.token === lease.token) unlinkSync(lease.lockPath);
    } catch (cause) {
      if (!isErrorCode(cause, "ENOENT"))
        console.error("release storage lease failed", message(cause));
    }
  }
}
