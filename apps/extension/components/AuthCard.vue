<script setup lang="ts">
import { useAuth } from "../composables/useAuth";

const { session, loading, busy, error, signIn, signOut } = useAuth();
</script>

<template>
  <div class="border-default flex items-center justify-between gap-3 rounded-lg border p-3">
    <div class="min-w-0">
      <template v-if="session !== null">
        <p class="text-highlighted truncate text-sm font-medium">
          {{ session.user.username ?? "Google account" }}
        </p>
        <p class="text-muted text-xs">Signed in · captions publish without review</p>
      </template>
      <template v-else>
        <p class="text-highlighted text-sm font-medium">Browsing anonymously</p>
        <p class="text-muted text-xs">Sign in to publish without review and keep credit.</p>
      </template>
    </div>

    <UButton
      v-if="session !== null"
      size="xs"
      color="neutral"
      variant="outline"
      :loading="busy"
      @click="signOut"
    >
      Sign out
    </UButton>
    <UButton v-else size="xs" :loading="busy || loading" @click="signIn"> Sign in </UButton>
  </div>
  <p v-if="error !== null" class="text-error mt-1 text-xs">{{ error }}</p>
</template>
