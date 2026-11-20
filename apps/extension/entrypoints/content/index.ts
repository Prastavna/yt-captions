import { defineContentScript } from "wxt/utils/define-content-script";
import { createShadowRootUi } from "wxt/utils/content-script-ui/shadow-root";
import { createApp, type App } from "vue";
import Overlay from "./Overlay.vue";
import "../../styles/caption.css";
import { getVideoId } from "../../lib/video-id";
import { overlayState } from "../../lib/overlay-state";
import { loadSettings, watchSettings } from "../../lib/settings";

interface OverlayUi {
  mount(): void;
  remove(): void;
}

export default defineContentScript({
  matches: ["*://www.youtube.com/*"],
  runAt: "document_idle",
  cssInjectionMode: "ui",

  async main(ctx) {
    let ui: OverlayUi | null = null;

    overlayState.settings = await loadSettings();
    const unwatchSettings = watchSettings((settings) => {
      overlayState.settings = settings;
    });
    ctx.onInvalidated(unwatchSettings);

    async function ensureMounted(): Promise<void> {
      if (ui !== null) return;
      const videoId = getVideoId(location.href);
      if (videoId === null) return;

      const anchor = document.querySelector("#movie_player");
      if (anchor === null) return;

      const mounted = await createShadowRootUi<App>(ctx, {
        name: "yt-captions-overlay",
        position: "overlay",
        anchor: "#movie_player",
        onMount(container) {
          const app = createApp(Overlay, {
            text: `Community captions overlay ready (${videoId})`,
          });
          app.mount(container);
          return app;
        },
        onRemove(app) {
          app?.unmount();
        },
      });

      mounted.mount();
      ui = mounted;
    }

    function sync(): void {
      if (getVideoId(location.href) === null) {
        ui?.remove();
        ui = null;
        return;
      }
      void ensureMounted();
    }

    // YouTube is a SPA: the player survives navigation, so re-evaluate on its
    // navigation event instead of reloading the page.
    ctx.addEventListener(window, "yt-navigate-finish", sync);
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
