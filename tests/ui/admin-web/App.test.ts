import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../../apps/admin-web/src/App.vue";

const mocked = vi.hoisted(() => ({
  status: vi.fn(),
  disconnect: vi.fn(),
  connect: vi.fn(),
  bootstrap: vi.fn(),
  unlock: vi.fn(),
  state: vi.fn(),
  audit: vi.fn(),
  createAPIKey: vi.fn(),
  setAPIKeyDisabled: vi.fn(),
  saveSecret: vi.fn(),
  deleteSecret: vi.fn(),
}));

vi.mock("../../../apps/admin-web/src/api", () => ({ api: mocked }));

const emptyState = { revision: 0, api_keys: [], secrets: [] };

afterEach(() => {
  vi.resetAllMocks();
  window.localStorage.clear();
});

describe("Keyhort browser admin session", () => {
  it("asks for a Vault URL, bootstraps an empty Vault, and issues the master once", async () => {
    mocked.status.mockResolvedValue({
      connected: false,
      vault_initialized: false,
      unlocked: false,
    });
    mocked.connect.mockResolvedValue({
      connected: true,
      vault_url: "http://vault:8080",
      vault_initialized: false,
      unlocked: false,
    });
    mocked.bootstrap.mockResolvedValue({
      connected: true,
      vault_url: "http://vault:8080",
      vault_initialized: true,
      unlocked: true,
      master_public_key: "public-key",
      master_key: "keyhort-master1.private",
    });
    mocked.state.mockResolvedValue(emptyState);
    mocked.audit.mockResolvedValue({ events: [] });

    const wrapper = mount(App);
    await flushPromises();
    expect(wrapper.text()).toContain("Where is your Vault?");

    await wrapper
      .get('[data-testid="vault-url"]')
      .setValue("http://vault:8080");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.text()).toContain("This Vault is not initialized");

    const initialize = wrapper
      .findAll("button")
      .find((button) => button.text() === "Initialize Vault");
    await initialize!.trigger("click");
    await flushPromises();
    expect(wrapper.get('[data-testid="master-key"]').text()).toBe(
      "keyhort-master1.private",
    );
    expect(wrapper.text()).not.toContain("Vault revision");
    expect(wrapper.get("header").text()).toContain("Vault unlocked");
    expect(wrapper.get("header").text()).toContain("Refresh admin view");
    expect(wrapper.get("header").text()).toContain("Change Vault");
    expect(wrapper.get("header").text()).not.toContain("Direct to Vault");
    expect(mocked.connect).toHaveBeenCalledWith("http://vault:8080");
    expect(
      JSON.parse(window.localStorage.getItem("keyhort.vault-urls")!),
    ).toEqual(["http://vault:8080"]);
  });

  it("restores saved Vault URLs from localStorage and marks the latest", async () => {
    window.localStorage.setItem(
      "keyhort.vault-urls",
      JSON.stringify(["http://latest:8080", "http://older:8080"]),
    );
    mocked.status.mockResolvedValue({
      connected: false,
      vault_initialized: false,
      unlocked: false,
    });

    const wrapper = mount(App);
    await flushPromises();

    expect(wrapper.get('[data-testid="vault-url"]').element).toHaveProperty(
      "value",
      "http://latest:8080",
    );
    const saved = wrapper.get('[data-testid="saved-vault-urls"]');
    const savedButtons = saved.findAll("button.saved-vault");
    expect(savedButtons[0].find("code").text()).toBe("http://latest:8080");
    expect(savedButtons[0].find("span").text()).toBe("latest");
    expect(savedButtons[1].find("code").text()).toBe("http://older:8080");

    const older = savedButtons[1];
    await older!.trigger("click");
    expect(wrapper.get('[data-testid="vault-url"]').element).toHaveProperty(
      "value",
      "http://older:8080",
    );
  });

  it("asks for the master key when the Vault is already initialized", async () => {
    mocked.status.mockResolvedValue({
      connected: true,
      vault_url: "http://vault:8080",
      vault_initialized: true,
      unlocked: false,
    });
    mocked.unlock.mockResolvedValue({
      connected: true,
      vault_url: "http://vault:8080",
      vault_initialized: true,
      unlocked: true,
      master_public_key: "public-key",
    });
    mocked.state.mockResolvedValue(emptyState);
    mocked.audit.mockResolvedValue({
      events: [
        {
          timestamp: "2026-08-15T12:00:00Z",
          request_id: "req_test",
          actor_id: "api_test",
          actor_name: "codex-client",
          actor_trusted: true,
          secret_id: "test_key",
          reason: "run integration tests",
          state_revision: 4,
          secret_revision: 1,
          result: "allowed",
        },
      ],
    });

    const wrapper = mount(App);
    await flushPromises();
    expect(wrapper.text()).toContain("Unlock with the master key");

    await wrapper
      .get('[data-testid="master-input"]')
      .setValue("keyhort-master1.private");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.text()).toContain("Vault unlocked");
    expect(wrapper.text()).not.toContain("Vault revision");
    expect(wrapper.text()).toContain("Access matrix");
    expect(wrapper.get(".matrix-stack").attributes("style")).toBeUndefined();
    expect(wrapper.findAll(".admin-tab")).toHaveLength(2);
    expect(wrapper.text()).not.toContain("Key management");
    expect(wrapper.find(".matrix-api-create").exists()).toBe(false);
    expect(wrapper.find('button[aria-label="New key"]').exists()).toBe(true);
    expect(wrapper.find(".secret-create-row").exists()).toBe(true);
    expect(wrapper.find(".secret-create-panel").exists()).toBe(false);
    expect(wrapper.text()).not.toContain("Master public identity");
    expect(wrapper.text()).not.toContain("public-key");
    const auditPage = wrapper
      .findAll("button")
      .find((button) => button.text() === "Audit");
    await auditPage!.trigger("click");
    expect(wrapper.get('[data-testid="audit-table"]').text()).toContain(
      "codex-client",
    );
    expect(wrapper.get('[data-testid="audit-table"]').text()).toContain(
      "run integration tests",
    );
    expect(wrapper.get('[data-testid="audit-table"]').text()).toContain(
      "tes***key",
    );
    expect(wrapper.get('[data-testid="audit-table"]').text()).toContain(
      "api***est",
    );
    expect(wrapper.get('[data-testid="audit-table"]').text()).not.toContain(
      "api_test",
    );
    expect(wrapper.get('[data-testid="audit-table"]').text()).not.toContain(
      "test_key",
    );
  });
});
