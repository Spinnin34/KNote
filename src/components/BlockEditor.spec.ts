import { mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import BlockEditor from './BlockEditor.vue';
import { connectPages } from '@/lib/open-link';

it('converts a selected list item into a table and preserves both list segments on save', async () => {
  const wrapper = mount(BlockEditor, {
    attachTo: document.body,
    props: {
      pageId: 'list-conversion',
      modelValue: 'knote-rich-v1:<ol start="5"><li>Antes</li><li>Fila</li><li>Después</li></ol>',
    },
  });
  try {
    const editor = wrapper.get<HTMLElement>('.knote-block-editor');
    editor.element.focus();
    const range = document.createRange();
    range.selectNodeContents(editor.get('li:nth-child(2)').element);
    vi.spyOn(range, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 180, 50, 20));
    window.getSelection()?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    const formatTrigger = 'button.knote-format-button--wide';
    await vi.waitFor(() => expect(wrapper.find(formatTrigger).exists()).toBe(true));
    await wrapper.get(formatTrigger).trigger('click');
    await vi.waitFor(() => expect(wrapper.findAll('[role="option"]').length).toBeGreaterThan(0));
    const tableOption = wrapper.findAll('[role="option"]').find((option) => option.find('span > span').text() === 'Tabla');
    expect(tableOption).toBeDefined();
    await tableOption?.trigger('click');

    expect(editor.findAll(':scope > ol').map((list) => [list.attributes('start'), list.text()]))
      .toEqual([['5', 'Antes'], ['7', 'Después']]);
    expect(editor.get(':scope > .knote-table-block [data-table-row="0"][data-table-column="0"]').text()).toBe('Fila');
    const saved = wrapper.emitted<[string]>('update:modelValue')?.at(-1)?.[0];
    expect(saved).toMatch(/<ol start="5"><li>Antes<\/li><\/ol><div class="knote-table-block"/);
    expect(saved).toMatch(/<\/div><ol start="7"><li>Después<\/li><\/ol>$/);
  } finally {
    wrapper.unmount();
  }
});

function mountEditor(html: string) {
  const wrapper = mount(BlockEditor, {
    attachTo: document.body,
    props: { pageId: 'keys', modelValue: 'knote-rich-v1:' + html },
  });
  const editor = wrapper.get<HTMLElement>('.knote-block-editor');
  editor.element.focus();
  return { wrapper, editor };
}
function caretIn(node: Node, offset: number): void {
  window.getSelection()?.collapse(node, offset);
}

it.each([
  ['joins a paragraph with the previous one', '<p>uno</p><p>dos</p>', 'p:last-child', 'Backspace', 0, '<p>unodos</p>'],
  ['turns a heading back into text first', '<p>uno</p><h2>dos</h2>', 'h2', 'Backspace', 0, '<p>uno</p><p>dos</p>'],
  ['pulls the next block up with Delete', '<p>uno</p><p>dos</p>', 'p', 'Delete', 3, '<p>unodos</p>'],
])('%s', async (_name, html, selector, key, offset, expected) => {
  const { wrapper, editor } = mountEditor(html);
  try {
    caretIn(editor.get(selector).element.firstChild as Node, offset);
    await editor.trigger('keydown', { key });
    expect((wrapper.emitted('update:modelValue')?.at(-1) as [string] | undefined)?.[0]).toBe('knote-rich-v1:' + expected);
  } finally {
    wrapper.unmount();
  }
});

it('edits a toggle title without folding it, and folds it from its arrow', async () => {
  const { wrapper, editor } = mountEditor('<details open=""><summary>Título</summary><div><p>x</p></div></details>');
  try {
    const summary = editor.get<HTMLElement>('summary').element;
    vi.spyOn(summary, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 300, 24));
    summary.style.paddingLeft = '24px';
    const click = (clientX: number) => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, clientX });
      summary.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(click(160)).toBe(true);
    expect(click(108)).toBe(false);
  } finally {
    wrapper.unmount();
  }
});

it('shows edits made elsewhere without moving the caret or losing what is being written', async () => {
  const { wrapper, editor } = mountEditor('<p>uno dos</p><p>tres</p>');
  try {
    const text = editor.get('p').element.firstChild as Text;
    caretIn(text, 7);
    await wrapper.setProps({ modelValue: 'knote-rich-v1:<h2>Nuevo</h2><p>¡uno dos</p><p>tres!</p>' });
    expect(editor.get('p').element.firstChild === text).toBe(true);
    expect(window.getSelection()?.focusNode).toBe(text);
    expect(editor.element.textContent).toContain('Nuevo¡uno dostres!');

    text.data += ' yo';
    await editor.trigger('input');
    expect((wrapper.emitted('update:modelValue')?.at(-1) as [string] | undefined)?.[0]).toBe('knote-rich-v1:<h2>Nuevo</h2><p>¡uno dos yo</p><p>tres!</p>');
    await wrapper.setProps({ modelValue: 'knote-rich-v1:<h2>Nuevo</h2><p>¡uno dos yo</p><p>tres! más</p>' });
    await editor.trigger('keydown', { key: 'z', ctrlKey: true });
    expect((wrapper.emitted('update:modelValue')?.at(-1) as [string] | undefined)?.[0]).toBe('knote-rich-v1:<h2>Nuevo</h2><p>¡uno dos</p><p>tres! más</p>');
  } finally { wrapper.unmount(); }
});

