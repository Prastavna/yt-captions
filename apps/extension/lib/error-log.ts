import { storage } from "wxt/utils/storage";

/**
 * Privacy-respecting diagnostics: bounded, local-only, never uploaded. The
 * Settings page shows the tail so users can report a problem without us
 * collecting browsing history.
 */
export interface ErrorEntry {
  at: string;
  code: string;
  message: string;
  context?: string;
}

const LIMIT = 25;

const errorsStorage = storage.defineItem<ErrorEntry[]>("local:errorLog", { fallback: [] });

export async function logError(code: string, message: string, context?: string): Promise<void> {
  try {
    const existing = await errorsStorage.getValue();
    const entry: ErrorEntry = {
      at: new Date().toISOString(),
      code,
      message: message.slice(0, 300),
      context: context?.slice(0, 200),
    };
    await errorsStorage.setValue([entry, ...existing].slice(0, LIMIT));
  } catch {
    // Diagnostics must never break the feature they are observing.
  }
}

export async function readErrors(): Promise<ErrorEntry[]> {
  return errorsStorage.getValue();
}

export async function clearErrors(): Promise<void> {
  await errorsStorage.setValue([]);
}
