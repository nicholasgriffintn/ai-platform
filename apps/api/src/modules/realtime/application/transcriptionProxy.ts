import type {
  RealtimeAudioMessage,
  RealtimeTranscriptionConnection,
} from "@ngriffin_uk/polychat-ai-providers";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { NO_STORE } from "@ngriffin_uk/polychat-schemas";
import { bufferToBase64 } from "@ngriffin_uk/polychat-utility-server/base64";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import type { Context } from "hono";

import { REALTIME_PROXY_AUDIO_BYTES_PER_SECOND, REALTIME_PROXY_LIMITS } from "~/config/realtime";
import { ResponseFactory } from "~/infrastructure/http/ResponseFactory";

const logger = getLogger({ prefix: "services/realtime/transcription-proxy" });
const CLIENT_MESSAGE_TYPES = new Set([
  "input_audio.append",
  "input_audio.flush",
  "input_audio.end",
]);
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export class RealtimeProxyLimitError extends Error {
  constructor(
    message: string,
    readonly closeCode: 1008 | 1009,
  ) {
    super(message);
    this.name = "RealtimeProxyLimitError";
  }
}

function dataByteLength(data: unknown): number {
  if (typeof data === "string") {
    return new TextEncoder().encode(data).byteLength;
  }

  if (data instanceof ArrayBuffer) {
    return data.byteLength;
  }

  return Number.POSITIVE_INFINITY;
}

function decodedBase64ByteLength(value: string): number {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;

  return (value.length / 4) * 3 - padding;
}

export interface RealtimeProxySessionSummary {
  audioBytes: number;
  audioSeconds: number;
}

export type RealtimeProxySessionEndHandler = (
  summary: RealtimeProxySessionSummary,
) => void | Promise<void>;

export class RealtimeProxySessionLimits {
  private pendingBytes = 0;
  private pendingFrames = 0;
  private sessionAudioBytes = 0;
  private controlMessages = 0;

  get audioBytes(): number {
    return this.sessionAudioBytes;
  }

  summary(): RealtimeProxySessionSummary {
    return {
      audioBytes: this.sessionAudioBytes,
      audioSeconds: Math.ceil(this.sessionAudioBytes / REALTIME_PROXY_AUDIO_BYTES_PER_SECOND),
    };
  }

  assertClientFrame(data: unknown): void {
    if (dataByteLength(data) > REALTIME_PROXY_LIMITS.clientFrameBytes) {
      throw new RealtimeProxyLimitError("Realtime frame is too large", 1009);
    }
  }

  recordAudioFrame(byteLength: number): void {
    if (byteLength <= 0 || byteLength > REALTIME_PROXY_LIMITS.audioFrameBytes) {
      throw new RealtimeProxyLimitError("Realtime audio frame is too large", 1009);
    }

    this.sessionAudioBytes += byteLength;

    if (this.sessionAudioBytes > REALTIME_PROXY_LIMITS.sessionAudioBytes) {
      throw new RealtimeProxyLimitError("Realtime session audio limit reached", 1008);
    }
  }

  addPendingFrame(frame: string | ArrayBuffer): void {
    const byteLength = dataByteLength(frame);

    if (
      this.pendingFrames + 1 > REALTIME_PROXY_LIMITS.pendingFrames ||
      this.pendingBytes + byteLength > REALTIME_PROXY_LIMITS.pendingBytes
    ) {
      throw new RealtimeProxyLimitError("Realtime pending queue limit reached", 1008);
    }

    this.pendingFrames += 1;
    this.pendingBytes += byteLength;
  }

  releasePendingFrames(): void {
    this.pendingFrames = 0;
    this.pendingBytes = 0;
  }

  assertUpstreamFrame(data: unknown): void {
    if (dataByteLength(data) > REALTIME_PROXY_LIMITS.upstreamFrameBytes) {
      throw new RealtimeProxyLimitError("Realtime provider frame is too large", 1009);
    }
  }

  assertMappedFrames(messages: readonly string[]): void {
    if (messages.length > REALTIME_PROXY_LIMITS.mappedFramesPerEvent) {
      throw new RealtimeProxyLimitError("Realtime provider emitted too many frames", 1008);
    }

    for (const message of messages) {
      this.assertUpstreamFrame(message);
    }
  }

  recordControlMessage(): void {
    this.controlMessages += 1;

    if (this.controlMessages > REALTIME_PROXY_LIMITS.controlMessages) {
      throw new RealtimeProxyLimitError("Realtime control message limit reached", 1008);
    }
  }
}

