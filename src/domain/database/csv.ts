import type { DatabaseField, DatabaseView, PageEntry, WorkspacePage } from '../workspace/types';
import { fold, pageProperties, parseNumber, propertyChoices, propertyText, propertyValue, setPropertyValue, toNumber, type Property } from './properties.js';
import { ensureOption, guessFieldType, parseCsv, toDay, writeCsv } from './schema.js';

export const CSV_ROW_LIMIT = 5_000;

/** Adds the rows of a file. Columns are matched by name; the ones that are new become properties. */
export function importCsv(page: WorkspacePage, source: string, makeId: () => string): { rows: number; fields: number } {
  const [header, ...rows] = parseCsv(source);
  if (!header || !rows.length) throw new Error('El archivo no tiene filas debajo de los nombres de las columnas.');
  if (rows.length > CSV_ROW_LIMIT) throw new Error(`El archivo tiene ${rows.length} filas y el máximo es ${CSV_ROW_LIMIT}.`);
  const known = pageProperties(page);
  const titled = known.find((property) => property.id === 'title')!;
  const named = header.findIndex((name) => [fold(titled.name), 'nombre', 'titulo', 'name', 'title'].includes(fold(name)));
  const titleColumn = Math.max(0, named);
  const added: DatabaseField[] = [];
  const targets = header.map((name, index): Property | null => {
    if (index === titleColumn) return titled;
    const existing = known.find((property) => property.id !== 'title' && fold(property.name) === fold(name));
    if (existing) return existing.type === 'formula' ? null : existing;
    const values = rows.map((row) => row[index] ?? '');
    if (!name && !values.some(Boolean)) return null;
    const field: DatabaseField = { id: 'field-' + makeId(), name: (name || `Columna ${index + 1}`).slice(0, 120), ...guessFieldType(values) };
    if (field.type === 'select') field.options = [];
    added.push(field);
    return pageProperties({ fields: [field] }).at(-1)!;
  });
  if (added.length) page.fields = [...page.fields ?? [], ...added];
  const entries = rows.map((row): PageEntry => {
    const entry: PageEntry = { id: makeId(), title: '', status: 'Por hacer', done: false, content: '', tags: [], subtasks: [] };
    targets.forEach((property, index) => {
      const text = row[index] ?? '';
      if (!property || !text) return;
      if (property.field && (property.kind === 'choice' || property.kind === 'choices')) {
        const names = property.kind === 'choice' ? [text] : text.split(',').map((item) => item.trim()).filter(Boolean);
        setPropertyValue(page, entry, property, names.map((item) => ensureOption(property.field!, item, makeId)));
      } else if (property.type === 'status' || property.type === 'priority') {
        const choice = propertyChoices(page, property).find((item) => fold(item.name) === fold(text));
        if (choice) setPropertyValue(page, entry, property, choice.id);
      } else if (property.kind === 'number') { const number = parseNumber(text); if (number !== null) setPropertyValue(page, entry, property, number); }
      else if (property.kind === 'date') setPropertyValue(page, entry, property, toDay(text) ?? (property.type === 'due' ? text : ''));
      else if (property.kind === 'checkbox') setPropertyValue(page, entry, property, /^(sí|si|true|x|1|yes)$/i.test(text));
      else if (property.type === 'title') entry.title = text.slice(0, 500);
      else if (property.type !== 'content') setPropertyValue(page, entry, property, text);
      else entry.content = text;
    });
    entry.title ||= 'Sin título';
    return entry;
  });
  page.entries.push(...entries);
  return { rows: entries.length, fields: added.length };
}

/** The rows on screen, with the visible columns, ready for any spreadsheet. */
export function exportCsv(page: WorkspacePage, entries: readonly PageEntry[], view: Pick<DatabaseView, 'hidden'>): string {
  const properties = pageProperties(page).filter((property) => property.id === 'title' || !view.hidden.includes(property.id));
  return writeCsv([properties.map((property) => property.name), ...entries.map((entry) => properties.map((property) => {
    const value = propertyValue(page, entry, property);
    // Spreadsheets in Spanish read numbers with a decimal comma.
    if (typeof value === 'number') return String(toNumber(value) ?? '').replace('.', ',');
    return property.kind === 'date' && typeof value === 'string' ? value : propertyText(page, entry, property);
  }))]);
}
