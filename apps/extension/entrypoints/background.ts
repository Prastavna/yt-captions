import { browser } from "wxt/browser";
import {
  isApiRequestMessage,
  isSignInMessage,
  isSignOutMessage,
  isSyncMessage,
} from "../lib/api-messages";
import { handleApiMessage } from "../lib/api-client";
import { clearAuthSession } from "../lib/identity";
import { logError } from "../lib/error-log";
import { signInWithGoogle } from "../lib/google-auth";
import { syncPendingSubmissions } from "../lib/sync";

export default defineBackground(() => {
  const onMessage = async (message: unknown): Promise<unknown> => {
    if (isApiRequestMessage(message)) return handleApiMessage(message);

    if (isSignInMessage(message)) {
      try {
        return { ok: true, session: await signInWithGoogle() };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Sign-in failed.";
        await logError("SIGN_IN_FAILED", message);
        return { ok: false, error: message };
      }
    }

    if (isSignOutMessage(message)) {
      await clearAuthSession();
      return { ok: true };
    }

    if (isSyncMessage(message)) {
      return { ok: true, ...(await syncPendingSubmissions()) };
    }

    return undefined;
  };

  browser.runtime.onMessage.addListener(onMessage);

  // Retry offline submissions when the browser starts or the extension updates.
  const sync = (): void => {
    void syncPendingSubmissions();
  };
  browser.runtime.onStartup.addListener(sync);
  browser.runtime.onInstalled.addListener(sync);
  sync();
});
