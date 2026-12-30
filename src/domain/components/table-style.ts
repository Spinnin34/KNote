/** The look of a table inside a document. Colours go in lists that run parallel to its rows and columns, with '' where there is none. */
export type TableLook = 'lines' | 'grid' | 'zebra' | 'cards' | 'plain';
export type CellAlign = 'left' | 'center' | 'right';
export interface TableStyle {
  look: TableLook; color: string; align: CellAlign[]; columnColors: string[]; rowColors: string[]; cellColors: string[][];
  /** The first column or the last row stand out, as headings and totals do. */
  firstColumn: boolean; totals: boolean; compact: boolean; columnWidths: number[]; widthPercent: number;
}
export const TABLE_LOOKS: Record<TableLook, string> = { lines: 'Líneas', grid: 'Cuadrícula', zebra: 'Filas alternas', cards: 'Filas sueltas', plain: 'Sin líneas' };

const hex = (value: unknown): string => (typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : '');
const colors = (value: unknown, length: number): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const list = Array.from({ length }, (_, index) => hex(value[index]));
  return list.some(Boolean) ? list : undefined;
};

/** Black or white, whichever is read better on that colour. */
export function readableOn(color: string): string {
  const [red, green, blue] = [1, 3, 5].map((at) => { const value = Number.parseInt(color.slice(at, at + 2), 16) / 255; return value <= .03928 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; });
  return .2126 * red + .7152 * green + .0722 * blue > .3 ? '#0a0a0b' : '#ffffff';
}

/** Only what is valid for a table of this size, and only what is not as usual. */
export function normalizeTableStyle(value: Partial<Record<keyof TableStyle, unknown>>, columns: number, rows: number): Partial<Omit<TableStyle, 'columnWidths' | 'widthPercent'>> & { columnWidths?: number[]; widthPercent?: number } {
  const align = Array.isArray(value.align) ? Array.from({ length: columns }, (_, index): CellAlign => (value.align as unknown[])[index] === 'center' ? 'center' : (value.align as unknown[])[index] === 'right' ? 'right' : 'left') : [];
  const cells = Array.isArray(value.cellColors) ? Array.from({ length: rows }, (_, row) => colors((value.cellColors as unknown[])[row], columns) ?? Array.from({ length: columns }, () => '')) : [];
  const columnColors = colors(value.columnColors, columns);
  const rowColors = colors(value.rowColors, rows);
  const widths = value.columnWidths;
  return {
    ...(typeof value.look === 'string' && value.look !== 'grid' && Object.hasOwn(TABLE_LOOKS, value.look) ? { look: value.look as TableLook } : {}),
    ...(hex(value.color) ? { color: hex(value.color) } : {}),
    ...(align.some((side) => side !== 'left') ? { align } : {}),
    ...(columnColors ? { columnColors } : {}), ...(rowColors ? { rowColors } : {}), ...(cells.some((row) => row.some(Boolean)) ? { cellColors: cells } : {}),
    ...(value.firstColumn === true ? { firstColumn: true } : {}), ...(value.totals === true ? { totals: true } : {}), ...(value.compact === true ? { compact: true } : {}),
    ...(Array.isArray(widths) && widths.length === columns && widths.every((width: unknown) => typeof width === 'number' && width > 0 && width <= 10_000) ? { columnWidths: widths as number[] } : {}),
    ...(typeof value.widthPercent === 'number' && value.widthPercent >= 1 && value.widthPercent < 100 ? { widthPercent: value.widthPercent } : {}),
  };
}

/** The colour behind a cell: its own, or else the one of its row, or else the one of its column. */
export const cellColor = (style: Partial<TableStyle>, row: number, column: number): string | undefined =>
  style.cellColors?.[row]?.[column] || style.rowColors?.[row] || style.columnColors?.[column] || undefined;

const KEYS = ['style', 'color', 'firstColumn', 'totals', 'compact', 'columns', 'rows', 'cells', 'widths', 'width'];
/** The options agents write after the name of a table. Rows and columns count from 1, without the header. */
export function readTableOptions(options: Record<string, unknown>): { style: Partial<TableStyle>; problems: string[] } {
  const problems = Object.keys(options).filter((key) => !KEYS.includes(key)).map((key) => `No existe «${key}». Hay: ${KEYS.join(', ')}`);
  if (options.style !== undefined && !Object.hasOwn(TABLE_LOOKS, String(options.style))) problems.push(`style: debe ser ${Object.keys(TABLE_LOOKS).join(', ')}`);
  if (options.color !== undefined && !hex(options.color)) problems.push('color: debe ser #rrggbb');
  const numbered = (name: 'columns' | 'rows'): string[] | undefined => {
    if (options[name] === undefined) return undefined;
    const list: string[] = [];
    for (const [key, value] of Object.entries(options[name] ?? {})) {
      const at = Number(key);
      if (!Number.isInteger(at) || at < 1 || at > 200 || !hex(value)) problems.push(`${name}: es un objeto como {"2":"#ffc9a3"}, contando desde 1`);
      else list[at - 1] = hex(value);
    }
    return Array.from(list, (value) => value ?? '');
  };
  const cells: string[][] = [];
  for (const [key, value] of Object.entries(options.cells ?? {})) {
    const [, row, column] = /^(\d{1,3}),(\d{1,2})$/.exec(key) ?? [];
    if (!Number(row) || !Number(column) || !hex(value)) problems.push('cells: es un objeto como {"2,3":"#ffc9a3"}: fila y columna, contando desde 1');
    else (cells[Number(row) - 1] ??= [])[Number(column) - 1] = hex(value);
  }
  const [columnColors, rowColors] = [numbered('columns'), numbered('rows')];
  return {
    problems: [...new Set(problems)],
    style: {
      ...(options.style ? { look: options.style as TableLook } : {}), ...(options.color ? { color: hex(options.color) } : {}),
      ...(columnColors ? { columnColors } : {}), ...(rowColors ? { rowColors } : {}), ...(cells.length ? { cellColors: Array.from(cells, (row) => Array.from(row ?? [], (value) => value ?? '')) } : {}),
      ...(options.firstColumn === true ? { firstColumn: true } : {}), ...(options.totals === true ? { totals: true } : {}), ...(options.compact === true ? { compact: true } : {}),
      ...(Array.isArray(options.widths) ? { columnWidths: options.widths as number[] } : {}), ...(typeof options.width === 'number' ? { widthPercent: options.width } : {}),
    },
  };
}
export function tableStyleMarkdown(style: Partial<TableStyle>): string {
  const numbered = (list: string[] | undefined) => (list?.some(Boolean) ? Object.fromEntries(list.flatMap((value, index) => (value ? [[index + 1, value]] : []))) : undefined);
  const cells = style.cellColors?.flatMap((row, index) => row.flatMap((value, column) => (value ? [[`${index + 1},${column + 1}`, value]] : [])));
  const options = {
    style: style.look, color: style.color, firstColumn: style.firstColumn, totals: style.totals, compact: style.compact,
    columns: numbered(style.columnColors), rows: numbered(style.rowColors), cells: cells?.length ? Object.fromEntries(cells) as Record<string, string> : undefined, widths: style.columnWidths, width: style.widthPercent,
  };
  const json = JSON.stringify(options);
  return json === '{}' ? '' : json;
}
