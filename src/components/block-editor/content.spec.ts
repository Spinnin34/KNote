import { describe, expect, it } from 'vitest';
import { replaceTaskDescription, taskDescription } from './task-description';
import { refreshDocumentOutline } from './outline';
import { initialHtml, lineHtml, normalizeTableData, RICH_PREFIX, sanitizeNodes, tableDataFromBlock, textHtml } from './content';

function parse(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content;
}

describe('Markdown inside components', () => {
  it('reads links whole, with their colour, and finds the bare ones', () => {
    expect(lineHtml('[Neo](https://es.wikipedia.org/wiki/Neo_(film)) fin')).toBe('<a href="https://es.wikipedia.org/wiki/Neo_(film)">Neo</a> fin');
    expect(lineHtml('[**a**](example.com){#338CED}')).toBe('<a href="https://example.com" data-knote-text-color="#338ced" style="color:#338ced"><strong>a</strong></a>');
    expect(lineHtml('(ver https://a.com/x_y_z?q=a==b).')).toBe('(ver <a href="https://a.com/x_y_z?q=a==b">https://a.com/x_y_z?q=a==b</a>).');
    expect(lineHtml('**https://a.com**')).toBe('<strong><a href="https://a.com">https://a.com</a></strong>');
    expect(lineHtml('[x](javascript:alert(1))')).toBe('x');
    expect(lineHtml('[<img src=x onerror=a>](https://a.com)')).toBe('<a href="https://a.com">&lt;img src=x onerror=a&gt;</a>');
  });
  it('leaves code as it is written and never opens other tags', () => {
    expect(lineHtml('`a*b*c [x](https://a.com)` y *d*')).toBe('<code>a*b*c [x](https://a.com)</code> y <em>d</em>');
    expect(lineHtml('<span style="color:#ff0000" onclick="x">hola</span><script>x</script>')).toBe('<span data-knote-text-color="#ff0000" style="color:#ff0000">hola</span>&lt;script&gt;x&lt;/script&gt;');
  });
  it('hangs the lists that are further in from the item above', () => {
    expect(textHtml('- a\n  - b\n  - c\n- d')).toBe('<ul><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ul>');
    expect(textHtml('3. a\n4. b\n\nfin')).toBe('<ol start="3"><li>a</li><li>b</li></ol><p>fin</p>');
  });
});

