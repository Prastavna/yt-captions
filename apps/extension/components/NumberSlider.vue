<script setup lang="ts">
defineProps<{
  label: string;
  modelValue: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
}>();

const emit = defineEmits<{ "update:modelValue": [value: number] }>();

function onUpdate(value: number | number[] | undefined): void {
  const next = Array.isArray(value) ? value[0] : value;
  if (typeof next === "number" && Number.isFinite(next)) {
    emit("update:modelValue", next);
  }
}
</script>

<template>
  <div class="space-y-1.5 py-1.5">
    <div class="flex items-center justify-between text-sm">
      <span class="text-default">{{ label }}</span>
      <span class="text-muted tabular-nums"> {{ modelValue }}{{ suffix ?? "" }} </span>
    </div>
    <USlider
      :model-value="modelValue"
      :min="min"
      :max="max"
      :step="step ?? 1"
      size="sm"
      @update:model-value="onUpdate"
    />
  </div>
</template>
