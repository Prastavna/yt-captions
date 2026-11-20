export interface Language {
  /** BCP-47 language tag. */
  code: string;
  label: string;
}

/**
 * Caption languages offered in the editor. Extend deliberately: every entry
 * should be a real BCP-47 tag so the API and the overlay agree on matching.
 */
export const LANGUAGES: readonly Language[] = [
  { code: "en", label: "English" },
  { code: "es", label: "Spanish" },
  { code: "hi", label: "Hindi" },
  { code: "pt", label: "Portuguese" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "zh", label: "Chinese" },
  { code: "ar", label: "Arabic" },
  { code: "ru", label: "Russian" },
  { code: "id", label: "Indonesian" },
  { code: "tr", label: "Turkish" },
  { code: "it", label: "Italian" },
  { code: "nl", label: "Dutch" },
  { code: "pl", label: "Polish" },
  { code: "vi", label: "Vietnamese" },
  { code: "th", label: "Thai" },
  { code: "uk", label: "Ukrainian" },
  { code: "sv", label: "Swedish" },
  { code: "ro", label: "Romanian" },
  { code: "cs", label: "Czech" },
  { code: "el", label: "Greek" },
  { code: "he", label: "Hebrew" },
  { code: "bn", label: "Bengali" },
] as const;

const LANGUAGE_CODES = new Set(LANGUAGES.map((language) => language.code));

export function isSupportedLanguage(code: string): boolean {
  return LANGUAGE_CODES.has(code);
}

export function languageLabel(code: string): string {
  return LANGUAGES.find((language) => language.code === code)?.label ?? code;
}
