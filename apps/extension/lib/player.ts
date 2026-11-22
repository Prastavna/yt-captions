/**
 * YouTube player access lives in this one module: when YouTube changes its
 * DOM, this is the only file that should need fixing.
 */

export interface PlaybackClock {
  /** Seconds, as reported by the video element. */
  time: number;
  playing: boolean;
  /** Total duration in seconds; 0 while unknown (live streams, not loaded). */
  duration: number;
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
    const duration = video?.duration;
    onTick({
      time: video?.currentTime ?? 0,
      playing: video !== null && !video.paused,
      duration: duration !== undefined && Number.isFinite(duration) ? duration : 0,
    });
    frame = requestAnimationFrame(tick);
  };

  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

/**
 * Current playback position, read live. Stamps must not use a cached clock
 * value: a 100 ms stale time is visible in the result.
 */
export function getCurrentTime(): number {
  return findVideoElement()?.currentTime ?? 0;
}

/**
 * Seeks the real player. The video element is the shared source of truth, so
 * the page's own controls follow along.
 */
export function seekTo(seconds: number): void {
  const video = findVideoElement();
  if (video === null) return;
  const target = Math.max(0, seconds);
  video.currentTime = video.duration > 0 ? Math.min(target, video.duration) : target;
}

export function playVideo(): void {
  void findVideoElement()
    ?.play()
    .catch(() => {
      // Autoplay policies can reject this; the user can press play themselves.
    });
}

export function pauseVideo(): void {
  findVideoElement()?.pause();
}

export function togglePlayback(): void {
  const video = findVideoElement();
  if (video === null) return;
  if (video.paused) playVideo();
  else pauseVideo();
}