it('updates the cells of a table in place, also when rows are added elsewhere', async () => {
  const table = (rows: string[][]) => 'knote-rich-v1:<div class="knote-table-block" data-knote-table="'
    + JSON.stringify({ headers: ['A', 'B'], rows }).replaceAll('"', '&quot;') + '"></div>';
  const wrapper = mount(BlockEditor, { attachTo: document.body, props: { pageId: 'tabla', modelValue: table([['uno', 'dos'], ['tres', 'cuatro']]) } });
  try {
    await vi.waitFor(() => expect(wrapper.element.querySelector('[data-table-row="1"][data-table-column="0"]')).toBeTruthy());
    const cell = (row: number, column: number) => wrapper.element.querySelector(`[data-table-row="${row}"][data-table-column="${column}"]`) as HTMLElement;
    const kept = cell(1, 0);
    await wrapper.setProps({ modelValue: table([['uno', 'DOS'], ['nueva', 'fila'], ['tres', 'cuatro']]) });
    await wrapper.vm.$nextTick();
    expect(cell(0, 1).textContent).toBe('DOS');
    expect(cell(1, 0).textContent).toBe('nueva');
    expect(cell(2, 0)).toBe(kept);
  } finally { wrapper.unmount(); }
});

it('keeps the floating controls away while the mouse is selecting text', async () => {
  const { wrapper, editor } = mountEditor('<p>Una frase para seleccionar</p>');
  try {
    const paragraph = editor.get('p').element;
    const text = paragraph.firstChild as Text;
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 180, 50, 20));
    const pointer = (type: string, x: number, buttons: number) => paragraph.dispatchEvent(
      new PointerEvent(type, { bubbles: true, pointerType: 'mouse', button: 0, buttons, clientX: x, clientY: 10 }));
    const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
    pointer('pointerdown', 10, 1);
    pointer('pointermove', 60, 1);
    window.getSelection()?.setBaseAndExtent(text, 9, text, 0);
    document.dispatchEvent(new Event('selectionchange'));
    await settle();
    expect(wrapper.find('.knote-format-panel').exists()).toBe(false);
    expect(wrapper.find('.knote-block-actions').exists()).toBe(false);
    pointer('pointerup', 60, 0);
    await vi.waitFor(() => expect(wrapper.find('.knote-format-panel').exists()).toBe(true));
    expect(window.getSelection()?.toString()).toBe('Una frase');
  } finally {
    vi.restoreAllMocks();
    wrapper.unmount();
  }
});

it.each([['Encabezado 2', 'h2'], ['Lista con viñetas', 'li'], ['Centrar texto', 'p'], ['24 pt', 'p']])('keeps the text selected after applying %s', async (label, tag) => {
  const { wrapper, editor } = mountEditor('<p>Antes</p><p>Una frase entera</p><p>Después</p>');
  try {
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 180, 50, 20));
    const text = editor.get('p:nth-child(2)').element.firstChild as Text;
    window.getSelection()?.setBaseAndExtent(text, 0, text, 9);
    document.dispatchEvent(new Event('selectionchange'));
    await vi.waitFor(() => expect(wrapper.find('button.knote-format-button--wide').exists()).toBe(true));
    await wrapper.get('button.knote-format-button--wide').trigger('click');
    await vi.waitFor(() => expect(wrapper.findAll('[role="option"]').length).toBeGreaterThan(0));
    const option = wrapper.findAll('[role="option"]').find((item) => item.find('span > span').text() === label);
    expect(option).toBeDefined();
    await option?.trigger('click');
    const selection = window.getSelection();
    expect(selection?.toString()).toBe('Una frase');
    expect(selection?.getRangeAt(0).startContainer.parentElement?.closest(tag)?.textContent).toContain('entera');
    expect(document.activeElement).toBe(editor.element);
  } finally {
    vi.restoreAllMocks();
    wrapper.unmount();
  }
});

