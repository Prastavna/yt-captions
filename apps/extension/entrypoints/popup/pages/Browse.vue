<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { browser } from "wxt/browser";
import {
  languageLabel,
  LANGUAGES,
  type CaptionSegment,
  type CaptionStatus,
  type CaptionSummary,
  type LeaderboardEntry,
} from "@yt-captions/shared";
import AuthCard from "../../../components/AuthCard.vue";
import CurrentVideoCard from "../../../components/CurrentVideoCard.vue";
import { useAuth } from "../../../composables/useAuth";
import { useCurrentVideo } from "../../../composables/useCurrentVideo";
import { useSettings } from "../../../composables/useSettings";
import { apiRequest } from "../../../lib/api-client";
import { deleteDraft, loadDraft, saveDraft } from "../../../lib/drafts";
import type { DraftLine } from "../../../lib/editor-model";
import { t } from "../../../lib/i18n";
import { openEditorInActiveTab } from "../../../lib/open-editor";
import { deleteSubmission, listAllSubmissions } from "../../../lib/submissions";
import type { LocalSubmission } from "../../../lib/submission-model";

const { videoId, loading: videoLoading } = useCurrentVideo();
const { settings } = useSettings();
const { session } = useAuth();

const captions = ref<CaptionSummary[]>([]);
const mine = ref<CaptionSummary[]>([]);
const localOnly = ref<LocalSubmission[]>([]);
const leaderboard = ref<LeaderboardEntry[]>([]);
const language = ref("");
const listLoading = ref(false);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);
const voteBusy = ref<string | null>(null);
const reportId = ref<string | null>(null);
const reportReason = ref("Inaccurate lyrics");
const reportBusy = ref<string | null>(null);
const actionBusy = ref<string | null>(null);
let loadGeneration = 0;

const languageItems = [
  { label: "All languages", value: "" },
  ...LANGUAGES.map((item) => ({ label: item.label, value: item.code })),
];

const reportReasons = [
  "Inaccurate lyrics",
  "Wrong timing",
  "Spam or advertising",
  "Offensive content",
  "Copyright",
  "Other",
];

const hasCaptions = computed(() => captions.value.length > 0);

function statusColor(status: CaptionStatus): "success" | "warning" | "error" | "neutral" {
  if (status === "published") return "success";
  if (status === "pending") return "warning";
  if (status === "hidden" || status === "removed") return "error";
  return "neutral";
}

