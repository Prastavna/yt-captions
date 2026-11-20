import type { CSSProperties } from "vue";
import type { Settings } from "@yt-captions/shared";
import { hexToRgba } from "./color";

export interface CaptionStyle {
  container: CSSProperties;
  line: CSSProperties;
}

/**
 * Translates settings into inline CSS. The overlay (full size) and the popup
 * preview (scaled down) share this so what users configure is what they see.
 */
export function captionStyle(settings: Settings, scale = 1): CaptionStyle {
  const { style, position, customPosition } = settings;

  const vars = {
    "--ytc-font-size": `${Math.round(style.fontSize * scale)}px`,
    "--ytc-font-family": style.fontFamily,
    "--ytc-font-weight": String(style.weight),
    "--ytc-color": style.color,
    "--ytc-bg": hexToRgba(style.background, style.bgOpacity),
    "--ytc-radius": `${Math.round(style.radius * scale)}px`,
    "--ytc-padding": `${Math.round(style.padding * scale)}px ${Math.round(style.padding * 1.5 * scale)}px`,
    "--ytc-max-width": `${style.maxWidth}%`,
    "--ytc-line-height": String(style.lineHeight),
    "--ytc-gap": `${style.lineGap}px`,
    "--ytc-text-shadow": style.textShadow ? "0 1px 3px rgba(0, 0, 0, 0.9)" : "none",
  } satisfies CSSProperties;

  const container: CSSProperties = {
    ...vars,
    justifyContent: "center",
    rowGap: `${style.lineGap}px`,
  };
  const line: CSSProperties = {};

  switch (position) {
    case "bottom":
      container.alignItems = "flex-end";
      container.padding = "0 4% 9%";
      break;
    case "above-controls":
      container.alignItems = "flex-end";
      container.padding = "0 4% 15%";
      break;
    case "top":
      container.alignItems = "flex-start";
      container.padding = "6% 4% 0";
      break;
    case "custom":
      container.alignItems = "flex-start";
      container.justifyContent = "flex-start";
      container.padding = "0";
      line.position = "absolute";
      line.left = `${customPosition.x}%`;
      line.top = `${customPosition.y}%`;
      line.transform = "translate(-50%, -50%)";
      break;
  }

  return { container, line };
}
