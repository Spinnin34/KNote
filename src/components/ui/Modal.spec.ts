import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import { nextTick } from 'vue';
import Modal from './Modal.vue';

it.each([
  ['the first field when the dialog opens on one', '<input type="search">', 'INPUT'],
  ['the panel when the dialog opens on an action', '<button>Eliminar</button><input>', 'SECTION'],
])('focuses %s', async (_name, content, expected) => {
  const wrapper = mount(Modal, {
    attachTo: document.body,
    props: { id: 'dialog', title: 'Diálogo', modelValue: false },
    slots: { default: content },
  });
  try {
    await wrapper.setProps({ modelValue: true });
    await nextTick();
    expect(document.activeElement?.tagName).toBe(expected);
  } finally {
    wrapper.unmount();
  }
});