export interface RealtimeUpstreamSocket {
  readonly readyState: number;
  accept(): void;
  close(code?: number, reason?: string): void;
  send(message: string | ArrayBuffer): void;
  addEventListener(
    type: "message",
    listener: (event: { readonly data: string | ArrayBuffer }) => void,
  ): void;
  addEventListener(
    type: "close",
    listener: (event: { readonly code: number; readonly reason: string }) => void,
  ): void;
  addEventListener(type: "error", listener: () => void): void;
}

export interface RealtimeUpstreamResponse {
  status: number;
  statusText: string;
  headers: { get(name: string): string | null };
  webSocket: RealtimeUpstreamSocket | null;
}

export type RealtimeUpstreamConnector = () => Promise<RealtimeUpstreamResponse>;

export interface RealtimeTranscriptionProxyOptions {
  context: Context;
  providerLabel: string;
  connection: RealtimeTranscriptionConnection;
  onSessionEnd?: RealtimeProxySessionEndHandler;
  maxSessionDurationMs?: number;
}

export function createRealtimeProxySessionEnd(
  onSessionEnd: RealtimeProxySessionEndHandler | undefined,
  limits: RealtimeProxySessionLimits,
): () => void {
  let hasEnded = false;

  return () => {
    if (hasEnded) {
      return;
    }

    hasEnded = true;
    void Promise.resolve(onSessionEnd?.(limits.summary())).catch(() => {
      logger.error("Realtime proxy reservation release failed");
    });
  };
}

export function closeRealtimeSocket(
  socket: Pick<RealtimeUpstreamSocket, "readyState" | "close">,
  code = 1000,
  reason = "",
): void {
  try {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      socket.close(code, reason);
    }
  } catch {
    // close can race with the peer closing first.
  }
}

export function normalizeClientRealtimeMessage(
  data: unknown,
  limits = new RealtimeProxySessionLimits(),
): RealtimeAudioMessage {
  limits.assertClientFrame(data);

  if (data instanceof ArrayBuffer) {
    limits.recordAudioFrame(data.byteLength);

    return {
      type: "input_audio.append",
      audio: bufferToBase64(data),
    };
  }

  const payload = typeof data === "string" ? safeParseJson<unknown>(data) : undefined;

  if (!payload || typeof payload !== "object") {
    throw new AssistantError("Invalid realtime message", ErrorType.PARAMS_ERROR);
  }

  const message = payload as Record<string, unknown>;
  const type = message.type;

  if (typeof type !== "string" || !CLIENT_MESSAGE_TYPES.has(type)) {
    throw new AssistantError("Unsupported realtime message type", ErrorType.PARAMS_ERROR);
  }

  if (type === "input_audio.flush") {
    limits.recordControlMessage();

    return { type: "input_audio.flush" };
  }

  if (type === "input_audio.end") {
    limits.recordControlMessage();

    return { type: "input_audio.end" };
  }

  const audio = message.audio;

  if (typeof audio !== "string" || !BASE64_PATTERN.test(audio)) {
    throw new AssistantError("Invalid realtime audio payload", ErrorType.PARAMS_ERROR);
  }

  limits.recordAudioFrame(decodedBase64ByteLength(audio));

  return { type: "input_audio.append", audio };
}

function getProxyFailureStatus(providerStatus: number): 400 | 401 | 403 | 404 | 429 | 502 {
  switch (providerStatus) {
    case 400:
    case 401:
    case 403:
    case 404:
    case 429:
      return providerStatus;
    default:
      return 502;
  }
}

export function createRealtimeProxyHandshakeFailure(
  context: Context,
  providerLabel: string,
  upstreamResponse: RealtimeUpstreamResponse,
): Response {
  const hasCorrelationId = Boolean(
    upstreamResponse.headers.get("mistral-correlation-id") ??
    upstreamResponse.headers.get("x-kong-request-id") ??
    upstreamResponse.headers.get("x-request-id"),
  );

  logger.error(`${providerLabel} realtime handshake failed`, {
    hasCorrelationId,
    providerStatus: upstreamResponse.status,
    providerStatusText: upstreamResponse.statusText,
  });

  return ResponseFactory.error(
    context,
    `${providerLabel} realtime connection failed`,
    getProxyFailureStatus(upstreamResponse.status),
  );
}

function sendClientError(client: WebSocket): void {
  if (client.readyState !== WebSocket.OPEN) {
    return;
  }

  client.send(
    JSON.stringify({
      type: "error",
      error: {
        message: "Invalid realtime message",
        code: 400,
      },
    }),
  );
}

