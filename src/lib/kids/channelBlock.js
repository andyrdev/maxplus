// Kids build: channel block. Channels (chats with type "CHANNEL") are hidden and
// cannot be opened; groups and private chats are untouched. Upstream files reach
// this module through one-line hooks. It must import only from "svelte/store"
// and never an app store, or it creates an import cycle with api.js / messages.js.
import { writable, derived, get } from "svelte/store";

export const CHANNELS_HIDDEN = true;

// String ids of chats known to be channels. Replaced (never mutated) on change.
const blocked = writable(new Set());

export function isChannel(chat) {
  return String(chat?.type || "").toUpperCase() === "CHANNEL";
}

// A message for a chat with no cached info makes upstream invent placeholder info
// { id, type: "DIALOG", lastMessage, ... } with no participants. It says nothing
// about the real type (it may be a channel), so it counts as no info at all.
// Real dialogs from the server always carry a participants object.
export function verifiedInfo(info) {
  if (info && typeof info === "object"
    && String(info.type || "").toUpperCase() === "DIALOG"
    && (info.participants === null || typeof info.participants !== "object")) {
    return null;
  }
  return info;
}

function setBlocked(id, shouldBlock) {
  const key = String(id);
  const current = get(blocked);
  if (current.has(key) === shouldBlock) return;
  const next = new Set(current);
  if (shouldBlock) next.add(key);
  else next.delete(key);
  blocked.set(next);
}

export function trackChatInfo(chatId, infoStore) {
  infoStore.subscribe((info) => setBlocked(chatId, isChannel(info)));
  return infoStore;
}

export function isBlockedChannel(target) {
  if (target === null || target === undefined) return false;
  const set = get(blocked);
  if (typeof target === "object") {
    if (isChannel(target)) return true;
    return target.id !== null && target.id !== undefined && set.has(String(target.id));
  }
  return set.has(String(target));
}

export function hideChannels(idsStore) {
  const visible = derived([idsStore, blocked], ([ids, set]) =>
    Array.isArray(ids) ? ids.filter((id) => !set.has(String(id))) : [],
  );
  return {
    subscribe: visible.subscribe,
    set: (value) => idsStore.set(value),
    update: (fn) => idsStore.update(fn),
  };
}

export function withoutChannels(chats) {
  return Array.isArray(chats) ? chats.filter((chat) => !isBlockedChannel(chat)) : chats;
}

export function withoutChannelResults(list) {
  return Array.isArray(list) ? list.filter((item) => !isBlockedChannel(item?.chat)) : list;
}

// A profile opened for a chat (no userId) that is a channel.
export function isBlockedProfile(config) {
  return config?.userId == null && isBlockedChannel(config?.chatId);
}
