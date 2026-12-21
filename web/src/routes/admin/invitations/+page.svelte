<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';

  // Einladungen stehen jetzt im Reiter „Nutzer“
  onMount(() => void goto('/admin/users#invite', { replaceState: true }));
</script>
