<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Check, Copy, FileText, Globe, Mail, Pencil, Phone, Unlink } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import { pageOf, shortAddress } from '@/domain/links';
import { openAddress, pageTitle } from '@/lib/open-link';

/** What a link leads to, and what can be done with it, next to its words. */
const props = defineProps<{ address: string; editable?: boolean }>();
const emit = defineEmits<{ edit: []; remove: []; close: [] }>();
const copied = ref(false);
watch(() => props.address, () => { copied.value = false; });
const page = computed(() => pageOf(props.address, window.location.origin));
const label = computed(() => page.value ? pageTitle(props.address) ?? 'Página que ya no está' : shortAddress(props.address));
const icon = computed(() => page.value ? FileText : /^mailto:/i.test(props.address) ? Mail : /^tel:/i.test(props.address) ? Phone : Globe);
function open(event: MouseEvent): void {
  openAddress(props.address, event.ctrlKey || event.metaKey);
  emit('close');
}
async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.address.startsWith('#') ? window.location.origin + '/' + props.address : props.address);
    copied.value = true;
  } catch { copied.value = false; }
}
</script>

<template>
  <div class="knote-link-card knote-editor-control" role="group" aria-label="Enlace" @pointerdown.stop>
    <Button variant="soft" color="neutral" size="sm" class="knote-link-card-address" :title="`Abrir ${label}`" @click="open"><Icon :icon="icon" size="sm" /><span>{{ label }}</span></Button>
    <Button variant="soft" color="neutral" size="sm" shape="fab" :aria-label="copied ? 'Enlace copiado' : 'Copiar enlace'" :title="copied ? 'Copiado' : 'Copiar enlace'" @click="copy"><Icon :icon="copied ? Check : Copy" size="sm" /></Button>
    <template v-if="editable">
      <Button variant="soft" color="neutral" size="sm" shape="fab" aria-label="Editar enlace y color" title="Editar enlace y color" @click="emit('edit')"><Icon :icon="Pencil" size="sm" /></Button>
      <Button variant="soft" color="neutral" size="sm" shape="fab" aria-label="Quitar enlace" title="Quitar enlace" @click="emit('remove')"><Icon :icon="Unlink" size="sm" /></Button>
    </template>
  </div>
</template>
