import type { ListSavedItemsQuery, SaveItemInput, SavedItem } from "@ngriffin_uk/polychat-schemas";

import { listApiItems, requestApi } from "./openapi-client.js";

export function listSavedItems(query: ListSavedItemsQuery = {}): Promise<SavedItem[]> {
  return listApiItems("/conversations/saved_items", { query });
}

export function saveItem(input: SaveItemInput): Promise<SavedItem> {
  return requestApi("post", "/conversations/saved_items", { body: input });
}

export async function removeSavedItem(itemId: string): Promise<void> {
  await requestApi("delete", "/conversations/saved_items/{item_id}", { path: { item_id: itemId } });
}
