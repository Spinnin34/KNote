import { readFileSync } from 'node:fs';

const ES_LOCALE = /[\\/]locales[\\/]es-ES-[\w-]+\.js(?:\?.*)?$/;
type Translations = Record<string, unknown>;
/** Groups under this key overwrite existing strings instead of only filling gaps. */
const REPLACE_KEY = '$replace';

/**
 * Excalidraw's Spanish locale is missing newer keys, which then fall back to English.
 * Fill only the missing keys with KNote's translations; existing ones stay untouched.
 * Excalidraw reads the module namespace, so missing groups become new named exports.
 */
export function patchExcalidrawLocale(code: string, translations: Translations): string | null {
  const clauses = [...code.matchAll(/export\s*\{([^}]*)\}\s*;?/g)];
  const clause = clauses.at(-1);
  if (!clause) return null;
  const exported = new Map<string, string>();
  for (const part of clause[1].split(',')) {
    const [local, name = local] = part.trim().split(/\s+as\s+/).map(item => item.trim());
    if (local) exported.set(name, local);
  }
  const fallback = exported.get('default');
  if (!fallback) return null;

  const lines: string[] = [
    'const __knoteFill = (target, source, force = false) => {',
    '  for (const [key, value] of Object.entries(source)) {',
    "    if (value && typeof value === 'object') {",
    "      if (!target[key] || typeof target[key] !== 'object') target[key] = {};",
    '      __knoteFill(target[key], value, force);',
    '    } else if (force || !target[key]) target[key] = value;',
    '  }',
    '};',
  ];
  const added: string[] = [];
  const { [REPLACE_KEY]: replacements = {}, ...fills } = translations as Translations & { [REPLACE_KEY]?: Translations };
  for (const [group, value] of Object.entries(replacements)) {
    const local = exported.get(group);
    if (local) lines.push(`__knoteFill(${local}, ${JSON.stringify(value)}, true);`);
  }
  for (const [group, value] of Object.entries(fills)) {
    const local = exported.get(group);
    if (local) {
      lines.push(`__knoteFill(${local}, ${JSON.stringify(value)});`);
    } else {
      const name = `__knote_${group.replace(/\W/g, '_')}`;
      lines.push(`const ${name} = ${JSON.stringify(value)};`, `${fallback}.${group} = ${name};`);
      added.push(`${name} as ${group}`);
    }
  }
  if (added.length) lines.push(`export { ${added.join(', ')} };`);
  return `${code}\n${lines.join('\n')}\n`;
}

export function excalidrawSpanish(translationsPath: string) {
  const translations = JSON.parse(readFileSync(translationsPath, 'utf8')) as Translations;
  return {
    name: 'knote-excalidraw-spanish',
    transform(code: string, id: string) {
      if (!ES_LOCALE.test(id)) return null;
      const patched = patchExcalidrawLocale(code, translations);
      return patched ? { code: patched, map: null } : null;
    },
  };
}
