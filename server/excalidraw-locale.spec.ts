import { describe, expect, it } from 'vitest';
import { patchExcalidrawLocale } from './excalidraw-locale';

const locale = `var labels = { copy: "Copiar", empty: "" };
var toolBar = { diamond: "Diamante" };
var es_default = { labels, toolBar };
export { es_default as default, labels, toolBar };`;

async function load(code: string) {
  const url = `data:text/javascript,${encodeURIComponent(code)}`;
  return import(/* @vite-ignore */ url) as Promise<Record<string, Record<string, Record<string, string>>>>;
}

describe('Excalidraw Spanish locale patch', () => {
  it('fills missing strings, keeps existing ones and exports missing groups', async () => {
    const patched = patchExcalidrawLocale(locale, {
      $replace: { toolBar: { diamond: 'Rombo' } },
      labels: { copy: 'Otra', empty: 'Vacío', arrowtypes: 'Tipo de flecha' },
      search: { title: 'Buscar en el lienzo' },
    });
    expect(patched).not.toBeNull();
    const module = await load(patched!);
    expect(module.labels).toMatchObject({ copy: 'Copiar', empty: 'Vacío', arrowtypes: 'Tipo de flecha' });
    expect(module.toolBar.diamond).toBe('Rombo');
    expect(module.search.title).toBe('Buscar en el lienzo');
    expect(module.default.search).toBe(module.search);
  });

  it('leaves modules without a default export untouched', () => {
    expect(patchExcalidrawLocale('export const a = 1;', { labels: {} })).toBeNull();
  });
});
