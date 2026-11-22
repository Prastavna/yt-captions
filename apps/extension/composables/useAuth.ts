import { ref } from "vue";
import { browser } from "wxt/browser";
import { authStorage, getAuthSession, type AuthSession } from "../lib/identity";

let initialized = false;
const session = ref<AuthSession | null>(null);
const loading = ref(true);
const busy = ref(false);
const error = ref<string | null>(null);

function init(): void {
  if (initialized) return;
  initialized = true;

  void getAuthSession().then((value) => {
    session.value = value;
    loading.value = false;
  });

  authStorage.watch((value) => {
    session.value = value;
  });
}

async function signIn(): Promise<void> {
  busy.value = true;
  error.value = null;
  try {
    const response = (await browser.runtime.sendMessage({ type: "ytc:auth:sign-in" })) as
      | { ok: true; session: AuthSession }
      | { ok: false; error: string }
      | undefined;

    if (response?.ok === true) session.value = response.session;
    else error.value = response?.ok === false ? response.error : "Sign-in failed.";
  } catch {
    error.value = "Could not reach the extension worker. Reload the popup and try again.";
  } finally {
    busy.value = false;
  }
}

async function signOut(): Promise<void> {
  busy.value = true;
  try {
    await browser.runtime.sendMessage({ type: "ytc:auth:sign-out" });
    session.value = null;
  } finally {
    busy.value = false;
  }
}

export function useAuth() {
  init();
  return { session, loading, busy, error, signIn, signOut };
}
