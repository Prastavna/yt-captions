import { describe, expect, test } from "vite-plus/test";
import {
  applyPreset,
  DEFAULT_STYLE,
  defaultSettings,
  deepMerge,
  parseSettings,
  SETTINGS_PRESETS,
  settingsSchema,
} from "./settings";

describe("settings schema", () => {
  test("the default settings validate", () => {
    expect(settingsSchema.safeParse(defaultSettings).success).toBe(true);
  });

  test("every preset produces valid settings", () => {
    for (const preset of SETTINGS_PRESETS) {
      const result = settingsSchema.safeParse(
        applyPreset(structuredClone(defaultSettings), preset),
      );
      expect(result.success, preset.id).toBe(true);
    }
  });

  test("parseSettings fills missing nested fields", () => {
    const parsed = parseSettings({
      schemaVersion: 1,
      style: { fontSize: 40 },
    });

    expect(parsed.style.fontSize).toBe(40);
    expect(parsed.style.color).toBe(DEFAULT_STYLE.color);
    expect(parsed.position).toBe("bottom");
  });

  test("parseSettings migrates pre-versioned data", () => {
    const parsed = parseSettings({ enabled: false, style: { bgOpacity: 10 } });
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.enabled).toBe(false);
    expect(parsed.style.bgOpacity).toBe(10);
  });

  test("invalid values fall back to defaults", () => {
    const parsed = parseSettings({
      schemaVersion: 1,
      style: { fontSize: "huge", color: "red" },
      position: "somewhere",
    });
    expect(parsed).toEqual(defaultSettings);
  });

  test("garbage input falls back to defaults", () => {
    expect(parseSettings(null)).toEqual(defaultSettings);
    expect(parseSettings("nope")).toEqual(defaultSettings);
    expect(parseSettings([])).toEqual(defaultSettings);
  });
});

describe("deepMerge", () => {
  test("merges nested objects without mutating the base", () => {
    const base = { a: 1, nested: { x: 1, y: 2 } };
    const merged = deepMerge(base, { nested: { y: 3 } });
    expect(merged).toEqual({ a: 1, nested: { x: 1, y: 3 } });
    expect(base.nested.y).toBe(2);
  });

  test("ignores undefined overrides", () => {
    expect(deepMerge({ a: 1 }, { a: undefined })).toEqual({ a: 1 });
  });
});
