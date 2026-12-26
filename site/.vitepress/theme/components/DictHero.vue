<script setup>
import { useI18n } from '../lib/bilingual.mjs';
const { t } = useI18n();
</script>

<template>
  <div class="dict-hero">
    <img class="dict-hero-logo" src="/icons/huph-logo.png" alt="Trường Đại học Y tế Công cộng · Hanoi University of Public Health" width="54" height="54" />
    <div class="dict-hero-text">
      <h1>{{ t.heroTitle }}</h1>
      <p class="dict-tagline">{{ t.heroTag }}</p>
    </div>
  </div>
</template>
