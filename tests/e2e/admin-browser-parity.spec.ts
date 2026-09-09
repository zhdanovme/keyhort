import { expect, test, type Request } from "@playwright/test";
import { parseAPICredential } from "@keyhort/admin-core";
import { KeyhortClient } from "@keyhort/client";
import {
  asBootstrap,
  asCreatedIdentity,
  asState,
  bootstrapBrowser,
  cleanupBrowserFixtures,
  connectBrowser,
  createBrowserIdentity,
  createBrowserSecret,
  expectNetworkBoundary,
  startFixture,
  startMCP,
  startSwagger,
} from "./admin-browser-helpers.js";

test.afterEach(cleanupBrowserFixtures);

test("[DOC-01] production Swagger renders the contract without interactive submission", async ({
  page,
}) => {
  const web = await startSwagger();
  await page.goto(web.origin);
  await expect(
    page.getByText("Keyhort Vault API", { exact: true }),
  ).toBeVisible();
  for (const summary of [
    "Probe or read the encrypted Vault snapshot",
    "Bootstrap or atomically replace the encrypted snapshot",
    "Read recent retrieval audit events",
    "List catalog ciphertexts granted to an API identity",
    "Retrieve catalog and value ciphertexts granted to an API identity",
    "Create or replace an identity-owned pending encrypted secret",
    "Delete an identity-owned pending encrypted secret",
  ]) {
    await expect(page.getByText(summary, { exact: true })).toBeVisible();
  }
  await expect(page.getByText("Try it out", { exact: true })).toHaveCount(0);
  await expect(
    page.getByText(/Interactive submission is disabled/),
  ).toBeVisible();
  await expect(
    page.getByText(/Generic API explorers do not derive credentials/),
  ).toBeVisible();
});

