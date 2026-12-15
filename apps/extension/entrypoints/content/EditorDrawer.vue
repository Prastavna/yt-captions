<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  isSubtitleFile,
  LANGUAGES,
  LIMITS,
  looksLikeFiller,
  type CaptionStatus,
} from "@yt-captions/shared";
import { storage } from "wxt/utils/storage";
import {
  buildSegments,
  closeLine,
  draftProblems,
  formatTime,
  nextUntimedIndex,
  parseLyrics,
  parseTimeInput,
  setLineTime,
  stampStart,
  type DraftLine,
} from "../../lib/editor-model";
import { ApiClientError, apiRequest } from "../../lib/api-client";
import { isOfflineFailure, submitOrUpdateCaption } from "../../lib/caption-api";
import { deleteDraft, loadDraft, saveDraft } from "../../lib/drafts";
import { editorActions } from "../../lib/editor-actions";
import { overlayState } from "../../lib/overlay-state";
import { getCurrentTime, seekTo, togglePlayback } from "../../lib/player";
import { cacheSubmission, saveSubmission } from "../../lib/submissions";
import { importSubtitles, readSubtitleFile } from "../../lib/subtitle-import";

const props = defineProps<{
  videoId: string;
  initialLanguage: string;
  requestClose: () => void;
}>();

const MIN_WIDTH = 320;
const MAX_WIDTH = 720;
const SAVE_DEBOUNCE_MS = 600;

const widthStorage = storage.defineItem<number>("local:editorWidth", { fallback: 420 });

const root = ref<HTMLElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const width = ref(420);
const language = ref(
  LANGUAGES.some((item) => item.code === props.initialLanguage) ? props.initialLanguage : "en",
);
const title = ref("");
const lines = ref<DraftLine[]>([]);
const lyricsInput = ref("");
const cursor = ref(0);
const history = ref<DraftLine[][]>([]);
const savedAt = ref<string | null>(null);
const submittedAt = ref<string | null>(null);
const submittedStatus = ref<CaptionStatus | null>(null);
const submitting = ref(false);
const loaded = ref(false);
const message = ref<{ tone: "info" | "success" | "error"; text: string } | null>(null);

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let messageTimer: ReturnType<typeof setTimeout> | null = null;
let resizePointer: number | null = null;

const languageItems = LANGUAGES.map((item) => ({ value: item.code, label: item.label }));

const problems = computed(() =>
  draftProblems({
    videoId: props.videoId,
    language: language.value,
    title: title.value,
    lines: lines.value,
    updatedAt: "",
  }),
);
const ready = computed(() => loaded.value && problems.value.length === 0);
const timedCount = computed(() => lines.value.filter((line) => line.startMs !== null).length);
const nextIndex = computed(() => nextUntimedIndex(lines.value, cursor.value));
const nextLine = computed(() => lines.value[nextIndex.value] ?? null);
const lastLine = computed(() => lines.value[lines.value.length - 1]);
const needsLastEnd = computed(
  () =>
    lines.value.length > 0 &&
    nextIndex.value >= lines.value.length &&
    (lastLine.value?.endMs ?? null) === null,
);
const canStamp = computed(
  () => lines.value.length > 0 && (nextIndex.value < lines.value.length || needsLastEnd.value),
);
const clockLabel = computed(() => {
  const duration =
    overlayState.duration > 0 ? formatTime(overlayState.duration * 1000) : "--:--.--";
  return `${formatTime(overlayState.time * 1000)} / ${duration}`;
});
const allProblems = computed(() => problems.value.slice(0, 6));
const fillerWarning = computed(() => {
  if (lines.value.length < 20) return false;
  return looksLikeFiller(buildSegments(lines.value).segments);
});

function clampWidth(value: number): number {
  const max = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - 48));
  return Math.round(Math.min(Math.max(value, MIN_WIDTH), max));
}

function notify(text: string, tone: "info" | "success" | "error" = "info"): void {
  message.value = { tone, text };
  if (messageTimer !== null) clearTimeout(messageTimer);
  messageTimer = setTimeout(() => {
    message.value = null;
  }, 5_000);
}

