import { describe, expect, it } from "vitest";
import type { State } from "@keyhort/vault-api";
import { base64URL } from "./crypto.js";
import { validateStateShape } from "./validation.js";

describe("validateStateShape", () => {
  it("accepts optional boolean API identity disabled state", () => {
    const state = stateWithDisabled(undefined);
    expect(() => validateStateShape(state)).not.toThrow();
    expect(() => validateStateShape(stateWithDisabled(false))).not.toThrow();
    expect(() => validateStateShape(stateWithDisabled(true))).not.toThrow();
  });

  it("rejects a non-boolean API identity disabled state", () => {
    const state = stateWithDisabled(undefined) as unknown as {
      api_keys: Array<Record<string, unknown>>;
    };
    state.api_keys[0].disabled = "yes";
    expect(() => validateStateShape(state as unknown as State)).toThrow(
      "invalid API key disabled state",
    );
  });
});

function stateWithDisabled(disabled: boolean | undefined): State {
  return {
    format: "keyhort-state-v1",
    revision: 0,
    api_keys: [
      {
        api_key_id: "api_test",
        name: "test-agent",
        signing_public_key: base64URL(new Uint8Array(32)),
        ...(disabled === undefined ? {} : { disabled }),
      },
    ],
    secrets: [],
  };
}
