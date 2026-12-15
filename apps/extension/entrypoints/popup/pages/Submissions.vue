<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import {
  languageLabel,
  type CaptionSegment,
  type CaptionStatus,
  type CaptionSummary,
} from "@yt-captions/shared";
import { browser } from "wxt/browser";
import AuthCard from "../../../components/AuthCard.vue";
import { useAuth } from "../../../composables/useAuth";
import { useCurrentVideo } from "../../../composables/useCurrentVideo";
import { apiRequest } from "../../../lib/api-client";
import { saveDraft } from "../../../lib/drafts";
import { t } from "../../../lib/i18n";
import { openEditorInActiveTab } from "../../../lib/open-editor";
import { deleteSubmission, listAllSubmissions } from "../../../lib/submissions";
import type { LocalSubmission } from "../../../lib/submission-model";

const { videoId } = useCurrentVideo();
const { session } = useAuth();

const captions = ref<CaptionSummary[]>([]);
const localOnly = ref<LocalSubmission[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);
const filter = ref<"all" | CaptionStatus>("all");
const busy = ref<string | null>(null);
let loadGeneration = 0;

const filterItems = [
  { label: "All", value: "all" },
  { label: "Pending", value: "pending" },
  { label: "Published", value: "published" },
  { label: "Hidden", value: "hidden" },
];

function statusColor(status: CaptionStatus): "success" | "warning" | "error" | "neutral" {
  if (status === "published") return "success";
  if (status === "pending") return "warning";
  if (status === "hidden") return "error";
  return "neutral";
}

async function load(): Promise<void> {
  const generation = ++loadGeneration;
  loading.value = true;
  error.value = null;

  const [own, local] = await Promise.all([
    apiRequest<{ captions: CaptionSummary[] }>("/v1/me/submissions"),
    listAllSubmissions(),
  ]);
  if (generation !== loadGeneration) return;

  if (own.ok) {
    captions.value = own.data.captions;
  } else {
    captions.value = [];
    error.value = own.error.error;
  }

  localOnly.value = local.filter((item) => !item.synced);
  loading.value = false;
}

async function syncNow(): Promise<void> {
  busy.value = "sync";
  const result = (await browser.runtime.sendMessage({ type: "ytc:sync" })) as
    | { ok: true; synced: number; failed: number }
    | undefined;
  busy.value = null;
  notice.value =
    result === undefined
      ? "Could not reach the extension worker."
      : `Synced ${result.synced}, ${result.failed} still pending.`;
  await load();
}

async function edit(caption: CaptionSummary): Promise<void> {
  if (videoId.value !== caption.videoId) {
    window.open(`https://www.youtube.com/watch?v=${caption.videoId}`, "_blank");
    return;
  }

  busy.value = caption.id;
  const detail = await apiRequest<{
    caption: CaptionSummary & { segments: CaptionSegment[] };
  }>(`/v1/captions/${caption.id}`);
  busy.value = null;

  if (!detail.ok) {
    error.value = detail.error.error;
    return;
  }

  await saveDraft({
    videoId: caption.videoId,
    language: caption.language,
    title: caption.title ?? "",
    lines: detail.data.caption.segments.map((segment) => ({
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

async function editLocal(item: LocalSubmission): Promise<void> {
  if (videoId.value !== item.videoId) {
    window.open(`https://www.youtube.com/watch?v=${item.videoId}`, "_blank");
    return;
  }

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

async function remove(caption: CaptionSummary): Promise<void> {
  if (!window.confirm("Delete this submission? This cannot be undone.")) return;
  busy.value = caption.id;
  const result = await apiRequest(`/v1/captions/${caption.id}`, { method: "DELETE" });
  busy.value = null;

  if (!result.ok) {
    error.value = result.error.error;
    return;
  }

  captions.value = captions.value.filter((item) => item.id !== caption.id);
  await deleteSubmission(caption.id);
  notice.value = "Submission deleted.";
}

async function discardLocal(item: LocalSubmission): Promise<void> {
  if (!window.confirm("Discard this device-only submission?")) return;
  await deleteSubmission(item.id);
  localOnly.value = localOnly.value.filter((entry) => entry.id !== item.id);
}

const visible = () =>
  filter.value === "all"
    ? captions.value
    : captions.value.filter((item) => item.status === filter.value);

onMounted(load);
watch([session, videoId], () => {
  captions.value = [];
  void load();
});
</script>

<template>
  <section class="space-y-4 p-4">
    <header class="space-y-1">
      <h1 class="text-highlighted text-lg font-semibold">{{ t("mine.title") }}</h1>
      <p class="text-muted text-sm">{{ t("mine.subtitle") }}</p>
    </header>

    <AuthCard />
    <p v-if="notice !== null" class="text-success text-xs">{{ notice }}</p>
    <p v-if="error !== null" class="text-error text-xs">{{ error }}</p>

    <USelect v-model="filter" :items="filterItems" size="sm" class="w-full" />

    <div v-if="loading" class="text-muted py-6 text-center text-sm">
      {{ t("mine.loading") }}
    </div>

    <div
      v-else-if="captions.length === 0 && localOnly.length === 0"
      class="border-default rounded-lg border border-dashed p-5 text-center"
    >
      <p class="text-muted text-sm">{{ t("mine.empty") }}</p>
      <p class="text-muted mt-1 text-xs">{{ t("mine.emptyHint") }}</p>
    </div>

    <template v-else>
      <ul class="space-y-2">
        <li
          v-for="item in visible()"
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
                {{ item.upvotes - item.downvotes }} score
              </p>
              <a
                class="text-muted hover:text-highlighted text-[11px] underline"
                :href="`https://www.youtube.com/watch?v=${item.videoId}`"
                target="_blank"
                rel="noreferrer"
              >
                {{ item.videoId }}
              </a>
            </div>
            <UBadge :color="statusColor(item.status)" size="sm" variant="soft">
              {{ item.status }}
            </UBadge>
          </div>

          <div class="flex gap-1.5">
            <UButton size="xs" color="neutral" variant="outline" @click="edit(item)">
              {{ videoId === item.videoId ? "Edit in editor" : "Open video" }}
            </UButton>
            <UButton
              size="xs"
              color="error"
              variant="ghost"
              :loading="busy === item.id"
              @click="remove(item)"
            >
              Delete
            </UButton>
          </div>
        </li>
      </ul>

      <div v-if="localOnly.length > 0" class="space-y-2">
        <div class="flex items-center justify-between">
          <p class="text-warning text-xs font-medium uppercase">Waiting to sync</p>
          <UButton size="xs" variant="outline" :loading="busy === 'sync'" @click="syncNow">
            Sync now
          </UButton>
        </div>
        <ul class="space-y-2">
          <li
            v-for="item in localOnly"
            :key="item.id"
            class="border-warning/40 space-y-2 rounded-lg border p-3"
          >
            <div class="min-w-0">
              <p class="text-highlighted truncate text-sm font-medium">
                {{ item.title || "Untitled caption" }}
              </p>
              <p class="text-muted text-xs">
                {{ languageLabel(item.language) }} · {{ item.segments.length }} lines · on this
                device
              </p>
            </div>
            <div class="flex gap-1.5">
              <UButton size="xs" color="neutral" variant="outline" @click="editLocal(item)">
                {{ videoId === item.videoId ? "Edit in editor" : "Open video" }}
              </UButton>
              <UButton size="xs" color="error" variant="ghost" @click="discardLocal(item)">
                Discard
              </UButton>
            </div>
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>
