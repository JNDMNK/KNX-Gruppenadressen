<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';

  // Die Startseite ist die Projektliste
  onMount(() => {
    void goto(`/projects${page.url.search}`, { replaceState: true });
  });
</script>
