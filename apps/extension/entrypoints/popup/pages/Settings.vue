<script setup lang="ts">
import { computed } from "vue";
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

const { settings, usePreset, reset } = useSettings();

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
      <h1 class="text-highlighted text-lg font-semibold">Settings</h1>
      <p class="text-muted text-sm">
        Changes apply to the overlay immediately and sync across devices.
      </p>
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
  </section>
</template>
