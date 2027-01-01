import {
  createAcpAdapter,
  type AgentMcpServer,
  type AgentSessionAdapter,
  type DesktopBackend,
} from "@ngriffin_uk/polychat-library-chat";
import type {
  AgentRuntimeVendor,
  AgentSessionEvent,
  AgentWorktree,
} from "@ngriffin_uk/polychat-schemas";

export interface AgentSessionIsolation {
  sandboxed: boolean;
  mcpServers: readonly AgentMcpServer[];
}

export interface AgentSessionHost {
  readonly adapter: AgentSessionAdapter;
  readonly directoryPath: string;
  readonly homePath: string;
  readonly spec: string;
  readonly worktree: AgentWorktree | null;
  listen: (listener: (event: AgentSessionEvent) => void) => () => void;
  stop: () => Promise<void>;
}

type HostBackend = Pick<DesktopBackend, "startAgentSession">;

interface HostKeyInput {
  conversationId: string;
  driver: AgentRuntimeVendor;
  directoryId: string;
  isolation?: AgentSessionIsolation;
}

function describeHostSpec(input: HostKeyInput): string {
  return JSON.stringify([input.directoryId, input.isolation ?? null]);
}

function hostKey(input: HostKeyInput): string {
  return `${input.driver}:${input.conversationId}`;
}

export function createAgentSessionRegistry() {
  const hosts = new Map<string, Promise<AgentSessionHost>>();

  function forgetIfCurrent(key: string, host: AgentSessionHost): void {
    const current = hosts.get(key);

    if (!current) {
      return;
    }

    void current.then(
      (resolved) => {
        if (resolved === host && hosts.get(key) === current) {
          hosts.delete(key);
        }

        return undefined;
      },
      () => undefined,
    );
  }

  async function build(
    backend: HostBackend,
    input: HostKeyInput,
    clientVersion: string | undefined,
  ): Promise<AgentSessionHost> {
    const key = hostKey(input);
    const session = await backend.startAgentSession(
      input.driver,
      input.directoryId,
      input.conversationId,
      { worktree: !input.isolation },
    );
    const listeners = new Set<(event: AgentSessionEvent) => void>();
    const adapter = createAcpAdapter({
      driver: input.driver,
      send: session.send,
      clientVersion: clientVersion ?? session.clientVersion,
      emit: (event) => {
        for (const listener of listeners) {
          listener(event);
        }
      },
    });

    const host: AgentSessionHost = {
      adapter,
      directoryPath: session.directoryPath,
      homePath: session.homePath,
      spec: describeHostSpec(input),
      worktree: session.worktree,
      listen: (listener) => {
        listeners.add(listener);

        return () => listeners.delete(listener);
      },
      stop: async () => {
        forgetIfCurrent(key, host);
        adapter.close("The session was stopped.");
        await session.stop();
      },
    };

    void (async () => {
      try {
        for await (const line of session.messages) {
          adapter.receive(line);
        }
      } finally {
        const diagnostic = session.lastDiagnostic();

        forgetIfCurrent(key, host);
        adapter.close(
          diagnostic ? `The agent process stopped: ${diagnostic}` : "The agent process stopped.",
        );
      }
    })();

    return host;
  }

  return {
    async acquire(
      backend: HostBackend,
      input: HostKeyInput,
      clientVersion: string | undefined,
    ): Promise<AgentSessionHost> {
      const key = hostKey(input);
      const existing: Promise<AgentSessionHost | undefined> =
        hosts.get(key) ?? Promise.resolve(undefined);
      const next: Promise<AgentSessionHost> = existing.then(
        async (host) => {
          if (host?.spec === describeHostSpec(input)) {
            return host;
          }

          await host?.stop();

          return build(backend, input, clientVersion);
        },
        () => build(backend, input, clientVersion),
      );

      hosts.set(key, next);
      void next.catch(() => {
        if (hosts.get(key) === next) {
          hosts.delete(key);
        }
      });

      return next;
    },

    async release(input: HostKeyInput): Promise<void> {
      const host = await hosts.get(hostKey(input));

      await host?.stop();
    },
  };
}

export const agentSessions = createAgentSessionRegistry();
