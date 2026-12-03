import { test, expect } from "@playwright/test";

const CHANNEL = { id: 50003, type: "CHANNEL", title: "Synthetic Channel", participants: { 10001: 1700000000000 }, isMember: true, newMessages: 5 };
const GROUP = { id: 50004, type: "CHAT", title: "Injected Group", participants: { 10001: 1700000000000 }, isMember: true, newMessages: 0 };

async function ready(page) {
  await page.goto("/");
  await expect(page.locator("#initial-loader")).toBeHidden({ timeout: 10000 });
  await expect(page.locator(".chat-item")).toHaveCount(2);
}

// Adds a chat the way the real API does: ids first, info afterwards.
async function addChat(page, chat) {
  await page.evaluate(async (c) => {
    const { currentRealChats } = await import("/src/lib/stores/api.js");
    const { getChat } = await import("/src/lib/stores/messages.js");
    window.__API.chats.push(c);
    currentRealChats.update((ids) => [...(ids || []), c.id]);
    getChat(c.id).chatInfo.set(c);
  }, chat);
}

// A message for a chat with no cached info makes upstream invent a placeholder
// { id, type: "DIALOG", lastMessage, ... } with no participants and no title.
// The API (window.__API.getChat) knows the real chat.
async function addPlaceholder(page, real) {
  await page.evaluate(async (c) => {
    const { currentRealChats } = await import("/src/lib/stores/api.js");
    const { getChat } = await import("/src/lib/stores/messages.js");
    window.__API.chats.push(c);
    const lastMessage = { id: "p" + c.id, chatId: c.id, sender: 20002, text: "placeholder message", time: 1700000060000, status: 1 };
    getChat(c.id).chatInfo.set({ id: c.id, type: "DIALOG", lastMessage, lastEventTime: lastMessage.time, newMessages: 1 });
    currentRealChats.update((ids) => [c.id, ...(ids || [])]);
  }, real);
}

async function openById(page, id) {
  await page.evaluate(async (chatId) => {
    const { openChat } = await import("/src/lib/stores/session.js");
    await openChat(chatId);
  }, id);
}

// openProfile returns the layer promise, which settles only when the layer closes.
// A blocked call returns null at once; an opened one is still pending after a moment.
async function profileOutcome(page, chatId) {
  return page.evaluate(async (id) => {
    const { openProfile } = await import("/src/lib/stores/session.js");
    const pending = Symbol("pending");
    const r = await Promise.race([
      openProfile({ chatId: id }),
      new Promise((res) => setTimeout(() => res(pending), 1500)),
    ]);
    return r === pending ? "opened" : r == null ? "blocked" : "closed";
  }, chatId);
}

// Emits the desktop daemon's background-notify event and returns the native notifications it produced.
async function backgroundNotify(page, chatId) {
  return page.evaluate(async (id) => {
    const shown = [];
    // The notification plugin falls back to window.Notification outside Tauri.
    window.Notification = class { static permission = "granted"; constructor(title) { shown.push(title); } };
    const { setClientNotificationsEnabled } = await import("/src/lib/utils/notifications.js");
    setClientNotificationsEnabled(true);
    await window.__TAURI_INTERNALS__.invoke("plugin:event|emit", {
      event: "session:background-notify",
      payload: { accountId: 1, chatId: id, senderId: 10002, title: "T", senderName: "S", previewText: "hello", isEncrypted: true, isGroup: true },
    });
    await new Promise((r) => setTimeout(r, 800));
    return shown.length;
  }, chatId);
}

async function openSearchAndType(page, query) {
  await page.getByTitle("Поиск").click();
  const input = page.getByPlaceholder("Поиск");
  await input.fill(query);
}

