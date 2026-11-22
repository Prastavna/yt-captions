<script setup lang="ts">
import { t } from "../../lib/i18n";

const tabs = [
  { to: "/submit", label: t("nav.submit") },
  { to: "/browse", label: t("nav.browse") },
  { to: "/submissions", label: t("nav.mine") },
  { to: "/settings", label: t("nav.settings") },
];
</script>

<template>
  <UApp>
    <div class="bg-default flex h-[560px] w-[380px] flex-col">
      <nav class="border-default flex gap-1 border-b p-2" aria-label="Extension sections">
        <RouterLink
          v-for="tab in tabs"
          :key="tab.to"
          :to="tab.to"
          class="text-muted hover:bg-elevated flex-1 rounded-md px-2 py-1.5 text-center text-sm font-medium"
          active-class="bg-elevated text-highlighted"
        >
          {{ tab.label }}
        </RouterLink>
      </nav>
      <main class="flex-1 overflow-y-auto">
        <RouterView />
      </main>
    </div>
  </UApp>
</template>
