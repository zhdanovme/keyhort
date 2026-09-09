import type { AdminOperations } from "./operations.js";
import { argumentKeys } from "./tools.js";

export async function callTool(
  admin: AdminOperations,
  rawParams: unknown,
): Promise<unknown> {
  const params = strictObject(rawParams, ["name", "arguments", "_meta"]);
  const name = stringValue(params.name, "tool name");
  const args = strictObject(params.arguments ?? {}, argumentKeys(name));
  try {
    let result: unknown;
    switch (name) {
      case "admin_status":
        noArguments(args);
        result = admin.status();
        break;
      case "admin_connect":
        result = await admin.connect(stringValue(args.vault_url, "vault_url"));
        break;
      case "admin_disconnect":
        noArguments(args);
        result = admin.disconnect();
        break;
      case "admin_bootstrap":
        noArguments(args);
        result = await admin.bootstrap();
        break;
      case "admin_unlock":
        result = await admin.unlock(stringValue(args.master_key, "master_key"));
        break;
      case "admin_get_state":
        noArguments(args);
        result = await admin.view();
        break;
      case "admin_create_api_key": {
        const keyName = stringValue(args.name, "name").trim();
        result = {
          name: keyName,
          credential: await admin.createAPIKey(keyName),
        };
        break;
      }
      case "admin_rename_api_key":
        await admin.renameAPIKey(
          stringValue(args.api_key_id, "api_key_id"),
          stringValue(args.name, "name"),
        );
        result = { ok: true };
        break;
      case "admin_set_api_key_disabled":
        await admin.setAPIKeyDisabled(
          stringValue(args.api_key_id, "api_key_id"),
          booleanValue(args.disabled, "disabled"),
        );
        result = { ok: true };
        break;
      case "admin_revoke_api_key":
        await admin.revokeAPIKey(stringValue(args.api_key_id, "api_key_id"));
        result = { ok: true };
        break;
      case "admin_upsert_secret": {
        const value = args.value;
        if (value !== undefined && typeof value !== "string")
          throw new Error("value must be a string");
        await admin.upsertSecret(stringValue(args.secret_id, "secret_id"), {
          description: stringValue(args.description, "description"),
          recipients: stringArray(args.recipients, "recipients"),
          ...(value === undefined ? {} : { value }),
        });
        result = { ok: true };
        break;
      }
      case "admin_delete_secret":
        await admin.deleteSecret(stringValue(args.secret_id, "secret_id"));
        result = { ok: true };
        break;
      default:
        throw new Error(`unknown admin tool ${JSON.stringify(name)}`);
    }
    return toolResult(result);
  } catch (cause) {
    return {
      isError: true,
      content: [{ type: "text", text: message(cause) }],
    };
  }
}

function toolResult(value: unknown): unknown {
  return {
    content: [{ type: "text", text: JSON.stringify(value) }],
    structuredContent: value,
  };
}

function strictObject(
  value: unknown,
  allowed: string[],
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected an object");
  }
  const record = value as Record<string, unknown>;
  const extra = Object.keys(record).find((key) => !allowed.includes(key));
  if (extra) throw new Error(`unknown field ${JSON.stringify(extra)}`);
  return record;
}

function noArguments(args: Record<string, unknown>): void {
  if (Object.keys(args).length !== 0)
    throw new Error("tool does not accept arguments");
}

function stringValue(value: unknown, name: string): string {
  if (typeof value !== "string") throw new Error(`${name} must be a string`);
  return value;
}

function booleanValue(value: unknown, name: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${name} must be a boolean`);
  return value;
}

function stringArray(value: unknown, name: string): string[] {
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === "string")
  ) {
    throw new Error(`${name} must be an array of strings`);
  }
  return value;
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
