import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import CommandList from './CommandList.vue';

function mountCommands() {
  const items = [
    { id: 'notes', label: 'Notas', keywords: ['Reunión de diseño'] },
    { id: 'meeting', label: 'Diseño de la reunión' },
    { id: 'draft', label: 'Borrador', keywords: ['Diseño', 'Presentación'] },
  ];
  return mount(CommandList, {
    props: { id: 'search', label: 'Buscar', groups: [{ id: 'pages', label: 'Páginas', items }] },
  });
}

describe('CommandList', () => {
  it('matches separate words across fields and puts title matches first', async () => {
    const wrapper = mountCommands();
    const query = wrapper.get('input');
    await query.setValue(' REUNION   diseno ');
    expect(wrapper.findAll('[role="option"]').map(option => option.text())).toEqual(['Diseño de la reunión', 'Notas']);
    await query.trigger('keydown', { key: 'Enter' });
    expect(wrapper.emitted('select')?.[0][0]).toMatchObject({ id: 'meeting' });
    await query.setValue('presentacion borrador');
    expect(wrapper.get('[role="option"]').text()).toBe('Borrador');
  });

  it('keeps focus and keyboard selection aligned as results change', async () => {
    const wrapper = mountCommands();
    const query = wrapper.get('input');
    await query.setValue('diseño');
    await query.trigger('keydown', { key: 'ArrowDown' });
    expect(query.attributes('aria-activedescendant')).toBe('search-item-notes');
    await query.setValue('sin coincidencias');
    expect(query.attributes('aria-activedescendant')).toBeUndefined();
    await query.trigger('keydown', { key: 'Enter' });
    expect(wrapper.emitted('select')).toBeUndefined();
    await query.setValue('');
    expect(wrapper.findAll('[role="option"]')).toHaveLength(3);
    expect(query.attributes('aria-activedescendant')).toBe('search-item-notes');
  });
});
