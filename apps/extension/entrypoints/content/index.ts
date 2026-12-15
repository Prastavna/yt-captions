import { defineContentScript } from "wxt/utils/define-content-script";
import { createShadowRootUi } from "wxt/utils/content-script-ui/shadow-root";
import { createApp, type App } from "vue";
import { browser } from "wxt/browser";
import {
  activeSegmentAt,
  parseSettings,
  type CaptionResponse,
  type CaptionsResponse,
  type CaptionSegment,
  type LanguagesResponse,
} from "@yt-captions/shared";
import EditorDrawer from "./EditorDrawer.vue";
import Overlay from "./Overlay.vue";
import "../../styles/caption.css";
import "../../styles/editor.css";
import { apiRequest } from "../../lib/api-client";
import { DEMO_CAPTION, isDemoEnabled } from "../../lib/demo-caption";
import { requestEditorAction } from "../../lib/editor-actions";
import { watchAuth } from "../../lib/identity";
import { setNativeCaptionsHidden } from "../../lib/native-captions";
import { overlayState, showOverlayHint } from "../../lib/overlay-state";
import { createPlaybackClock } from "../../lib/player";
import { loadSettings, settingsStorage, watchSettings } from "../../lib/settings";
import { activeSubmissionFor, watchSubmissions } from "../../lib/submissions";
import { getVideoId } from "../../lib/video-id";

interface ShadowUi {
  mount(): void;
  remove(): void;
  shadowHost: HTMLElement;
  shadow: ShadowRoot;
  uiContainer: HTMLElement;
}

interface EditorMessage {
  type: "ytc:editor";
  action: "open" | "close" | "toggle";
}

