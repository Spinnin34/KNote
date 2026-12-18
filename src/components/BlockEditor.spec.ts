import { mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import BlockEditor from './BlockEditor.vue';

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
    expect(wrapper.emitted<[string]>('update:modelValue')?.at(-1)?.[0]).toBe('knote-rich-v1:' + expected);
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
