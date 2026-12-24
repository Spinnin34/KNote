<script setup lang="ts">
import Modal from '@/components/ui/Modal.vue';

const isOpen = defineModel<boolean>({ required: true });
const command = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
/** Each shortcut is a list of keys pressed together. */
const groups: { title: string; items: [string, string[]][] }[] = [
  { title: 'En todo KNote', items: [
    ['Buscar páginas y acciones', [command, 'K']], ['Nueva página', ['Alt', 'N']], ['Mostrar u ocultar la barra lateral', [command, '\\']],
    ['Ver estos atajos', [command, '/']], ['Cerrar lo que esté abierto', ['Esc']],
  ] },
  { title: 'Lista de páginas', items: [
    ['Página anterior o siguiente', ['↑', '↓']], ['Abrir o cerrar una carpeta', ['→', '←']], ['Cambiar el nombre', ['F2']],
    ['Eliminar (se puede deshacer)', ['Supr']], ['Abrir el menú de la página', ['Mayús', 'F10']],
  ] },
  { title: 'Menús', items: [
    ['Moverse entre opciones', ['↑', '↓']], ['Ir a la primera o a la última', ['Inicio', 'Fin']], ['Entrar y salir de un submenú', ['→', '←']],
    ['Saltar a una opción', ['su inicial']],
  ] },
  { title: 'Escritura', items: [
    ['Insertar un bloque', ['/']], ['Negrita', [command, 'B']], ['Cursiva', [command, 'I']], ['Enlace, con texto seleccionado', [command, 'K']],
    ['Duplicar el bloque', [command, 'D']], ['Mover el bloque', ['Alt', 'Mayús', '↑ ↓']], ['Marcar una tarea', [command, 'Intro']],
  ] },
  { title: 'Tableros', items: [['Pasar la tarjeta a otra columna', ['Alt', '← →']], ['Abrir la tarjeta', ['Intro']]] },
];
</script>

<template>
  <Modal id="knote-shortcuts" v-model="isOpen" title="Atajos de teclado" description="Todo lo que puedes hacer sin usar el ratón." presentation="dialog" variant="surface" size="lg" close-label="Cerrar atajos">
    <div class="knote-shortcuts">
      <section v-for="group in groups" :key="group.title" :aria-label="group.title">
        <h4>{{ group.title }}</h4>
        <dl>
          <div v-for="[name, keys] in group.items" :key="name">
            <dt>{{ name }}</dt>
            <dd><template v-for="(key, index) in keys" :key="key"><span v-if="index" class="sr-only"> más </span><kbd>{{ key }}</kbd></template></dd>
          </div>
        </dl>
      </section>
    </div>
  </Modal>
</template>
