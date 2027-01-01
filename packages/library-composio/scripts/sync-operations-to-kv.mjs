#!/usr/bin/env node
import { execFile } from "node:child_process";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const SCRIPT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const PACKAGE_DIRECTORY = resolve(SCRIPT_DIRECTORY, "..");
const API_DIRECTORY = resolve(PACKAGE_DIRECTORY, "../../apps/api");
const TOOLKITS_DIRECTORY = resolve(PACKAGE_DIRECTORY, "src/data/toolkits");
const KV_KEY_PREFIX = "composio:toolkit:operations:";

function parseArgs(argv) {
  const options = { dryRun: false, env: "production" };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--env") {
      options.env = argv[index + 1];
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log(`Usage: node scripts/sync-operations-to-kv.mjs [options]

Options:
  --dry-run       Print what would be uploaded without writing to KV
  --env <name>    Wrangler environment (default: production)
  --help          Show this message`);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const files = await readdir(TOOLKITS_DIRECTORY);
  const toolkitFiles = files.filter((file) => file.endsWith(".json")).sort();

  const entries = [];

  for (const file of toolkitFiles) {
    const content = await readFile(resolve(TOOLKITS_DIRECTORY, file), "utf8");
    const toolkit = JSON.parse(content);

    entries.push({
      key: `${KV_KEY_PREFIX}${toolkit.providerId}`,
      value: JSON.stringify({
        providerId: toolkit.providerId,
        operations: toolkit.operations,
        toolCount: toolkit.toolCount,
        readToolCount: toolkit.readToolCount,
        writeToolCount: toolkit.writeToolCount,
        syncedAt: new Date().toISOString(),
      }),
    });
  }

  const toolCount = entries.reduce((total, entry) => {
    const parsed = JSON.parse(entry.value);

    return total + parsed.toolCount;
  }, 0);

  if (options.dryRun) {
    console.log(`[dry-run] Would upload ${entries.length} toolkits (${toolCount} tools) to KV`);

    return;
  }

  const bulkPath = resolve(SCRIPT_DIRECTORY, `.kv-bulk-${Date.now()}.json`);

  await writeFile(bulkPath, JSON.stringify(entries), "utf8");

  try {
    await execFileAsync(
      "npx",
      ["wrangler", "kv", "bulk", "put", bulkPath, "--binding", "CACHE", "--env", options.env],
      { cwd: API_DIRECTORY, maxBuffer: 16 * 1024 * 1024 },
    );
    console.log(`Uploaded ${entries.length} toolkits (${toolCount} tools) to KV`);
  } finally {
    await rm(bulkPath, { force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