async function editLink(html: string, select: (root: HTMLElement) => void) {
  const { wrapper, editor } = mountEditor(html);
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 180, 50, 20));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 180, 50, 20));
  editor.element.focus();
  select(editor.element);
  document.dispatchEvent(new Event('selectionchange'));
  await editor.trigger('keydown', { key: 'k', ctrlKey: true });
  await vi.waitFor(() => expect(wrapper.find('.knote-format-link input').exists()).toBe(true));
  const saved = () => String(wrapper.emitted('update:modelValue')?.at(-1)?.[0] ?? '');
  const done = () => { vi.restoreAllMocks(); wrapper.unmount(); };
  return { wrapper, editor, saved, done, input: wrapper.get<HTMLInputElement>('.knote-format-link input') };
}
it('makes one link of words with several formats, in the colour that was chosen', async () => {
  const { wrapper, saved, done, input } = await editLink('<p>Ver <strong>la gran</strong> <em>guía</em> hoy</p>', (root) => {
    const [strong, em] = [root.querySelector('strong')!.firstChild!, root.querySelector('em')!.firstChild!];
    window.getSelection()?.setBaseAndExtent(strong, 3, em, 4);
  });
  try {
    await wrapper.get('[aria-label="Enlace azul"]').trigger('click');
    await input.setValue('example.com');
    await wrapper.get('.knote-format-link').trigger('submit');
    expect(saved()).toContain('<strong>la </strong><a href="https://example.com" data-knote-text-color="#5e87c9" style="color:#5e87c9"><strong>gran</strong> <em>guía</em></a> hoy');
    expect(window.getSelection()?.toString()).toBe('gran guía');
  } finally { done(); }
});
it('changes a whole link from a caret inside it, and gives it back its red', async () => {
  const { wrapper, saved, done, input } = await editLink('<p>Ver <a href="https://a.com" data-knote-text-color="#5e87c9" style="color:#5e87c9">la guía</a></p>', (root) => {
    window.getSelection()?.collapse(root.querySelector('a')!.firstChild, 2);
  });
  try {
    expect(input.element.value).toBe('https://a.com');
    await wrapper.get('[aria-label="Enlace rojo de knote"]').trigger('click');
    expect(saved()).toContain('Ver <a href="https://a.com">la guía</a>');
  } finally { done(); }
});
it('writes a new link from the menu of blocks, and refuses what is not an address', async () => {
  const { wrapper, editor } = mountEditor('<p>Antes</p><p>x</p>');
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 180, 50, 20));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 180, 50, 20));
  try {
    const text = editor.get('p:nth-child(2)').element.firstChild as Text;
    text.data = '/';
    window.getSelection()?.collapse(text, 1);
    editor.element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '/' }));
    await vi.waitFor(() => expect(wrapper.findAll('[role="option"]').length).toBeGreaterThan(0));
    await wrapper.findAll('[role="option"]').find((item) => item.text().startsWith('Enlace'))!.trigger('click');
    await vi.waitFor(() => expect(wrapper.find('.knote-format-link input').exists()).toBe(true));
    const input = wrapper.get<HTMLInputElement>('.knote-format-link input');
    await input.setValue('no es nada');
    await wrapper.get('.knote-format-link').trigger('submit');
    expect(wrapper.find('.knote-link-error').exists()).toBe(true);
    await input.setValue('https://www.example.com/guia');
    await wrapper.get('.knote-format-link').trigger('submit');
    expect(String(wrapper.emitted('update:modelValue')?.at(-1)?.[0])).toContain('<p>Antes</p><p><a href="https://www.example.com/guia">example.com/guia</a>');
  } finally { vi.restoreAllMocks(); wrapper.unmount(); }
});
it('opens pages here and webs in their own tab with a click', async () => {
  const { wrapper, editor } = mountEditor('<p><a href="#page-1">dentro</a> <a href="https://a.com">fuera</a></p>');
  const opened = vi.fn();
  const tab = vi.spyOn(window, 'open').mockReturnValue(null);
  const disconnect = connectPages({ open: opened, title: () => null, find: () => [] });
  try {
    window.getSelection()?.removeAllRanges();
    const [inside, outside] = editor.findAll('a');
    await inside.trigger('click', { detail: 1 });
    expect(opened).toHaveBeenCalledWith('page-1');
    expect(tab).not.toHaveBeenCalled();
    await outside.trigger('click', { detail: 1 });
    expect(tab).toHaveBeenCalledWith('https://a.com', '_blank', 'noopener,noreferrer');
  } finally { disconnect(); vi.restoreAllMocks(); wrapper.unmount(); }
});
it('turns a typed Markdown link or address into a link', async () => {
  for (const [typed, data, html] of [['Ver [guía](example.com)', ')', 'Ver <a href="https://example.com">guía</a>'], ['Ver https://a.com. ', ' ', 'Ver https://a.com.'], ['Ver https://a.com/b ', ' ', 'Ver <a href="https://a.com/b">https://a.com/b</a>']]) {
    const { wrapper, editor } = mountEditor('<p>x</p>');
    try {
      const text = editor.get('p').element.firstChild as Text;
      text.data = typed;
      window.getSelection()?.collapse(text, typed.length);
      editor.element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data }));
      expect(String(wrapper.emitted('update:modelValue')?.at(-1)?.[0])).toContain(html);
    } finally { wrapper.unmount(); }
  }
});