export function bridgeRealtimeTranscriptionSockets({
  client,
  connection,
  onSessionEnd,
  upstream,
  maxSessionDurationMs = REALTIME_PROXY_LIMITS.sessionDurationMs,
}: Pick<
  RealtimeTranscriptionProxyOptions,
  "connection" | "onSessionEnd" | "maxSessionDurationMs"
> & {
  client: WebSocket;
  upstream: RealtimeUpstreamSocket;
}): void {
  const { handshake } = connection;
  const limits = new RealtimeProxySessionLimits();
  const endSession = createRealtimeProxySessionEnd(onSessionEnd, limits);
  let heldMessages: (string | ArrayBuffer)[] | null = handshake ? [] : null;

  const closeBoth = (code: number, reason: string) => {
    clearTimeout(sessionTimer);
    closeRealtimeSocket(client, code, reason);
    closeRealtimeSocket(upstream, code, reason);
    endSession();
  };

  const closeForError = (error: unknown, code: number, reason: string) =>
    error instanceof RealtimeProxyLimitError
      ? closeBoth(error.closeCode, error.message)
      : closeBoth(code, reason);
  const sessionTimer = setTimeout(
    () => closeBoth(1008, "Realtime session duration limit reached"),
    maxSessionDurationMs,
  );

  const sendUpstream = (message: string | ArrayBuffer) => {
    if (upstream.readyState === WebSocket.OPEN) {
      upstream.send(message);
    }
  };

  client.addEventListener("message", (event) => {
    try {
      const message = connection.toUpstreamMessage(
        normalizeClientRealtimeMessage(event.data, limits),
      );

      if (message === null) {
        return;
      }

      if (heldMessages) {
        limits.addPendingFrame(message);
        heldMessages.push(message);
      } else {
        sendUpstream(message);
      }
    } catch (error) {
      sendClientError(client);
      closeForError(error, 1003, "Invalid realtime message");
    }
  });

  upstream.addEventListener("message", (event) => {
    try {
      limits.assertUpstreamFrame(event.data);

      if (handshake && heldMessages && handshake.isReady(event.data)) {
        const held = heldMessages;

        heldMessages = null;
        sendUpstream(handshake.message);
        held.forEach(sendUpstream);
        limits.releasePendingFrames();
      }

      if (client.readyState !== WebSocket.OPEN) {
        return;
      }

      const messages = [connection.toClientMessage(event.data) ?? []].flat();

      limits.assertMappedFrames(messages);

      for (const message of messages) {
        client.send(message);
      }
    } catch (error) {
      closeForError(error, 1011, "Invalid provider message");
    }
  });

  client.addEventListener("close", () => closeBoth(1000, ""));
  client.addEventListener("error", () => closeBoth(1011, "Client socket error"));
  upstream.addEventListener("close", (event) => closeBoth(event.code, event.reason));
  upstream.addEventListener("error", () => closeBoth(1011, "Upstream socket error"));
}

export async function openRealtimeProxySockets({
  connectUpstream,
  context,
  providerLabel,
}: {
  connectUpstream: RealtimeUpstreamConnector;
  context: Context;
  providerLabel: string;
}): Promise<
  | { ok: true; client: WebSocket; upstream: RealtimeUpstreamSocket; response: Response }
  | { ok: false; response: Response }
> {
  const isWebSocketUpgrade = context.req.raw.headers.get("Upgrade")?.toLowerCase() === "websocket";

  if (!isWebSocketUpgrade) {
    return {
      ok: false,
      response: new Response("Expected WebSocket upgrade", {
        status: 426,
        headers: { Upgrade: "websocket", "Cache-Control": NO_STORE },
      }),
    };
  }

  const upstreamResponse = await connectUpstream();

  if (upstreamResponse.status !== 101 || !upstreamResponse.webSocket) {
    return {
      ok: false,
      response: createRealtimeProxyHandshakeFailure(context, providerLabel, upstreamResponse),
    };
  }

  const { 0: clientSocket, 1: serverSocket } = new WebSocketPair();

  serverSocket.binaryType = "arraybuffer";
  serverSocket.accept();
  upstreamResponse.webSocket.accept();

  return {
    ok: true,
    client: serverSocket,
    upstream: upstreamResponse.webSocket,
    response: new Response(null, {
      status: 101,
      webSocket: clientSocket,
      headers: { "Cache-Control": NO_STORE },
    }),
  };
}

export async function createRealtimeTranscriptionProxyResponse({
  connection,
  context,
  providerLabel,
  ...session
}: RealtimeTranscriptionProxyOptions): Promise<Response> {
  const sockets = await openRealtimeProxySockets({
    connectUpstream: connection.connect,
    context,
    providerLabel,
  });

  if (!sockets.ok) {
    return sockets.response;
  }

  bridgeRealtimeTranscriptionSockets({
    ...session,
    client: sockets.client,
    connection,
    upstream: sockets.upstream,
  });

  return sockets.response;
}
