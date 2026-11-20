/**
 * Hides YouTube's own caption window while the community overlay is active.
 * A document-level style is used instead of the player API: it is reversible,
 * needs no permission, and survives player re-renders.
 */
const STYLE_ID = "ytc-hide-native-captions";

export function setNativeCaptionsHidden(hidden: boolean): void {
  const existing = document.getElementById(STYLE_ID);

  if (!hidden) {
    existing?.remove();
    return;
  }
  if (existing !== null) return;

  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = [
    ".ytp-caption-window-container { display: none !important; }",
    ".caption-window { display: none !important; }",
  ].join("\n");
  (document.head ?? document.documentElement).append(style);
}
