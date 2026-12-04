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
