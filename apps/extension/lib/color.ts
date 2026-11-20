/**
 * Converts `#rrggbb` + a 0–100 opacity into a CSS rgba() color.
 * Invalid input degrades to black rather than throwing.
 */
export function hexToRgba(hex: string, opacityPercent: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  const int = match?.[1] !== undefined ? Number.parseInt(match[1], 16) : 0;
  const red = (int >> 16) & 0xff;
  const green = (int >> 8) & 0xff;
  const blue = int & 0xff;
  const alpha = Math.min(100, Math.max(0, opacityPercent)) / 100;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}
