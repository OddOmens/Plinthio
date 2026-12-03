<template>
  <!-- The page a TV sends people to (/link): sign that TV in with the code it shows. Reached
       signed in; the router sends anyone else to sign in first and brings them back. -->
  <div class="min-h-screen w-full max-w-md mx-auto px-4 sm:px-6 py-10 flex flex-col items-center justify-center gap-6 safe-top safe-bottom">
    <div class="flex flex-col items-center text-center gap-3">
      <AppLogo class="w-16 h-16" />
      <h1 class="text-2xl font-bold tracking-tight">{{ $t('link.title') }}</h1>
      <p class="text-sm text-muted-foreground leading-relaxed">{{ $t('link.intro') }}</p>
    </div>

    <div class="w-full bg-card border border-border rounded-2xl p-5 sm:p-6">
      <DeviceSignIn :initial-code="initialCode" />
    </div>

    <router-link to="/" class="text-xs text-muted-foreground hover:text-foreground transition">
      {{ $t('link.backTo', { server: customizationStore.serverName || 'Plinthio' }) }}
    </router-link>
  </div>
</template>

<script setup>
import { useRoute } from 'vue-router';
import AppLogo from '../components/AppLogo.vue';
import DeviceSignIn from '../components/DeviceSignIn.vue';
import { useCustomizationStore } from '../stores/customization';

const route = useRoute();
const customizationStore = useCustomizationStore();
const initialCode = typeof route.query.code === 'string' ? route.query.code : '';
</script>