function formatSavedAt(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function applyDraft(draft: { title: string; lines: DraftLine[]; updatedAt: string } | null): void {
  title.value = draft?.title ?? "";
  lines.value = draft === null ? [] : draft.lines.map((line) => ({ ...line }));
  lyricsInput.value = lines.value.map((line) => line.text).join("\n");
  cursor.value = nextUntimedIndex(lines.value, 0);
  savedAt.value = draft === null ? null : formatSavedAt(draft.updatedAt);
}

async function persist(forLanguage: string): Promise<void> {
  if (!loaded.value) return;

  if (lines.value.length === 0 && title.value.trim() === "") {
    await deleteDraft(props.videoId, forLanguage);
    savedAt.value = null;
    return;
  }

  await saveDraft({
    videoId: props.videoId,
    language: forLanguage,
    title: title.value,
    lines: lines.value.map((line) => ({ ...line })),
    updatedAt: new Date().toISOString(),
  });
  savedAt.value = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function scheduleSave(): void {
  if (!loaded.value) return;
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void persist(language.value);
  }, SAVE_DEBOUNCE_MS);
}

function flushSave(): void {
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  void persist(language.value);
}

function pushHistory(): void {
  history.value.push(lines.value.map((line) => ({ ...line })));
  if (history.value.length > 50) history.value.shift();
}

function undo(): void {
  const previous = history.value.pop();
  if (previous === undefined) return;
  lines.value = previous;
  cursor.value = nextUntimedIndex(previous, 0);
}

function stamp(): void {
  if (!canStamp.value) return;
  // Read the player directly: overlayState.time is throttled for rendering and
  // would make stamps up to 100 ms late.
  const timeMs = Math.round(getCurrentTime() * 1000);
  pushHistory();

  if (needsLastEnd.value) {
    const before = lastLine.value?.endMs ?? null;
    lines.value = closeLine(lines.value, lines.value.length - 1, timeMs);
    if ((lastLine.value?.endMs ?? null) !== before) notify("Last line closed.", "success");
    return;
  }

  const index = nextIndex.value;
  lines.value = stampStart(lines.value, index, timeMs);
  cursor.value = nextUntimedIndex(lines.value, index + 1);
}

function togglePlay(): void {
  togglePlayback();
}

function seekToLine(index: number): void {
  cursor.value = index;
  const line = lines.value[index];
  if (line !== undefined && line.startMs !== null) seekTo(line.startMs / 1000);
}

function loadLyrics(): void {
  const parsed = parseLyrics(lyricsInput.value);
  if (parsed.length === 0) {
    notify("That text has no lines in it.", "error");
    return;
  }
  if (
    lines.value.length > 0 &&
    !window.confirm("Replace the current lines with the pasted lyrics?")
  ) {
    return;
  }

  pushHistory();
  lines.value = parsed;
  cursor.value = 0;
  notify(`Loaded ${parsed.length} line${parsed.length === 1 ? "" : "s"}.`, "success");
}

function removeLine(index: number): void {
  pushHistory();
  const next = lines.value.filter((_, position) => position !== index);
  lines.value = next;
  cursor.value = nextUntimedIndex(next, Math.min(index, next.length));
}

function onTimeChange(index: number, field: "startMs" | "endMs", event: Event): void {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;

  const parsed = parseTimeInput(input.value);
  if (parsed === null) {
    input.value = formatTime(lines.value[index]?.[field] ?? null);
    return;
  }

  pushHistory();
  lines.value = setLineTime(lines.value, index, field, parsed);
  input.value = formatTime(parsed);
}

function triggerImport(): void {
  fileInput.value?.click();
}

