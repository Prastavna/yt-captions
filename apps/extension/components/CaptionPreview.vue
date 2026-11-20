<script setup lang="ts">
import { computed } from "vue";
import type { Settings } from "@yt-captions/shared";
import { captionStyle } from "../lib/caption-style";
import "../styles/caption.css";

const props = withDefaults(defineProps<{ settings: Settings; text?: string; scale?: number }>(), {
  text: "We're no strangers to love",
  scale: 0.62,
});

const style = computed(() => captionStyle(props.settings, props.scale));
</script>

<template>
  <div class="preview-stage">
    <div class="ytc-overlay" :style="style.container">
      <div class="ytc-caption" :style="style.line">
        <p class="ytc-line">{{ text }}</p>
      </div>
    </div>
    <div class="preview-controls" aria-hidden="true" />
  </div>
</template>

<style scoped>
.preview-stage {
  position: relative;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  background: radial-gradient(120% 120% at 20% 0%, #2c2c38 0%, #16161c 55%, #0a0a0d 100%);
}

.preview-controls {
  position: absolute;
  inset: auto 0 0;
  height: 14%;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.55), transparent);
  pointer-events: none;
}
</style>
