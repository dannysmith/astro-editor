<script setup lang="ts">
// A gear's ratio and how far one turn of the pedals goes. Type-based props with
// withDefaults, where Spoiler uses runtime defineProps
const props = withDefaults(
  defineProps<{
    chainring: number
    sprocket: number
    wheel?: '700c' | '650b' | '26in'
  }>(),
  { wheel: '700c' }
)

const circumference = { '700c': 2.1, '650b': 2.07, '26in': 2.05 }[props.wheel]
const ratio = props.chainring / props.sprocket
</script>

<template>
  <p class="gear-ratio">
    {{ chainring }}×{{ sprocket }} on {{ wheel }}: ratio {{ ratio.toFixed(2) }},
    {{ (ratio * circumference).toFixed(1) }} m per turn
  </p>
</template>
