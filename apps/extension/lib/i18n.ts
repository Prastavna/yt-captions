/**
 * Minimal English message catalog. New locales add a sibling object with the
 * same keys; the extension ships English first. Strings inside the shadow-root
 * editor/overlay are still inline and are the remaining extraction work.
 */
const en = {
  "nav.submit": "Submit",
  "nav.browse": "Browse",
  "nav.mine": "Mine",
  "nav.settings": "Settings",

  "auth.anonymous": "Browsing anonymously",
  "auth.anonymousHint": "Sign in to publish without review and keep credit.",
  "auth.signedIn": "Google account",
  "auth.signedInHint": "Signed in · captions publish without review",
  "auth.signIn": "Sign in",
  "auth.signOut": "Sign out",

  "submit.title": "Submit captions",
  "submit.subtitle": "Author timed lyrics without leaving the video.",
  "submit.openEditor": "Open editor",
  "submit.hotkey": "Opens a sidebar on the video · Alt+Shift+E toggles it",
  "submit.reviewHint": "Anonymous submissions enter review; signed-in authors publish immediately.",

  "browse.title": "Browse captions",
  "browse.subtitle": "Pick a community submission, vote, or report a bad one.",
  "browse.loading": "Loading captions…",
  "browse.empty": "No published captions for this video yet.",
  "browse.emptyHint": "Open the editor and add the first one.",

  "mine.title": "Your submissions",
  "mine.subtitle": "Track review state, edit drafts, or remove a caption.",
  "mine.loading": "Loading submissions…",
  "mine.empty": "You have not submitted a caption yet.",
  "mine.emptyHint": "Use the Submit tab to open the editor.",

  "settings.title": "Settings",
  "settings.subtitle": "Changes apply to the overlay immediately and sync across devices.",
} as const;

export type MessageKey = keyof typeof en;

export function t(key: MessageKey): string {
  return en[key];
}
