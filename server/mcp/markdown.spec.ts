import { describe, expect, it } from 'vitest';
import { CALL_OUT_ICONS, initialHtml, RICH_PREFIX } from '../../src/components/block-editor/content';
import { pageIconOptions } from '../../src/domain/workspace/page-icons';
import { PAGE_ICON_IDS } from '../../src/domain/workspace/page-icon-ids';
import { blocksContent, CALLOUT_ICONS, contentBlocks, contentMarkdown, contentText, markdownToContent, replaceInHtml } from './markdown';

const everything = `# Plan del viaje

Un párrafo con **negrita**, *cursiva*, ~~tachado~~, ++subrayado++, ==resaltado==, \`código\` y [enlace](https://knote.example/a?b=1&c=2).
Segunda línea con <mark color="#ffec99">color</mark> y <span style="font-size:18pt;color:#ff0000">texto grande</span>.

- Uno
  - Dentro
    1. Más dentro
- Dos

3. Tres
4. Cuatro

- [x] Hecho
- [ ] Por hacer

> Una cita
> en dos líneas

\`\`\`python
print("a < b")

if x: pass
\`\`\`

| Ciudad | Noches |
| --- | --- |
| **Tokio** | 4 |
| a \\| b | uno<br>dos |

:::table Gastos
| A | B |
| --- | --- |
| 1 | 2 |
:::

---

:::page-break

:::toc

:::callout alert #ffc9c9
Cuidado con el *tren*
segunda línea
:::

:::callout plain
Sin icono
:::

:::toggle Ver más
Escondido

- lista
:::

:::columns 2
:::column
Izquierda
:::column
## Derecha

:::callout idea
Anidado
:::
:::

$$
E = mc^2
$$

:::definition Término
Lo que significa
:::

![Foto|50](https://example.com/foto.png "Un pie")`;

describe('Markdown for agents', () => {
  it('gives links a colour of their own and takes them back the same', () => {
    const source = 'Un [azul](https://a.com/x_(y)){#338ced}, [rojo](#page-1) y [a \\] b](mailto:a@b.es)';
    const content = markdownToContent(source);
    expect(content).toContain('<a href="https://a.com/x_(y)" data-knote-text-color="#338ced" style="color:#338ced">azul</a>, <a href="#page-1">rojo</a>');
    expect(contentMarkdown(content)).toBe(source);
    expect(contentMarkdown(markdownToContent('[x](https://a.com)\\{#338ced}'))).toBe('[x](https://a.com)\\{#338ced}');
  });
  it('writes exactly what the editor would store', () => {
    const content = markdownToContent(everything);
    // The editor draws the icon of a callout itself.
    const withoutIcons = initialHtml(content).replace(/<svg[\s\S]*?<\/svg>/g, '');
    expect(RICH_PREFIX + withoutIcons).toBe(content);
  });
  it('reads back what it wrote', () => {
    const once = contentMarkdown(markdownToContent(everything));
    expect(markdownToContent(once)).toBe(markdownToContent(everything));
    for (const piece of ['# Plan del viaje', '- [x] Hecho', '3. Tres', ':::callout alert #ffc9c9', '```python', ':::table Gastos', '|50](https://example.com/foto.png "Un pie")', '    1. Más dentro']) expect(once).toContain(piece);
  });
  it('keeps text that only looks like Markdown', () => {
    for (const source of ['2 * 3 * 4', '# no es título', '- no es lista', '1. tampoco', 'snake_case y _esto_', 'a == b == c', '<b>hola</b>', 'C++ y ++i++', '\\barra', '> no', '::: nada', '[x](y)']) {
      const stored = RICH_PREFIX + '<p>' + source.replaceAll('<', '&lt;').replaceAll('>', '&gt;') + '</p>';
      expect(markdownToContent(contentMarkdown(stored))).toBe(stored);
    }
  });
  it('never lets markup through', () => {
    const content = markdownToContent('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1)) <span style="color:red" onclick="x()">b</span>\n\n:::toggle <img src=x>\ny\n:::');
    expect(content).not.toMatch(/<(?:script|img|span)|javascript:/);
    expect(RICH_PREFIX + initialHtml(content)).toBe(content);
    expect(() => markdownToContent('![a](file:///etc/passwd)')).toThrow('imagen');
    expect(() => markdownToContent(':::callout idea\nsin cerrar')).toThrow('cerrar');
  });
  it('keeps every block it was not asked to change', () => {
    const content = `${RICH_PREFIX}<p style="text-align:center">uno</p><h2>dos</h2>`;
    const blocks = contentBlocks(content);
    expect(blocks.map((block) => block.markdown)).toEqual(['uno', '## dos']);
    expect(blocksContent(blocks)).toBe(content);
  });
  it('replaces words across formatting, tables and code', () => {
    expect(replaceInHtml('<p>Hola <strong>gran</strong> mundo</p>', 'gran mundo', 'planeta & más', true)).toEqual({ html: '<p>Hola <strong>planeta &amp; más</strong></p>', count: 1 });
    expect(replaceInHtml('<p>a a</p><p>a</p>', 'a', 'b', true)).toEqual({ html: '<p>b b</p><p>b</p>', count: 3 });
    expect(replaceInHtml('<p>a a</p><p>a</p>', 'a', 'b', false)).toEqual({ html: '<p>b a</p><p>a</p>', count: 1 });
    expect(replaceInHtml('<p>ab</p><p>cd</p>', 'bc', 'x', true).count).toBe(0);
    const [table] = contentBlocks(markdownToContent('| A | B |\n| --- | --- |\n| **uno** | dos |'));
    expect(contentMarkdown(RICH_PREFIX + replaceInHtml(table.html, 'dos', 'tres', true).html)).toContain('| **uno** | tres |');
  });
  it('finds the words of a document, and knows the icons of the app', () => {
    expect(contentText(markdownToContent('Uno **dos**\n\n| A |\n| --- |\n| tres |'))).toBe('Uno dos\n A tres');
    expect(CALLOUT_ICONS).toEqual(CALL_OUT_ICONS.map((icon) => icon.id));
    expect(PAGE_ICON_IDS).toEqual(pageIconOptions.map((icon) => icon.id));
  });
});
