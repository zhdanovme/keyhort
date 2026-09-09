import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, type Request } from "@playwright/test";
import { AdminMCPProcess } from "../helpers/admin-mcp-process.js";
import { rethrowCleanupFailure } from "../helpers/cleanup.js";
import { assertNoSensitiveText } from "../helpers/sensitive.js";
import { StaticWebServer } from "../helpers/static-web-server.js";
import { VaultProcess } from "../helpers/vault-process.js";

const adminDist = fileURLToPath(
  new URL("../../apps/admin-web/dist", import.meta.url),
);
const swaggerDist = fileURLToPath(
  new URL("../../apps/admin-swagger/dist", import.meta.url),
);
const directories: string[] = [];
const vaults: VaultProcess[] = [];
const webServers: StaticWebServer[] = [];
const mcpServers: AdminMCPProcess[] = [];

export async function cleanupBrowserFixtures(): Promise<void> {
  const results = await Promise.allSettled([
    ...mcpServers.splice(0).map((server) => server.stop()),
    ...vaults.splice(0).map((vault) => vault.stop()),
    ...webServers.splice(0).map((server) => server.stop()),
  ]);
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
  rethrowCleanupFailure(results);
}

export async function startSwagger(): Promise<StaticWebServer> {
  const web = await StaticWebServer.start(swaggerDist);
  webServers.push(web);
  return web;
}

export async function startFixture() {
  const directory = mkdtempSync(join(tmpdir(), "keyhort-browser-e2e-"));
  directories.push(directory);
  const web = await StaticWebServer.start(adminDist);
  webServers.push(web);
  const vault = await VaultProcess.start(directory, {
    allowedOrigins: web.origin,
  });
  vaults.push(vault);
  return { directory, vault, web };
}

export async function startMCP(): Promise<AdminMCPProcess> {
  const mcp = await AdminMCPProcess.start();
  mcpServers.push(mcp);
  return mcp;
}

export async function connectBrowser(
  page: Page,
  webOrigin: string,
  vaultURL: string,
) {
  await page.goto(webOrigin);
  await page.getByTestId("vault-url").fill(vaultURL);
  await page.getByRole("button", { name: "Connect to Vault" }).click();
}

export async function bootstrapBrowser(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Initialize Vault" }).click();
  const master = page.getByTestId("master-key");
  await expect(master).toBeVisible();
  return (await master.textContent())?.trim() ?? "";
}

export async function createBrowserIdentity(
  page: Page,
  name: string,
): Promise<string> {
  await page.getByRole("button", { name: "Access matrix" }).click();
  await page.getByRole("button", { name: "New key" }).click();
  await page.getByTestId("api-key-name").fill(name);
  await page.getByRole("button", { name: "Create identity" }).click();
  const credential = page.getByTestId("credential");
  await expect(credential).toHaveText(/keyhort1/);
  return (await credential.textContent())?.trim() ?? "";
}

export async function createBrowserSecret(
  page: Page,
  input: {
    id: string;
    description: string;
    value: string;
    recipients: string[];
  },
) {
  await page.getByRole("button", { name: "Access matrix" }).click();
  await page.getByLabel("String ID").fill(input.id);
  await page.getByLabel("Description").fill(input.description);
  await page
    .locator('.matrix-secret-create input[type="password"]')
    .fill(input.value);
  for (const recipient of input.recipients)
    await page.getByRole("checkbox", { name: new RegExp(recipient) }).check();
  await page.getByRole("button", { name: "Save secret" }).click();
  await expect(
    page.locator(".access-panel").getByText(input.description),
  ).toBeVisible();
}

export function expectNetworkBoundary(
  requests: Request[],
  input: { webOrigin: string; vaultOrigin: string; forbidden: string[] },
) {
  expect(requests.length).toBeGreaterThan(0);
  for (const request of requests) {
    const url = new URL(request.url());
    if (url.origin === input.webOrigin) {
      expect(request.method()).toBe("GET");
      expect(url.pathname === "/" || url.pathname.startsWith("/assets/")).toBe(
        true,
      );
    } else {
      expect(url.origin).toBe(input.vaultOrigin);
      expect(url.pathname).toMatch(/^\/v1\/(state|audit|secrets(?:\/.*)?)$/);
    }
    expect(url.pathname).not.toContain("/local/");
    const body = request.postData() ?? "";
    assertNoSensitiveText(
      body,
      input.forbidden,
      "browser request body exposed sensitive material",
    );
  }
}

export interface StateView {
  revision: number;
  api_keys: Array<{ id: string; name: string; disabled: boolean }>;
  secrets: Array<{
    id: string;
    description: string;
    recipients: string[];
    owner_api_key_id?: string;
    pending: boolean;
  }>;
}

export function asState(value: unknown): StateView {
  return value as StateView;
}

export function asBootstrap(value: unknown): { master_key: string } {
  return value as { master_key: string };
}

export function asCreatedIdentity(value: unknown): {
  credential: string;
  name: string;
} {
  return value as { credential: string; name: string };
}
