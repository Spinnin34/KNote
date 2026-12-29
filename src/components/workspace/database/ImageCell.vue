<script setup lang="ts">
import { ref } from 'vue';
import { ImagePlus, Trash2, Upload } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import Input from '@/components/ui/Input.vue';
import Popup from '@/components/ui/Popup.vue';
import { storeEntryImage } from '@/lib/entry-images';
import EntryImage from './EntryImage.vue';

const props = defineProps<{ id: string; label: string; value: string }>();
const emit = defineEmits<{ change: [value: string] }>();
const address = ref('');
const problem = ref('');
const working = ref(false);
const picker = ref<HTMLInputElement | null>(null);

async function store(file: Blob | undefined, close: () => void): Promise<void> {
  if (!file) return;
  working.value = true;
  problem.value = '';
  try { emit('change', await storeEntryImage(file)); close(); }
  catch (error) { problem.value = error instanceof Error ? error.message : 'No se pudo guardar la imagen.'; }
  finally { working.value = false; if (picker.value) picker.value.value = ''; }
}
function link(close: () => void): void {
  const value = address.value.trim();
  if (!/^https:\/\/\S+\.\S+/i.test(value)) { problem.value = 'Escribe una dirección que empiece por https://'; return; }
  emit('change', value);
  address.value = problem.value = '';
  close();
}
</script>

<template>
  <Popup :id="id" :label="label" align="start" size="sm" class="knote-image-panel" :side-offset="4">
    <template #trigger>
      <span class="sr-only">{{ label }}</span>
      <span class="knote-image-thumb" :data-empty="!value || undefined"><EntryImage v-if="value" :source="value" /><Icon v-else :icon="ImagePlus" size="sm" /></span>
    </template>
    <template #default="{ close }">
      <div class="knote-image-options" @paste="store([...($event.clipboardData?.files ?? [])].find((file) => file.type.startsWith('image/')), close)">
        <div v-if="props.value" class="knote-image-preview"><EntryImage :source="props.value" /></div>
        <Button variant="soft" color="neutral" size="sm" :prefix-icon="Upload" :loading="working" @click="picker?.click()">Subir imagen</Button>
        <input ref="picker" type="file" accept="image/*" hidden @change="store(($event.target as HTMLInputElement).files?.[0], close)" />
        <form @submit.prevent="link(close)">
          <Input :id="id + '-address'" v-model="address" label="O pega su dirección" placeholder="https://…" size="sm" :status="problem ? 'unvalidated' : 'default'" :status-message="problem" />
          <Button v-if="address.trim()" type="submit" size="sm">Usar</Button>
        </form>
        <Button v-if="props.value" variant="soft" color="destructive" size="sm" :prefix-icon="Trash2" @click="emit('change', ''); close()">Quitar</Button>
      </div>
    </template>
  </Popup>
</template>