async function onFileChange(event: Event): Promise<void> {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;

  const file = input.files?.[0];
  input.value = "";
  if (file === undefined) return;

  if (!isSubtitleFile(file.name)) {
    notify("Choose a .srt or .vtt file.", "error");
    return;
  }
  if (file.size > LIMITS.maxPayloadBytes) {
    notify(
      `That file is larger than the ${Math.round(LIMITS.maxPayloadBytes / 1024)} KB limit.`,
      "error",
    );
    return;
  }
  if (
    lines.value.length > 0 &&
    !window.confirm("Replace the current draft with the imported captions?")
  ) {
    return;
  }

  try {
    const outcome = importSubtitles(await readSubtitleFile(file));
    if (!outcome.ok) {
      notify(outcome.error, "error");
      return;
    }

    pushHistory();
    lines.value = outcome.result.lines;
    lyricsInput.value = lines.value.map((line) => line.text).join("\n");
    cursor.value = 0;

    const { format, total, dropped, notes } = outcome.result;
    const summary = `Imported ${lines.value.length} of ${total} cues from ${format.toUpperCase()}.`;
    notify(
      [summary, dropped > 0 ? `${dropped} dropped.` : "", ...notes].filter(Boolean).join(" "),
      "success",
    );
    scheduleSave();
  } catch {
    notify("That file could not be read.", "error");
  }
}

async function discard(): Promise<void> {
  if (!window.confirm("Discard this draft? This cannot be undone.")) return;

  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  await deleteDraft(props.videoId, language.value);

  history.value = [];
  lines.value = [];
  title.value = "";
  lyricsInput.value = "";
  cursor.value = 0;
  savedAt.value = null;
  notify("Draft discarded.", "success");
}

async function submit(event?: MouseEvent): Promise<void> {
  if (event !== undefined && !event.isTrusted) return;
  if (!ready.value || submitting.value) return;

  submitting.value = true;
  try {
    const { segments } = buildSegments(lines.value);
    const input = {
      videoId: props.videoId,
      language: language.value,
      title: title.value.trim(),
      segments,
    };

    const { caption, updated } = await submitOrUpdateCaption(apiRequest, input);
    await cacheSubmission(caption);
    submittedAt.value = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    submittedStatus.value = caption.status;

    if (caption.status === "published") {
      notify(updated ? "Updated and published." : "Published. It is live for everyone.", "success");
    } else {
      notify(
        updated
          ? "Updated. It will be public after moderation."
          : "Submitted for review. It is visible to you until approved.",
        "success",
      );
    }
  } catch (error) {
    const code = error instanceof ApiClientError ? error.code : "UNKNOWN";

    if (isOfflineFailure(code)) {
      // Keep the authoring loop working offline; the background sync retries.
      await saveSubmission({
        videoId: props.videoId,
        language: language.value,
        title: title.value.trim(),
        segments: buildSegments(lines.value).segments,
      });
      submittedAt.value = new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      submittedStatus.value = "pending";
      notify("Saved on this device. It will sync when the server is reachable.", "info");
    } else if (code === "RATE_LIMITED") {
      notify("Hourly submit limit reached. Try again later.", "error");
    } else if (code === "UNAUTHORIZED") {
      notify("Could not identify this browser. Reload the video and try again.", "error");
    } else {
      notify(error instanceof Error ? error.message : "Could not submit the caption.", "error");
    }
  } finally {
    submitting.value = false;
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (!event.isTrusted) return;
  if (event.key === "Escape") {
    event.preventDefault();
    props.requestClose();
    return;
  }
  if (event.altKey && event.shiftKey && event.code === "KeyE") {
    event.preventDefault();
    props.requestClose();
    return;
  }

  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  ) {
    // Typing keeps its normal behaviour; the shadow root already stops these
    // events from reaching YouTube's own shortcuts.
    return;
  }

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    undo();
    return;
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return;

  if (!event.shiftKey && event.key.toLowerCase() === "s") {
    event.preventDefault();
    stamp();
    return;
  }
  if (event.code === "Space") {
    event.preventDefault();
    togglePlay();
  }
}

function onResizeStart(event: PointerEvent): void {
  if (!event.isTrusted) return;
  resizePointer = event.pointerId;
  const handle = event.currentTarget;
  if (handle instanceof HTMLElement) {
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer ids are fine to ignore.
    }
  }
  event.preventDefault();
}

function onResizeMove(event: PointerEvent): void {
  if (!event.isTrusted || resizePointer !== event.pointerId) return;
  width.value = clampWidth(window.innerWidth - event.clientX);
  event.preventDefault();
}

