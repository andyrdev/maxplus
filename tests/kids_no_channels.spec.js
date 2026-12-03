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

async function openById(page, id) {
  await page.evaluate(async (chatId) => {
    const { openChat } = await import("/src/lib/stores/session.js");
    await openChat(chatId);
  }, id);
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
    await addChat(page, GROUP);
    await addChat(page, CHANNEL);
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

  test("groups and private chats still open", async ({ page }) => {
    await ready(page);
    await openById(page, 50002);
    await expect(page.locator(".chat-window")).toHaveCount(1);
    await expect(page.locator("#scroll")).toBeVisible();
  });
});
