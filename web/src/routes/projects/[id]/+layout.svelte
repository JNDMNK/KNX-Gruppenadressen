<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';

  let { children }: { children: Snippet } = $props();
</script>

<!-- Beim Wechsel auf ein anderes Projekt (z. B. nach dem Duplizieren) die Seite neu aufbauen -->
{#key page.params.id}
  {@render children()}
{/key}
