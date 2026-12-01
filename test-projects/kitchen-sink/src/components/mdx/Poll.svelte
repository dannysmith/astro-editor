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
