<script setup lang="ts">
export type AppIconName =
  | 'move' | 'flip' | 'grid' | 'focus' | 'redo'
  | 'search'
  | 'copy'
  | 'check'
  | 'trash'
  | 'download'
  | 'upload'
  | 'plus'
  | 'sparkle'
  | 'palette'
  | 'theme'
  | 'half'
  | 'sun'
  | 'moon'
  | 'more'
  | 'settings'
  | 'back'
  | 'close'
  | 'cart'
  | 'basket'
  | 'refresh'
  | 'edit'
  | 'folder'
  | 'layers'
  | 'eye'
  | 'eye-off'
  | 'undo'
  | 'external'
  | 'book'
  | 'key'
  | 'user'
  | 'logout'
  | 'chevron-down'
  | 'chevron-right'
  | 'chevron-left'
  | 'sliders'
  | 'crop'
  | 'archive'
  | 'shield'
  | 'box'
  | 'menu'
  | 'rows'
  | 'tiles'
  | 'send'
  | 'history'
  | 'devices'
  | 'calendar';

withDefaults(
  defineProps<{
    name: AppIconName;
    size?: number;
  }>(),
  { size: 15 },
);

const PATHS: Record<AppIconName, string> = {
  move:'<path d="M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4"/>',
  flip:'<path d="M12 2v20M9 5L2 18h7zM15 5l7 13h-7z"/>',
  grid:'<path d="M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18"/>',
  focus:'<path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6"/>',
  redo:'<path d="M17 8h4V4M21 8a8 8 0 1 0-2 9"/>',
  search:
    '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  copy:
    '<rect x="9" y="9" width="11" height="11"/><path d="M6 15H4V4h11v2"/>',
  check:
    '<path d="M4.5 12.5l5 5 10-10"/>',
  trash:
    '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l1 13h9l1-13"/><path d="M10 11v5.5M14 11v5.5"/>',
  download:
    '<path d="M12 4v11"/><path d="M7.5 11.5L12 16l4.5-4.5"/><path d="M4.5 19.5h15"/>',
  upload:
    '<path d="M12 16V5"/><path d="M7.5 9.5L12 5l4.5 4.5"/><path d="M4.5 19.5h15"/>',
  plus:
    '<path d="M12 5v14M5 12h14"/>',
  sparkle:
    '<path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" fill="currentColor" stroke="none"/>',
  palette:
    '<circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="10" r="1.2" fill="currentColor" stroke="none"/><circle cx="13" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="11.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="14.5" cy="15.5" r="1.4" fill="currentColor" stroke="none"/>',
  theme:
    '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none"/>',
  half:
    '<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 1 0-18z" fill="currentColor" stroke="none"/>',
  sun:
    '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon:
    '<path d="M19.5 14.2A7.8 7.8 0 0 1 9.8 4.5a7.8 7.8 0 1 0 9.7 9.7z"/>',
  more:
    '<circle cx="5.5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2M12 18.5v2M5.6 5.6l1.5 1.5M16.9 16.9l1.5 1.5M3.5 12h2M18.5 12h2M5.6 18.4l1.5-1.5M16.9 7.1l1.5-1.5"/>',
  back:
    '<path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/>',
  close:
    '<path d="M6 6l12 12M18 6L6 18"/>',
  cart:
    '<path d="M3.5 5h2.5l2 10h10.5l2-7.5H7.2"/><circle cx="10" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
  basket:
    '<path d="M2 9h20l-3 12H5z"/><path d="M6 9l4-6m8 6-4-6M9 13v4m6-4v4"/>',
  refresh:
    '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.5H15"/>',
  edit:
    '<path d="M15.5 4.5l4 4L9 19H5v-4L15.5 4.5z"/>',
  folder:
    '<path d="M3.5 6.5h6l2 2h9v10.5h-17z"/>',
  layers:
    '<path d="M12 4l8.5 4.5L12 13 3.5 8.5 12 4z"/><path d="M3.5 12.5L12 17l8.5-4.5"/><path d="M3.5 16.5L12 21l8.5-4.5"/>',
  eye:
    '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/>',
  'eye-off':
    '<path d="M3 3l18 18"/><path d="M10.6 5.9A9.8 9.8 0 0 1 12 5.8c6 0 9.5 6.2 9.5 6.2a17 17 0 0 1-3.3 4.1"/><path d="M6.3 6.3C3.9 8.1 2.5 12 2.5 12s3.5 6.2 9.5 6.2c1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  undo:
    '<path d="M7 8H3.5V4.5"/><path d="M4 8a8 8 0 1 1 2.2 8.8"/>',
  external:
    '<path d="M14 4.5h5.5V10"/><path d="M10.5 13.5L19.5 4.5"/><path d="M18 14v5.5H4.5V6H10"/>',
  book:
    '<path d="M4.5 5h6a2.5 2.5 0 0 1 2.5 2.5V19a2 2 0 0 0-2-2h-6.5V5z"/><path d="M19.5 5h-6A2.5 2.5 0 0 0 11 7.5V19a2 2 0 0 1 2-2h6.5V5z"/>',
  key:
    '<circle cx="8" cy="12" r="4"/><path d="M12 12h8.5"/><path d="M17 12v3M20 12v2.5"/>',
  user:
    '<circle cx="12" cy="8" r="3.5"/><path d="M5 19.5c.8-3.6 3.5-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  logout:
    '<path d="M10 4.5H5v15h5"/><path d="M14.5 8l4.5 4-4.5 4"/><path d="M9 12h10"/>',
  'chevron-down':
    '<path d="M6.5 9.5L12 15l5.5-5.5"/>',
  'chevron-right':
    '<path d="M9.5 6.5L15 12l-5.5 5.5"/>',
  'chevron-left':
    '<path d="M14.5 6.5L9 12l5.5 5.5"/>',
  sliders:
    '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="var(--bg)"/><circle cx="15" cy="12" r="2" fill="var(--bg)"/><circle cx="10" cy="17" r="2" fill="var(--bg)"/>',
  crop:
    '<path d="M7 3.5V17h13.5"/><path d="M3.5 7H17v13.5"/>',
  archive:
    '<rect x="3.5" y="4.5" width="17" height="4"/><path d="M5 8.5v11h14v-11"/><path d="M9.5 13h5"/>',
  shield:
    '<path d="M12 3.5l7.5 3v5.5c0 4.6-3.2 7.6-7.5 8.8-4.3-1.2-7.5-4.2-7.5-8.8V6.5l7.5-3z"/>',
  box:
    '<path d="M12 3.5l8 4.2v8.6l-8 4.2-8-4.2V7.7L12 3.5z"/><path d="M4 7.7l8 4.3 8-4.3"/><path d="M12 12v8.5"/>',
  menu:
    '<path d="M3 5h18M3 12h18M3 19h18"/>',
  rows:
    '<path d="M3 5h2m3 0h13M3 12h2m3 0h13M3 19h2m3 0h13"/>',
  tiles:
    '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
  send:
    '<path d="M12 21V3m-7 7 7-7 7 7"/>',
  history:
    '<path d="M3 10a9 9 0 1 1 1 7M3 4v6h6M12 7v5l3 2"/>',
  devices:
    '<rect x="3" y="4" width="14" height="10"/><path d="M7 18h6M10 14v4"/><rect x="16" y="10" width="5" height="9"/>',
  calendar:
    '<rect x="3.5" y="5" width="17" height="15.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
};
</script>

<template>
  <svg
    class="app-icon"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="square"
    stroke-linejoin="miter"
    aria-hidden="true"
    v-html="PATHS[name]"
  />
</template>

<style scoped>
.app-icon {
  display: inline-block;
  flex-shrink: 0;
  vertical-align: middle;
}
</style>