test("[PAR-01][BR-02] Browser creates, Admin MCP changes, and no privileged backend is used", async ({
  page,
}) => {
  const fixture = await startFixture();
  const requests: Request[] = [];
  page.on("request", (request) => requests.push(request));
  await connectBrowser(page, fixture.web.origin, fixture.vault.url);
  const masterKey = await bootstrapBrowser(page);
  const browserCredential = await createBrowserIdentity(page, "browser-agent");
  const browserAPI = parseAPICredential(browserCredential);
  const valueCanary = "browser-parity-value-N7xQ3mV9";
  const descriptionCanary = "browser parity description";
  await createBrowserSecret(page, {
    id: "alpha",
    description: descriptionCanary,
    value: valueCanary,
    recipients: ["browser-agent"],
  });
  const browserClient = new KeyhortClient(fixture.vault.url, browserCredential);
  await expect(
    browserClient.retrieve("alpha", "browser created"),
  ).resolves.toBe(valueCanary);

  const mcp = await startMCP();
  await mcp.tool("admin_connect", { vault_url: fixture.vault.url });
  await mcp.tool("admin_unlock", { master_key: masterKey });
  const browserState = asState(await mcp.tool("admin_get_state"));
  expect(browserState.revision).toBe(2);
  expect(browserState.secrets).toContainEqual(
    expect.objectContaining({
      id: "alpha",
      description: descriptionCanary,
      recipients: [browserAPI.id],
    }),
  );

  const mcpIdentity = asCreatedIdentity(
    await mcp.tool("admin_create_api_key", { name: "mcp-agent" }),
  );
  const mcpAPI = parseAPICredential(mcpIdentity.credential);
  await mcp.tool("admin_upsert_secret", {
    secret_id: "alpha",
    description: "alpha changed by mcp",
    recipients: [browserAPI.id, mcpAPI.id],
  });
  const mcpChangedState = asState(await mcp.tool("admin_get_state"));
  expect(mcpChangedState.revision).toBe(4);
  await expect(browserClient.retrieve("alpha", "mcp changed")).resolves.toBe(
    valueCanary,
  );

  await page.getByRole("button", { name: "Refresh admin view" }).click();
  await expect(
    page.locator(".access-panel").getByText("alpha changed by mcp"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Access matrix" }).click();
  await page.getByRole("button", { name: "Delete alpha" }).click();
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("alpha changed by mcp")).toHaveCount(0);
  const afterDelete = asState(await mcp.tool("admin_get_state"));
  expect(afterDelete.revision).toBe(5);
  expect(afterDelete.secrets).toEqual([]);
  await expect(
    browserClient.retrieve("alpha", "browser deleted"),
  ).rejects.toThrow("404");

  expectNetworkBoundary(requests, {
    webOrigin: fixture.web.origin,
    vaultOrigin: fixture.vault.url,
    forbidden: [masterKey, browserCredential, valueCanary, descriptionCanary],
  });
});

test("[PAR-02] Admin MCP creates, Browser changes, and Browser adopts pending", async ({
  page,
}) => {
  const fixture = await startFixture();
  const mcp = await startMCP();
  await mcp.tool("admin_connect", { vault_url: fixture.vault.url });
  const bootstrap = asBootstrap(await mcp.tool("admin_bootstrap"));
  const mcpIdentity = asCreatedIdentity(
    await mcp.tool("admin_create_api_key", { name: "mcp-agent" }),
  );
  const mcpAPI = parseAPICredential(mcpIdentity.credential);
  const managedValue = "mcp-created-value-P8rT2wK6";
  await mcp.tool("admin_upsert_secret", {
    secret_id: "managed",
    description: "created by mcp",
    value: managedValue,
    recipients: [mcpAPI.id],
  });
  expect(asState(await mcp.tool("admin_get_state")).revision).toBe(2);

  await connectBrowser(page, fixture.web.origin, fixture.vault.url);
  await page.getByTestId("master-input").fill(bootstrap.master_key);
  await page.getByRole("button", { name: "Unlock Vault" }).click();
  await expect(page.getByText("created by mcp")).toBeVisible();
  const browserCredential = await createBrowserIdentity(page, "browser-agent");
  const browserAPI = parseAPICredential(browserCredential);

  await page
    .getByRole("checkbox", { name: `managed access for ${browserAPI.id}` })
    .check();
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByRole("button", { name: "Apply changes" })).toHaveCount(
    0,
  );
  const browserState = asState(await mcp.tool("admin_get_state"));
  expect(browserState.revision).toBe(4);
  expect(browserState.secrets).toContainEqual(
    expect.objectContaining({
      id: "managed",
      description: "created by mcp",
      recipients: [browserAPI.id, mcpAPI.id].sort(),
    }),
  );
  const mcpClient = new KeyhortClient(
    fixture.vault.url,
    mcpIdentity.credential,
  );
  const browserClient = new KeyhortClient(fixture.vault.url, browserCredential);
  await expect(mcpClient.retrieve("managed", "mcp recipient")).resolves.toBe(
    managedValue,
  );
  await expect(
    browserClient.retrieve("managed", "browser recipient"),
  ).resolves.toBe(managedValue);

  const pendingValue = "pending-adoption-value-C4yM9sL1";
  await mcpClient.save("pending", "pending from mcp identity", pendingValue);
  await page.getByRole("button", { name: "Refresh admin view" }).click();
  await page
    .getByRole("checkbox", { name: `pending access for ${mcpAPI.id}` })
    .uncheck();
  await page
    .getByRole("checkbox", { name: `pending access for ${browserAPI.id}` })
    .check();
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByRole("button", { name: "Apply changes" })).toHaveCount(
    0,
  );
  await expect(page.getByText("pending from mcp identity")).toBeVisible();

  const adoptedState = asState(await mcp.tool("admin_get_state"));
  expect(adoptedState.revision).toBe(6);
  expect(adoptedState.secrets).toContainEqual(
    expect.objectContaining({
      id: "pending",
      pending: false,
      owner_api_key_id: mcpAPI.id,
      recipients: [browserAPI.id],
    }),
  );
  await expect(
    browserClient.retrieve("pending", "browser adopted"),
  ).resolves.toBe(pendingValue);
  await expect(mcpClient.retrieve("pending", "owner removed")).rejects.toThrow(
    "404",
  );
});

test("[PAR-03] Browser disables and re-enables an API identity without losing grants", async ({
  page,
}) => {
  const fixture = await startFixture();
  await connectBrowser(page, fixture.web.origin, fixture.vault.url);
  await bootstrapBrowser(page);
  const credential = await createBrowserIdentity(page, "browser-agent");
  await createBrowserSecret(page, {
    id: "deploy",
    description: "deploy credential",
    value: "disable-roundtrip-value",
    recipients: ["browser-agent"],
  });

  const client = new KeyhortClient(fixture.vault.url, credential);
  await expect(client.retrieve("deploy", "before disable")).resolves.toBe(
    "disable-roundtrip-value",
  );

  const identityColumn = page.locator("thead th", { hasText: "browser-agent" });
  await identityColumn
    .getByRole("button", { name: "Disable browser-agent" })
    .click();
  await expect(identityColumn.getByText("Disabled")).toBeVisible();
  await expect(client.retrieve("deploy", "while disabled")).rejects.toThrow(
    "401",
  );

  await identityColumn
    .getByRole("button", { name: "Enable browser-agent" })
    .click();
  await expect(identityColumn.getByText("Disabled")).toHaveCount(0);
  await expect(client.retrieve("deploy", "after enable")).resolves.toBe(
    "disable-roundtrip-value",
  );
});
