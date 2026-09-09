import { afterEach, describe, expect, it } from "vitest";
import {
  AdminSession,
  encodeMaster,
  parseAPICredential,
} from "@keyhort/admin-core";
import { KeyhortClient } from "@keyhort/client";
import {
  AdminLifecycleFixture,
  persistedState,
  secretRevision,
} from "./admin-lifecycle-fixture.js";

const fixture = new AdminLifecycleFixture();

afterEach(() => fixture.cleanup());

describe("admin and lifecycle integration", () => {
  it("[ADM-03][ADM-04][ADM-05][ADM-08] keeps bootstrap singular and sessions independent", async () => {
    const vault = await fixture.startVault();
    const first = new AdminSession();
    const second = new AdminSession();
    await Promise.all([first.connect(vault.url), second.connect(vault.url)]);

    const attempts = await Promise.allSettled([
      first.bootstrap(),
      second.bootstrap(),
    ]);
    const winners = attempts.filter(
      (
        result,
      ): result is PromiseFulfilledResult<
        Awaited<ReturnType<typeof first.bootstrap>>
      > => result.status === "fulfilled",
    );
    expect(winners).toHaveLength(1);
    expect(
      attempts.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    const masterKey = winners[0].value.master_key;

    const third = new AdminSession();
    await third.connect(vault.url);
    await expect(
      third.unlock(encodeMaster(new Uint8Array(32))),
    ).rejects.toThrow("does not unlock");
    expect(third.status().unlocked).toBe(false);
    await third.unlock(masterKey);

    const loser = attempts[0].status === "rejected" ? first : second;
    const winner = loser === first ? second : first;
    await loser.connect(vault.url);
    await loser.unlock(masterKey);
    await expect(loser.view()).resolves.toMatchObject({ revision: 0 });
    winner.disconnect();
    expect(winner.status().unlocked).toBe(false);
    await expect(loser.view()).resolves.toMatchObject({ revision: 0 });

    const fresh = new AdminSession();
    await expect(fresh.connect(vault.url)).resolves.toMatchObject({
      vault_initialized: true,
      unlocked: false,
    });
  });

  it("[ID-02][ID-05][ID-07] enforces identity uniqueness and no-mutation failures", async () => {
    const { admin } = await fixture.initialized();
    const credentials: string[] = [];
    for (const name of ["a", "b".repeat(32), "third-agent"])
      credentials.push(await admin.createAPIKey(name));
    const identities = credentials.map(parseAPICredential);
    expect(new Set(credentials).size).toBe(3);
    expect(new Set(identities.map((identity) => identity.id)).size).toBe(3);
    expect(
      new Set(identities.map((identity) => identity.key.toString())).size,
    ).toBe(3);

    const beforeFailures = await admin.view();
    await expect(admin.createAPIKey("a")).rejects.toThrow("already exists");
    await expect(admin.createAPIKey("Uppercase")).rejects.toThrow("must match");
    await expect(admin.createAPIKey("x".repeat(33))).rejects.toThrow(
      "must match",
    );
    await expect(admin.renameAPIKey("api_unknown", "renamed")).rejects.toThrow(
      "not found",
    );
    await expect(admin.revokeAPIKey("api_unknown")).rejects.toThrow(
      "not found",
    );
    await expect(admin.renameAPIKey(identities[1].id, "a")).rejects.toThrow(
      "already exists",
    );
    await expect(admin.view()).resolves.toEqual(beforeFailures);

    await admin.revokeAPIKey(identities[2].id);
    const afterRevoke = await admin.view();
    await expect(admin.revokeAPIKey(identities[2].id)).rejects.toThrow(
      "not found",
    );
    await expect(admin.view()).resolves.toEqual(afterRevoke);
  });

  it("[SEC-02][SEC-03][SEC-07][SEC-08] preserves values, isolates records, and applies grants immediately", async () => {
    const { admin, vault } = await fixture.initialized();
    const credentialA = await admin.createAPIKey("agent-a");
    const credentialB = await admin.createAPIKey("agent-b");
    const apiA = parseAPICredential(credentialA);
    const apiB = parseAPICredential(credentialB);
    const clientA = new KeyhortClient(vault.url, credentialA);
    const clientB = new KeyhortClient(vault.url, credentialB);
    await admin.upsertSecret("alpha", {
      description: "alpha-v1",
      value: "alpha-value-v1",
      recipients: [apiA.id],
    });
    await admin.upsertSecret("beta", {
      description: "beta-stable",
      value: "beta-value-stable",
      recipients: [apiB.id],
    });

    const initialState = persistedState(vault);
    await admin.upsertSecret("alpha", {
      description: "alpha-renamed",
      recipients: [apiA.id],
    });
    await expect(clientA.retrieve("alpha", "description update")).resolves.toBe(
      "alpha-value-v1",
    );
    await expect(clientB.retrieve("beta", "isolation check")).resolves.toBe(
      "beta-value-stable",
    );
    const descriptionState = persistedState(vault);
    expect(secretRevision(descriptionState, "alpha")).toBe(
      secretRevision(initialState, "alpha") + 1,
    );
    expect(secretRevision(descriptionState, "beta")).toBe(
      secretRevision(initialState, "beta"),
    );

    await admin.upsertSecret("alpha", {
      description: "alpha-renamed",
      value: "alpha-value-v2",
      recipients: [apiB.id],
    });
    await expect(clientA.list()).resolves.not.toContainEqual({
      id: "alpha",
      description: "alpha-renamed",
    });
    await expect(clientA.retrieve("alpha", "revoked grant")).rejects.toThrow(
      "404",
    );
    await expect(clientB.retrieve("alpha", "new grant")).resolves.toBe(
      "alpha-value-v2",
    );
    await expect(clientB.retrieve("beta", "still isolated")).resolves.toBe(
      "beta-value-stable",
    );

    const beforeInvalid = await admin.view();
    await expect(
      admin.upsertSecret("alpha", {
        description: "invalid recipient",
        recipients: ["api_unknown"],
      }),
    ).rejects.toThrow("unknown recipient");
    await expect(admin.deleteSecret("missing")).rejects.toThrow("not found");
    await expect(admin.view()).resolves.toEqual(beforeInvalid);

    await admin.deleteSecret("alpha");
    await expect(clientB.list()).resolves.not.toContainEqual({
      id: "alpha",
      description: "alpha-renamed",
    });
    await expect(clientB.retrieve("alpha", "deleted secret")).rejects.toThrow(
      "404",
    );
    await expect(clientB.retrieve("beta", "after alpha delete")).resolves.toBe(
      "beta-value-stable",
    );
  });

  it("[PEN-04][PEN-05][PEN-06][PEN-07] enforces pending ownership and admin adoption", async () => {
    const { admin, vault } = await fixture.initialized();
    const ownerCredential = await admin.createAPIKey("owner-agent");
    const targetCredential = await admin.createAPIKey("target-agent");
    const ownerAPI = parseAPICredential(ownerCredential);
    const targetAPI = parseAPICredential(targetCredential);
    const owner = new KeyhortClient(vault.url, ownerCredential);
    const target = new KeyhortClient(vault.url, targetCredential);
    await owner.save("pending-adopt", "pending original", "pending-value-v1");
    await owner.save("pending-replace", "replace original", "replace-value-v1");
    await owner.save("pending-delete", "delete pending", "delete-value");
    await admin.view();
    await admin.upsertSecret("managed", {
      description: "managed",
      value: "managed-value",
      recipients: [ownerAPI.id],
    });

    const beforeConflicts = await admin.view();
    await expect(
      target.save("pending-adopt", "foreign overwrite", "foreign-value"),
    ).rejects.toThrow("not an agent-owned pending secret");
    await expect(
      owner.save("managed", "managed overwrite", "owner-overwrite"),
    ).rejects.toThrow("not an agent-owned pending secret");
    await expect(admin.view()).resolves.toEqual(beforeConflicts);

    await admin.upsertSecret("pending-adopt", {
      description: "adopted",
      recipients: [targetAPI.id],
    });
    await expect(
      owner.retrieve("pending-adopt", "owner removed"),
    ).rejects.toThrow("404");
    await expect(
      target.retrieve("pending-adopt", "target adopted"),
    ).resolves.toBe("pending-value-v1");
    expect((await admin.view()).secrets).toContainEqual({
      id: "pending-adopt",
      description: "adopted",
      recipients: [targetAPI.id],
      owner_api_key_id: ownerAPI.id,
      pending: false,
    });

    await admin.upsertSecret("pending-replace", {
      description: "replaced",
      value: "replace-value-v2",
      recipients: [ownerAPI.id, targetAPI.id],
    });
    await expect(
      owner.retrieve("pending-replace", "owner replacement"),
    ).resolves.toBe("replace-value-v2");
    await expect(
      target.retrieve("pending-replace", "target replacement"),
    ).resolves.toBe("replace-value-v2");

    const beforeDelete = await admin.view();
    await admin.deleteSecret("pending-delete");
    expect((await admin.view()).revision).toBe(beforeDelete.revision + 1);
    await expect(
      owner.retrieve("pending-delete", "admin deleted"),
    ).rejects.toThrow("404");
    const afterDelete = await admin.view();
    await expect(admin.deleteSecret("pending-delete")).rejects.toThrow(
      "not found",
    );
    await expect(admin.view()).resolves.toEqual(afterDelete);
  });

  it("[AGT-10] applies grant, disable, enable, and revocation changes to an existing client", async () => {
    const { admin, vault } = await fixture.initialized();
    const credential = await admin.createAPIKey("live-agent");
    const api = parseAPICredential(credential);
    const liveClient = new KeyhortClient(vault.url, credential);
    await admin.upsertSecret("live-secret", {
      description: "live secret",
      value: "live-value",
      recipients: [],
    });
    await expect(liveClient.list()).resolves.toEqual([]);

    await admin.upsertSecret("live-secret", {
      description: "live secret",
      recipients: [api.id],
    });
    await expect(liveClient.list()).resolves.toEqual([
      { id: "live-secret", description: "live secret" },
    ]);
    await expect(
      liveClient.retrieve("live-secret", "grant added"),
    ).resolves.toBe("live-value");

    await admin.upsertSecret("live-secret", {
      description: "live secret",
      recipients: [],
    });
    await expect(liveClient.list()).resolves.toEqual([]);
    await expect(
      liveClient.retrieve("live-secret", "grant removed"),
    ).rejects.toThrow("404");

    await admin.upsertSecret("live-secret", {
      description: "live secret",
      recipients: [api.id],
    });
    await admin.setAPIKeyDisabled(api.id, true);
    expect(await admin.view()).toMatchObject({
      api_keys: [{ id: api.id, disabled: true }],
      secrets: [{ id: "live-secret", recipients: [api.id] }],
    });
    await expect(liveClient.list()).rejects.toThrow("401");

    await admin.setAPIKeyDisabled(api.id, false);
    await expect(liveClient.list()).resolves.toEqual([
      { id: "live-secret", description: "live secret" },
    ]);

    await admin.revokeAPIKey(api.id);
    await expect(liveClient.list()).rejects.toThrow("401");
  });
});
