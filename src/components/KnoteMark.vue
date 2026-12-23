<script setup lang="ts">
import { useId } from 'vue';

// The gradients need their own ids: the mark can be on screen more than once.
const id = useId();
</script>

<template>
  <svg class="knote-mark" viewBox="30 36 116 116" fill="none" aria-hidden="true">
    <defs>
      <linearGradient :id="id + '-body'" x1="82" y1="0" x2="144" y2="0" gradientUnits="userSpaceOnUse">
        <stop stop-color="#fff" /><stop offset=".45" stop-color="#ffd0d3" /><stop offset=".75" stop-color="#ff949a" /><stop offset="1" stop-color="#ff3542" />
      </linearGradient>
      <linearGradient :id="id + '-tail'" x1="112" y1="92" x2="124" y2="113" gradientUnits="userSpaceOnUse">
        <stop stop-color="#ff2430" /><stop offset=".3" stop-color="#fb2130" /><stop offset="1" stop-color="#b80a26" />
      </linearGradient>
      <mask :id="id + '-ink'" maskUnits="userSpaceOnUse" x="20" y="20" width="140" height="140">
        <path class="knote-mark-reveal" pathLength="1" d="M44 136 L92 60 C102 45 142 42 142 74 C142 100 118 100 90 116" stroke="#fff" stroke-width="42" />
      </mask>
    </defs>
    <g :mask="`url(#${id}-ink)`">
      <path :fill="`url(#${id}-tail)`" d="M143.4 74 C143.4 80 142 87 139.5 92 C135 103 131 108 124 110.5 C113 114 103 112.5 93.5 119 C93.5 108 98 100.5 106 97 C116 92.5 126 93.5 134 88.5 C139 85 141 80 141 74 Z" />
      <path :fill="`url(#${id}-body)`" d="M37.7 116.5 C39.5 111 43 106 45.5 102 L75 54.5 C82 44 90 40 103.5 40 C127 40 143.5 53 143.5 75 L141 75 C141 66 136 60 127.5 60 C119.5 60 114 64 109 71.5 L80 116 C75 124 71 130 65 135 C60 124 50 116.8 37.7 116.5 Z" />
    </g>
    <path fill="#fff" d="M37 121 C47 121.5 55.5 128 60 137.6 L40 147.3 C37 148.5 35 146.5 35 144 Z" />
  </svg>
</template>
