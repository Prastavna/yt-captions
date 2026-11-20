<script setup lang="ts">
import { computed } from "vue";
import { captionStyle } from "../../lib/caption-style";
import { overlayState } from "../../lib/overlay-state";

defineProps<{ text: string }>();

const style = computed(() => captionStyle(overlayState.settings));
</script>

<template>
  <div v-if="overlayState.settings.enabled" class="ytc-overlay" :style="style.container">
    <div class="ytc-caption" :style="style.line">
      <p class="ytc-line">{{ text }}</p>
    </div>
  </div>
</template>
