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
import { base64URL, parseBase64URL } from "@keyhort/admin-core";
import { isErrorCode, message } from "./common.js";
import { AlreadyInitializedError } from "./errors.js";

export interface MasterKeyStore {
  get(): Uint8Array | undefined;
  initialize(publicKey: Uint8Array): void;
}

export class MemoryMasterKeyStore implements MasterKeyStore {
  private publicKey?: Uint8Array;

  constructor(initial?: Uint8Array) {
    if (initial) this.publicKey = Uint8Array.from(initial);
  }

  get(): Uint8Array | undefined {
    return this.publicKey ? Uint8Array.from(this.publicKey) : undefined;
  }

  initialize(publicKey: Uint8Array): void {
    validatePublicKey(publicKey);
    if (this.publicKey)
      throw new AlreadyInitializedError("vault is already initialized");
    this.publicKey = Uint8Array.from(publicKey);
  }
}

export class FileMasterKeyStore implements MasterKeyStore {
  private publicKey?: Uint8Array;

  constructor(private readonly path: string) {
    if (!path) throw new Error("master public key path is required");
    if (!existsSync(path)) return;
    try {
      this.publicKey = parsePublicKey(readFileSync(path, "utf8").trim());
    } catch (cause) {
      throw new Error(`parse master public key: ${message(cause)}`);
    }
  }

  get(): Uint8Array | undefined {
    return this.publicKey ? Uint8Array.from(this.publicKey) : undefined;
  }

  initialize(publicKey: Uint8Array): void {
    validatePublicKey(publicKey);
    if (this.publicKey || existsSync(this.path))
      throw new AlreadyInitializedError("vault is already initialized");
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    let descriptor: number | undefined;
    try {
      descriptor = openSync(this.path, "wx", 0o600);
      writeSync(descriptor, `${base64URL(publicKey)}\n`);
      fsyncSync(descriptor);
      closeSync(descriptor);
      descriptor = undefined;
    } catch (cause) {
      if (descriptor !== undefined) closeSync(descriptor);
      if (isErrorCode(cause, "EEXIST"))
        throw new AlreadyInitializedError("vault is already initialized");
      throw new Error(`write master public key: ${message(cause)}`);
    }
    this.publicKey = Uint8Array.from(publicKey);
  }
}

export function parsePublicKey(encoded: string): Uint8Array {
  const publicKey = parseBase64URL(encoded);
  validatePublicKey(publicKey);
  return publicKey;
}

function validatePublicKey(publicKey: Uint8Array): void {
  if (publicKey.length !== 32) throw new Error("invalid public key");
}
