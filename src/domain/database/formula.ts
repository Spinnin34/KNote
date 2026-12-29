/**
 * Formulas of a table: {Precio} * {Cantidad}, si({Stock} < 5; "Reponer"; "Bien")…
 * They are read and calculated here, never run as code.
 */
export type FormulaValue = number | string | boolean | null;
type Node =
  | { kind: 'value'; value: FormulaValue }
  | { kind: 'reference'; id: string }
  | { kind: 'unary'; operator: string; right: Node }
  | { kind: 'binary'; operator: string; left: Node; right: Node }
  | { kind: 'call'; name: string; values: Node[] };
type Token = { kind: 'number' | 'text' | 'reference' | 'name' | 'symbol'; text: string };

export const FORMULA_LIMIT = 1_000;
const TOKEN = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|"([^"]*)"|\{([^{}]+)\}|([\p{L}_][\p{L}\d_]*)|(<=|>=|!=|<>|==|[-+*/%^()=<>&;,]))/uy;

const ALIASES: Record<string, string> = {
  if: 'si', round: 'redondear', sum: 'suma', average: 'media', avg: 'media', promedio: 'media', today: 'hoy', days: 'dias', empty: 'vacio', and: 'y', or: 'o', not: 'no', concat: 'unir', minimo: 'min', maximo: 'max', verdadero: 'true', falso: 'false',
};
/** Number of values each function takes: [least, most]. */
const FUNCTIONS: Record<string, [number, number]> = {
  si: [2, 3], redondear: [1, 2], suma: [1, 50], media: [1, 50], min: [1, 50], max: [1, 50], abs: [1, 1], hoy: [0, 0], dias: [2, 2], vacio: [1, 1], y: [1, 50], o: [1, 50], no: [1, 1], unir: [1, 50],
};
const plainName = (name: string) => { const plain = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return ALIASES[plain] ?? plain; };

function tokenize(source: string): Token[] {
  if (source.length > FORMULA_LIMIT) throw new Error(`La fórmula supera los ${FORMULA_LIMIT} caracteres.`);
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  const end = source.trimEnd().length;
  while (TOKEN.lastIndex < end) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (!match) throw new Error(`No se entiende «${source.slice(at, at + 12).trim()}».`);
    const index = match.slice(1).findIndex((part) => part !== undefined);
    tokens.push({ kind: (['number', 'text', 'reference', 'name', 'symbol'] as const)[index], text: match[index + 1] });
  }
  return tokens;
}

const LEVELS = [['=', '==', '!=', '<>', '<', '>', '<=', '>='], ['&'], ['+', '-'], ['*', '/', '%'], ['^']];

function parse(source: string): Node {
  const tokens = tokenize(source);
  let at = 0;
  const symbol = (...options: string[]) => tokens[at]?.kind === 'symbol' && options.includes(tokens[at].text);
  const expect = (text: string) => { if (!symbol(text)) throw new Error(`Falta «${text}».`); at += 1; };
  function level(index: number): Node {
    if (index === LEVELS.length) return unary();
    let left = level(index + 1);
    while (symbol(...LEVELS[index])) {
      const operator = tokens[at++].text;
      left = { kind: 'binary', operator, left, right: level(index + 1) };
    }
    return left;
  }
  function unary(): Node {
    if (symbol('-', '+')) return { kind: 'unary', operator: tokens[at++].text, right: unary() };
    return atom();
  }
  function atom(): Node {
    const token = tokens[at++];
    if (!token) throw new Error('La fórmula está incompleta.');
    if (token.kind === 'number') return { kind: 'value', value: Number(token.text) };
    if (token.kind === 'text') return { kind: 'value', value: token.text };
    if (token.kind === 'reference') return { kind: 'reference', id: token.text.trim() };
    if (token.kind === 'symbol' && token.text === '(') { const inner = level(0); expect(')'); return inner; }
    if (token.kind !== 'name') throw new Error(`Sobra «${token.text}».`);
    const name = plainName(token.text);
    if (!symbol('(')) {
      if (name === 'true' || name === 'false') return { kind: 'value', value: name === 'true' };
      throw new Error(`Escribe las propiedades entre llaves: {${token.text}}.`);
    }
    if (!Object.hasOwn(FUNCTIONS, name)) throw new Error(`No existe la función «${token.text}».`);
    at += 1;
    const values: Node[] = [];
    while (!symbol(')')) {
      if (values.length) { if (!symbol(';', ',')) throw new Error('Separa los valores con «;».'); at += 1; }
      values.push(level(0));
    }
    at += 1;
    const [least, most] = FUNCTIONS[name];
    if (values.length < least || values.length > most) throw new Error(`«${token.text}» necesita ${least === most ? least : `entre ${least} y ${most}`} valores.`);
    return { kind: 'call', name, values };
  }
  const tree = level(0);
  if (at < tokens.length) throw new Error(`Sobra «${tokens[at].text}».`);
  return tree;
}

const parsed = new Map<string, Node>();
function treeOf(source: string): Node {
  let tree = parsed.get(source);
  if (!tree) {
    tree = parse(source);
    if (parsed.size > 500) parsed.clear();
    parsed.set(source, tree);
  }
  return tree;
}

