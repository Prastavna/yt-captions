import { z } from "zod";

export const SETTINGS_SCHEMA_VERSION = 1;

const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "expected a #rrggbb color");

export const captionStyleSchema = z.object({
  fontSize: z.number().int().min(16).max(64),
  fontFamily: z.string().min(1).max(120),
  weight: z.number().int().min(300).max(900),
  color: hexColorSchema,
  background: hexColorSchema,
  /** Background opacity, percent. */
  bgOpacity: z.number().int().min(0).max(100),
  radius: z.number().int().min(0).max(32),
  padding: z.number().int().min(0).max(40),
  maxWidth: z.number().int().min(40).max(100),
  lineGap: z.number().int().min(0).max(40),
  lineHeight: z.number().min(1).max(2),
  textShadow: z.boolean(),
});

export type CaptionStyleSettings = z.infer<typeof captionStyleSchema>;

export const CAPTION_POSITIONS = ["bottom", "above-controls", "top", "custom"] as const;

export type CaptionPosition = (typeof CAPTION_POSITIONS)[number];

export const settingsSchema = z.object({
  schemaVersion: z.literal(SETTINGS_SCHEMA_VERSION),
  enabled: z.boolean(),
  /** null = follow the video's own language when possible. */
  defaultLanguage: z.string().min(2).max(35).nullable(),
  position: z.enum(CAPTION_POSITIONS),
  /** Container-relative position in percent, used when position is "custom". */
  customPosition: z.object({
    x: z.number().min(0).max(100),
    y: z.number().min(0).max(100),
  }),
  /** Positive values delay captions, negative advance them. */
  syncOffsetMs: z.number().int().min(-3_000).max(3_000),
  hideNativeCaptions: z.boolean(),
  showPickerOnMultiple: z.boolean(),
  style: captionStyleSchema,
  /** `${videoId}:${language}` → caption id. */
  preferredCaption: z.record(z.string(), z.string()),
});

export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_STYLE: CaptionStyleSettings = {
  fontSize: 28,
  fontFamily: 'YouTube Sans, Roboto, "Helvetica Neue", Arial, sans-serif',
  weight: 600,
  color: "#ffffff",
  background: "#000000",
  bgOpacity: 62,
  radius: 8,
  padding: 8,
  maxWidth: 92,
  lineGap: 0,
  lineHeight: 1.35,
  textShadow: true,
};

export const defaultSettings: Settings = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  enabled: true,
  defaultLanguage: null,
  position: "bottom",
  customPosition: { x: 50, y: 82 },
  syncOffsetMs: 0,
  hideNativeCaptions: false,
  showPickerOnMultiple: true,
  style: DEFAULT_STYLE,
  preferredCaption: {},
};

export interface SettingsPreset {
  id: string;
  label: string;
  description: string;
  style: Partial<CaptionStyleSettings>;
  position?: CaptionPosition;
}

export const SETTINGS_PRESETS: readonly SettingsPreset[] = [
  {
    id: "classic",
    label: "Classic",
    description: "YouTube-style pill with a soft shadow.",
    style: { ...DEFAULT_STYLE },
  },
  {
    id: "minimal",
    label: "Minimal",
    description: "No background, just outlined text.",
    style: {
      fontSize: 26,
      weight: 500,
      bgOpacity: 0,
      radius: 0,
      padding: 0,
      maxWidth: 90,
      textShadow: true,
    },
  },
  {
    id: "bold",
    label: "Bold",
    description: "Large, warm, high-contrast lines.",
    style: {
      fontSize: 40,
      weight: 800,
      color: "#ffe066",
      bgOpacity: 85,
      radius: 14,
      padding: 14,
      maxWidth: 80,
    },
  },
] as const;

export function applyPreset(settings: Settings, preset: SettingsPreset): Settings {
  return {
    ...settings,
    position: preset.position ?? settings.position,
    style: { ...DEFAULT_STYLE, ...preset.style },
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Recursively overlays `override` onto `base` without mutating either. */
export function deepMerge<T>(base: T, override: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return (override === undefined ? base : override) as T;
  }

  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    const current = merged[key];
    merged[key] =
      isPlainObject(value) && isPlainObject(current) ? deepMerge(current, value) : value;
  }
  return merged as T;
}

/**
 * Brings stored data up to the current schema. New versions add a branch here;
 * unknown/older shapes are filled in by `parseSettings`.
 */
export function migrateSettings(raw: Record<string, unknown>): Record<string, unknown> {
  const version = typeof raw.schemaVersion === "number" ? raw.schemaVersion : 0;
  if (version >= SETTINGS_SCHEMA_VERSION) return raw;

  // v0 = pre-versioning (missing fields). Deep merge fills the gaps.
  return { ...raw, schemaVersion: SETTINGS_SCHEMA_VERSION };
}

/**
 * Defensive parse for data coming from extension storage. Missing fields are
 * filled from defaults; anything still invalid falls back to defaults entirely
 * (predictable beats half-applied styles).
 */
export function parseSettings(value: unknown): Settings {
  const source = isPlainObject(value) ? migrateSettings(value) : {};
  const merged = deepMerge(structuredClone(defaultSettings), source);
  const parsed = settingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : structuredClone(defaultSettings);
}
