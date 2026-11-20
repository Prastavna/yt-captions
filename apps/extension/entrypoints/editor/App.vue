<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { LANGUAGES, findActiveSegment } from "@yt-captions/shared";
import CaptionPreview from "../../components/CaptionPreview.vue";
import { useSettings } from "../../composables/useSettings";
import { createEmbedPlayer, type EmbedPlayer } from "../../lib/embed-player";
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
  type Draft,
  type DraftLine,
} from "../../lib/editor-model";
import { loadDraft, saveDraft, deleteDraft } from "../../lib/drafts";

const params = new URLSearchParams(location.search);
const videoId = params.get("videoId") ?? "";
const validVideo = /^[A-Za-z0-9_-]{11}$/.test(videoId);

const { settings } = useSettings();

const iframe = ref<HTMLIFrameElement | null>(null);
const language = ref(settings.value.defaultLanguage ?? "en");
const title = ref("");
const lines = ref<DraftLine[]>([]);
const lyricsInput = ref("");
const cursor = ref(0);
const currentTime = ref(0);
const duration = ref(0);
const playing = ref(false);
const savedAt = ref<string | null>(null);
const status = ref<string | null>(null);
const history = ref<DraftLine[][]>([]);

let player: EmbedPlayer | null = null;
let frame = 0;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

const languageItems = LANGUAGES.map((item) => ({
  label: item.label,
  value: item.code,
}));

const embedUrl = computed(() => {
  const origin = encodeURIComponent(location.origin);
  return `https://www.youtube-nocookie.com/embed/${videoId}?enablejsapi=1&origin=${origin}&rel=0&modestbranding=1`;
});

const youtubeUrl = computed(() => `https://www.youtube.com/watch?v=${videoId}`);

const segments = computed(() => buildSegments(lines.value));
const problems = computed(() =>
  draftProblems({
    videoId,
    language: language.value,
    title: title.value,
    lines: lines.value,
    updatedAt: "",
  }),
);
const ready = computed(() => problems.value.length === 0);
const nextLine = computed(() => lines.value[cursor.value] ?? null);
const activeSegment = computed(() =>
  findActiveSegment(segments.value.segments, currentTime.value * 1_000),
);
const previewText = computed(
  () => activeSegment.value?.text ?? nextLine.value?.text ?? "We're no strangers to love",
);
const timedCount = computed(() => lines.value.filter((line) => line.startMs !== null).length);

function applyDraft(draft: Draft): void {
  title.value = draft.title;
  lines.value = draft.lines;
  lyricsInput.value = draft.lines.map((line) => line.text).join("\n");
  cursor.value = nextUntimedIndex(draft.lines, 0);
}

function scheduleSave(): void {
  if (!validVideo) return;
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void persist();
  }, 500);
}

