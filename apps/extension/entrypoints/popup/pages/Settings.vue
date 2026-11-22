<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import {
  CAPTION_POSITIONS,
  LANGUAGES,
  SETTINGS_PRESETS,
  type CaptionPosition,
  type SettingsPreset,
} from "@yt-captions/shared";
import CaptionPreview from "../../../components/CaptionPreview.vue";
import ColorField from "../../../components/ColorField.vue";
import NumberSlider from "../../../components/NumberSlider.vue";
import { useSettings } from "../../../composables/useSettings";
import { apiUrl } from "../../../lib/api-config";
import { clearErrors, readErrors, type ErrorEntry } from "../../../lib/error-log";
import { t } from "../../../lib/i18n";

const { settings, usePreset, reset } = useSettings();

const diagnostics = ref<ErrorEntry[]>([]);

onMounted(async () => {
  diagnostics.value = await readErrors();
});

async function clearDiagnostics(): Promise<void> {
  await clearErrors();
  diagnostics.value = [];
}

const languageItems = [
  { label: "Auto (video)", value: "auto" },
  ...LANGUAGES.map((language) => ({
    label: language.label,
    value: language.code,
  })),
];

const language = computed({
  get: () => settings.value.defaultLanguage ?? "auto",
  set: (value: string) => {
    settings.value.defaultLanguage = value === "auto" ? null : value;
  },
});

const positionItems = [
  { label: "Bottom center", value: "bottom" },
  { label: "Above player controls", value: "above-controls" },
  { label: "Top", value: "top" },
  { label: "Custom", value: "custom" },
];

const position = computed<CaptionPosition>({
  get: () => settings.value.position,
  set: (value) => {
    settings.value.position = CAPTION_POSITIONS.includes(value) ? value : "bottom";
  },
});

const weightItems = [
  { label: "Regular", value: "400" },
  { label: "Medium", value: "500" },
  { label: "Semibold", value: "600" },
  { label: "Bold", value: "700" },
  { label: "Extra bold", value: "800" },
];

const weight = computed({
  get: () => String(settings.value.style.weight),
  set: (value: string) => {
    settings.value.style.weight = Number(value);
  },
});

function onPreset(preset: SettingsPreset): void {
  usePreset(preset);
}
</script>

