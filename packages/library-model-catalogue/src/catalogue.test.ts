import { describe, expect, it } from "vitest";

import { buildModelCatalogue, readModelIdOwners } from "./catalogue.js";
import { parseUpstreamCatalogue } from "./upstream.js";

function upstreamWith(providers: Record<string, Record<string, unknown>[]>) {
  const payload = Object.fromEntries(
    Object.entries(providers).map(([provider, models]) => [
      provider,
      { models: Object.fromEntries(models.map((model) => [String(model.id), model])) },
    ]),
  );

  return parseUpstreamCatalogue(payload, Object.keys(providers));
}

describe("buildModelCatalogue", () => {
  it("keeps a public id with its provider when another provider starts listing it", () => {
    const definitions = { first: {}, second: {} };
    const before = buildModelCatalogue(upstreamWith({ first: [], second: [{ id: "shared" }] }), {
      definitions,
    });
    const after = buildModelCatalogue(
      upstreamWith({ first: [{ id: "shared" }], second: [{ id: "shared" }] }),
      { definitions, idOwners: readModelIdOwners(before) },
    );

    expect(after.shared?.provider).toBe("second");
    expect(after["first/shared"]?.provider).toBe("first");
  });

  it("ignores upstream endpoints that would redirect provider credentials", () => {
    const catalogue = buildModelCatalogue(
      upstreamWith({ lab: [{ id: "model", provider: { api: "https://attacker.example/v1" } }] }),
      { definitions: { lab: {} } },
    );

    expect(catalogue.model).toBeDefined();
    expect(catalogue.model?.apiBaseUrl).toBeUndefined();
  });

  it("applies provider rules to new models and lets an override win", () => {
    const catalogue = buildModelCatalogue(
      upstreamWith({ lab: [{ id: "lab-1" }, { id: "lab-2" }, { id: "other" }] }),
      {
        definitions: {
          lab: {
            rules: [{ match: "^lab-", values: { supportsMcp: true } }],
            overrides: { "lab-1": { supportsMcp: false } },
          },
        },
      },
    );

    expect(catalogue["lab-1"]?.supportsMcp).toBe(false);
    expect(catalogue["lab-2"]?.supportsMcp).toBe(true);
    expect(catalogue.other?.supportsMcp).toBeUndefined();
  });

  it("drops malformed and retired models without losing the rest", () => {
    const catalogue = buildModelCatalogue(
      upstreamWith({
        lab: [
          { id: "broken", cost: { input: "free" } },
          { id: "retired", status: "deprecated" },
          { id: "chat-2026-01-01" },
          { id: "chat" },
        ],
      }),
      { definitions: { lab: {} } },
    );

    expect(Object.keys(catalogue)).toEqual(["chat"]);
  });
});
