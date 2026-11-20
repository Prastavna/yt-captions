/**
 * Minimal wrapper around a YouTube embed using the postMessage API.
 *
 * The official IFrame Player API loads a remote script, which MV3 forbids in
 * extension pages, so this speaks the same protocol directly: commands are
 * posted into the iframe and `infoDelivery` messages are read back. Playback
 * time is interpolated between messages (they arrive ~4x/second) so tap timing
 * does not quantise to 250 ms.
 */

export interface EmbedPlayer {
  getTime(): number;
  getDuration(): number;
  isPlaying(): boolean;
  play(): void;
  pause(): void;
  seekTo(seconds: number): void;
  destroy(): void;
}

const EMBED_ORIGIN = "https://www.youtube-nocookie.com";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createEmbedPlayer(iframe: HTMLIFrameElement): EmbedPlayer {
  let reportedTime = 0;
  let reportedAt = performance.now();
  let duration = 0;
  let playing = false;

  function send(message: unknown): void {
    iframe.contentWindow?.postMessage(JSON.stringify(message), EMBED_ORIGIN);
  }

  function timeNow(): number {
    const raw = playing ? reportedTime + (performance.now() - reportedAt) / 1_000 : reportedTime;
    const clamped = Math.max(0, raw);
    return duration > 0 ? Math.min(clamped, duration) : clamped;
  }

  function onLoad(): void {
    // Start the infoDelivery stream and subscribe to play/pause transitions.
    send({ event: "listening", id: "ytc-editor", channel: "widget" });
    send({
      event: "command",
      func: "addEventListener",
      args: ["onStateChange"],
    });
  }

  function onMessage(event: MessageEvent): void {
    if (event.source !== iframe.contentWindow) return;

    let data: unknown = event.data;
    if (typeof data === "string") {
      try {
        data = JSON.parse(data);
      } catch {
        return;
      }
    }
    if (!isRecord(data)) return;

    if (data.event === "infoDelivery" && isRecord(data.info)) {
      const info = data.info;
      if (typeof info.currentTime === "number") {
        reportedTime = info.currentTime;
        reportedAt = performance.now();
      }
      if (typeof info.duration === "number" && info.duration > 0) {
        duration = info.duration;
      }
      if (typeof info.playerState === "number") {
        playing = info.playerState === 1;
      }
    }

    if (data.event === "onStateChange" && typeof data.info === "number") {
      playing = data.info === 1;
      reportedAt = performance.now();
    }
  }

  iframe.addEventListener("load", onLoad);
  window.addEventListener("message", onMessage);

  return {
    getTime: timeNow,
    getDuration: () => duration,
    isPlaying: () => playing,
    play() {
      playing = true;
      reportedAt = performance.now();
      send({ event: "command", func: "playVideo", args: [] });
    },
    pause() {
      reportedTime = timeNow();
      playing = false;
      send({ event: "command", func: "pauseVideo", args: [] });
    },
    seekTo(seconds: number) {
      reportedTime = Math.max(0, seconds);
      reportedAt = performance.now();
      send({
        event: "command",
        func: "seekTo",
        args: [reportedTime, true],
      });
    },
    destroy() {
      iframe.removeEventListener("load", onLoad);
      window.removeEventListener("message", onMessage);
    },
  };
}
