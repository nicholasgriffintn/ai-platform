import { describe, expect, it, vi } from "vitest";

import { createServerSentEventParser, encodeServerSentEvent } from "./server-sent-events.js";

describe("createServerSentEventParser", () => {
  it("joins events split mid-character and reads an unterminated final event", () => {
    const onEvent = vi.fn();
    const onError = vi.fn();
    const parser = createServerSentEventParser({ onEvent, onError });
    const bytes = encodeServerSentEvent({ text: "🦜" });

    parser.push(bytes.slice(0, 18));
    parser.push(bytes.slice(18));
    parser.push(new TextEncoder().encode('data: not json\n\ndata: [DONE]\n\ndata: {"last":true}'));
    parser.finish();

    expect(onEvent.mock.calls).toEqual([[{ text: "🦜" }], [{ last: true }]]);
    expect(onError).toHaveBeenCalledOnce();
  });
});
