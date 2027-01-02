<script setup lang="ts">
import Button from '@/components/ui/Button.vue';
import Modal from '@/components/ui/Modal.vue';

defineProps<{ busy: boolean }>();
const isOpen = defineModel<boolean>({ required: true });
const emit = defineEmits<{ leave: [keepUnsent: boolean] }>();
</script>

<template>
  <Modal id="sign-out-dialog" v-model="isOpen" title="Hay cambios sin subir" description="Todavía no están en tu cuenta. Puedes dejarlos en este navegador hasta que vuelvas a entrar, o borrarlos." presentation="dialog" variant="surface" size="md" close-label="Seguir con la sesión abierta">
    <p class="knote-cloud-dialog-note">Si otras personas usan este navegador, podrían leer lo que dejes. Si los borras, no se pueden recuperar.</p>
    <template #footer="{ close }">
      <Button variant="soft" color="neutral" :disabled="busy" @click="close">Cancelar</Button>
      <Button variant="soft" color="destructive" :disabled="busy" @click="emit('leave', false)">Borrarlos y salir</Button>
      <Button variant="solid" color="primary" :loading="busy" :disabled="busy" @click="emit('leave', true)">Dejarlos y salir</Button>
    </template>
  </Modal>
</template>
