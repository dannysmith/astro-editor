<script lang="ts">
  // A quick reader poll. Votes stay in the browser
  let { question, options }: { question: string; options: string[] } = $props()
  let choice: string | undefined = $state()
</script>

<fieldset class="poll">
  <legend>{question}</legend>
  {#each options as option (option)}
    <label>
      <input type="radio" name={question} value={option} bind:group={choice} />
      {option}
    </label>
  {/each}
  {#if choice}
    <p>Thanks! You picked <strong>{choice}</strong>.</p>
  {/if}
</fieldset>

<style>
  .poll {
    margin: 1.5rem 0;
    padding: 1rem;
    border: 1px solid var(--border);
    border-radius: 8px;
  }
  legend {
    font-weight: 600;
    padding: 0 0.25rem;
  }
  label {
    display: block;
    padding: 0.25rem 0;
  }
</style>
