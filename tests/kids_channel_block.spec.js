import { test, expect } from "@playwright/test";
import { writable, get } from "svelte/store";
import {
  CHANNELS_HIDDEN, isChannel, trackChatInfo, isBlockedChannel,
  hideChannels, withoutChannelResults, withoutChannels, verifiedInfo, isBlockedProfile,
} from "../src/lib/kids/channelBlock.js";

test.describe("kids channel block", () => {
  test("only type CHANNEL is a channel", () => {
    expect(CHANNELS_HIDDEN).toBe(true);
    expect(isChannel({ type: "CHANNEL" })).toBe(true);
    expect(isChannel({ type: "CHAT" })).toBe(false);
    expect(isChannel({ type: "DIALOG" })).toBe(false);
    expect(isChannel(null)).toBe(false);
    expect(isChannel(undefined)).toBe(false);
  });

  test("isChannel ignores the case of the type", () => {
    expect(isChannel({ type: "channel" })).toBe(true);
    expect(isChannel({ type: "Channel" })).toBe(true);
    expect(isChannel({ type: "dialog" })).toBe(false);
    expect(isChannel({ type: 7 })).toBe(false);
  });

  test("verifiedInfo rejects the placeholder made for an unknown chat", () => {
    const lastMessage = { id: 1, chatId: 600, text: "hi", time: 1700000000000 };
    expect(verifiedInfo({ id: 600, type: "DIALOG", lastMessage, lastEventTime: 1, newMessages: 1 })).toBeNull();
    expect(verifiedInfo({ id: 600, type: "dialog", lastMessage })).toBeNull();
    expect(verifiedInfo({ id: 600, type: "DIALOG" })).toBeNull();
    expect(verifiedInfo({ id: 600, type: "DIALOG", participants: null })).toBeNull();
    expect(verifiedInfo({ id: 600, type: "DIALOG", participants: "10001" })).toBeNull();
  });

  test("verifiedInfo keeps real chat info unchanged", () => {
    const dialog = { id: 601, type: "DIALOG", participants: { 10001: 1, 20002: 2 } };
    const emptyDialog = { id: 602, type: "DIALOG", participants: {} };
    const group = { id: 603, type: "CHAT" };
    const channel = { id: 604, type: "CHANNEL" };
    expect(verifiedInfo(dialog)).toBe(dialog);
    expect(verifiedInfo(emptyDialog)).toBe(emptyDialog);
    expect(verifiedInfo(group)).toBe(group);
    expect(verifiedInfo(channel)).toBe(channel);
    expect(verifiedInfo(null)).toBeNull();
    expect(verifiedInfo(undefined)).toBeUndefined();
  });

  test("isBlockedProfile blocks a channel's chat profile only", () => {
    trackChatInfo(700, writable({ id: 700, type: "CHANNEL" }));
    expect(isBlockedProfile({ chatId: 700 })).toBe(true);
    expect(isBlockedProfile({ chatId: "700" })).toBe(true);
    expect(isBlockedProfile({ chatId: { id: 701, type: "CHANNEL" } })).toBe(true);
    expect(isBlockedProfile({ chatId: 700, userId: 20002 })).toBe(false);
    expect(isBlockedProfile({ chatId: 702 })).toBe(false);
    expect(isBlockedProfile({})).toBe(false);
    expect(isBlockedProfile(undefined)).toBe(false);
    expect(isBlockedProfile(null)).toBe(false);
  });

  test("treats numeric and string ids alike", () => {
    trackChatInfo(101, writable({ id: 101, type: "CHANNEL" }));
    expect(isBlockedChannel(101)).toBe(true);
    expect(isBlockedChannel("101")).toBe(true);
    expect(isBlockedChannel({ id: "101" })).toBe(true);
    expect(isBlockedChannel(102)).toBe(false);
    expect(isBlockedChannel(null)).toBe(false);
    expect(isBlockedChannel({ id: 999, type: "CHANNEL" })).toBe(true);
  });

  test("trackChatInfo returns the store it was given", () => {
    const info = writable(null);
    expect(trackChatInfo(110, info)).toBe(info);
  });

  test("hides an id once its type is learned later", () => {
    const ids = hideChannels(writable([201, 202, 203]));
    const seen = [];
    const stop = ids.subscribe((v) => seen.push(v));
    const info = trackChatInfo(202, writable(null));
    expect(get(ids)).toEqual([201, 202, 203]);
    info.set({ id: 202, type: "CHANNEL" });
    expect(get(ids)).toEqual([201, 203]);
    expect(seen.at(-1)).toEqual([201, 203]);
    stop();
  });

  test("unblocks when info stops being a channel", () => {
    const info = trackChatInfo(301, writable({ id: 301, type: "CHANNEL" }));
    expect(isBlockedChannel(301)).toBe(true);
    info.set({ id: 301, type: "CHAT" });
    expect(isBlockedChannel(301)).toBe(false);
    info.set({ id: 301, type: "CHANNEL" });
    info.set(null);
    expect(isBlockedChannel(301)).toBe(false);
  });

  test("set and update write through unfiltered", () => {
    const raw = writable([]);
    const ids = hideChannels(raw);
    trackChatInfo(401, writable({ id: 401, type: "CHANNEL" }));
    ids.set([400, 401]);
    expect(get(raw)).toEqual([400, 401]);
    expect(get(ids)).toEqual([400]);
    let received;
    ids.update((current) => { received = current; return [...current, 402]; });
    expect(received).toEqual([400, 401]);
    expect(get(raw)).toEqual([400, 401, 402]);
    expect(get(ids)).toEqual([400, 402]);
  });

  test("hideChannels tolerates a non-array value", () => {
    const ids = hideChannels(writable(null));
    expect(get(ids)).toEqual([]);
  });

  test("withoutChannels drops chats of type CHANNEL and ids already known as channels", () => {
    trackChatInfo(500, writable({ id: 500, type: "CHANNEL" }));
    const list = [{ id: 501, type: "CHANNEL" }, { id: 500 }, { id: 502, type: "CHAT" }, { id: 503, type: "DIALOG" }];
    expect(withoutChannels(list)).toEqual([list[2], list[3]]);
    expect(withoutChannels(undefined)).toBeUndefined();
  });

  test("withoutChannelResults drops channel hits only", () => {
    const list = [
      { chat: { id: 1, type: "CHANNEL" } },
      { chat: { id: 2, type: "CHAT" } },
      { contact: { id: 3 } },
    ];
    expect(withoutChannelResults(list)).toEqual([list[1], list[2]]);
    expect(withoutChannelResults(undefined)).toBeUndefined();
    expect(withoutChannelResults(null)).toBeNull();
  });

  test("withoutChannelResults drops hits whose chat is already known as a channel", () => {
    trackChatInfo(800, writable({ id: 800, type: "CHANNEL" }));
    const list = [{ chat: { id: 800 } }, { chat: { id: 801, type: "channel" } }, { chat: { id: 802, type: "CHAT" } }];
    expect(withoutChannelResults(list)).toEqual([list[2]]);
  });
});
