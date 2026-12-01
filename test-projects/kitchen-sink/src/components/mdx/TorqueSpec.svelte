<script lang="ts">
  // How tight to do up a bolt. Props from an interface with defaults, where
  // Poll types them inline
  interface Props {
    bolt: string
    torque: number
    unit?: 'Nm' | 'in-lb'
    /** Whether it needs a torque wrench rather than a feel */
    critical?: boolean
  }

  let { bolt, torque, unit = 'Nm', critical = false }: Props = $props()
</script>

<p class="torque">
  <strong>{bolt}</strong>: {torque} {unit}
  {#if critical}(use a torque wrench){/if}
</p>
