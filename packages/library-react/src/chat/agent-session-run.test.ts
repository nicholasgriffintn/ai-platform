import type { DesktopAgentSession } from "@ngriffin_uk/polychat-library-chat";
import type { AgentThreadBinding } from "@ngriffin_uk/polychat-schemas";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { agentSessions } from "./agent-session-host.js";
import { streamAgentSessionRun } from "./agent-session-run.js";

interface ScriptedSession {
  session: DesktopAgentSession;
  sent: unknown[];
  push: (message: unknown) => void;
}

function createScriptedSession(
  threadId: string,
  directoryPath: string,
  clientVersion?: string,
): ScriptedSession {
  const sent: unknown[] = [];
  const waiting: ((line: string | null) => void)[] = [];
  const buffered: string[] = [];
  let closed = false;

  const push = (message: unknown) => {
    const line = JSON.stringify(message);
    const next = waiting.shift();

    if (next) {
      next(line);

      return;
    }

    buffered.push(line);
  };

  const session: DesktopAgentSession = {
    sessionKey: `codex:${directoryPath}`,
    ...(clientVersion ? { clientVersion } : {}),
    directoryPath,
    head: null,
    adopted: false,
    worktree: null,
    homePath: "/home",
    lastDiagnostic: () => null,
    messages: {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          if (closed) {
            return;
          }

          const line =
            buffered.shift() ??
            (await new Promise<string | null>((resolve) => waiting.push(resolve)));

          if (line === null) {
            return;
          }

          yield line;
        }
      },
    },
    send: async (payload) => {
      const message: {
        id?: number;
        method?: string;
      } = JSON.parse(payload);

      sent.push(message);

      const reply = (result: unknown) => push({ jsonrpc: "2.0", id: message.id, result });

      switch (message.method) {
        case "initialize":
          reply({
            protocolVersion: 1,
            agentCapabilities: { sessionCapabilities: { resume: {} } },
          });
          break;
        case "session/new":
        case "session/resume":
          reply({
            ...(message.method === "session/new" ? { sessionId: threadId } : {}),
            configOptions: [
              {
                type: "select",
                id: "mode",
                name: "Mode",
                category: "mode",
                currentValue: "workspace-write",
                options: [{ value: "workspace-write", name: "Workspace" }],
              },
            ],
          });
          break;
        case "session/prompt":
          push({
            jsonrpc: "2.0",
            method: "session/update",
            params: {
              sessionId: threadId,
              update: {
                sessionUpdate: "agent_message_chunk",
                content: { type: "text", text: "done" },
              },
            },
          });
          reply({ stopReason: "end_turn" });
          break;
      }
    },
    stop: async () => {
      closed = true;
      waiting.splice(0).forEach((resolve) => resolve(null));
    },
  };

  return { session, sent, push };
}

function createBackend(options: {
  binding?: AgentThreadBinding;
  clientVersion?: string;
  threadId?: string;
  snapshots?: string[];
}) {
  const snapshots = [...(options.snapshots ?? [])];
  const scripted = createScriptedSession(
    options.threadId ?? "thread-1",
    "/repo",
    options.clientVersion,
  );
  const saved: AgentThreadBinding[] = [];
  let stored = options.binding ?? null;

  return {
    scripted,
    saved,
    backend: {
      probeAgentTool: vi.fn(async () => ({
        state: "ready" as const,
        checkedAt: "2026-09-08T00:00:00Z",
        version: "0.153.4",
      })),
      startAgentSession: vi.fn(async () => scripted.session),
      readAgentThread: vi.fn(async () => stored),
      saveAgentThread: vi.fn(async (binding: AgentThreadBinding) => {
        saved.push(binding);
        stored = binding;
      }),
      snapshotAgentWorkspace: vi.fn(async () => snapshots.shift() ?? null),
      agentTurnChanges: vi.fn(
        async (_directoryId: string, _conversationId: string, from: string, to: string) => ({
          from,
          to,
          files: [
            {
              path: "src/app.ts",
              status: "modified" as const,
              previousPath: null,
              additions: 2,
              deletions: 1,
            },
          ],
          patch: "diff --git a/src/app.ts b/src/app.ts",
          truncated: false,
        }),
      ),
      pickAgentDirectory: vi.fn(async () => "/repo"),
      saveAgentDirectory: vi.fn(async () => ({
        id: "directory-1",
        path: "/repo",
        label: "repo",
        approvedAt: "2026-09-08T00:00:00Z",
        lastUsedAt: null,
        isGitRepo: true,
      })),
    },
  };
}

const model = {
  id: "agent/codex",
  kind: "agent" as const,
  matchingModel: "codex",
  name: "Codex",
};

function runOptions(backend: ReturnType<typeof createBackend>, conversationId: string) {
  return {
    backend: backend.backend as never,
    conversationId,
    messages: [{ role: "user" as const, content: "inspect the repo" }] as never,
    model: model as never,
    onContent: vi.fn(),
    onStatus: vi.fn(),
    signal: new AbortController().signal,
    permissionMode: "auto_accept_edits" as const,
    reasoningEffort: null,
    selectedModel: null,
  };
}

describe("streamAgentSessionRun", () => {
  beforeEach(async () => {
    await agentSessions.release({
      conversationId: "conversation-1",
      driver: "codex",
      directoryId: "directory-1",
    });
  });

  it("identifies the desktop app version when opening a Codex session", async () => {
    const harness = createBackend({ clientVersion: "0.6.12" });

    await streamAgentSessionRun(runOptions(harness, "conversation-1"));

    expect(harness.scripted.sent[0]).toMatchObject({
      method: "initialize",
      params: { clientInfo: { version: "0.6.12" } },
    });
  });

  it("refuses to adopt another driver's thread while retaining the authorised directory", async () => {
    const harness = createBackend({
      binding: {
        conversationId: "conversation-1",
        driver: "claude-code",
        directoryId: "directory-9",
        threadId: "someone-elses-thread",
        model: null,
        reasoningEffort: null,
        permissionMode: "auto",
        updatedAt: "2026-09-08T00:00:00Z",
      },
    });

    await streamAgentSessionRun(runOptions(harness, "conversation-1"));

    expect(harness.backend.pickAgentDirectory).not.toHaveBeenCalled();
    expect(
      harness.scripted.sent.some(
        (message) => (message as { method?: string }).method === "session/new",
      ),
    ).toBe(true);
  });

  it("keeps the native thread when the model or permissions change", async () => {
    const harness = createBackend({
      threadId: "existing-thread",
      binding: {
        conversationId: "conversation-1",
        driver: "codex",
        directoryId: "directory-9",
        threadId: "existing-thread",
        model: "gpt-5.5",
        reasoningEffort: null,
        permissionMode: "full_access",
        updatedAt: "2026-09-08T00:00:00Z",
      },
    });

    await expect(streamAgentSessionRun(runOptions(harness, "conversation-1"))).resolves.toBe(
      "done",
    );

    expect(harness.scripted.sent).toContainEqual(
      expect.objectContaining({
        method: "session/resume",
        params: expect.objectContaining({ sessionId: "existing-thread" }),
      }),
    );
  });

  it("refuses to run when the agent does not offer the selected permission mode", async () => {
    const harness = createBackend({});

    await expect(
      streamAgentSessionRun({
        ...runOptions(harness, "conversation-1"),
        permissionMode: "supervised",
      }),
    ).rejects.toThrow("does not offer the selected permission mode");
    expect(harness.scripted.sent).not.toContainEqual(
      expect.objectContaining({ method: "session/prompt" }),
    );
  });
});
