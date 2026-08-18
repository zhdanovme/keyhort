import { afterEach, describe, expect, it } from "vitest";
import { AdminSession } from "@keyhort/admin-core";
import { KeyhortClient } from "@keyhort/client";
import { AdminLifecycleFixture } from "./admin-lifecycle-fixture.js";

const fixture = new AdminLifecycleFixture();

afterEach(() => fixture.cleanup());

describe("admin mutation concurrency", () => {
  it("[CON-02] conflicts an admin PUT that races with an agent write and preserves both intentions after retry", async () => {
    const { admin, vault, masterKey } = await fixture.initialized();
    const ownerCredential = await admin.createAPIKey("race-owner");
    const owner = new KeyhortClient(vault.url, ownerCredential);

    let releasePut!: () => void;
    let reachedPut!: () => void;
    const putReached = new Promise<void>((resolve) => (reachedPut = resolve));
    const putReleased = new Promise<void>((resolve) => (releasePut = resolve));
    let blockNextPut = false;
    const racingFetch: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      if (
        blockNextPut &&
        request.method === "PUT" &&
        new URL(request.url).pathname === "/v1/state"
      ) {
        blockNextPut = false;
        reachedPut();
        await putReleased;
      }
      return fetch(request);
    };
    const racingAdmin = new AdminSession(racingFetch);
    await racingAdmin.connect(vault.url);
    await racingAdmin.unlock(masterKey);
    await racingAdmin.view();

    blockNextPut = true;
    const adminMutation = racingAdmin.createAPIKey("racing-admin");
    await putReached;
    await owner.save("racing-pending", "racing pending", "racing-value");
    releasePut();
    await expect(adminMutation).rejects.toThrow("409");

    const conflictedView = await racingAdmin.view();
    expect(conflictedView.secrets).toContainEqual(
      expect.objectContaining({ id: "racing-pending", pending: true }),
    );
    expect(conflictedView.api_keys.map((item) => item.name)).not.toContain(
      "racing-admin",
    );
    await racingAdmin.createAPIKey("racing-admin");
    const finalView = await racingAdmin.view();
    expect(finalView.api_keys.map((item) => item.name)).toContain(
      "racing-admin",
    );
    expect(finalView.secrets).toContainEqual(
      expect.objectContaining({ id: "racing-pending", pending: true }),
    );
    expect(finalView.revision).toBe(conflictedView.revision + 1);
  });
});
