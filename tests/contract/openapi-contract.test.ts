import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

type HTTPMethod =
  "get" | "put" | "post" | "delete" | "patch" | "options" | "head" | "trace";

interface Reference {
  $ref?: string;
}

interface MediaOwner {
  content?: Record<string, { schema?: Reference }>;
}

interface Operation {
  operationId?: string;
  parameters?: Reference[];
  requestBody?: MediaOwner & { required?: boolean };
  responses?: Record<string, Reference & MediaOwner>;
}

type PathItem = Partial<Record<HTTPMethod, Operation>> & {
  parameters?: Reference[];
};

interface OpenAPI {
  openapi?: string;
  info?: { description?: string };
  paths?: Record<string, PathItem>;
  components?: {
    schemas?: Record<string, Record<string, unknown>>;
  };
}

const workspace = resolve(import.meta.dirname, "../..");
const source = readFileSync(
  resolve(workspace, "packages/openapi/vault.yaml"),
  "utf8",
);
const document = parse(source, { uniqueKeys: true }) as OpenAPI;
const httpMethods: HTTPMethod[] = [
  "get",
  "put",
  "post",
  "delete",
  "patch",
  "options",
  "head",
  "trace",
];

describe("[DOC-01] Vault OpenAPI contract", () => {
  it("declares the exact public operation and status matrix", () => {
    expect(document.openapi).toBe("3.1.0");
    const expected = new Map<string, string[]>([
      ["GET /v1/state", ["200", "401", "403", "404", "413"]],
      ["PUT /v1/state", ["200", "400", "401", "403", "404", "409", "413"]],
      ["GET /v1/audit", ["200", "401", "403", "404", "413", "503"]],
      ["GET /v1/secrets", ["200", "401", "403", "404", "413", "503"]],
      [
        "GET /v1/secrets/{secretId}",
        ["200", "401", "403", "404", "413", "503"],
      ],
      [
        "PUT /v1/secrets/{secretId}",
        ["200", "400", "401", "403", "404", "409", "413", "503"],
      ],
      [
        "DELETE /v1/secrets/{secretId}",
        ["200", "400", "401", "403", "404", "409", "413", "503"],
      ],
    ]);
    const actual = new Map<string, string[]>();
    for (const [path, pathItem] of Object.entries(document.paths ?? {})) {
      for (const method of httpMethods) {
        const operation = pathItem[method];
        if (!operation) continue;
        if (!operation.operationId) continue;
        actual.set(
          `${method.toUpperCase()} ${path}`,
          Object.keys(operation.responses ?? {}).sort(),
        );
      }
    }
    expect(actual).toEqual(expected);
    expect(
      [...actual.values()].every((statuses) => statuses.includes("401")),
    ).toBe(true);

    for (const key of expected.keys()) {
      const separator = key.indexOf(" ");
      const method = key.slice(0, separator).toLowerCase() as HTTPMethod;
      const path = key.slice(separator + 1);
      const pathItem = document.paths?.[path];
      const operation = pathItem?.[method];
      expect(operation?.operationId, key).toBeTruthy();
      const parameterRefs = [
        ...(pathItem?.parameters ?? []),
        ...(operation?.parameters ?? []),
      ].map((parameter) => parameter.$ref ?? "");
      expect(
        parameterRefs.some((ref) => /\/Actor(?:Required)?$/.test(ref)),
        `${key} actor header`,
      ).toBe(true);
      expect(
        parameterRefs.some((ref) => /\/Signature(?:Required)?$/.test(ref)),
        `${key} signature header`,
      ).toBe(true);
      expect(
        operation?.responses?.["200"]?.content?.["application/json"]?.schema
          ?.$ref,
        `${key} success schema`,
      ).toMatch(/^#\/components\/schemas\//);
      if (method === "put" || method === "delete") {
        expect(operation?.requestBody?.required, `${key} request body`).toBe(
          true,
        );
        expect(
          operation?.requestBody?.content?.["application/json"]?.schema?.$ref,
          `${key} request schema`,
        ).toMatch(/^#\/components\/schemas\//);
      }
    }
    expect(
      document.paths?.["/v1/secrets/{secretId}"]?.get?.parameters?.map(
        (parameter) => parameter.$ref,
      ),
    ).toContain("#/components/parameters/RetrieveReasonRequired");
  });

  it("keeps every object schema closed and the public document free of plaintext examples", () => {
    const schemas = Object.values(document.components?.schemas ?? {});
    for (const [index, schema] of schemas.entries())
      assertClosedObjectSchemas(schema, `schema ${index}`);
    for (const reference of collectReferences(document)) {
      expect(reference, "only internal OpenAPI references are allowed").toMatch(
        /^#\//,
      );
      expect(resolveReference(document, reference), reference).toBeDefined();
    }
    const description = document.info?.description ?? "";
    for (const requirement of [
      /cors preflight/i,
      /bootstraps the immutable master public key/i,
      /revision CAS/i,
      /retries are idempotent/i,
      /audit event is persisted/i,
      /do not derive credentials/i,
    ])
      expect(description, String(requirement)).toMatch(requirement);
    expect(source).not.toMatch(/example:\s*(?:keyhort1\.|keyhort-master1\.)/);
    expect(source).not.toMatch(/Try it out/i);
  });
});

function assertClosedObjectSchemas(value: unknown, location: string): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const record = value as Record<string, unknown>;
  if (record.type === "object")
    expect(record.additionalProperties, location).toBe(false);
  for (const [key, child] of Object.entries(record))
    assertClosedObjectSchemas(child, `${location}.${key}`);
}

function collectReferences(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap(collectReferences);
  const record = value as Record<string, unknown>;
  return [
    ...(typeof record.$ref === "string" ? [record.$ref] : []),
    ...Object.values(record).flatMap(collectReferences),
  ];
}

function resolveReference(root: unknown, reference: string): unknown {
  return reference
    .slice(2)
    .split("/")
    .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"))
    .reduce<unknown>((current, part) => {
      if (!current || typeof current !== "object") return undefined;
      return (current as Record<string, unknown>)[part];
    }, root);
}
