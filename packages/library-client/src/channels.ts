import type {
  ChannelBinding,
  ChannelPairingChallenge,
  ChannelSender,
  CreateChannelBindingInput,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi, listApiItems } from "./openapi-client.js";

export function listChannelBindings(): Promise<ChannelBinding[]> {
  return listApiItems("/channels/bindings");
}

export async function createChannelBinding(
  input: CreateChannelBindingInput,
): Promise<ChannelBinding> {
  return requestApi("post", "/channels/bindings", { body: input });
}

export async function deleteChannelBinding(bindingId: string): Promise<void> {
  await requestApi("delete", "/channels/bindings/{binding_id}", {
    path: { binding_id: bindingId },
  });
}

export function listChannelSenders(bindingId: string): Promise<ChannelSender[]> {
  return listApiItems("/channels/bindings/{binding_id}/senders", {
    path: { binding_id: bindingId },
  });
}

export async function issueChannelPairingChallenge(
  bindingId: string,
): Promise<ChannelPairingChallenge> {
  return requestApi("post", "/channels/bindings/{binding_id}/pairing_challenges", {
    path: { binding_id: bindingId },
  });
}

export async function revokeChannelSender(
  bindingId: string,
  senderId: string,
  expectedRevision: number,
): Promise<void> {
  await requestApi("delete", "/channels/bindings/{binding_id}/senders/{sender_id}", {
    path: { binding_id: bindingId, sender_id: senderId },
    query: { expected_revision: expectedRevision },
  });
}
