<script setup lang="ts">
import Icon from '@/components/ui/Icon.vue';
import EntryImage from '@/components/workspace/database/EntryImage.vue';
import type { Piece } from '@/domain/components/catalog';
import RichText from './RichText.vue';
import { iconOf, linkTarget, tint } from './tools';

defineOptions({ name: 'PieceView' });
defineProps<{ pieces: readonly Piece[]; token?: string }>();
const holders = new Set(['row', 'column', 'grid', 'box']);
const share = (item: Piece) => Math.min(100, Math.max(0, (item.value ?? 0) / (item.max ?? 100) * 100));
</script>

<template>
  <template v-for="(item, index) in pieces" :key="index">
    <div
      v-if="holders.has(item.piece)" class="knote-piece" :data-piece="item.piece" :data-align="item.align" :data-size="item.size" :data-tinted="item.color ? '' : undefined"
      :style="{ ...tint(item.color), '--columns': item.columns ?? 2, flexGrow: item.grow }"
    ><PieceView :pieces="item.children ?? []" :token="token" /></div>
    <hr v-else-if="item.piece === 'divider'" class="knote-piece" data-piece="divider">
    <EntryImage v-else-if="item.piece === 'image' && item.image" class="knote-piece" data-piece="image" :source="item.image" :alt="item.text" :token="token" :data-size="item.size" />
    <span v-else-if="item.piece === 'icon'" class="knote-piece" data-piece="icon" :data-size="item.size" :style="tint(item.color)"><Icon v-if="iconOf(item.icon)" :icon="iconOf(item.icon)!" /></span>
    <span v-else-if="item.piece === 'bar'" class="knote-piece knote-c-bar" data-piece="bar" role="img" :aria-label="`${item.text ?? 'Avance'}: ${Math.round(share(item))} %`" :style="{ ...tint(item.color), '--share': share(item) + '%', flexGrow: item.grow }" />
    <a v-else-if="item.piece === 'button' && item.url" class="knote-c-button" data-style="soft" :style="tint(item.color)" v-bind="linkTarget(item.url)"><Icon v-if="iconOf(item.icon)" :icon="iconOf(item.icon)!" size="sm" />{{ item.text }}</a>
    <span v-else-if="item.piece === 'badge'" class="knote-c-pill" :style="tint(item.color)"><Icon v-if="iconOf(item.icon)" :icon="iconOf(item.icon)!" size="xs" />{{ item.text }}</span>
    <RichText v-else class="knote-piece" :data-piece="item.piece" :data-size="item.size" :data-align="item.align" :data-colored="item.color ? '' : undefined" :style="{ ...tint(item.color), flexGrow: item.grow }" :text="item.text" :block="item.piece === 'text'" />
  </template>
</template>