function formatDuration(ms: number): string {
  const total = Math.round(ms / 1_000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function preferredKey(item: { language: string }): string {
  return `${videoId.value ?? ""}:${item.language}`;
}

function isPreferred(item: CaptionSummary): boolean {
  return settings.value.preferredCaption[preferredKey(item)] === item.id;
}

function useCaption(item: CaptionSummary): void {
  if (videoId.value === null) return;
  settings.value.preferredCaption[preferredKey(item)] = item.id;
  notice.value = `Now using “${item.title ?? languageLabel(item.language)}”.`;
}

function clearPreference(item: CaptionSummary): void {
  delete settings.value.preferredCaption[preferredKey(item)];
  notice.value = "Back to the top-rated caption.";
}

async function loadLocalOnly(id: string, generation: number): Promise<void> {
  const all = await listAllSubmissions();
  if (generation !== loadGeneration) return;
  localOnly.value = all.filter((item) => item.videoId === id && !item.synced);
}

async function load(): Promise<void> {
  const generation = ++loadGeneration;
  const id = videoId.value;
  if (id === null) {
    captions.value = [];
    mine.value = [];
    localOnly.value = [];
    leaderboard.value = [];
    listLoading.value = false;
    error.value = null;
    return;
  }

  listLoading.value = true;
  error.value = null;

  const query = new URLSearchParams({ videoId: id, limit: "20" });
  if (language.value !== "") query.set("lang", language.value);

  const [list, own, board] = await Promise.all([
    apiRequest<{ captions: CaptionSummary[] }>(`/v1/captions?${query.toString()}`),
    apiRequest<{ captions: CaptionSummary[] }>("/v1/me/submissions"),
    apiRequest<{ entries: LeaderboardEntry[] }>("/v1/leaderboard"),
  ]);
  if (generation !== loadGeneration) return;

  if (list.ok) {
    captions.value = list.data.captions;
  } else {
    captions.value = [];
    error.value = list.error.error;
  }

  if (own.ok) mine.value = own.data.captions.filter((item) => item.videoId === id);
  else mine.value = [];
  if (board.ok) leaderboard.value = board.data.entries.slice(0, 5);

  await loadLocalOnly(id, generation);
  if (generation !== loadGeneration) return;
  listLoading.value = false;
}

async function vote(item: CaptionSummary, value: -1 | 1): Promise<void> {
  voteBusy.value = item.id;
  const result = await apiRequest<{
    caption: { upvotes: number; downvotes: number; score: number };
    vote: -1 | 1 | null;
  }>(`/v1/captions/${item.id}/vote`, { method: "POST", body: { value } });
  voteBusy.value = null;

  if (!result.ok) {
    error.value = result.error.error;
    return;
  }

  item.upvotes = result.data.caption.upvotes;
  item.downvotes = result.data.caption.downvotes;
  item.score = result.data.caption.score;
  item.myVote = result.data.vote;
}

async function report(item: CaptionSummary): Promise<void> {
  reportBusy.value = item.id;
  const result = await apiRequest<{ reports: number; status: CaptionStatus; hidden: boolean }>(
    `/v1/captions/${item.id}/report`,
    { method: "POST", body: { reason: reportReason.value } },
  );
  reportBusy.value = null;
  reportId.value = null;

  if (!result.ok) {
    error.value = result.error.error;
    return;
  }

  item.reports = result.data.reports;
  item.status = result.data.status;
  notice.value = result.data.hidden
    ? "Thanks — this caption was hidden pending review."
    : "Report received. Thanks for helping.";
  if (result.data.hidden) captions.value = captions.value.filter((entry) => entry.id !== item.id);
}

async function openEditorFor(item: CaptionSummary): Promise<void> {
  actionBusy.value = item.id;
  const detail = await apiRequest<{
    caption: CaptionSummary & { segments: CaptionSegment[] };
  }>(`/v1/captions/${item.id}`);
  actionBusy.value = null;
  if (!detail.ok) {
    error.value = detail.error.error;
    return;
  }

  if (await loadDraft(item.videoId, item.language)) {
    const replace = window.confirm("A draft already exists for this language. Replace it?");
    if (!replace) return;
  }

  const lines: DraftLine[] = detail.data.caption.segments.map((segment) => ({
    text: segment.text,
    startMs: segment.start,
    endMs: segment.end,
  }));

  await saveDraft({
    videoId: item.videoId,
    language: item.language,
    title: item.title ?? "",
    lines,
    updatedAt: new Date().toISOString(),
  });

  try {
    await openEditorInActiveTab();
  } catch {
    error.value = "Couldn't reach the video tab. Reload it and try again.";
  }
}

async function openLocalEditor(item: LocalSubmission): Promise<void> {
  const replace = window.confirm("Replace the saved draft with this submission?");
  if (!replace) return;

  await saveDraft({
    videoId: item.videoId,
    language: item.language,
    title: item.title,
    lines: item.segments.map((segment) => ({
      text: segment.text,
      startMs: segment.start,
      endMs: segment.end,
    })),
    updatedAt: new Date().toISOString(),
  });

  try {
    await openEditorInActiveTab();
  } catch {
    error.value = "Couldn't reach the video tab. Reload it and try again.";
  }
}

async function removeRemote(item: CaptionSummary): Promise<void> {
  if (!window.confirm("Delete this submission? This cannot be undone.")) return;
  actionBusy.value = item.id;
  const result = await apiRequest(`/v1/captions/${item.id}`, { method: "DELETE" });
  actionBusy.value = null;
  if (!result.ok) {
    error.value = result.error.error;
    return;
  }

  captions.value = captions.value.filter((entry) => entry.id !== item.id);
  mine.value = mine.value.filter((entry) => entry.id !== item.id);
  await deleteSubmission(item.id);
  await deleteDraft(item.videoId, item.language).catch(() => undefined);
  notice.value = "Submission deleted.";
}

async function removeLocal(item: LocalSubmission): Promise<void> {
  if (!window.confirm("Discard this device-only submission?")) return;
  await deleteSubmission(item.id);
  localOnly.value = localOnly.value.filter((entry) => entry.id !== item.id);
}

async function syncNow(): Promise<void> {
  actionBusy.value = "sync";
  const result = (await browser.runtime.sendMessage({ type: "ytc:sync" })) as
    | { ok: true; synced: number; failed: number }
    | undefined;
  actionBusy.value = null;

  notice.value =
    result === undefined
      ? "Could not reach the extension worker."
      : `Synced ${result.synced} submission${result.synced === 1 ? "" : "s"}${
          result.failed > 0 ? `, ${result.failed} still pending` : ""
        }.`;
  await load();
}

onMounted(load);
watch([videoId, language], () => {
  void load();
});
watch(session, () => {
  mine.value = [];
  void load();
});
</script>

<template>
  <section class="space-y-4 p-4">
    <header class="space-y-1">
      <h1 class="text-highlighted text-lg font-semibold">{{ t("browse.title") }}</h1>
      <p class="text-muted text-sm">{{ t("browse.subtitle") }}</p>
    </header>

    <AuthCard />
    <CurrentVideoCard :video-id="videoId" :loading="videoLoading" />

    <template v-if="videoId !== null">
      <USelect v-model="language" :items="languageItems" size="sm" class="w-full" />

      <p v-if="notice !== null" class="text-success text-xs">{{ notice }}</p>
      <p v-if="error !== null" class="text-error text-xs">{{ error }}</p>

      <div v-if="listLoading" class="text-muted py-6 text-center text-sm">
        {{ t("browse.loading") }}
      </div>

      <div
        v-else-if="!hasCaptions"
        class="border-default rounded-lg border border-dashed p-5 text-center"
      >
        <p class="text-muted text-sm">{{ t("browse.empty") }}</p>
        <p class="text-muted mt-1 text-xs">{{ t("browse.emptyHint") }}</p>
      </div>

      <ul v-else class="space-y-2">
        <li
          v-for="item in captions"
          :key="item.id"
          class="border-default bg-elevated/30 space-y-2 rounded-lg border p-3"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-highlighted truncate text-sm font-medium">
                {{ item.title ?? "Untitled caption" }}
              </p>
              <p class="text-muted text-xs">
                {{ languageLabel(item.language) }} · {{ item.lineCount }} lines ·
                {{ formatDuration(item.durationMs) }}
                <template v-if="item.authorName !== null"> · {{ item.authorName }}</template>
              </p>
            </div>
            <UBadge :color="statusColor(item.status)" size="sm" variant="soft">
              {{ item.status }}
            </UBadge>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <template v-if="!item.mine">
              <UButton
                size="xs"
                color="neutral"
                :variant="item.myVote === 1 ? 'solid' : 'outline'"
                :loading="voteBusy === item.id"
                @click="vote(item, 1)"
              >
                ▲ {{ item.upvotes }}
              </UButton>
              <UButton
                size="xs"
                color="neutral"
                :variant="item.myVote === -1 ? 'solid' : 'outline'"
                :loading="voteBusy === item.id"
                @click="vote(item, -1)"
              >
                ▼ {{ item.downvotes }}
              </UButton>
            </template>
            <span v-else class="text-muted text-xs"
              >▲ {{ item.upvotes }} · ▼ {{ item.downvotes }}</span
            >
            <UButton
              v-if="isPreferred(item)"
              size="xs"
              color="primary"
              variant="soft"
              @click="clearPreference(item)"
            >
              Using
            </UButton>
            <UButton v-else size="xs" variant="outline" @click="useCaption(item)">Use</UButton>
            <UButton
              v-if="!item.mine"
              size="xs"
              color="neutral"
              variant="ghost"
              @click="reportId = reportId === item.id ? null : item.id"
            >
              Report
            </UButton>
            <span v-if="item.mine" class="text-muted text-xs">
              yours
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :loading="actionBusy === item.id"
                @click="openEditorFor(item)"
              >
                Edit
              </UButton>
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                :loading="actionBusy === item.id"
                @click="removeRemote(item)"
              >
                Delete
              </UButton>
            </span>
          </div>

          <div v-if="reportId === item.id" class="flex items-center gap-2">
            <USelect v-model="reportReason" :items="reportReasons" size="xs" class="flex-1" />
            <UButton
              size="xs"
              color="error"
              :loading="reportBusy === item.id"
              @click="report(item)"
            >
              Send report
            </UButton>
          </div>
        </li>
      </ul>

      <div v-if="mine.length > 0 || localOnly.length > 0" class="space-y-2">
        <div class="flex items-center justify-between">
          <p class="text-muted text-xs font-medium uppercase">Your submissions</p>
          <UButton
            v-if="localOnly.length > 0"
            size="xs"
            variant="outline"
            :loading="actionBusy === 'sync'"
            @click="syncNow"
          >
            Sync now
          </UButton>
        </div>
        <ul class="space-y-1.5">
          <li
            v-for="item in mine"
            :key="item.id"
            class="border-default flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs"
          >
            <span class="min-w-0 truncate">
              {{ languageLabel(item.language) }} · {{ item.title ?? "Untitled" }} ·
              <span :class="item.status === 'published' ? 'text-success' : 'text-warning'">
                {{ item.status }}
              </span>
            </span>
            <UButton size="xs" color="neutral" variant="ghost" @click="openEditorFor(item)">
              Edit
            </UButton>
          </li>
          <li
            v-for="item in localOnly"
            :key="item.id"
            class="border-warning/40 flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs"
          >
            <span class="min-w-0 truncate">
              {{ languageLabel(item.language) }} · {{ item.title || "Untitled" }} ·
              <span class="text-warning">on this device</span>
            </span>
            <span class="flex gap-1">
              <UButton size="xs" color="neutral" variant="ghost" @click="openLocalEditor(item)">
                Edit
              </UButton>
              <UButton size="xs" color="error" variant="ghost" @click="removeLocal(item)">
                Discard
              </UButton>
            </span>
          </li>
        </ul>
      </div>

      <div v-if="leaderboard.length > 0" class="border-default space-y-1.5 rounded-lg border p-3">
        <p class="text-muted text-xs font-medium uppercase">Top contributors</p>
        <ol class="space-y-1">
          <li
            v-for="entry in leaderboard"
            :key="entry.userId"
            class="flex items-center justify-between text-xs"
          >
            <span class="text-highlighted truncate">
              {{ entry.rank }}. {{ entry.username ?? "Anonymous" }}
            </span>
            <span class="text-muted">{{ entry.reputation }} upvotes</span>
          </li>
        </ol>
        <p class="text-muted text-[10px]">Updated every 10 minutes.</p>
      </div>
    </template>
  </section>
</template>
