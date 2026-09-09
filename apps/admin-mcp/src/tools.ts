export const adminMCPInstructions =
  "This server grants full Keyhort administrator authority. Master keys, API credentials, " +
  "and secret values passed to tools may be retained by the MCP client or transcript. " +
  "Use admin_get_state before mutations; Vault conflicts are never merged automatically.";

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
}

const emptySchema = {
  type: "object",
  properties: {},
  additionalProperties: false,
};

export const adminTools: ToolDefinition[] = [
  tool(
    "admin_status",
    "Return the in-memory admin session status.",
    emptySchema,
    true,
    false,
    true,
    false,
  ),
  tool(
    "admin_connect",
    "Connect this admin session to a Vault origin. This clears any currently unlocked master key.",
    objectSchema({ vault_url: stringSchema("Vault HTTP(S) origin.") }, [
      "vault_url",
    ]),
    false,
    false,
    false,
    true,
  ),
  tool(
    "admin_disconnect",
    "Clear the master key and disconnect from the current Vault.",
    emptySchema,
    false,
    false,
    true,
    false,
  ),
  tool(
    "admin_bootstrap",
    "Initialize the connected empty Vault and return its one-time master key. The result is sensitive.",
    emptySchema,
    false,
    true,
    false,
    true,
  ),
  tool(
    "admin_unlock",
    "Unlock an initialized Vault with its sensitive master key.",
    objectSchema({ master_key: stringSchema("Encoded Keyhort master key.") }, [
      "master_key",
    ]),
    false,
    false,
    false,
    true,
  ),
  tool(
    "admin_get_state",
    "Return API identities, decrypted descriptions, recipients, owners, and pending status; values are omitted.",
    emptySchema,
    true,
    false,
    false,
    true,
  ),
  tool(
    "admin_create_api_key",
    "Create a named API identity and return its one-time sensitive credential.",
    objectSchema(
      {
        name: stringSchema(
          "Short purpose label matching ^[a-z][a-z0-9_-]{0,31}$.",
          "^[a-z][a-z0-9_-]{0,31}$",
        ),
      },
      ["name"],
    ),
    false,
    true,
    false,
    true,
  ),
  tool(
    "admin_rename_api_key",
    "Assign a new short purpose name to an API identity. Use admin_get_state to resolve its technical ID.",
    objectSchema(
      {
        api_key_id: stringSchema("Technical API identity ID."),
        name: stringSchema(
          "Short purpose label matching ^[a-z][a-z0-9_-]{0,31}$.",
          "^[a-z][a-z0-9_-]{0,31}$",
        ),
      },
      ["api_key_id", "name"],
    ),
    false,
    false,
    false,
    true,
  ),
  tool(
    "admin_set_api_key_disabled",
    "Disable or re-enable an API identity without changing its grants or credential.",
    objectSchema(
      {
        api_key_id: stringSchema("API identity to update."),
        disabled: {
          type: "boolean",
          description: "True to disable authentication; false to re-enable it.",
        },
      },
      ["api_key_id", "disabled"],
    ),
    false,
    false,
    true,
    true,
  ),
  tool(
    "admin_revoke_api_key",
    "Revoke an API identity and remove it from every recipient set.",
    objectSchema({ api_key_id: stringSchema("API identity to revoke.") }, [
      "api_key_id",
    ]),
    false,
    true,
    false,
    true,
  ),
  tool(
    "admin_upsert_secret",
    "Create or update a secret and its recipients. Value is required for creation; omit it to preserve an existing value. Secret values are sensitive MCP input.",
    objectSchema(
      {
        secret_id: stringSchema(
          "Secret ID matching ^[a-z][a-z0-9_-]{0,63}$.",
          "^[a-z][a-z0-9_-]{0,63}$",
        ),
        description: stringSchema("Decrypted catalog description."),
        value: stringSchema(
          "Sensitive plaintext value. Omit only when updating an existing secret.",
        ),
        recipients: {
          type: "array",
          items: { type: "string" },
          uniqueItems: true,
          description: "API identity IDs granted access.",
        },
      },
      ["secret_id", "description", "recipients"],
    ),
    false,
    true,
    false,
    true,
  ),
  tool(
    "admin_delete_secret",
    "Permanently remove a secret from the Vault snapshot.",
    objectSchema({ secret_id: stringSchema("Secret ID to remove.") }, [
      "secret_id",
    ]),
    false,
    true,
    false,
    true,
  ),
];

export function argumentKeys(name: string): string[] {
  const definition = adminTools.find((candidate) => candidate.name === name);
  if (!definition) return [];
  const properties = definition.inputSchema.properties;
  return typeof properties === "object" && properties !== null
    ? Object.keys(properties)
    : [];
}

function tool(
  name: string,
  description: string,
  inputSchema: Record<string, unknown>,
  readOnlyHint: boolean,
  destructiveHint: boolean,
  idempotentHint: boolean,
  openWorldHint: boolean,
): ToolDefinition {
  return {
    name,
    description: `${description} ${adminMCPInstructions}`,
    inputSchema,
    annotations: {
      readOnlyHint,
      destructiveHint,
      idempotentHint,
      openWorldHint,
    },
  };
}

function objectSchema(
  properties: Record<string, unknown>,
  required: string[],
): Record<string, unknown> {
  return { type: "object", properties, required, additionalProperties: false };
}

function stringSchema(
  description: string,
  pattern?: string,
): Record<string, unknown> {
  return { type: "string", description, ...(pattern ? { pattern } : {}) };
}
