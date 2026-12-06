<script lang="ts">
  import { DPT_LIST } from '@ga-planer/shared';
</script>

<!-- Gemeinsame Auswahlliste für alle DPT-Felder einer Seite (Suche nach ID und Bezeichnung) -->
<datalist id="gap-dpt-list">
  {#each DPT_LIST as d (d.id)}
    <option value={d.id}>{d.name} ({d.size})</option>
  {/each}
</datalist>
