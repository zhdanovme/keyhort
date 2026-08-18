import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface CoverageGroup {
  ids: string[];
  evidence?: string[];
  gap?: string;
  target?: string;
}

interface CoverageManifest {
  catalog: string;
  covered: CoverageGroup[];
  partial: CoverageGroup[];
  missing: CoverageGroup[];
  next_slices: Array<{ priority: string; outcome: string; ids: string[] }>;
}

const workspace = resolve(import.meta.dirname, "../..");
const manifestPath = resolve(workspace, "tests/scenario-coverage.json");
const manifest = JSON.parse(
  readFileSync(manifestPath, "utf8"),
) as CoverageManifest;

describe("E2E scenario traceability manifest", () => {
  it("maps every catalog scenario exactly once to honest current evidence", () => {
    const catalog = readFileSync(resolve(workspace, manifest.catalog), "utf8");
    const catalogIDs = [...catalog.matchAll(/^#### `([^`]+)` —/gm)].map(
      (match) => match[1],
    );
    const groups = [
      ...withStatus("covered", manifest.covered),
      ...withStatus("partial", manifest.partial),
      ...withStatus("missing", manifest.missing),
    ];
    const manifestIDs = groups.flatMap((group) => group.ids);

    expect(new Set(catalogIDs).size).toBe(catalogIDs.length);
    expect(new Set(manifestIDs).size).toBe(manifestIDs.length);
    expect([...manifestIDs].sort()).toEqual([...catalogIDs].sort());

    for (const group of groups) {
      if (group.status === "covered") {
        expect(group.evidence?.length).toBeGreaterThan(0);
        for (const id of group.ids) {
          expect(
            group.evidence?.some((path) =>
              readFileSync(resolve(workspace, path), "utf8").includes(
                `[${id}]`,
              ),
            ),
          ).toBe(true);
        }
      } else if (group.status === "partial") {
        expect(group.evidence?.length).toBeGreaterThan(0);
        expect(group.gap).toBeTruthy();
      } else {
        expect(group.target).toBeTruthy();
      }
      for (const path of group.evidence ?? [])
        expect(existsSync(resolve(workspace, path)), path).toBe(true);
    }

    const scheduled = new Set(
      manifest.next_slices.flatMap((slice) => slice.ids),
    );
    for (const id of manifest.missing.flatMap((group) => group.ids))
      expect(scheduled.has(id), `${id} is missing but not scheduled`).toBe(
        true,
      );
  });
});

function withStatus(status: string, groups: CoverageGroup[]) {
  return groups.map((group) => ({ ...group, status }));
}