function isEditorMessage(value: unknown): value is EditorMessage {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record.type === "ytc:editor" &&
    (record.action === "open" || record.action === "close" || record.action === "toggle")
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

const SYNC_STEP_MS = 50;
const SYNC_LIMIT_MS = 3_000;

export default defineContentScript({
  matches: ["*://www.youtube.com/*"],
  runAt: "document_idle",
  cssInjectionMode: "ui",

  async main(ctx) {
    let overlay: ShadowUi | null = null;
    let overlayHost: HTMLElement | null = null;
    let drawer: ShadowUi | null = null;
    let drawerHost: HTMLElement | null = null;
    let drawerShadow: ShadowRoot | null = null;
    let drawerVideoId: string | null = null;
    let openingDrawer = false;
    let mountingOverlay = false;
    let insetObserver: ResizeObserver | null = null;
    let stopClock: (() => void) | null = null;
    let demoEnabled = isDemoEnabled(location.search);
    let lastText = "";
    /** Currently resolved caption (community, preferred or local fallback). */
    let captionSegments: readonly CaptionSegment[] = [];
    let captionRequest = 0;

    overlayState.settings = await loadSettings();
    setNativeCaptionsHidden(overlayState.settings.hideNativeCaptions);

    overlayState.selectCaption = (choice) => {
      const id = overlayState.videoId;
      if (id === null) return;
      overlayState.settings.preferredCaption[`${id}:${choice.language}`] = choice.id;
      overlayState.pickerOpen = false;
      void settingsStorage.setValue(parseSettings(overlayState.settings));
      void refreshCaption();
    };

    const unwatchSettings = watchSettings((settings) => {
      overlayState.settings = settings;
      setNativeCaptionsHidden(settings.hideNativeCaptions);
      if (!settings.showPickerOnMultiple) overlayState.pickerOpen = false;
      void refreshCaption();
    });
    ctx.onInvalidated(unwatchSettings);

    const unwatchSubmissions = watchSubmissions(() => {
      void refreshCaption();
    });
    ctx.onInvalidated(unwatchSubmissions);

    const unwatchAuth = watchAuth(() => {
      void refreshCaption();
    });
    ctx.onInvalidated(unwatchAuth);

    /**
     * Resolution order:
     * 1. the caption the viewer explicitly picked for this video+language,
     * 2. the author's own queued/pending caption (so they see their submission),
     * 3. the highest-scored published community caption,
     * 4. any local copy (offline fallback).
     */
    async function resolveCaption(): Promise<readonly CaptionSegment[]> {
      const videoId = getVideoId(location.href);
      if (videoId === null) return [];

      const settings = overlayState.settings;
      const local = await activeSubmissionFor(videoId, settings.defaultLanguage);

      let language = settings.defaultLanguage ?? local?.language ?? null;
      if (language === null) {
        const languages = await apiRequest<LanguagesResponse>(
          `/v1/videos/${encodeURIComponent(videoId)}/languages`,
        );
        if (languages.ok && languages.data.languages.length > 0) {
          language = languages.data.languages[0] ?? null;
        }
      }

      // Always fetch the list so the in-player picker has choices, even when a
      // preferred caption is already selected.
      const query = new URLSearchParams({ videoId, limit: "5" });
      if (language !== null) query.set("lang", language);
      const list = await apiRequest<CaptionsResponse>(`/v1/captions?${query.toString()}`);
      overlayState.captions = list.ok
        ? list.data.captions.map((caption) => ({
            id: caption.id,
            language: caption.language,
            title: caption.title,
            score: caption.score,
            lineCount: caption.lineCount,
          }))
        : [];

      // Explicit choices come first. A pick in any language beats the
      // auto-detected default, otherwise picking Spanish while the default is
      // English would silently render English.
      const prefix = `${videoId}:`;
      const preferredKeys = [
        ...(settings.defaultLanguage === null ? [] : [`${videoId}:${settings.defaultLanguage}`]),
        `${videoId}:*`,
        ...Object.keys(settings.preferredCaption).filter(
          (key) => key.startsWith(prefix) && key !== `${videoId}:*`,
        ),
      ];

      for (const key of preferredKeys) {
        const preferredId = settings.preferredCaption[key];
        if (preferredId === undefined) continue;
        const detail = await apiRequest<CaptionResponse>(
          `/v1/captions/${encodeURIComponent(preferredId)}`,
        );
        if (detail.ok) return detail.data.caption.segments;
      }

      // The author should see what they just submitted, even while it waits
      // in moderation (or for the API when offline).
      if (local !== null && (!local.synced || local.status === "pending")) {
        return local.segments;
      }

      const best = list.ok ? list.data.captions[0] : undefined;
      if (best !== undefined) {
        const detail = await apiRequest<CaptionResponse>(
          `/v1/captions/${encodeURIComponent(best.id)}`,
        );
        if (detail.ok) return detail.data.caption.segments;
      }

      return local?.segments ?? [];
    }

    async function refreshCaption(): Promise<void> {
      const request = ++captionRequest;
      const videoId = getVideoId(location.href);
      if (videoId === null) {
        captionSegments = [];
        overlayState.videoId = null;
        overlayState.captions = [];
        overlayState.pickerOpen = false;
        lastText = "";
        overlayState.text = "";
        return;
      }

      if (overlayState.videoId !== videoId) {
        overlayState.videoId = videoId;
        overlayState.captions = [];
        overlayState.pickerOpen = false;
      }

      const segments = await resolveCaption();
      // Ignore a slow response for a page we already navigated away from, or
      // an older request that finished after a newer one.
      if (request !== captionRequest || getVideoId(location.href) !== videoId) return;

      captionSegments = segments;
      lastText = "";
      if (segments.length === 0) overlayState.text = "";
    }

    function renderFrame(timeSeconds: number): void {
      const caption = overlayState.settings.enabled
        ? captionSegments.length > 0
          ? captionSegments
          : demoEnabled
            ? DEMO_CAPTION
            : null
        : null;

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
      // Playback time for the drawer is throttled to ~10 Hz: reactive updates
      // at 60 Hz would re-render a list of up to 2,000 lines every frame.
      // Stamps read the player directly instead (lib/player.ts).
      let lastUiUpdate = 0;
      stopClock = createPlaybackClock(({ time, playing, duration }) => {
        renderFrame(time);
        const now = performance.now();
        if (now - lastUiUpdate < 100 && playing === overlayState.playing) return;
        lastUiUpdate = now;
        overlayState.time = time;
        overlayState.playing = playing;
        overlayState.duration = duration;
      });
    }

    function stopClockIfRunning(): void {
      stopClock?.();
      stopClock = null;
      lastText = "";
      overlayState.text = "";
      overlayState.time = 0;
      overlayState.duration = 0;
      overlayState.playing = false;
    }

    async function ensureOverlay(): Promise<void> {
      if (mountingOverlay) return;
      if (overlay !== null) {
        // YouTube can replace the player node on SPA updates; remount if our
        // host was removed from the document.
        if (overlayHost?.isConnected === true) return;
        teardownOverlay();
      }
      const videoId = getVideoId(location.href);
      const anchor = document.querySelector("#movie_player");
      if (videoId === null || anchor === null) return;

      mountingOverlay = true;
      try {
        const mounted = await createShadowRootUi<App>(ctx, {
          name: "yt-captions-overlay",
          position: "overlay",
          anchor: "#movie_player",
          mode: "closed",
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

        overlay = mounted;
        overlayHost = mounted.shadowHost;
        startClock();
      } finally {
        mountingOverlay = false;
      }
    }

    function teardownOverlay(): void {
      overlay?.remove();
      overlay = null;
      overlayHost = null;
      stopClockIfRunning();
    }

    /**
     * The drawer is fixed to the viewport, so it overlaps the right side of the
     * player on most layouts. Report that overlap to the overlay so centered
     * caption positions move left instead of hiding under the drawer.
     */
    function updateCaptionInset(): void {
      const dock = drawerShadow?.querySelector(".ytc-drawer");
      const player = document.querySelector<HTMLElement>("#movie_player");
      if (!(dock instanceof HTMLElement) || player === null) {
        overlayState.captionInsetRight = 0;
        return;
      }

      const dockRect = dock.getBoundingClientRect();
      const playerRect = player.getBoundingClientRect();
      const overlap = Math.max(
        0,
        Math.min(playerRect.right, dockRect.right) - Math.max(playerRect.left, dockRect.left),
      );
      // Never squeeze captions into less than 40% of the player (miniplayer).
      const limited = Math.min(overlap, playerRect.width * 0.6);
      // Player pixels, not viewport pixels (the miniplayer is scaled).
      const scale =
        playerRect.width > 0 && player.offsetWidth > 0 ? playerRect.width / player.offsetWidth : 1;
      overlayState.captionInsetRight = Math.round(limited / scale);
    }

    function observeInset(): void {
      insetObserver?.disconnect();
      const dock = drawerShadow?.querySelector(".ytc-drawer");
      const player = document.querySelector<HTMLElement>("#movie_player");
      if (typeof ResizeObserver === "undefined") {
        updateCaptionInset();
        return;
      }
      insetObserver = new ResizeObserver(updateCaptionInset);
      if (dock instanceof HTMLElement) insetObserver.observe(dock);
      if (player !== null) insetObserver.observe(player);
      updateCaptionInset();
    }

    function closeDrawer(): void {
      insetObserver?.disconnect();
      insetObserver = null;
      drawer?.remove();
      drawer = null;
      drawerHost = null;
      drawerShadow = null;
      drawerVideoId = null;
      overlayState.captionInsetRight = 0;
    }

    async function openDrawer(): Promise<void> {
      const videoId = getVideoId(location.href);
      if (videoId === null) return;
      if (drawer !== null) {
        if (drawerVideoId === videoId) return;
        closeDrawer();
      }
      if (openingDrawer) return;

      openingDrawer = true;
      try {
        const mounted = await createShadowRootUi<App>(ctx, {
          name: "yt-captions-editor",
          position: "overlay",
          anchor: document.body,
          isolateEvents: true,
          mode: "closed",
          onMount(container) {
            const app = createApp(EditorDrawer, {
              videoId,
              initialLanguage: overlayState.settings.defaultLanguage ?? "en",
              requestClose: () => closeDrawer(),
            });
            app.mount(container);
            return app;
          },
          onRemove(app) {
            app?.unmount();
          },
        });

        mounted.mount();

        const container = mounted.uiContainer;
        container.style.position = "fixed";
        container.style.top = "0";
        container.style.right = "0";
        container.style.bottom = "0";
        container.style.left = "auto";
        container.style.width = "auto";
        container.style.height = "auto";
        container.style.pointerEvents = "auto";
        container.style.zIndex = "2147483000";

        if (getVideoId(location.href) !== videoId) {
          mounted.remove();
          return;
        }

        drawer = mounted;
        drawerHost = mounted.shadowHost;
        drawerShadow = mounted.shadow;
        drawerVideoId = videoId;

        // Fullscreen only paints the fullscreen element's subtree, so move the
        // host inside it while active.
        const fullscreenElement = document.fullscreenElement;
        if (fullscreenElement !== null) fullscreenElement.append(mounted.shadowHost);

        observeInset();
      } catch (error) {
        console.warn("[yt-captions] could not open the editor", error);
      } finally {
        openingDrawer = false;
      }
    }

    function onFullscreenChange(): void {
      if (drawerHost === null) return;
      const fullscreenElement = document.fullscreenElement;
      if (fullscreenElement !== null) {
        if (!fullscreenElement.contains(drawerHost)) fullscreenElement.append(drawerHost);
      } else if (drawerHost.parentElement !== document.body) {
        document.body.append(drawerHost);
      }
      updateCaptionInset();
    }

    function sync(): void {
      demoEnabled = isDemoEnabled(location.search);
      const videoId = getVideoId(location.href);
      if (videoId === null) {
        captionSegments = [];
        overlayState.videoId = null;
        overlayState.captions = [];
        overlayState.pickerOpen = false;
        overlayState.text = "";
        lastText = "";
        teardownOverlay();
        closeDrawer();
        return;
      }
      if (drawer !== null && drawerVideoId !== videoId) closeDrawer();
      void refreshCaption();
      void ensureOverlay();
    }

    function onKeydown(event: KeyboardEvent): void {
      if (!event.isTrusted) return;
      const origin = event.composedPath()[0] ?? event.target;

      // Alt+E is Chrome's own menu shortcut on Linux/Windows, so the editor
      // uses Alt+Shift+E. Key events from inside the drawer are isolated by its
      // shadow root and never reach this listener.
      if (
        event.altKey &&
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        event.code === "KeyE"
      ) {
        if (isEditableTarget(origin)) return;
        event.preventDefault();
        event.stopPropagation();
        if (drawer === null) void openDrawer();
        else closeDrawer();
        return;
      }

      if (drawer !== null) {
        if (
          event.key === "Escape" &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !isEditableTarget(origin)
        ) {
          closeDrawer();
          return;
        }
        if (!event.altKey && !event.metaKey && !isEditableTarget(origin)) {
          if (!event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === "s") {
            event.preventDefault();
            requestEditorAction("stamp");
            return;
          }
          if (event.ctrlKey && event.key.toLowerCase() === "z") {
            event.preventDefault();
            requestEditorAction("undo");
            return;
          }
        }
      }

      // Sync nudge: [ delays, ] advances, in 50 ms steps.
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
      if (isEditableTarget(origin)) return;

      const delta = event.key === "]" ? SYNC_STEP_MS : -SYNC_STEP_MS;
      const next = Math.min(
        SYNC_LIMIT_MS,
        Math.max(-SYNC_LIMIT_MS, overlayState.settings.syncOffsetMs + delta),
      );
      overlayState.settings.syncOffsetMs = next;
      showOverlayHint(`Sync ${next > 0 ? "+" : ""}${next} ms`);
      void settingsStorage.setValue(parseSettings(overlayState.settings));
    }

    const onMessage = (raw: unknown): Promise<{ ok: boolean }> | undefined => {
      if (!isEditorMessage(raw)) return undefined;
      if (raw.action === "open") void openDrawer();
      else if (raw.action === "close") closeDrawer();
      else if (drawer === null) void openDrawer();
      else closeDrawer();
      return Promise.resolve({ ok: true });
    };

    browser.runtime.onMessage.addListener(onMessage);
    ctx.onInvalidated(() => browser.runtime.onMessage.removeListener(onMessage));

    // YouTube is a SPA: the player survives navigation, so re-evaluate on its
    // navigation event instead of reloading the page.
    ctx.addEventListener(window, "yt-navigate-finish", sync);
    ctx.addEventListener(window, "yt-page-data-updated", sync);
    ctx.addEventListener(window, "yt-player-updated", sync);
    ctx.addEventListener(window, "keydown", onKeydown);
    ctx.addEventListener(window, "resize", updateCaptionInset);
    ctx.addEventListener(document, "fullscreenchange", onFullscreenChange);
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
