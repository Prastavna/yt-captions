# Store listing copy

## Name

YT Captions — Community Lyrics

## Chrome short description (≤132 chars)

Community captions and lyrics for YouTube. Choose a version, vote, or author your own with tap-to-sync.

## Firefox summary (≤250 chars)

Community captions and lyrics for YouTube. Choose between submissions, vote, report, and author your own with a tap-to-sync editor or an SRT/VTT import. Fully customizable captions.

## Detailed description

YouTube captions are often missing, wrong, or locked to one language. YT Captions
lets the people watching fix that.

- **View community captions and lyrics** on any YouTube watch page, in the
  language you prefer.
- **Choose between submissions.** See line count, duration, author and score;
  pick the version you like and it is remembered for that video and language.
- **Author in place.** Paste lyrics, tap along with the real player, or import an
  SRT/WebVTT file. Drafts save automatically.
- **Vote and report.** Good captions rise; bad ones get hidden after five reports
  and go to a moderation queue.
- **Make it yours.** Position, font size, weight, colors, background opacity,
  radius, padding, width, line height, shadow and a global sync offset.
- **Optional Google sign-in** publishes without review and keeps your credit.
  Viewing, voting and anonymous authoring work without an account.

No ads. No trackers. YouTube-only permissions. Not affiliated with YouTube.

## Permission justifications

- `storage` — save appearance settings, drafts, anonymous id and the session
  token locally.
- `activeTab` — detect the video id of the active YouTube tab when the popup
  opens, and open the in-page editor there.
- `identity` — optional Google sign-in through `launchWebAuthFlow`. Sign-in is
  never required.
- Content script on `*://www.youtube.com/*` — mount the overlay and editor
  drawer on watch pages only.
- No `tabs`, no `<all_urls>`, no remote code, no host permission beyond YouTube.

## Screenshot checklist (manual)

- [ ] Popup Submit tab on a music video.
- [ ] Overlay with a community caption and the picker in Browse.
- [ ] Editor drawer stamping a line over the player.
- [ ] Settings with the live preview and a custom style.
- [ ] Light and dark popup captures at 1280×800 (store requires 1280×800 or
      640×400; Firefox accepts 1280×800).

## Privacy policy URL

Deploy the Worker and use `https://<worker>/privacy`, or host
`docs/privacy.md` at a public URL. Terms: `/terms`; takedown: `/dmca`.