const number = (value: FormulaValue): number => {
  const result = typeof value === 'number' ? value : value === null ? 0 : typeof value === 'boolean' ? Number(value) : Number(value.trim() || NaN);
  if (!Number.isFinite(result)) throw new Error(`«${value}» no es un número.`);
  return result;
};
const truth = (value: FormulaValue): boolean => value !== null && value !== false && value !== 0 && value !== '';
const day = (value: FormulaValue): number => {
  const time = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value + 'T00:00:00Z') : NaN;
  if (Number.isNaN(time)) throw new Error('Se esperaba una fecha.');
  return time;
};
const finite = (value: number): number | null => Number.isFinite(value) ? value : null;
/** 0.1 + 0.2 must read 0.3, and compare as such. */
const tidy = (value: number): number | null => finite(value) === null ? null : Number(value.toPrecision(14));
export function today(): string {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

function compare(left: FormulaValue, right: FormulaValue): number {
  if (typeof left === 'string' && typeof right === 'string') return left.localeCompare(right, 'es', { sensitivity: 'base' });
  return number(left) - number(right);
}
function run(node: Node, read: (id: string) => FormulaValue): FormulaValue {
  if (node.kind === 'value') return node.value;
  if (node.kind === 'reference') return read(node.id);
  if (node.kind === 'unary') { const value = run(node.right, read); return value === null ? null : node.operator === '-' ? -number(value) : number(value); }
  if (node.kind === 'binary') {
    const [left, right] = [run(node.left, read), run(node.right, read)];
    switch (node.operator) {
      case '=': case '==': case '!=': case '<>': {
        const same = left === null || right === null ? left === right
          : typeof left === 'string' && typeof right === 'string' ? compare(left, right) === 0
            : typeof left === 'string' || typeof right === 'string' ? String(left) === String(right) : number(left) === number(right);
        return node.operator.startsWith('=') ? same : !same;
      }
      case '<': case '>': case '<=': case '>=': {
        if (left === null || right === null) return false;
        const order = compare(left, right);
        return node.operator === '<' ? order < 0 : node.operator === '>' ? order > 0 : node.operator === '<=' ? order <= 0 : order >= 0;
      }
      case '&': return `${left ?? ''}${right ?? ''}`;
      case '+': case '-': {
        if (left === null && right === null) return null;
        return tidy(node.operator === '+' ? number(left) + number(right) : number(left) - number(right));
      }
    }
    // A product with a missing part is not zero: it is still unknown.
    if (left === null || right === null) return null;
    const [a, b] = [number(left), number(right)];
    return tidy(node.operator === '*' ? a * b : node.operator === '/' ? a / b : node.operator === '%' ? a % b : a ** b);
  }
  if (node.name === 'si') return truth(run(node.values[0], read)) ? run(node.values[1], read) : node.values[2] ? run(node.values[2], read) : null;
  const values = node.values.map((value) => run(value, read));
  const numbers = () => values.filter((value) => value !== null && value !== '').map(number);
  switch (node.name) {
    case 'redondear': { if (values[0] === null) return null; const scale = 10 ** Math.max(0, Math.min(10, Math.trunc(number(values[1] ?? 0)))); return finite(Math.round((number(values[0]) + Number.EPSILON) * scale) / scale); }
    case 'suma': return tidy(numbers().reduce((sum, value) => sum + value, 0));
    case 'media': { const list = numbers(); return list.length ? tidy(list.reduce((sum, value) => sum + value, 0) / list.length) : null; }
    case 'min': case 'max': { const list = numbers(); return list.length ? Math[node.name](...list) : null; }
    case 'abs': return values[0] === null ? null : Math.abs(number(values[0]));
    case 'hoy': return today();
    case 'dias': return values.includes(null) ? null : Math.round((day(values[0]) - day(values[1])) / 86_400_000);
    case 'vacio': return values[0] === null || values[0] === '';
    case 'y': return values.every(truth);
    case 'o': return values.some(truth);
    case 'no': return !truth(values[0]);
    default: return values.filter((value) => value !== null).join('');
  }
}

export function evaluateFormula(source: string, read: (id: string) => FormulaValue): FormulaValue {
  return run(treeOf(source), read);
}
function references(source: string): string[] {
  return tokenize(source).filter((token) => token.kind === 'reference').map((token) => token.text.trim());
}

interface Named { id: string; name: string }
const same = (left: string, right: string) => left.trim().localeCompare(right.trim(), 'es', { sensitivity: 'base' }) === 0;
/** From what people write, with names, to what is stored, with ids. Throws an explanation when it is wrong. */
export function compileFormula(source: string, properties: readonly Named[]): string {
  const stored = source.replace(/"[^"]*"|\{([^{}]+)\}/g, (part, name: string | undefined) => {
    if (name === undefined) return part;
    const property = properties.find((item) => item.id === name.trim()) ?? properties.find((item) => same(item.name, name));
    if (!property) throw new Error(`No existe la propiedad «${name.trim()}».`);
    return `{${property.id}}`;
  });
  if (!stored.trim()) throw new Error('Escribe una fórmula.');
  treeOf(stored);
  return stored;
}
export function displayFormula(stored: string, properties: readonly Named[]): string {
  return stored.replace(/"[^"]*"|\{([^{}]+)\}/g, (part, id: string | undefined) => id === undefined ? part : `{${properties.find((item) => item.id === id)?.name ?? id}}`);
}
/** Whether a formula ends up depending on itself through others. */
export function hasFormulaCycle(id: string, formula: string, fields: readonly { id: string; formula?: string }[]): boolean {
  const seen = new Set<string>();
  const visit = (source: string): boolean => references(source).some((reference) => {
    if (reference === id) return true;
    if (seen.has(reference)) return false;
    seen.add(reference);
    const next = fields.find((field) => field.id === reference)?.formula;
    return Boolean(next && visit(next));
  });
  return visit(formula);
}