function onResizeEnd(event: PointerEvent): void {
  if (!event.isTrusted || resizePointer !== event.pointerId) return;
  resizePointer = null;
  void widthStorage.setValue(width.value);
}

function onWindowResize(): void {
  width.value = clampWidth(width.value);
}

watch(
  [lines, title, language],
  () => {
    submittedAt.value = null;
    submittedStatus.value = null;
    scheduleSave();
  },
  { deep: true },
);

watch(language, async (next, previous) => {
  if (!loaded.value || next === previous) return;
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  await persist(previous);
  history.value = [];
  applyDraft(await loadDraft(props.videoId, next));
});

watch(
  () => editorActions.stamp,
  () => stamp(),
);
watch(
  () => editorActions.undo,
  () => undo(),
);

onMounted(async () => {
  width.value = clampWidth(await widthStorage.getValue());
  applyDraft(await loadDraft(props.videoId, language.value));
  loaded.value = true;

  root.value?.addEventListener("keydown", onKeydown);
  window.addEventListener("resize", onWindowResize);
  root.value?.focus({ preventScroll: true });
});

onBeforeUnmount(() => {
  root.value?.removeEventListener("keydown", onKeydown);
  window.removeEventListener("resize", onWindowResize);
  if (messageTimer !== null) clearTimeout(messageTimer);
  flushSave();
});
</script>

