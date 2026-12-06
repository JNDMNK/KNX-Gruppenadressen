<script lang="ts">
  import type { TemplateIcon } from '@ga-planer/shared';

  const paths: Record<TemplateIcon, string> = {
    light:
      'M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3z',
    dimmer: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 3v18M12 7h5M12 11h7M12 15h6',
    blind: 'M4 4h16M5 4v14M19 4v14M5 8h14M5 12h14M5 16h14M12 18v3',
    heating: 'M6 20V8a2 2 0 014 0v12M14 20V8a2 2 0 014 0v12M4 20h16M6 12h4M14 12h4',
    socket: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9 10v3M15 10v3M10 17h4',
    sensor:
      'M12 12a2 2 0 100-4 2 2 0 000 4zM7.8 14.2a6 6 0 010-8.4M16.2 5.8a6 6 0 010 8.4M5 17a10 10 0 010-14M19 3a10 10 0 010 14M12 12v9',
    scene: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z',
    window: 'M4 3h16v18H4zM12 3v18M4 12h16',
    fan: 'M12 12m-2 0a2 2 0 104 0 2 2 0 10-4 0M12 10c0-4 1-7 4-7s3 4-4 7M14 12c4 0 7 1 7 4s-4 3-7-4M12 14c0 4-1 7-4 7s-3-4 4-7M10 12c-4 0-7-1-7-4s4-3 7 4',
    meter: 'M4 4h16v16H4zM8 9h8M8 13h3M13 13h3M8 16h8',
    generic: 'M4 6h16M4 12h16M4 18h10',
  };
  let { name, size = 20 }: { name: string; size?: number } = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  <path d={paths[name as TemplateIcon] ?? paths.generic} />
</svg>
