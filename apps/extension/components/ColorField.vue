<script setup lang="ts">
defineProps<{ label: string; modelValue: string }>();

const emit = defineEmits<{ "update:modelValue": [value: string] }>();

function onInput(event: Event): void {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    emit("update:modelValue", target.value);
  }
}
</script>

<template>
  <label class="flex items-center justify-between gap-3 py-1.5">
    <span class="text-default text-sm">{{ label }}</span>
    <span class="flex items-center gap-2">
      <span class="text-muted font-mono text-xs uppercase">
        {{ modelValue }}
      </span>
      <input
        type="color"
        :value="modelValue"
        class="border-default h-7 w-10 cursor-pointer rounded border bg-transparent p-0"
        @input="onInput"
      />
    </span>
  </label>
</template>