async function persist(): Promise<void> {
  if (!validVideo) return;

  if (lines.value.length === 0 && title.value.trim() === "") {
    await deleteDraft(videoId, language.value);
    savedAt.value = null;
    return;
  }

  await saveDraft({
    videoId,
    language: language.value,
    title: title.value,
    lines: lines.value,
    updatedAt: new Date().toISOString(),
  });
  savedAt.value = new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

async function discardDraft(): Promise<void> {
  if (!validVideo) return;
  if (!window.confirm("Discard this draft? This cannot be undone.")) return;

  await deleteDraft(videoId, language.value);
  history.value = [];
  lines.value = [];
  title.value = "";
  lyricsInput.value = "";
  cursor.value = 0;
  savedAt.value = null;
}

onMounted(async () => {
  if (!validVideo) return;

  const draft = await loadDraft(videoId, language.value);
  if (draft !== null) applyDraft(draft);

  if (iframe.value !== null) player = createEmbedPlayer(iframe.value);

  const tick = (): void => {
    if (player !== null) {
      currentTime.value = player.getTime();
      duration.value = player.getDuration();
      playing.value = player.isPlaying();
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  window.addEventListener("keydown", onKeydown);
});

onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  window.removeEventListener("keydown", onKeydown);
  player?.destroy();
  if (saveTimer !== null) clearTimeout(saveTimer);
});

watch([lines, title, language], () => scheduleSave(), { deep: true });

watch(language, async (value) => {
  if (!validVideo) return;
  const draft = await loadDraft(videoId, value);
  if (draft !== null) applyDraft(draft);
  else cursor.value = nextUntimedIndex(lines.value, 0);
});

function pushHistory(): void {
  history.value.push(structuredClone(lines.value));
  if (history.value.length > 50) history.value.shift();
}

function undo(): void {
  const previous = history.value.pop();
  if (previous === undefined) return;
  lines.value = previous;
  cursor.value = nextUntimedIndex(previous, 0);
}

function loadLyrics(): void {
  const parsed = parseLyrics(lyricsInput.value);
  if (parsed.length === 0) {
    status.value = "No lines found in the pasted text.";
    return;
  }
  pushHistory();
  lines.value = parsed;
  cursor.value = 0;
  status.value = null;
}

function stamp(): void {
  if (player === null || lines.value.length === 0) return;
  pushHistory();

  const timeMs = Math.round(currentTime.value * 1_000);

  if (cursor.value >= lines.value.length) {
    const last = lines.value[lines.value.length - 1]!;
    const end = last.startMs !== null && timeMs <= last.startMs ? last.startMs + 1_000 : timeMs;
    lines.value = closeLine(lines.value, lines.value.length - 1, end);
    return;
  }

  const index = nextUntimedIndex(lines.value, cursor.value);
  lines.value = stampStart(lines.value, index, timeMs);
  cursor.value = nextUntimedIndex(lines.value, index + 1);
}

function togglePlay(): void {
  if (player === null) return;
  if (playing.value) player.pause();
  else player.play();
}

function seekToLine(index: number): void {
  cursor.value = index;
  const line = lines.value[index];
  if (line?.startMs !== null && line?.startMs !== undefined) {
    player?.seekTo(line.startMs / 1_000);
  }
}

function removeLine(index: number): void {
  pushHistory();
  const next = lines.value.filter((_, position) => position !== index);
  lines.value = next;
  cursor.value = nextUntimedIndex(next, Math.min(index, next.length));
}

function onTimeChange(index: number, field: "startMs" | "endMs", event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  const timeMs = parseTimeInput(target.value);
  if (timeMs === null) {
    target.value = formatTime(lines.value[index]?.[field] ?? null);
    return;
  }
  pushHistory();
  lines.value = setLineTime(lines.value, index, field, timeMs);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented) return;
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  ) {
    return;
  }

  if (event.code === "Space") {
    event.preventDefault();
    togglePlay();
    return;
  }
  if (event.key.toLowerCase() === "s" && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    stamp();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    undo();
  }
}
</script>

