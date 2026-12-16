import fs from "node:fs/promises";
import path from "node:path";

import { modelCatalogueSchema, type ModelCatalogue } from "./schema.js";

const CASE_COLLISION_MARKER = "~case-";

export function catalogueFileSegment(value: string): string {
  if (!value || value === "." || value === "..") {
    throw new Error(`Invalid catalogue path segment: ${value}`);
  }

  return encodeURIComponent(value).replaceAll("~", "%7E").replaceAll("%", "~");
}

function caseCodePoints(value: string): string {
  const codePoints: string[] = [];

  for (const character of value) {
    const codePoint = character.codePointAt(0);

    if (codePoint === undefined) {
      throw new Error("Invalid catalogue identifier");
    }

    codePoints.push(codePoint.toString(16));
  }

  return codePoints.join("-");
}

function catalogueFileSegments(values: string[]): Map<string, string> {
  const segments = values.map((value) => ({ value, segment: catalogueFileSegment(value) }));
  const counts = new Map<string, number>();

  for (const { segment } of segments) {
    const key = segment.toLowerCase();

    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const result = new Map<string, string>();

  for (const { value, segment } of segments) {
    result.set(
      value,
      counts.get(segment.toLowerCase()) === 1
        ? segment
        : `${segment}${CASE_COLLISION_MARKER}${caseCodePoints(value)}`,
    );
  }

  return result;
}

function decodeCatalogueFileSegment(segment: string): string {
  const markerIndex = segment.lastIndexOf(CASE_COLLISION_MARKER);

  if (markerIndex >= 0) {
    const baseSegment = segment.slice(0, markerIndex);
    const codePointSegment = segment.slice(markerIndex + CASE_COLLISION_MARKER.length);
    const codePoints = codePointSegment.split("-");

    if (!codePointSegment || codePoints.some((value) => !/^[0-9a-f]+$/.test(value))) {
      throw new Error(`Invalid catalogue filename: ${segment}`);
    }

    let value: string;

    try {
      value = codePoints
        .map((codePoint) => String.fromCodePoint(Number.parseInt(codePoint, 16)))
        .join("");
    } catch {
      throw new Error(`Invalid catalogue filename: ${segment}`);
    }

    if (catalogueFileSegment(value) !== baseSegment || caseCodePoints(value) !== codePointSegment) {
      throw new Error(`Invalid catalogue filename: ${segment}`);
    }

    return value;
  }

  const value = decodeURIComponent(segment.replaceAll("~", "%"));

  if (catalogueFileSegment(value) !== segment) {
    throw new Error(`Invalid catalogue filename: ${segment}`);
  }

  return value;
}

export async function readCatalogue(directory: string): Promise<ModelCatalogue> {
  const families: Record<string, unknown> = {};
  const providers: Record<string, unknown> = {};
  const familyFiles = await fs.readdir(path.join(directory, "families"), { withFileTypes: true });

  for (const entry of [...familyFiles].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) {
      continue;
    }

    const segment = entry.name.slice(0, -5);
    const family = decodeCatalogueFileSegment(segment);

    if (Object.hasOwn(families, family)) {
      throw new Error(`Duplicate catalogue family: ${family}`);
    }

    families[family] = JSON.parse(
      await fs.readFile(path.join(directory, "families", entry.name), "utf8"),
    );
  }

  const order: unknown = JSON.parse(
    await fs.readFile(path.join(directory, "providers/index.json"), "utf8"),
  );

  if (
    !Array.isArray(order) ||
    order.some((id) => typeof id !== "string") ||
    new Set(order).size !== order.length
  ) {
    throw new Error("Provider index must be an ordered list of unique provider IDs");
  }

  const providerSegments = catalogueFileSegments(order);

  for (const provider of order) {
    providers[provider] = JSON.parse(
      await fs.readFile(
        path.join(directory, "providers", `${providerSegments.get(provider)}.json`),
        "utf8",
      ),
    );
  }

  return modelCatalogueSchema.parse({ families, providers });
}

export function catalogueFiles(catalogue: ModelCatalogue): Map<string, string> {
  const files = new Map<string, string>();
  const imports: string[] = [];
  const familyEntries: string[] = [];
  const providerEntries: string[] = [];

  const familySegments = catalogueFileSegments(Object.keys(catalogue.families));

  for (const [index, [family, definition]] of Object.entries(catalogue.families).entries()) {
    const file = `families/${familySegments.get(family)}.json`;

    files.set(file, `${JSON.stringify(definition, null, 2)}\n`);
    imports.push(`import family${index} from "./${file}" with { type: "json" };`);
    familyEntries.push(`    ${JSON.stringify(family)}: family${index},`);
  }

  const providerSegments = catalogueFileSegments(Object.keys(catalogue.providers));

  files.set(
    "providers/index.json",
    `${JSON.stringify(Object.keys(catalogue.providers), null, 2)}\n`,
  );
  for (const [index, [provider, definition]] of Object.entries(catalogue.providers).entries()) {
    const file = `providers/${providerSegments.get(provider)}.json`;

    files.set(file, `${JSON.stringify(definition, null, 2)}\n`);
    imports.push(`import provider${index} from "./${file}" with { type: "json" };`);
    providerEntries.push(`    ${JSON.stringify(provider)}: provider${index},`);
  }

  files.set(
    "index.ts",
    `import type { UnparsedModelCatalogue } from "../schema.js";\n\n${imports.join("\n")}\n\nconst catalogue: UnparsedModelCatalogue = {\n  families: {\n${familyEntries.join("\n")}\n  },\n  providers: {\n${providerEntries.join("\n")}\n  },\n};\n\nexport default catalogue;\n`,
  );

  return files;
}

function isMissingFileError(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

export async function listCatalogueFiles(directory: string, prefix = ""): Promise<string[]> {
  let entries;

  try {
    entries = await fs.readdir(path.join(directory, prefix), { withFileTypes: true });
  } catch (error) {
    if (isMissingFileError(error)) {
      return [];
    }

    throw error;
  }

  const files: string[] = [];

  for (const entry of entries) {
    const relative = path.join(prefix, entry.name);

    if (entry.isDirectory() && !prefix && ["families", "providers"].includes(entry.name)) {
      files.push(...(await listCatalogueFiles(directory, relative)));
    } else if (
      entry.isFile() &&
      ((prefix && entry.name.endsWith(".json")) || entry.name === "index.ts")
    ) {
      files.push(relative);
    }
  }

  return files;
}

export async function removeCatalogueFiles(directory: string, files: string[]): Promise<void> {
  for (const relative of files) {
    await fs.unlink(path.join(directory, relative));
  }
}