<template>
  <aside
    ref="root"
    class="ytc-drawer"
    :style="{ width: `${width}px` }"
    tabindex="-1"
    role="dialog"
    aria-label="Caption editor"
    aria-modal="false"
  >
    <div
      class="ytc-drawer__resize"
      role="separator"
      aria-label="Resize editor"
      @pointerdown="onResizeStart"
      @pointermove="onResizeMove"
      @pointerup="onResizeEnd"
      @pointercancel="onResizeEnd"
    />

    <header class="ytc-drawer__header">
      <div class="ytc-drawer__heading">
        <strong>Caption editor</strong>
        <span class="ytc-drawer__meta">
          {{ videoId }} · {{ timedCount }}/{{ lines.length }} timed
        </span>
      </div>
      <div class="ytc-drawer__header-actions">
        <span v-if="savedAt !== null" class="ytc-saved">Saved {{ savedAt }}</span>
        <button
          type="button"
          class="ytc-icon"
          title="Close (Esc)"
          aria-label="Close editor"
          @click="requestClose"
        >
          ✕
        </button>
      </div>
    </header>

    <div class="ytc-drawer__body">
      <section class="ytc-meta">
        <label class="ytc-field">
          <span class="ytc-label">Language</span>
          <select v-model="language" class="ytc-input">
            <option v-for="item in languageItems" :key="item.value" :value="item.value">
              {{ item.label }}
            </option>
          </select>
        </label>
        <label class="ytc-field ytc-field--grow">
          <span class="ytc-label">Title (optional)</span>
          <input
            v-model="title"
            class="ytc-input"
            type="text"
            :maxlength="LIMITS.maxTitleChars"
            placeholder="e.g. Official lyrics"
          />
        </label>
      </section>

      <section class="ytc-section">
        <label class="ytc-label" for="ytc-lyrics">Lyrics</label>
        <textarea
          id="ytc-lyrics"
          v-model="lyricsInput"
          class="ytc-textarea"
          rows="4"
          placeholder="Paste the lyrics, one line per caption line…"
        />
        <div class="ytc-row">
          <button type="button" class="ytc-btn" @click="loadLyrics">Load lyrics</button>
          <button type="button" class="ytc-btn" @click="triggerImport">Import SRT / VTT</button>
          <input
            ref="fileInput"
            class="ytc-hidden"
            type="file"
            accept=".srt,.vtt,text/vtt"
            @change="onFileChange"
          />
        </div>
      </section>

      <section class="ytc-stamper">
        <div class="ytc-stamper__top">
          <span class="ytc-label">Next line</span>
          <span class="ytc-mono">{{ clockLabel }}</span>
        </div>
        <p class="ytc-stamper__text">
          <template v-if="nextLine !== null">{{ nextLine.text }}</template>
          <template v-else-if="needsLastEnd">Set the last line's end</template>
          <template v-else-if="lines.length > 0">All lines are timed</template>
          <template v-else>Load lyrics or import a subtitle file</template>
        </p>
        <button
          type="button"
          class="ytc-btn ytc-btn--primary ytc-btn--stamp"
          :disabled="!canStamp"
          @click="stamp"
        >
          {{ needsLastEnd ? "Set last end" : "Stamp current line" }}
        </button>
        <div class="ytc-row ytc-row--between">
          <div class="ytc-row">
            <button type="button" class="ytc-btn" @click="togglePlay">
              {{ overlayState.playing ? "Pause" : "Play" }}
            </button>
            <button type="button" class="ytc-btn" :disabled="history.length === 0" @click="undo">
              Undo
            </button>
          </div>
          <span class="ytc-hint-text">S stamp · Space play · Esc close</span>
        </div>
      </section>

      <section class="ytc-section">
        <div class="ytc-section__head">
          <span class="ytc-label">Lines</span>
          <span v-if="lines.length > 0 && problems.length > 0" class="ytc-badge ytc-badge--warn">
            {{ problems.length }} issue{{ problems.length === 1 ? "" : "s" }}
          </span>
          <span v-else-if="lines.length > 0" class="ytc-badge ytc-badge--ok">Ready</span>
        </div>

        <div v-if="lines.length > 0" class="ytc-lines">
          <div
            v-for="(line, index) in lines"
            :key="index"
            class="ytc-line-row"
            :class="{ 'is-cursor': index === cursor }"
          >
            <button
              type="button"
              class="ytc-line-row__index"
              :title="`Seek to line ${index + 1}`"
              @click="seekToLine(index)"
            >
              {{ index + 1 }}
            </button>
            <button
              type="button"
              class="ytc-line-row__text"
              :title="line.text"
              @click="seekToLine(index)"
            >
              {{ line.text }}
            </button>
            <input
              class="ytc-time"
              :value="formatTime(line.startMs)"
              aria-label="Start time"
              @change="onTimeChange(index, 'startMs', $event)"
            />
            <input
              class="ytc-time"
              :value="formatTime(line.endMs)"
              aria-label="End time"
              @change="onTimeChange(index, 'endMs', $event)"
            />
            <button
              type="button"
              class="ytc-line-row__remove"
              title="Remove line"
              aria-label="Remove line"
              @click="removeLine(index)"
            >
              ×
            </button>
          </div>
        </div>
        <p v-else class="ytc-empty">
          Nothing yet. Paste lyrics and tap along, or import an SRT/VTT file.
        </p>

        <ul v-if="lines.length > 0 && allProblems.length > 0" class="ytc-problems">
          <li v-for="problem in allProblems" :key="problem">{{ problem }}</li>
        </ul>
        <p v-if="fillerWarning" class="ytc-note">
          Most of this caption is a few repeated lines. You can still submit; moderators may review
          it.
        </p>
      </section>
    </div>

    <footer class="ytc-drawer__footer">
      <button type="button" class="ytc-btn ytc-btn--ghost ytc-btn--danger" @click="discard">
        Discard draft
      </button>
      <div class="ytc-drawer__footer-actions">
        <span v-if="submittedAt !== null" class="ytc-submitted">
          {{ submittedStatus === "published" ? "Published" : "Submitted" }} {{ submittedAt }} ·
          {{ submittedStatus ?? "pending" }}
        </span>
        <button
          type="button"
          class="ytc-btn ytc-btn--primary"
          :disabled="!ready || submitting || submittedAt !== null"
          title="Submit this caption to the community"
          @click="submit"
        >
          {{ submitting ? "Saving…" : "Submit" }}
        </button>
      </div>
    </footer>

    <div
      v-if="message !== null"
      class="ytc-toast"
      :class="`ytc-toast--${message.tone}`"
      role="status"
    >
      {{ message.text }}
    </div>
  </aside>
</template>
