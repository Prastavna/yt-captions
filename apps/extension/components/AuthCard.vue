<script setup lang="ts">
import { useAuth } from "../composables/useAuth";
import { t } from "../lib/i18n";

const { session, loading, busy, error, signIn, signOut } = useAuth();
</script>

<template>
  <div class="border-default flex items-center justify-between gap-3 rounded-lg border p-3">
    <div class="min-w-0">
      <template v-if="session !== null">
        <p class="text-highlighted truncate text-sm font-medium">
          {{ session.user.username ?? t("auth.signedIn") }}
        </p>
        <p class="text-muted text-xs">{{ t("auth.signedInHint") }}</p>
      </template>
      <template v-else>
        <p class="text-highlighted text-sm font-medium">{{ t("auth.anonymous") }}</p>
        <p class="text-muted text-xs">{{ t("auth.anonymousHint") }}</p>
      </template>
    </div>

    <UButton
      v-if="session !== null"
      size="xs"
      color="neutral"
      variant="outline"
      class="shrink-0 whitespace-nowrap"
      :loading="busy"
      @click="signOut"
    >
      {{ t("auth.signOut") }}
    </UButton>
    <UButton
      v-else
      size="xs"
      class="shrink-0 whitespace-nowrap"
      :loading="busy || loading"
      @click="signIn"
    >
      {{ t("auth.signIn") }}
    </UButton>
  </div>
  <p v-if="error !== null" class="text-error mt-1 text-xs">{{ error }}</p>
</template>
