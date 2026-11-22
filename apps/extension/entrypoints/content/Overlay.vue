<script setup lang="ts">
import { computed } from "vue";
import { parseSettings } from "@yt-captions/shared";
import { captionStyle } from "../../lib/caption-style";
import { overlayState } from "../../lib/overlay-state";
import { settingsStorage } from "../../lib/settings";

const style = computed(() => {
  const base = captionStyle(overlayState.settings);

  // While the editor drawer is open it covers the right edge of the player.
  // Adding the overlap to the right padding keeps centered captions in the
  // middle of the visible video instead of underneath the drawer.
  if (overlayState.settings.position !== "custom" && overlayState.captionInsetRight > 0) {
    base.container.paddingRight = `calc(4% + ${overlayState.captionInsetRight}px)`;
  }

  return base;
});
const visible = computed(() => overlayState.settings.enabled && overlayState.text !== "");
const draggable = computed(() => overlayState.settings.position === "custom");

let dragPointerId: number | null = null;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function onPointerDown(event: PointerEvent): void {
  if (!draggable.value) return;
  const caption = event.currentTarget;
  if (!(caption instanceof HTMLElement)) return;
  dragPointerId = event.pointerId;
  try {
    caption.setPointerCapture(event.pointerId);
  } catch {
    // Synthetic/unsupported pointer ids must not break dragging.
  }
  event.preventDefault();
  event.stopPropagation();
}

function onPointerMove(event: PointerEvent): void {
  if (dragPointerId !== event.pointerId) return;
  const caption = event.currentTarget;
  if (!(caption instanceof HTMLElement)) return;
  const container = caption.parentElement;
  if (container === null) return;

  const rect = container.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  // Clamp by half the caption's size so the whole line stays inside the player.
  const captionRect = caption.getBoundingClientRect();
  const halfWidth = (captionRect.width / rect.width) * 50;
  const halfHeight = (captionRect.height / rect.height) * 50;

  overlayState.settings.customPosition.x = Math.round(
    clamp(((event.clientX - rect.left) / rect.width) * 100, halfWidth + 1, 99 - halfWidth),
  );
  overlayState.settings.customPosition.y = Math.round(
    clamp(((event.clientY - rect.top) / rect.height) * 100, halfHeight + 1, 99 - halfHeight),
  );
  event.preventDefault();
}

function onPointerUp(event: PointerEvent): void {
  if (dragPointerId !== event.pointerId) return;
  dragPointerId = null;

  const caption = event.currentTarget;
  if (caption instanceof HTMLElement && caption.hasPointerCapture(event.pointerId)) {
    caption.releasePointerCapture(event.pointerId);
  }
  void settingsStorage.setValue(parseSettings(overlayState.settings));
  event.stopPropagation();
}
</script>

<template>
  <div v-show="visible" class="ytc-overlay" :style="style.container">
    <div
      class="ytc-caption"
      :class="{ 'ytc-caption--draggable': draggable }"
      :style="style.line"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <p class="ytc-line" role="status" aria-live="polite" aria-atomic="true">
        {{ overlayState.text }}
      </p>
    </div>
    <p v-if="overlayState.hint" class="ytc-hint">{{ overlayState.hint }}</p>
  </div>
</template>
