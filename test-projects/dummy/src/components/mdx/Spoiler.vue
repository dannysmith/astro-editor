<script setup>
// Hides its content until the reader asks to see it
defineProps({
  label: { type: String, default: 'Show the answer' },
})
</script>

<template>
  <details class="spoiler">
    <summary>{{ label }}</summary>
    <slot />
  </details>
</template>

<style scoped>
.spoiler {
  margin: 1.5rem 0;
  padding: 0.75rem 1rem;
  background: var(--surface);
  border-radius: 6px;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
</style>
