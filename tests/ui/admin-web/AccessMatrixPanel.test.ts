import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import AccessMatrixPanel from "../../../apps/admin-web/src/components/AccessMatrixPanel.vue";

const props = {
  secrets: [
    {
      id: "github",
      description: "Repository token for CI",
      recipients: ["api_ci"],
      pending: false,
    },
  ],
  apiKeys: [
    { id: "api_ci", name: "ci-agent" },
    { id: "api_local", name: "local-dev" },
  ],
  busy: false,
  credential: "",
  credentialName: "",
  canSaveSecret: false,
  apiKeyName: "",
  secretID: "",
  description: "",
  value: "",
  recipients: [],
  apiName: (id?: string) => id ?? "unknown",
};

describe("AccessMatrixPanel", () => {
  it("keeps identity and secret creation inline with matrix controls", async () => {
    const wrapper = mount(AccessMatrixPanel, {
      props: { ...props, canSaveSecret: true },
      attachTo: document.body,
    });

    expect(wrapper.find(".matrix-api-create").exists()).toBe(false);
    await wrapper.get('button[aria-label="New key"]').trigger("click");

    expect(wrapper.find('[placeholder="Identity name"]').exists()).toBe(true);
    expect(document.activeElement).toBe(
      wrapper.get('[placeholder="Identity name"]').element,
    );
    expect(wrapper.find('[placeholder="Secret ID"]').exists()).toBe(true);
    expect(wrapper.find('[placeholder="Description"]').exists()).toBe(true);
    expect(wrapper.find('[placeholder="Value"]').exists()).toBe(true);
    expect(
      wrapper
        .get(".matrix-secret-create")
        .findAll("button")
        .some((button) => button.text() === "Save secret"),
    ).toBe(true);

    await wrapper.get(".matrix-api-create").trigger("submit");
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Disable")!
      .trigger("click");
    await wrapper.get(".matrix-secret-create").trigger("submit");

    expect(wrapper.emitted("createApiKey")).toHaveLength(1);
    expect(wrapper.emitted("toggleApiKey")).toEqual([["api_ci", true]]);
    expect(wrapper.emitted("saveSecret")).toHaveLength(1);
    expect(
      wrapper.find('button[aria-label="Delete github"] svg').exists(),
    ).toBe(true);
    wrapper.unmount();
  });

  it("stages deletion, supports discard, and only deletes after Apply", async () => {
    const wrapper = mount(AccessMatrixPanel, { props });

    expect(wrapper.text()).toContain("Repository token for CI");
    expect(wrapper.text()).not.toContain("recipient(s)");

    await wrapper.get('button[aria-label="Delete github"]').trigger("click");
    expect(wrapper.text()).toContain("Encrypted secret and its grants");
    expect(wrapper.find('button[aria-label="Keep github"]').exists()).toBe(
      true,
    );

    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Discard")!
      .trigger("click");
    expect(wrapper.find('button[aria-label="Delete github"]').exists()).toBe(
      true,
    );
    expect(wrapper.text()).not.toContain("Encrypted secret and its grants");

    await wrapper.get('button[aria-label="Delete github"]').trigger("click");
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Apply changes")!
      .trigger("click");

    expect(wrapper.emitted("apply")).toEqual([
      [{ accessChanges: [], deletedSecretIds: ["github"] }],
    ]);
  });

  it("lists every access change on its own row", async () => {
    const wrapper = mount(AccessMatrixPanel, { props });
    const checkboxes = wrapper.findAll(
      '.matrix-secret-row input[type="checkbox"]',
    );

    await checkboxes[0]!.setValue(false);
    await checkboxes[1]!.setValue(true);

    const rows = wrapper.findAll(".changes-list li");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.text()).toContain("Revokegithubfor ci-agent");
    expect(rows[1]!.text()).toContain("Grantgithubfor local-dev");
  });
});
