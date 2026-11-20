import { describe, expect, test } from "vite-plus/test";
import { defaultSettings } from "@yt-captions/shared";
import { captionStyle } from "./caption-style";

function settings(overrides: Partial<typeof defaultSettings> = {}) {
  return { ...structuredClone(defaultSettings), ...overrides };
}

describe("captionStyle", () => {
  test("maps style settings to CSS custom properties", () => {
    const style = captionStyle(settings());
    const container = style.container as Record<string, string>;

    expect(container["--ytc-font-size"]).toBe("28px");
    expect(container["--ytc-color"]).toBe("#ffffff");
    expect(container["--ytc-bg"]).toBe("rgba(0, 0, 0, 0.62)");
    expect(container["--ytc-max-width"]).toBe("92%");
    expect(container["--ytc-text-shadow"]).not.toBe("none");
  });

  test("scales fonts and spacing for previews", () => {
    const style = captionStyle(settings(), 0.5);
    const container = style.container as Record<string, string>;
    expect(container["--ytc-font-size"]).toBe("14px");
    expect(container["--ytc-radius"]).toBe("4px");
  });

  test("bottom position keeps the caption above the controls", () => {
    const style = captionStyle(settings({ position: "bottom" }));
    expect(style.container.alignItems).toBe("flex-end");
    expect(style.container.padding).toBe("0 4% 9%");
    expect(style.line.position).toBeUndefined();
  });

  test("top and above-controls move the caption", () => {
    expect(captionStyle(settings({ position: "top" })).container.alignItems).toBe("flex-start");
    expect(captionStyle(settings({ position: "above-controls" })).container.padding).toBe(
      "0 4% 15%",
    );
  });

  test("custom position places the line by percentage", () => {
    const style = captionStyle(
      settings({
        position: "custom",
        customPosition: { x: 25, y: 70 },
      }),
    );
    expect(style.line.position).toBe("absolute");
    expect(style.line.left).toBe("25%");
    expect(style.line.top).toBe("70%");
    expect(style.line.transform).toBe("translate(-50%, -50%)");
  });

  test("disabling the shadow removes it", () => {
    const style = captionStyle(
      settings({ style: { ...defaultSettings.style, textShadow: false } }),
    );
    const container = style.container as Record<string, string>;
    expect(container["--ytc-text-shadow"]).toBe("none");
  });
});