<template>
  <section class="space-y-5 p-4">
    <header class="space-y-1">
      <h1 class="text-highlighted text-lg font-semibold">{{ t("settings.title") }}</h1>
      <p class="text-muted text-sm">{{ t("settings.subtitle") }}</p>
    </header>

    <CaptionPreview :settings="settings" />

    <div class="space-y-2">
      <p class="text-muted text-xs font-medium uppercase">Presets</p>
      <div class="flex flex-wrap gap-2">
        <UButton
          v-for="preset in SETTINGS_PRESETS"
          :key="preset.id"
          size="xs"
          variant="soft"
          color="neutral"
          :title="preset.description"
          @click="onPreset(preset)"
        >
          {{ preset.label }}
        </UButton>
        <UButton size="xs" variant="ghost" color="neutral" @click="reset"> Reset </UButton>
      </div>
    </div>

    <div class="border-default divide-default divide-y rounded-lg border px-3">
      <NumberSlider
        v-model="settings.style.fontSize"
        label="Font size"
        :min="16"
        :max="64"
        suffix=" px"
      />
      <NumberSlider
        v-model="settings.style.maxWidth"
        label="Max width"
        :min="40"
        :max="100"
        suffix="%"
      />
      <NumberSlider
        v-model="settings.style.bgOpacity"
        label="Background opacity"
        :min="0"
        :max="100"
        suffix="%"
      />
      <NumberSlider
        v-model="settings.style.radius"
        label="Corner radius"
        :min="0"
        :max="32"
        suffix=" px"
      />
      <NumberSlider
        v-model="settings.style.padding"
        label="Padding"
        :min="0"
        :max="40"
        suffix=" px"
      />
      <NumberSlider
        v-model="settings.style.lineGap"
        label="Line gap"
        :min="0"
        :max="40"
        suffix=" px"
      />
    </div>

    <div class="border-default divide-default divide-y rounded-lg border px-3">
      <ColorField v-model="settings.style.color" label="Text color" />
      <ColorField v-model="settings.style.background" label="Background" />
      <div class="flex items-center justify-between gap-3 py-2">
        <span class="text-default text-sm">Weight</span>
        <USelect v-model="weight" :items="weightItems" size="sm" class="w-32" />
      </div>
      <div class="flex items-center justify-between gap-3 py-2">
        <span class="text-default text-sm">Text shadow</span>
        <USwitch v-model="settings.style.textShadow" size="sm" />
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-muted text-xs font-medium uppercase">Position</p>
      <USelect v-model="position" :items="positionItems" size="sm" class="w-full" />
      <div
        v-if="settings.position === 'custom'"
        class="border-default divide-default divide-y rounded-lg border px-3"
      >
        <NumberSlider
          v-model="settings.customPosition.x"
          label="Horizontal"
          :min="0"
          :max="100"
          suffix="%"
        />
        <NumberSlider
          v-model="settings.customPosition.y"
          label="Vertical"
          :min="0"
          :max="100"
          suffix="%"
        />
      </div>
      <NumberSlider
        v-model="settings.syncOffsetMs"
        label="Sync offset"
        :min="-3000"
        :max="3000"
        :step="50"
        suffix=" ms"
      />
      <p class="text-muted text-xs">
        Positive values delay captions; negative values show them earlier.
      </p>
    </div>

    <div class="space-y-3">
      <p class="text-muted text-xs font-medium uppercase">Playback</p>
      <div class="flex items-center justify-between gap-3">
        <span class="text-default text-sm">Default language</span>
        <USelect v-model="language" :items="languageItems" size="sm" class="w-44" />
      </div>
      <div class="flex items-center justify-between gap-3">
        <span class="text-default text-sm">Show captions</span>
        <USwitch v-model="settings.enabled" size="sm" />
      </div>
      <div class="flex items-center justify-between gap-3">
        <span class="text-default text-sm">Hide YouTube captions</span>
        <USwitch v-model="settings.hideNativeCaptions" size="sm" />
      </div>
      <div class="flex items-center justify-between gap-3">
        <span class="text-default text-sm">Ask when several captions exist</span>
        <USwitch v-model="settings.showPickerOnMultiple" size="sm" />
      </div>
    </div>

    <div class="space-y-2">
      <p class="text-muted text-xs font-medium uppercase">Diagnostics</p>
      <div class="border-default space-y-2 rounded-lg border p-3">
        <p v-if="diagnostics.length === 0" class="text-muted text-xs">No recent errors.</p>
        <ul v-else class="space-y-1">
          <li v-for="entry in diagnostics.slice(0, 5)" :key="entry.at" class="text-xs">
            <span class="text-error font-mono">{{ entry.code }}</span>
            <span class="text-muted"> · {{ new Date(entry.at).toLocaleString() }}</span>
            <p class="text-default truncate">{{ entry.message }}</p>
          </li>
        </ul>
        <p class="text-muted text-[10px]">
          Stored only on this device, never uploaded. Last {{ diagnostics.length }} entries.
        </p>
        <UButton
          v-if="diagnostics.length > 0"
          size="xs"
          color="neutral"
          variant="outline"
          @click="clearDiagnostics"
        >
          Clear log
        </UButton>
      </div>
    </div>

    <footer class="border-default text-muted flex flex-wrap gap-x-3 gap-y-1 border-t pt-3 text-xs">
      <a class="hover:text-highlighted underline" :href="apiUrl('/privacy')" target="_blank">
        Privacy
      </a>
      <a class="hover:text-highlighted underline" :href="apiUrl('/terms')" target="_blank">Terms</a>
      <a class="hover:text-highlighted underline" :href="apiUrl('/dmca')" target="_blank">
        Copyright / takedown
      </a>
      <span class="w-full text-[10px]">YT Captions · not affiliated with YouTube</span>
    </footer>
  </section>
</template>
