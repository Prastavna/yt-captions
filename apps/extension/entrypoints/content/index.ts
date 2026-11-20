import { defineContentScript } from "wxt/utils/define-content-script";
import { createShadowRootUi } from "wxt/utils/content-script-ui/shadow-root";
import { createApp, type App } from "vue";
import { activeSegmentAt, parseSettings } from "@yt-captions/shared";
import Overlay from "./Overlay.vue";
import "../../styles/caption.css";
import { getVideoId } from "../../lib/video-id";
import { overlayState, showOverlayHint } from "../../lib/overlay-state";
import { loadSettings, settingsStorage, watchSettings } from "../../lib/settings";
import { createPlaybackClock } from "../../lib/player";
import { DEMO_CAPTION, isDemoEnabled } from "../../lib/demo-caption";
import { setNativeCaptionsHidden } from "../../lib/native-captions";

interface OverlayUi {
  mount(): void;
  remove(): void;
}

const SYNC_STEP_MS = 50;
const SYNC_LIMIT_MS = 3_000;

export default defineContentScript({
  matches: ["*://www.youtube.com/*"],
  runAt: "document_idle",
  cssInjectionMode: "ui",

  async main(ctx) {
    let ui: OverlayUi | null = null;
    let host: HTMLElement | null = null;
    let mounting = false;
    let stopClock: (() => void) | null = null;
    let demoEnabled = isDemoEnabled(location.search);
    let lastText = "";

    overlayState.settings = await loadSettings();
    setNativeCaptionsHidden(overlayState.settings.hideNativeCaptions);

    const unwatchSettings = watchSettings((settings) => {
      overlayState.settings = settings;
      setNativeCaptionsHidden(settings.hideNativeCaptions);
    });
    ctx.onInvalidated(unwatchSettings);

    function renderFrame(timeSeconds: number): void {
      const caption = overlayState.settings.enabled ? (demoEnabled ? DEMO_CAPTION : null) : null;

      const active =
        caption === null
          ? null
          : activeSegmentAt(caption, timeSeconds * 1_000, overlayState.settings.syncOffsetMs);

      const text = active?.text ?? "";
      if (text === lastText) return;
      lastText = text;
      overlayState.text = text;
    }

    function startClock(): void {
      stopClock?.();
      stopClock = createPlaybackClock(({ time }) => renderFrame(time));
    }

    function stopClockIfRunning(): void {
      stopClock?.();
      stopClock = null;
      lastText = "";
      overlayState.text = "";
    }

    async function ensureMounted(): Promise<void> {
      if (mounting) return;
      if (ui !== null) {
        // YouTube can replace the player node on SPA updates; remount if our
        // host was removed from the document.
        if (host?.isConnected === true) return;
        teardown();
      }
      const videoId = getVideoId(location.href);
      const anchor = document.querySelector("#movie_player");
      if (videoId === null || anchor === null) return;

      mounting = true;
      try {
        const mounted = await createShadowRootUi<App>(ctx, {
          name: "yt-captions-overlay",
          position: "overlay",
          anchor: "#movie_player",
          onMount(container) {
            const app = createApp(Overlay);
            app.mount(container);
            return app;
          },
          onRemove(app) {
            app?.unmount();
          },
        });

        mounted.mount();

        // WXT mounts a zero-sized inline host. Absolutely positioned content
        // inside the shadow root resolves against the player, so size the inner
        // container over the player; the host itself must stay untouched (its
        // `:host{all:initial!important}` reset overrides inline styles).
        const container = mounted.uiContainer;
        container.style.position = "absolute";
        container.style.inset = "0";
        container.style.width = "100%";
        container.style.height = "100%";
        container.style.pointerEvents = "none";

        if (getVideoId(location.href) === null) {
          mounted.remove();
          return;
        }

        ui = mounted;
        host = mounted.shadowHost;
        startClock();
      } finally {
        mounting = false;
      }
    }

    function teardown(): void {
      ui?.remove();
      ui = null;
      host = null;
      stopClockIfRunning();
    }

    function sync(): void {
      demoEnabled = isDemoEnabled(location.search);
      if (getVideoId(location.href) === null) {
        teardown();
        return;
      }
      void ensureMounted();
    }

    function onKeydown(event: KeyboardEvent): void {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        (event.key !== "[" && event.key !== "]")
      ) {
        return;
      }
      if (!overlayState.settings.enabled || overlayState.text === "") return;

      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }

      const delta = event.key === "]" ? SYNC_STEP_MS : -SYNC_STEP_MS;
      const next = Math.min(
        SYNC_LIMIT_MS,
        Math.max(-SYNC_LIMIT_MS, overlayState.settings.syncOffsetMs + delta),
      );
      overlayState.settings.syncOffsetMs = next;
      showOverlayHint(`Sync ${next > 0 ? "+" : ""}${next} ms`);
      void settingsStorage.setValue(parseSettings(overlayState.settings));
    }

    // YouTube is a SPA: the player survives navigation, so re-evaluate on its
    // navigation event instead of reloading the page.
    ctx.addEventListener(window, "yt-navigate-finish", sync);
    ctx.addEventListener(window, "yt-page-data-updated", sync);
    ctx.addEventListener(window, "yt-player-updated", sync);
    ctx.addEventListener(window, "keydown", onKeydown);
    sync();

    // The player may not exist yet on cold loads; wait for it once.
    if (document.querySelector("#movie_player") === null) {
      const observer = new MutationObserver(() => {
        if (document.querySelector("#movie_player") === null) return;
        observer.disconnect();
        sync();
      });
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
      ctx.onInvalidated(() => observer.disconnect());
    }
  },
});
