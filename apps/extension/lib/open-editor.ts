import { browser } from "wxt/browser";

/** Messages the content script to open the editor drawer in the active tab. */
export async function openEditorInActiveTab(): Promise<void> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) throw new Error("No active tab.");

  await browser.tabs.sendMessage(tab.id, { type: "ytc:editor", action: "open" });
  window.close();
}
