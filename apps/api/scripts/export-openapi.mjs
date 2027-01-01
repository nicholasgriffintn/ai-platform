import fs from "node:fs/promises";
import path from "node:path";

import { workspaceSourceResolve } from "@ngriffin_uk/polychat-config/vitest/workspace";
import { createServer } from "vite";

const apiRoot = path.resolve(import.meta.dirname, "..");
const output = path.resolve(
  process.argv[2] ?? path.join(apiRoot, "../../packages/schemas/generated/openapi.json"),
);

const workerdStub = `
export class DurableObject {}
export class RpcTarget {}
export class WorkerEntrypoint {}
export class WorkflowEntrypoint {}
export class NonRetryableError extends Error {}
export const env = {};
export const exports = {};
export const connect = () => undefined;
export const waitUntil = () => undefined;
export class EmailMessage {}
`;

const server = await createServer({
  root: apiRoot,
  configFile: false,
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
  resolve: {
    ...workspaceSourceResolve.resolve,
    alias: { "~": path.join(apiRoot, "src") },
  },
  ssr: {
    ...workspaceSourceResolve.ssr,
    noExternal: [/^@ngriffin_uk\/polychat-/, "agents", "partyserver"],
  },
  plugins: [
    {
      name: "worker-modules",
      enforce: "pre",
      resolveId: (id) => (id.startsWith("cloudflare:") ? `\0${id}` : null),
      async load(id) {
        if (id.startsWith("\0cloudflare:")) {
          return workerdStub;
        }

        return id.endsWith(".md")
          ? `export default ${JSON.stringify(await fs.readFile(id, "utf8"))};`
          : null;
      },
    },
  ],
});

try {
  const { exportOpenApiDocument } = await server.ssrLoadModule("/src/openapi/export.ts");
  const document = await exportOpenApiDocument();

  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(output, `${JSON.stringify(document, null, 2)}\n`);
} finally {
  await server.close();
}
