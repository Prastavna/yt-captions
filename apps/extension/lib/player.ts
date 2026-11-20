/**
 * YouTube player access lives in this one module: when YouTube changes its
 * DOM, this is the only file that should need fixing.
 */

export interface PlaybackClock {
  /** Seconds, as reported by the video element. */
  time: number;
  playing: boolean;
}

export function findVideoElement(): HTMLVideoElement | null {
  const selectors = [
    "#movie_player video.html5-main-video",
    "video.html5-main-video",
    "#movie_player video",
    "video",
  ];
  for (const selector of selectors) {
    const element = document.querySelector<HTMLVideoElement>(selector);
    if (element !== null) return element;
  }
  return null;
}

/**
 * Per-frame playback updates. Line-level captions need ~100 ms accuracy, and
 * `timeupdate` alone fires far too rarely; `requestAnimationFrame` also handles
 * seek/rate changes for free.
 */
export function createPlaybackClock(onTick: (clock: PlaybackClock) => void): () => void {
  let frame = 0;
  let video: HTMLVideoElement | null = null;

  const tick = (): void => {
    if (video === null || !video.isConnected) {
      video = findVideoElement();
    }
    onTick({
      time: video?.currentTime ?? 0,
      playing: video !== null && !video.paused,
    });
    frame = requestAnimationFrame(tick);
  };

  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

/** Best-effort tiny nudge to the player, used by the overlay preview later. */
export function seekTo(seconds: number): void {
  const video = findVideoElement();
  if (video !== null) video.currentTime = seconds;
}
