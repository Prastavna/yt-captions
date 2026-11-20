<script setup lang="ts">
withDefaults(defineProps<{ text?: string }>(), {
  text: "Community captions overlay",
});
</script>

<template>
  <div class="ytc-overlay">
    <p class="ytc-line">{{ text }}</p>
  </div>
</template>
