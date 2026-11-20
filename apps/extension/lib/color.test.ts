import { describe, expect, test } from "vite-plus/test";
import { hexToRgba } from "./color";

describe("hexToRgba", () => {
  test("converts colors with opacity", () => {
    expect(hexToRgba("#ffffff", 100)).toBe("rgba(255, 255, 255, 1)");
    expect(hexToRgba("#000000", 50)).toBe("rgba(0, 0, 0, 0.5)");
    expect(hexToRgba("#ff8800", 0)).toBe("rgba(255, 136, 0, 0)");
  });

  test("clamps opacity", () => {
    expect(hexToRgba("#112233", 140)).toBe("rgba(17, 34, 51, 1)");
    expect(hexToRgba("#112233", -20)).toBe("rgba(17, 34, 51, 0)");
  });

  test("falls back to black for invalid colors", () => {
    expect(hexToRgba("red", 60)).toBe("rgba(0, 0, 0, 0.6)");
    expect(hexToRgba("#fff", 60)).toBe("rgba(0, 0, 0, 0.6)");
  });
});