<template>
  <div class="bg-default text-default min-h-screen">
    <header class="border-default border-b">
      <div class="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
        <div>
          <h1 class="text-highlighted text-lg font-semibold">Caption editor</h1>
          <p class="text-muted text-xs">
            Video {{ videoId || "(missing)" }} · {{ timedCount }}/{{ lines.length }} lines timed
          </p>
        </div>
        <div class="flex items-center gap-3">
          <UBadge v-if="savedAt !== null" color="success" variant="soft">
            Saved {{ savedAt }}
          </UBadge>
          <UButton
            v-if="lines.length > 0"
            size="xs"
            color="neutral"
            variant="ghost"
            @click="discardDraft"
          >
            Discard draft
          </UButton>
          <a
            :href="youtubeUrl"
            target="_blank"
            rel="noreferrer"
            class="text-muted hover:text-default text-sm underline-offset-4 hover:underline"
          >
            Open on YouTube
          </a>
        </div>
      </div>
    </header>

    <div v-if="!validVideo" class="mx-auto max-w-lg px-6 py-16 text-center">
      <h2 class="text-highlighted text-lg font-semibold">No video selected</h2>
      <p class="text-muted mt-2 text-sm">
        Open the editor from the extension popup while watching a YouTube video.
      </p>
    </div>

    <main v-else class="mx-auto grid max-w-6xl gap-6 px-6 py-6 lg:grid-cols-2">
      <section class="space-y-4">
        <div class="aspect-video overflow-hidden rounded-lg bg-black">
          <iframe
            ref="iframe"
            :src="embedUrl"
            title="Video player"
            class="h-full w-full"
            allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowfullscreen
          />
        </div>

        <div class="flex flex-wrap items-center gap-3">
          <UButton size="sm" color="neutral" variant="soft" @click="togglePlay">
            {{ playing ? "Pause" : "Play" }}
          </UButton>
          <UButton size="sm" @click="stamp">
            {{ cursor >= lines.length ? "Set last end" : "Stamp line" }}
          </UButton>
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            :disabled="history.length === 0"
            @click="undo"
          >
            Undo
          </UButton>
          <span class="text-muted ml-auto font-mono text-xs">
            {{ formatTime(currentTime * 1000) }} /
            {{ duration > 0 ? formatTime(duration * 1000) : "--:--.--" }}
          </span>
        </div>

        <div class="border-default rounded-lg border p-4">
          <p class="text-muted text-xs uppercase">Next to stamp</p>
          <p class="text-highlighted mt-1 text-lg font-semibold">
            {{ nextLine?.text ?? "All lines timed — set the last end" }}
          </p>
          <p class="text-muted mt-2 text-xs">
            Space plays/pauses · S stamps the current line · Ctrl/⌘+Z undoes.
          </p>
        </div>

        <CaptionPreview :settings="settings" :text="previewText" :scale="0.7" />
      </section>

      <section class="space-y-4">
        <div class="flex items-end gap-3">
          <label class="flex-1">
            <span class="text-muted text-xs uppercase">Language</span>
            <USelect v-model="language" :items="languageItems" class="w-full" />
          </label>
          <label class="flex-[2]">
            <span class="text-muted text-xs uppercase">Title (optional)</span>
            <UInput v-model="title" placeholder="Official lyrics" class="w-full" />
          </label>
        </div>

        <div class="space-y-2">
          <span class="text-muted text-xs uppercase">Lyrics</span>
          <UTextarea
            v-model="lyricsInput"
            :rows="4"
            placeholder="Paste the lyrics, one line per caption line"
            class="w-full"
          />
          <div class="flex items-center gap-2">
            <UButton size="sm" color="neutral" variant="soft" @click="loadLyrics">
              Load lyrics
            </UButton>
            <span v-if="status !== null" class="text-muted text-xs">
              {{ status }}
            </span>
          </div>
        </div>

        <div class="border-default max-h-[420px] overflow-y-auto rounded-lg border">
          <div
            v-for="(line, index) in lines"
            :key="index"
            class="border-default flex items-center gap-2 border-b px-3 py-1.5 last:border-b-0"
            :class="{ 'bg-elevated/60': index === cursor }"
          >
            <button
              type="button"
              class="text-muted hover:text-default w-6 shrink-0 text-right font-mono text-xs"
              @click="seekToLine(index)"
            >
              {{ index + 1 }}
            </button>
            <button
              type="button"
              class="min-w-0 flex-1 truncate text-left text-sm"
              @click="seekToLine(index)"
            >
              {{ line.text }}
            </button>
            <input
              :value="formatTime(line.startMs)"
              aria-label="Start time"
              class="border-default bg-default w-20 shrink-0 rounded border px-1.5 py-0.5 font-mono text-[11px]"
              @change="onTimeChange(index, 'startMs', $event)"
              @click.stop
            />
            <input
              :value="formatTime(line.endMs)"
              aria-label="End time"
              class="border-default bg-default w-20 shrink-0 rounded border px-1.5 py-0.5 font-mono text-[11px]"
              @change="onTimeChange(index, 'endMs', $event)"
              @click.stop
            />
            <button
              type="button"
              class="text-muted hover:text-error shrink-0 px-1 text-sm"
              title="Remove line"
              @click="removeLine(index)"
            >
              ×
            </button>
          </div>
          <p v-if="lines.length === 0" class="text-muted p-4 text-center text-sm">
            Load lyrics to start timing.
          </p>
        </div>

        <div class="border-default space-y-2 rounded-lg border p-3">
          <div class="flex items-center justify-between gap-3">
            <UBadge :color="ready ? 'success' : 'warning'" variant="soft">
              {{ ready ? "Ready to submit" : `${problems.length} issue(s)` }}
            </UBadge>
            <UButton size="sm" :disabled="!ready" title="Submission arrives in Phase 5">
              Submit caption
            </UButton>
          </div>
          <ul v-if="problems.length > 0" class="text-error space-y-0.5 text-xs">
            <li v-for="problem in problems" :key="problem">• {{ problem }}</li>
          </ul>
        </div>
      </section>
    </main>
  </div>
</template>