describe('document content', () => {
  it('keeps the colour of a link and drops the one that is not a colour', () => {
    const link = '<p><a href="https://a.com" data-knote-text-color="#338ced" style="color:#338ced">x</a></p>';
    expect(initialHtml(RICH_PREFIX + link)).toBe(link);
    expect(initialHtml(RICH_PREFIX + '<p><a href="https://a.com" data-knote-text-color="url(x)" style="color:blue">x</a></p>')).toBe('<p><a href="https://a.com">x</a></p>');
  });
  it('keeps safe block backgrounds across saves and drops invalid styles', () => {
    const html = initialHtml(RICH_PREFIX + '<blockquote data-knote-color="#123ABC"><p>Cita</p></blockquote>'
      + '<details open data-knote-color="#abcdef"><summary>Texto</summary></details>'
      + '<blockquote data-knote-color="red;display:none">Visible</blockquote>');
    expect(html).toContain('--knote-block-background:#123abc');
    expect(html).toContain('--knote-block-background:#abcdef');
    expect(html).not.toContain('display:none');
    expect(initialHtml(RICH_PREFIX + html)).toBe(html);
  });
  it('round-trips blank lines, checked nested tasks, disclosure state and list numbering', () => {
    const original = '<p>Primera<br><br>Segunda</p><p><br></p>'
      + '<details open><summary>Notas</summary><div><ol start="4"><li>Cuatro</li></ol></div></details>'
      + '<ul><li data-task="false"><input type="checkbox">Padre<ul><li data-task="true"><input type="checkbox" checked>Hijo</li></ul></li></ul>';
    const html = initialHtml(RICH_PREFIX + original);
    const restored = parse(html);
    expect(restored.querySelectorAll('p br')).toHaveLength(3);
    expect(restored.querySelector('details')?.open).toBe(true);
    expect(restored.querySelector('ol')?.start).toBe(4);
    expect(Array.from(restored.querySelectorAll('input'), (input) => input.checked)).toEqual([false, true]);
    expect(initialHtml(RICH_PREFIX + html)).toBe(html);
  });

  it('rebuilds an outline from edited headings and preserves glossary and page breaks on reload', () => {
    const html = '<div class="knote-toc"></div><h2>Primero</h2><hr class="knote-page-break"><dl><dt>Clave</dt><dd>Valor</dd></dl>';
    const root = parse(initialHtml(RICH_PREFIX + html));
    refreshDocumentOutline(root, 'qa');
    const link = root.querySelector('a')!;
    expect(link.textContent).toBe('Primero');
    expect(link.hash).toBe('#' + root.querySelector('h2')!.id);
    root.querySelector('h2')!.textContent = 'Revisado';
    refreshDocumentOutline(root, 'qa');
    expect(root.querySelector('a')!.textContent).toBe('Revisado');
    const restored = parse(initialHtml(RICH_PREFIX + sanitizeNodes(root.childNodes)));
    expect(restored.querySelector('.knote-toc')!.textContent).toBe('');
    expect(restored.querySelector('hr.knote-page-break')).toBeTruthy();
    expect(restored.querySelector('dd')!.textContent).toBe('Valor');
  });

  it('edits a task summary without replacing formatted content or a newer edit', () => {
    const existing = RICH_PREFIX + '<h2>Plan</h2><p><strong>Detalle</strong></p>';
    const updated = replaceTaskDescription(existing, '', 'Resumen\nSegunda línea');
    expect(updated).toContain('<h2>Plan</h2><p><strong>Detalle</strong></p>');
    expect(taskDescription(updated!)).toBe('Resumen\nSegunda línea');
    expect(replaceTaskDescription(updated!, '', 'Obsoleto')).toBeNull();
    expect(replaceTaskDescription(updated!, 'Resumen\nSegunda línea', '')).toBe(existing);
  });

  it('does not carry pasted script text or generate links and images with empty destinations', () => {
    expect(sanitizeNodes(parse('<script>script text</script><style>style text</style><p><a>Nota</a><img alt="Imagen"></p>').childNodes))
      .toBe('<p>Nota</p>');
  });

  it('keeps table data as the source of truth independently of rendered cells', () => {
    const model = { caption: 'Inventario', headers: ['Estado'], rows: [['  Pendiente  ']] };
    const block = document.createElement('div');
    block.className = 'knote-table-block';
    block.dataset.knoteTable = JSON.stringify(model);
    block.innerHTML = '<table><thead><tr><th>stale</th></tr></thead></table>';
    const restored = parse(sanitizeNodes([block])).firstElementChild as HTMLElement;
    expect(tableDataFromBlock(restored)).toEqual(model);
    expect(normalizeTableData({ headers: ['A', 'B', 'C', 'D'] }).rows).toEqual([
      ['', '', '', ''],
      ['', '', '', ''],
    ]);
  });

  it('preserves whitespace and language inside stored code', () => {
    const code = '\n    if x < y:\n        print(x)\n\n';
    const html = initialHtml(RICH_PREFIX + '<pre data-language="python"><code>' + code.replace('<', '&lt;') + '</code></pre>');
    const restored = parse(html);
    expect(restored.querySelector('code')?.textContent).toBe(code);
    expect(restored.querySelector('pre')?.dataset.language).toBe('python');
  });

  it('imports the cells of an HTML table as an editable block', () => {
    const html = '<table><caption>Inventario</caption><tr><th>Artículo</th><th>Unidades</th></tr><tr><td>Caja</td><td>3</td></tr></table>';
    const restored = parse(sanitizeNodes(parse(html).childNodes)).firstElementChild as HTMLElement;
    expect(restored.className).toBe('knote-table-block');
    expect(tableDataFromBlock(restored)).toEqual({
      caption: 'Inventario', headers: ['Artículo', 'Unidades'], rows: [['Caja', '3']],
    });
  });

  it('persists point sizes, explicit normal weight and proportional columns', () => {
    const stored = RICH_PREFIX + '<div class="knote-preview-columns" data-column-widths="2,1">'
      + '<div class="knote-preview-column"><p align="center"><span style="font-size:24px;font-weight:400;position:fixed">Normal</span></p></div>'
      + '<div class="knote-preview-column" data-before="18"><strong>Negrita</strong></div></div>';
    const html = initialHtml(stored);
    const restored = parse(html);
    expect(restored.querySelector('p')?.style.textAlign).toBe('center');
    expect(restored.querySelector('span')?.getAttribute('style')).toBe('font-size:18pt;font-weight:normal');
    expect(restored.querySelector('.knote-preview-columns')?.getAttribute('data-column-widths')).toBe('2,1');
    expect(restored.querySelector('[data-before]')?.getAttribute('data-before')).toBe('18');
    expect(initialHtml(RICH_PREFIX + html)).toBe(html);
  });

  it('retains rich text in tables with no header and strips unsafe cell markup', () => {
    const html = '<table><tr><td><b>Caja</b><br><span style="font-size:13pt">azul</span><img src="https://example.org/x"></td><td>3</td></tr></table>';
    const block = parse(initialHtml(RICH_PREFIX + html)).firstElementChild as HTMLElement;
    const table = tableDataFromBlock(block);
    expect(table.headerless).toBe(true);
    expect(table.rows).toEqual([['Caja\nazul', '3']]);
    expect(table.rowHtml).toEqual([['<strong>Caja</strong><br><span style="font-size:13pt">azul</span>', '']]);
  });
});
