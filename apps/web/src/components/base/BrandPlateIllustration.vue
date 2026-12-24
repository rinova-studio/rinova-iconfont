<script setup lang="ts">
import { useId } from 'vue';

const uid = useId();
const etchId = `etch-${uid}`;
const sheetId = `sheet-${uid}`;
const ticksId = `ticks-${uid}`;
</script>

<template>
  <svg class="brand-plate" viewBox="0 0 500 260" aria-label="活字 R 分层制版图" role="img">
    <defs>
      <pattern
        :id="etchId"
        width="6"
        height="6"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(32)"
      >
        <path stroke="currentColor" opacity=".52" d="M0 0V6" />
      </pattern>
      <path :id="sheetId" d="M102 85 246 17 390 85 246 153Z" />
      <g :id="ticksId"><path d="M0-5V5M-5 0H5" /></g>
    </defs>
    <g stroke="currentColor" fill="none" opacity=".45">
      <path
        d="M12 125H487M246 2V256M65 67l360 170M65 237 425 67M65 147 425 317M65 147 425-23"
        stroke-dasharray="3 5"
      />
      <use :href="`#${ticksId}`" x="48" y="45" />
      <use :href="`#${ticksId}`" x="452" y="45" />
      <use :href="`#${ticksId}`" x="48" y="215" />
      <use :href="`#${ticksId}`" x="452" y="215" />
      <path d="M102 85v80m144-148v80m144-12v80m-144-12v80" stroke-dasharray="3 3" />
    </g>
    <g fill="currentColor" font-family="Menlo, monospace" font-size="10">
      <text x="40" y="109">24 × 24</text>
      <text x="410" y="76">R / 01</text>
      <text x="410" y="156">+ 1.75</text>
    </g>
    <g stroke="currentColor">
      <use :href="`#${sheetId}`" y="80" :fill="`url(#${etchId})`" />
      <use :href="`#${sheetId}`" y="40" fill="var(--soft)" fill-opacity=".88" />
      <path fill="none" stroke-dasharray="3 3" d="M102 125h288M174 91l144 68m-144 0 144-68" />
    </g>
    <g class="plate-die">
      <path fill="var(--deep)" d="M102 85v9l144 68 144-68v-9z" />
      <use :href="`#${sheetId}`" fill="currentColor" />
      <g transform="matrix(3.85 -1.82 3.85 1.82 146 85)" fill="var(--bg)">
        <path d="M1 1H7V25H1ZM9 1H18V7H9ZM9 12H18V18H9ZM9 20H18L25 25H15Z" />
        <path d="M20 1H25V18H20Z" opacity=".68" />
      </g>
    </g>
    <g stroke="currentColor" fill="var(--bg)">
      <circle cx="102" cy="85" r="3" />
      <circle cx="390" cy="85" r="3" />
      <circle cx="246" cy="233" r="3" />
    </g>
  </svg>
</template>

<style scoped>
.brand-plate {
  display: block;
  width: 100%;
  max-width: 480px;
  height: auto;
  color: var(--accent);
}

.plate-die {
  animation: plate-press 1.5s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

@keyframes plate-press {
  0% {
    transform: translateY(48px);
    opacity: 0.3;
  }
  60% {
    transform: translateY(-4px);
  }
  100% {
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .plate-die {
    animation: none;
  }
}
</style>
