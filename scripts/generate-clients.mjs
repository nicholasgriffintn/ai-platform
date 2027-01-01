import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { toIosOpenApiDocument } from "./lib/ios-openapi.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..");
const checkOnly = process.argv.includes("--check");
const generateIos = process.argv.includes("--ios");
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "polychat-clients-"));

const iosPackage = "apps/mobile/ios/PolychatAPI";
const swiftOutput = `${iosPackage}/Sources/PolychatAPI/Generated`;

function run(command, args) {
  execFileSync(command, args, { cwd: repoRoot, stdio: ["ignore", "inherit", "inherit"] });
}

function exportDocument() {
  const document = path.join(workspace, "openapi.json");

  run(process.execPath, ["apps/api/scripts/export-openapi.mjs", document]);

  return document;
}

function generateWeb(document) {
  const types = path.join(workspace, "api.ts");

  run(process.execPath, ["packages/library-client/scripts/generate-api.mjs", document, types]);

  return [[types, "packages/library-client/src/generated/api.ts"]];
}

function generateSwift(sourceDocument) {
  const document = path.join(workspace, "openapi-ios.json");
  const source = JSON.parse(fs.readFileSync(sourceDocument, "utf8"));
  const { operations } = JSON.parse(
    fs.readFileSync(path.join(repoRoot, iosPackage, "operations.json"), "utf8"),
  );

  fs.writeFileSync(document, JSON.stringify(toIosOpenApiDocument(source, operations)));
  run("swift", [
    "run",
    "--package-path",
    "apps/mobile/openapi-generator",
    "swift-openapi-generator",
    "generate",
    document,
    "--config",
    `${iosPackage}/openapi-generator-config.yaml`,
    "--output-directory",
    workspace,
  ]);

  return fs
    .readdirSync(workspace)
    .filter((file) => file.endsWith(".swift"))
    .map((file) => [path.join(workspace, file), `${swiftOutput}/${file}`]);
}

function readIfPresent(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

try {
  const document = exportDocument();
  const outputs = generateIos ? generateSwift(document) : generateWeb(document);
  const stale = outputs.filter(
    ([generated, committed]) =>
      fs.readFileSync(generated, "utf8") !== readIfPresent(path.join(repoRoot, committed)),
  );

  if (checkOnly && stale.length > 0) {
    const files = stale.map(([, committed]) => `  ${committed}`).join("\n");
    const command = generateIos ? "pnpm generate:clients:ios" : "pnpm generate:clients";

    console.error(`Generated API output is stale. Run \`${command}\` and commit:\n${files}`);
    process.exitCode = 1;
  } else {
    for (const [generated, committed] of stale) {
      const target = path.join(repoRoot, committed);

      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(generated, target);
    }
  }
} finally {
  fs.rmSync(workspace, { recursive: true, force: true });
}
