# ADR 0042: An agent session is a long-lived handle, not a one-shot process

Status: Implemented for every local agent in `apps/desktop`.

## Problem

[0038](0038-spawn-only-compiled-agent-programs.md) settled where an agent process may be spawned from and under what checks, and it assumed the shape the CLIs presented at the time: run the program once with the prompt in argv, read its standard output, exit. The core spawned with `stdin` closed and `stderr` discarded, and TypeScript pulled assistant text out of whatever JSON the program happened to print.

That shape cannot express most of what a coding agent does. A batch process has nowhere to send a permission request and nothing to receive an answer on, so a run that needed one could only fail; `desktop-run-stream.ts` told the person to go and use the CLI directly. It has no identity that survives the process, so every message started a new conversation behind a fresh folder picker, and the `--resume` handling already built in `build_argv` was unreachable because nothing captured a session id. Everything except assistant text — tool calls, command output, file changes, diffs, plans, reasoning, token counts — was parsed out and dropped. Discarding `stderr` meant a program that failed there reported nothing at all.

The capability table hid this rather than exposing it. One shared constant declared `reportsApprovals`, `resumesSessions`, `checkpoints` and `rollsBack` true for all five drivers, and the permission-mode picker read `reportsApprovals` to decide what to offer. Polychat therefore offered precisely the two modes it could not honour.

The Agent Client Protocol (ACP) answers all of this with one interface: starting and resuming sessions, listing models and modes, streaming structured tool calls, and asking the client for permission. Most coding agents speak it directly, and maintained adapters cover Claude Code and Codex.

## Decision

Model an agent session as a long-lived ACP connection that a conversation owns. There is no batch path and no vendor-specific protocol code.

The core spawns the session program with both pipes open and supervises it across turns. Standard output crosses the bridge as raw lines exactly as 0038 requires, so protocol knowledge stays in TypeScript; standard error crosses as a diagnostic event rather than being discarded. The renderer still selects a compiled driver and never supplies a program name, and the same directory-grant, canonicalisation and refusal rules apply unchanged.

A session is keyed by driver and conversation. One conversation owns one process and one native session, so a second message resumes rather than restarts, and answering an approval reaches the run that asked. A single process could serve several conversations, and the protocol supports it, but that requires routing sessions across conversations. The simpler binding is correct first; sharing is an optimisation to make when the process count justifies it.

A conversation's binding — its directory, its native session, its model, its reasoning effort and its permission mode — is persisted on the device. Revoking a folder grant drops the bindings that pointed at it, so a conversation is never left addressing a directory Polychat may no longer reach.

Every agent reports what it implements when it connects. A permission mode is offered when the agent can honour it, and the reason is stated when it cannot.

Modes translate per agent rather than being passed through. An agent profile maps Supervised, Auto-accept edits, Auto and Full access to the agent's own modes. Where an agent has no equivalent for accepting edits, the client answers those permission requests itself and passes everything else to the person.

## Consequences

A conversation keeps its session, so context survives between messages and the folder is chosen once. Approvals become answerable, which makes Supervised meaningful for the first time. Tool calls, command output, file changes, diffs, plans, reasoning and token usage all arrive as structured events, so the surfaces that render them have something to render and the usage ledger has something to record.

Two costs follow. Long-lived processes accumulate: one per conversation with an agent, released when the session is stopped or the application exits, and a person working across many repositories will hold several. And we depend on the adapters and on each vendor's ACP support, so adapter versions are pinned in the core and updated through reviewed dependency changes.

A tool that does not speak ACP cannot be added as a local agent. That is deliberate: one protocol is what keeps each new agent down to a mapping.