test.describe("kids build: no channels", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the injection helper really adds chats (control)", async ({ page }) => {
    await ready(page);
    await addChat(page, GROUP);
    await expect(page.locator(".chat-item")).toHaveCount(3);
    await expect(page.getByText("Injected Group")).toBeVisible();
  });

  test("a channel is not listed", async ({ page }) => {
    await ready(page);
    await addChat(page, CHANNEL);
    await addChat(page, GROUP);
    // The group is added after the channel: once it is rendered, a leaked channel row would be too.
    await expect(page.getByText("Injected Group")).toBeVisible();
    await expect(page.locator(".chat-item")).toHaveCount(3);
    await expect(page.getByText("Synthetic Channel")).toHaveCount(0);
  });

  test("a known channel does not open", async ({ page }) => {
    await ready(page);
    await addChat(page, CHANNEL);
    await openById(page, CHANNEL.id);
    await expect(page.locator(".chat-window")).toHaveCount(0);
  });

  test("does not open an uncached channel fetched by id", async ({ page }) => {
    await ready(page);
    await page.evaluate((c) => { window.__API.chats.push({ ...c, id: 50009 }); }, CHANNEL);
    await openById(page, 50009);
    await expect(page.locator(".chat-window")).toHaveCount(0);
    await expect(page.getByText("Synthetic Channel")).toHaveCount(0);
  });

  test("a channel that arrived as a placeholder dialog does not open", async ({ page }) => {
    await ready(page);
    await addPlaceholder(page, { ...CHANNEL, id: 50011 });
    // Control: the placeholder row is listed before the open.
    await expect(page.locator(".chat-item")).toHaveCount(3);
    await openById(page, 50011);
    await expect(page.locator(".chat-window")).toHaveCount(0);
    // The real type is now known, so the row leaves the list by itself.
    await expect(page.locator(".chat-item")).toHaveCount(2);
    await expect(page.getByText("Synthetic Channel")).toHaveCount(0);
  });

  test("a real dialog that arrived as a placeholder still opens", async ({ page }) => {
    await ready(page);
    await addPlaceholder(page, {
      id: 50012, type: "DIALOG", title: "Fetched Dialog",
      participants: { 10001: 1700000000000, 20002: 1700000005000 }, newMessages: 1,
    });
    await expect(page.locator(".chat-item")).toHaveCount(3);
    await openById(page, 50012);
    await expect(page.locator(".chat-window")).toHaveCount(1);
  });

  test("groups and private chats still open", async ({ page }) => {
    await ready(page);
    await openById(page, 50002);
    await expect(page.locator(".chat-window")).toHaveCount(1);
    await expect(page.locator("#scroll")).toBeVisible();
  });

  test("a channel profile does not open", async ({ page }) => {
    await ready(page);
    await addChat(page, CHANNEL);
    expect(await profileOutcome(page, CHANNEL.id)).toBe("blocked");
  });

  test("a group profile still opens", async ({ page }) => {
    await ready(page);
    expect(await profileOutcome(page, 50002)).toBe("opened");
  });

  test("public search results never include a channel", async ({ page }) => {
    await ready(page);
    await page.evaluate((c) => {
      window.__API.searchPublic = async () => ({
        result: [{ chat: c }, { chat: { id: 50010, type: "CHAT", title: "Public Group Hit" } }],
      });
    }, CHANNEL);
    await openSearchAndType(page, "Synthetic");
    await expect(page.getByText("Public Group Hit")).toBeVisible();
    await expect(page.getByText("Synthetic Channel")).toHaveCount(0);
  });

  test("the new-conversation screen does not offer to create a channel", async ({ page }) => {
    await ready(page);
    await page.evaluate(async () => {
      const { openStartConversation } = await import("/src/lib/stores/session.js");
      openStartConversation(); // resolves only when the screen closes, so do not await it
    });
    await expect(page.getByText("Создать чат")).toBeVisible();
    await expect(page.getByText("Создать канал")).toHaveCount(0);
  });

  test("a message search hit in a channel is not listed", async ({ page }) => {
    await ready(page);
    await addChat(page, CHANNEL);
    await page.evaluate((c) => {
      const hit = (chatId, text) => ({ chatId, message: { id: "m" + chatId, time: 1700000001000, sender: 10002, text } });
      window.__API.searchMsg = async () => ({ result: [hit(c.id, "needle in a channel"), hit(50002, "needle in a group")] });
    }, CHANNEL);
    await openSearchAndType(page, "needle");
    // The group hit comes in the same result list, so once it shows a leaked channel hit would too.
    await expect(page.getByText("needle in a group")).toBeVisible();
    await expect(page.getByText("needle in a channel")).toHaveCount(0);
  });

  test("a message search hit in a group is still listed", async ({ page }) => {
    await ready(page);
    await page.evaluate(() => {
      window.__API.searchMsg = async () => ({
        result: [{ chatId: 50002, message: { id: "m2", time: 1700000001000, sender: 10002, text: "needle in a group" } }],
      });
    });
    await openSearchAndType(page, "needle");
    await expect(page.locator(".section-header", { hasText: "Сообщения" })).toBeVisible();
  });

  test("the folder editor does not list a channel included in a folder", async ({ page }) => {
    await ready(page);
    await addChat(page, CHANNEL);
    await page.evaluate(async (id) => {
      const { openFolderEdit } = await import("/src/lib/stores/session.js");
      openFolderEdit({ id: "f1", title: "Kids folder", include: [id] }); // resolves on close, do not await
    }, CHANNEL.id);
    await expect(page.getByText("Добавить чаты")).toBeVisible();
    await expect(page.getByText("Synthetic Channel")).toHaveCount(0);
  });

  test("a background notification for a channel is not shown", async ({ page }) => {
    await ready(page);
    await addChat(page, CHANNEL);
    expect(await backgroundNotify(page, CHANNEL.id)).toBe(0);
  });

  test("a background notification for a group is still shown", async ({ page }) => {
    await ready(page);
    expect(await backgroundNotify(page, 50002)).toBe(1);
  });
});
