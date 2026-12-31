<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowDownAZ, ArrowLeft, ArrowRight, ArrowUp, ArrowUpAZ, Columns3, Copy, Ellipsis, Heading, Link2, Paintbrush, Plus, Rows3, Trash2 } from '@lucide/vue';
import Table from '@/components/ui/Table.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Input from '@/components/ui/Input.vue';
import Popup from '@/components/ui/Popup.vue';
import TonePicker from '@/components/workspace/database/TonePicker.vue';
import { LINK_COLORS, linkColor, setLinkColor } from '@/components/block-editor/links';
import { readAddress, shortAddress } from '@/domain/links';
import { readableOn, TABLE_LOOKS, type CellAlign, type TableLook } from '@/domain/components/table-style';
import { PASTEL_TONES, STRONG_TONES } from '@/domain/database/properties';
import type { Tone } from '@/domain/workspace/types';
import Button from '@/components/ui/Button.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import type { MenuItem, MenuSelection } from '@/components/ui/menu';
import { sequenceEdits } from '@/domain/live/text-merge';
import { patchCell } from '@/components/block-editor/live-patch';
import { normalizeTableData, readTableCell, tableCellHtml, TABLE_LIMITS, type EditorTableData } from '@/components/block-editor/content';

const props = defineProps<{ id: string; model: EditorTableData }>();
const emit = defineEmits<{ change: [model: EditorTableData, group?: string] }>();

let nextId = 0;
/** Colours and alignment travel with their cell, so that adding, moving or removing rows and columns keeps them in place. In a header they are the ones of its column. */
function makeCell(value = '', html = '', color = '', align: CellAlign = 'left') {
  return { id: nextId++, initial: tableCellHtml(value, html), value, html, color, align };
}
const model = ref(props.model);
const headers = ref(props.model.headers.map((text, column) => makeCell(text, props.model.headerHtml?.[column], props.model.columnColors?.[column], props.model.align?.[column])));
const rows = ref(props.model.rows.map((row, index) => ({
  id: nextId++, color: props.model.rowColors?.[index] ?? '', cells: row.map((text, column) => makeCell(text, props.model.rowHtml?.[index]?.[column], props.model.cellColors?.[index]?.[column])),
})));
const headerless = ref(Boolean(props.model.headerless));
const designOf = (source: EditorTableData) => ({ look: source.look ?? 'grid' as TableLook, color: source.color ?? '', firstColumn: Boolean(source.firstColumn), totals: Boolean(source.totals), compact: Boolean(source.compact) });
const design = ref(designOf(props.model));
type Paint = 'cell' | 'row' | 'column';
const paint = ref<Paint>('cell');
const PAINTS: { id: Paint; label: string }[] = [{ id: 'cell', label: 'Celda' }, { id: 'row', label: 'Fila' }, { id: 'column', label: 'Columna' }];
const ALIGNS = [{ id: 'left', label: 'A la izquierda', icon: AlignLeft }, { id: 'center', label: 'Al centro', icon: AlignCenter }, { id: 'right', label: 'A la derecha', icon: AlignRight }] as const;
const looks = Object.entries(TABLE_LOOKS) as [TableLook, string][];
const widths = ref(props.model.columnWidths && [...props.model.columnWidths]);
const widthTotal = computed(() => widths.value?.reduce((total, width) => total + width, 0) ?? 0);
const activeRow = ref(-1);
const activeColumn = ref(0);
const tableRoot = ref<HTMLElement | null>(null);
const menuItems = computed<readonly MenuItem[]>(() => [
  { id: 'insert-row', label: 'Insertar fila debajo', icon: Rows3, disabled: rows.value.length >= TABLE_LIMITS.rows },
  { id: 'row-up', label: 'Subir fila', icon: ArrowUp, disabled: activeRow.value < 1 },
  { id: 'row-down', label: 'Bajar fila', icon: ArrowDown, disabled: activeRow.value < 0 || activeRow.value >= rows.value.length - 1 },
  { id: 'duplicate-row', label: 'Duplicar fila', icon: Copy, disabled: activeRow.value < 0 || rows.value.length >= TABLE_LIMITS.rows },
  { id: 'add-column', label: 'Insertar columna a la derecha', icon: Columns3, disabled: headers.value.length >= TABLE_LIMITS.columns },
  { id: 'column-left', label: 'Mover columna a la izquierda', icon: ArrowLeft, disabled: activeColumn.value < 1 },
  { id: 'column-right', label: 'Mover columna a la derecha', icon: ArrowRight, disabled: activeColumn.value >= headers.value.length - 1 },
  { id: 'sort-up', label: 'Ordenar de menor a mayor', icon: ArrowDownAZ, disabled: rows.value.length < 2 },
  { id: 'sort-down', label: 'Ordenar de mayor a menor', icon: ArrowUpAZ, disabled: rows.value.length < 2 },
  { id: 'toggle-header', label: headerless.value ? 'Usar la primera fila como encabezado' : 'Convertir encabezado en fila', icon: Heading, disabled: headerless.value ? rows.value.length < 2 : rows.value.length >= TABLE_LIMITS.rows },
  { id: 'remove-column', label: 'Quitar columna seleccionada', icon: Trash2, destructive: true, disabled: headers.value.length <= 1 },
  { id: 'remove-row', label: 'Quitar fila seleccionada', icon: Trash2, destructive: true, disabled: activeRow.value < 0 || rows.value.length <= 1 },
]);

function save(group?: string): void {
  emit('change', normalizeTableData({
    caption: model.value.caption,
    headers: headers.value.map((cell) => cell.value),
    rows: rows.value.map((row) => row.cells.map((cell) => cell.value)),
    headerless: headerless.value,
    columnWidths: widths.value,
    widthPercent: model.value.widthPercent,
    offsetPercent: model.value.offsetPercent,
    headerHtml: headers.value.map((cell) => cell.html),
    rowHtml: rows.value.map((row) => row.cells.map((cell) => cell.html)),
    ...design.value,
    align: headers.value.map((cell) => cell.align),
    columnColors: headers.value.map((cell) => cell.color),
    rowColors: rows.value.map((row) => row.color),
    cellColors: rows.value.map((row) => row.cells.map((cell) => cell.color)),
  }), group);
}

type Cell = ReturnType<typeof makeCell>;
/** Shows an edit made elsewhere. Cells keep their element, and with it the caret of whoever is writing. */
function update(next: EditorTableData): void {
  const cellsOf = (texts: readonly string[], html?: readonly string[]) => texts.map((text, column) => makeCell(text, html?.[column]));
  const nextRows = next.rows.map((row, index) => cellsOf(row, next.rowHtml?.[index]));
  const signature = (cells: readonly Cell[]) => JSON.stringify(cells.map((cell) => [cell.value, cell.html]));
  const changed: [Cell, Cell][] = [];
  const keep = (current: Cell[], incoming: Cell[]) => {
    if (current.length !== incoming.length) return incoming;
    current.forEach((cell, column) => { if (cell.value !== incoming[column].value || cell.html !== incoming[column].html) changed.push([cell, incoming[column]]); });
    return current;
  };
  const nextHeaders = keep(headers.value, cellsOf(next.headers, next.headerHtml));
  const merged = [...rows.value];
  for (const edit of sequenceEdits(rows.value.map((row) => signature(row.cells)), nextRows.map(signature)).reverse()) {
    const shared = Math.min(edit.end - edit.start, edit.to - edit.from);
    for (let index = 0; index < shared; index += 1) {
      const row = merged[edit.start + index];
      merged[edit.start + index] = { id: row.id, color: row.color, cells: keep(row.cells, nextRows[edit.from + index]) };
    }
    merged.splice(edit.start + shared, edit.end - edit.start - shared, ...nextRows.slice(edit.from + shared, edit.to).map((cells) => ({ id: nextId++, color: '', cells })));
  }
  for (const [cell, incoming] of changed) {
    const element = tableRoot.value?.querySelector<HTMLElement>(`[data-cell="${cell.id}"]`);
    if (element) patchCell(element, tableCellHtml(incoming.value, incoming.html));
    cell.value = incoming.value;
    cell.html = incoming.html;
  }
  nextHeaders.forEach((cell, column) => { cell.color = next.columnColors?.[column] ?? ''; cell.align = next.align?.[column] ?? 'left'; });
  merged.forEach((row, index) => {
    row.color = next.rowColors?.[index] ?? '';
    row.cells.forEach((cell, column) => { cell.color = next.cellColors?.[index]?.[column] ?? ''; });
  });
  design.value = designOf(next);
  headers.value = nextHeaders;
  rows.value = merged;
  headerless.value = Boolean(next.headerless);
  widths.value = next.columnWidths && [...next.columnWidths];
  model.value = next;
}
defineExpose({ update });

function cellWidth(column: number): string | undefined {
  return widths.value && `${widths.value[column] / widthTotal.value * 100}%`;
}

const numberOf = (text: string) => { const value = Number(text.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return /\d/.test(text) && Number.isFinite(value) ? value : null; };
function cellStyle(column: number, color = ''): Record<string, string | undefined> {
  const fill = color || headers.value[column].color;
  return { width: cellWidth(column), textAlign: headers.value[column].align === 'left' ? undefined : headers.value[column].align, '--cell': fill || undefined, '--cell-ink': fill ? readableOn(fill) : undefined };
}
function setDesign(change: Partial<typeof design.value>): void {
  design.value = { ...design.value, ...change };
  save();
}
const alignment = computed(() => headers.value[activeColumn.value]?.align ?? 'left');
function setAlign(align: CellAlign): void {
  const header = headers.value[activeColumn.value];
  if (!header) return;
  header.align = align;
  save();
}
/** What is painted is what holds the caret, or the first row when nothing does. */
const painted = computed(() => {
  const row = rows.value[Math.max(0, activeRow.value)];
  if (paint.value === 'column') return headers.value[activeColumn.value]?.color ?? '';
  return (paint.value === 'row' ? row?.color : row?.cells[activeColumn.value]?.color) ?? '';
});
function setPaint(color: string): void {
  const row = rows.value[Math.max(0, activeRow.value)];
  const target = paint.value === 'column' ? headers.value[activeColumn.value] : paint.value === 'row' ? row : row?.cells[activeColumn.value];
  if (!target) return;
  target.color = color;
  save();
}

function selectCell(row: number, column: number): void {
  activeRow.value = row;
  activeColumn.value = column;
}

function focusCell(row: number, column: number): void {
  void nextTick(() => {
    tableRoot.value?.querySelector<HTMLElement>(`[data-table-row="${row}"][data-table-column="${column}"]`)?.focus();
  });
}

function updateCell(event: Event, row: number, column: number): void {
  if (event instanceof InputEvent && event.isComposing) return;
  const element = event.currentTarget as HTMLElement;
  const cell = row < 0 ? headers.value[column] : rows.value[row].cells[column];
  const { text, html } = readTableCell(element);
  const value = text.slice(0, row < 0 ? TABLE_LIMITS.header : TABLE_LIMITS.cell);
  if (text !== value) {
    element.textContent = value;
    window.getSelection()?.collapse(element, element.childNodes.length);
  }
  const rich = text === value && html !== tableCellHtml(value) ? html : '';
  if (cell.value === value && cell.html === rich) return;
  cell.value = value;
  cell.html = rich;
  const type = event instanceof InputEvent ? event.inputType : '';
  save(type === 'insertText' || type === 'deleteContentBackward' || type === 'deleteContentForward' ? `${row}-${column}-${type}` : undefined);
}

function pasteCell(event: ClipboardEvent): void {
  event.preventDefault();
  const value = event.clipboardData?.getData('text/plain');
  // An address becomes a link: over the words that are selected, or as it is.
  const link = value && /^(?:https?:\/\/|www\.)\S+$/i.test(value.trim()) ? readAddress(value) : null;
  if (link) {
    const label = window.getSelection()?.toString();
    const anchor = Object.assign(document.createElement('a'), { textContent: label || shortAddress(link) });
    anchor.setAttribute('href', link);
    document.execCommand('insertHTML', false, anchor.outerHTML);
  } else if (value) document.execCommand('insertText', false, value);
}

/** Links: over what is selected, or the whole cell when nothing is. */
const linkOpen = ref(false);
const linkUrl = ref('');
const linkText = ref('');
const linkTint = ref<string | null>(null);
const linkWrong = ref(false);
const linkExists = ref(false);
let kept: Range | null = null;
function keepSelection(event: FocusEvent): void {
  const selection = window.getSelection();
  if (selection?.rangeCount && (event.currentTarget as HTMLElement).contains(selection.anchorNode)) kept = selection.getRangeAt(0).cloneRange();
}
const activeCell = () => tableRoot.value?.querySelector<HTMLElement>(`[data-table-row="${Math.max(headerless.value ? 0 : -1, activeRow.value)}"][data-table-column="${activeColumn.value}"]`) ?? null;
function linkTarget(): { cell: HTMLElement; range: Range; anchor: HTMLAnchorElement | null } | null {
  const cell = activeCell();
  if (!cell) return null;
  let range = kept && cell.contains(kept.commonAncestorContainer) ? kept : null;
  const at = range && (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement);
  const anchor = at?.closest('a') ?? (range?.collapsed !== false ? cell.querySelector('a') : null);
  if (!range || range.collapsed) { range = document.createRange(); range.selectNodeContents(cell); }
  return { cell, range, anchor: anchor && cell.contains(anchor) ? anchor : null };
}
watch(linkOpen, (open) => {
  if (!open) return;
  const target = linkTarget();
  linkWrong.value = false;
  linkExists.value = Boolean(target?.anchor);
  linkUrl.value = target?.anchor?.getAttribute('href') ?? '';
  linkTint.value = target?.anchor ? linkColor(target.anchor) : null;
  linkText.value = (target?.anchor?.textContent ?? target?.range.toString() ?? '').trim();
});
function applyLink(remove = false): void {
  const target = linkTarget();
  if (!target) return;
  const { cell, range, anchor } = target;
  if (remove) anchor?.replaceWith(...anchor.childNodes);
  else {
    const url = readAddress(linkUrl.value);
    if (!url) { linkWrong.value = true; return; }
    const link = anchor ?? document.createElement('a');
    if (!anchor) { range.deleteContents(); range.insertNode(link); }
    link.setAttribute('href', url);
    setLinkColor(link, linkTint.value);
    const label = linkText.value.trim() || shortAddress(url);
    if (link.textContent !== label) link.textContent = label;
  }
  kept = null;
  linkOpen.value = false;
  cell.dispatchEvent(new InputEvent('input'));
}

function addRow(): void {
  if (rows.value.length >= TABLE_LIMITS.rows) return;
  rows.value.push({ id: nextId++, color: '', cells: headers.value.map(() => makeCell()) });
  save();
  focusCell(rows.value.length - 1, 0);
}

function addColumn(): void {
  activeColumn.value = headers.value.length - 1;
  changeTable({ id: 'add-column' } as MenuSelection);
}
function changeTable({ id }: MenuSelection): void {
  const column = activeColumn.value;
  const row = activeRow.value;
  if (id === 'insert-row' || id === 'duplicate-row') {
    const cells = id === 'duplicate-row'
      ? rows.value[row].cells.map((cell) => makeCell(cell.value, cell.html, cell.color))
      : headers.value.map(() => makeCell());
    rows.value.splice(row + 1, 0, { id: nextId++, color: id === 'duplicate-row' ? rows.value[row].color : '', cells });
    focusCell(row + 1, column);
  } else if (id === 'row-up' || id === 'row-down') {
    const to = row + (id === 'row-up' ? -1 : 1);
    rows.value.splice(to, 0, ...rows.value.splice(row, 1));
    focusCell(to, column);
  } else if (id === 'column-left' || id === 'column-right') {
    const to = column + (id === 'column-left' ? -1 : 1);
    for (const cells of [headers.value, ...rows.value.map((item) => item.cells)]) cells.splice(to, 0, ...cells.splice(column, 1));
    widths.value?.splice(to, 0, ...widths.value.splice(column, 1));
    focusCell(headerless.value ? Math.max(0, row) : row, to);
  } else if (id === 'sort-up' || id === 'sort-down') {
    const total = design.value.totals ? rows.value.splice(-1) : [];
    const turn = id === 'sort-up' ? 1 : -1;
    rows.value = [...rows.value].sort((left, right) => {
      const [first, second] = [left.cells[column].value.trim(), right.cells[column].value.trim()];
      if (!first || !second) return first ? -1 : second ? 1 : 0;
      const [a, b] = [numberOf(first), numberOf(second)];
      return turn * (a !== null && b !== null ? a - b : first.localeCompare(second, 'es', { numeric: true }));
    }).concat(total);
  } else if (id === 'add-column') {
    headers.value.splice(column + 1, 0, makeCell(`Columna ${headers.value.length + 1}`));
    rows.value.forEach((item) => item.cells.splice(column + 1, 0, makeCell()));
    widths.value?.splice(column + 1, 0, widths.value[column]);
    focusCell(headerless.value ? Math.max(0, row) : row, column + 1);
  } else if (id === 'remove-column') {
    headers.value.splice(column, 1);
    rows.value.forEach((item) => item.cells.splice(column, 1));
    widths.value?.splice(column, 1);
    focusCell(headerless.value ? Math.max(0, row) : row, Math.min(column, headers.value.length - 1));
  } else if (id === 'remove-row') {
    rows.value.splice(row, 1);
    focusCell(Math.min(row, rows.value.length - 1), column);
  } else if (id === 'toggle-header') {
    const recreate = (cell: Cell, column: number) => makeCell(cell.value, cell.html, headers.value[column].color, headers.value[column].align);
    if (headerless.value) {
      const first = rows.value.shift();
      if (!first) return;
      headers.value = first.cells.map(recreate);
    } else {
      if (rows.value.length >= TABLE_LIMITS.rows) return;
      rows.value.unshift({ id: nextId++, color: '', cells: headers.value.map((cell) => makeCell(cell.value, cell.html)) });
      headers.value = headers.value.map((cell) => makeCell('', '', cell.color, cell.align));
    }
    headerless.value = !headerless.value;
    focusCell(headerless.value ? 0 : -1, column);
  } else return;
  save();
}

function handleCellKey(event: KeyboardEvent, row: number, column: number): void {
  if (event.isComposing) return;
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    event.stopPropagation();
    linkOpen.value = true;
  } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'a') {
    event.preventDefault();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(event.currentTarget as HTMLElement);
    selection?.removeAllRanges();
    selection?.addRange(range);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (row + 1 < rows.value.length) focusCell(row + 1, column);
  } else if (event.key === 'Tab') {
    const width = headers.value.length;
    const headerRows = headerless.value ? 0 : 1;
    const index = (row + headerRows) * width + column + (event.shiftKey ? -1 : 1);
    const length = (rows.value.length + headerRows) * width;
    if (index === length && rows.value.length < TABLE_LIMITS.rows) {
      event.preventDefault();
      addRow();
      return;
    }
    if (index < 0 || index >= length) return;
    event.preventDefault();
    focusCell(Math.floor(index / width) - headerRows, index % width);
  }
}
</script>

<template>
  <div ref="tableRoot" class="knote-table-component" :class="{ 'knote-table-captioned': model.caption && model.caption !== 'Tabla' }" @keydown.stop @input.stop @beforeinput.stop @paste.stop>
    <div class="knote-table-component-tools" role="group" aria-label="Acciones de la tabla">
      <span>{{ model.caption || 'Tabla' }}</span>
      <Popup :id="`${id}-link`" v-model="linkOpen" label="Enlace en la tabla" align="end" initial-focus class="knote-table-link">
        <template #trigger><span title="Enlace · Ctrl + K"><Link2 :size="15" aria-hidden="true" /></span></template>
        <form novalidate @submit.prevent="applyLink()">
          <Input :id="`${id}-link-url`" v-model="linkUrl" label="Dirección" placeholder="knote.karmancos.space" :status="linkWrong ? 'unvalidated' : undefined" :status-message="linkWrong ? 'Escribe una dirección web, un correo o #página' : undefined" @update:model-value="linkWrong = false" />
          <Input :id="`${id}-link-text`" v-model="linkText" label="Texto que se ve" placeholder="Igual que la dirección" />
          <div class="knote-format-swatches" role="group" aria-label="Color del enlace">
            <button v-for="option in LINK_COLORS" :key="option.id" type="button" class="knote-format-swatch" :style="{ color: option.color ?? 'var(--balsa-role-accent)' }" :aria-pressed="linkTint === option.color" :aria-label="'Enlace ' + option.label.toLowerCase()" :title="option.label" @click="linkTint = option.color">A</button>
          </div>
          <div><Button v-if="linkExists" variant="soft" color="neutral" size="sm" @click="applyLink(true)">Quitar enlace</Button><Button type="submit" variant="solid" size="sm">{{ linkExists ? 'Guardar' : 'Poner enlace' }}</Button></div>
        </form>
      </Popup>
      <Popup :id="`${id}-design`" label="Diseño de la tabla" size="md" align="end" class="knote-table-design">
        <template #trigger><span title="Colores y estilo"><Paintbrush :size="15" aria-hidden="true" /></span></template>
        <div class="knote-table-looks" role="radiogroup" aria-label="Estilo">
          <button v-for="[look, name] in looks" :key="look" type="button" role="radio" :aria-checked="design.look === look" :data-look="look" @click="setDesign({ look })"><i aria-hidden="true"><b /><b /><b /></i>{{ name }}</button>
        </div>
        <div class="knote-table-options">
          <span class="knote-table-color"><TonePicker :id="`${id}-color`" label="Color de la tabla" :value="(design.color || '#338ced') as Tone" @change="setDesign({ color: $event })" /><button type="button" :disabled="!design.color" @click="setDesign({ color: '' })">{{ design.color ? 'Quitar color' : 'Color de la tabla' }}</button></span>
          <span role="radiogroup" aria-label="Alineación de la columna"><button v-for="item in ALIGNS" :key="item.id" type="button" role="radio" :aria-checked="alignment === item.id" :aria-label="item.label" :title="item.label" @click="setAlign(item.id)"><component :is="item.icon" :size="15" aria-hidden="true" /></button></span>
        </div>
        <div class="knote-table-checks">
          <Checkbox :id="`${id}-first`" label="Destacar la primera columna" size="sm" :model-value="design.firstColumn" @update:model-value="setDesign({ firstColumn: $event })" />
          <Checkbox :id="`${id}-totals`" label="Última fila de totales" size="sm" :model-value="design.totals" @update:model-value="setDesign({ totals: $event })" />
          <Checkbox :id="`${id}-compact`" label="Filas compactas" size="sm" :model-value="design.compact" @update:model-value="setDesign({ compact: $event })" />
        </div>
        <div class="knote-table-paint">
          <div role="radiogroup" aria-label="Qué se pinta"><button v-for="item in PAINTS" :key="item.id" type="button" role="radio" :aria-checked="paint === item.id" @click="paint = item.id">{{ item.label }}</button></div>
          <div role="group" aria-label="Color de fondo"><button type="button" aria-label="Sin color" title="Sin color" data-none :aria-pressed="!painted" @click="setPaint('')" /><button v-for="tone in [...STRONG_TONES, ...PASTEL_TONES]" :key="tone" type="button" :style="{ '--tone': tone }" :aria-label="`Pintar de ${tone}`" :title="tone" :aria-pressed="painted === tone" @click="setPaint(tone)" /></div>
        </div>
      </Popup>
      <DropdownMenu :id="id" label="Opciones de tabla" :items="menuItems" variant="surface" align="end" @select="changeTable">
        <template #trigger><span title="Filas, columnas y orden"><Ellipsis :size="16" aria-hidden="true" /></span></template>
      </DropdownMenu>
    </div>
    <Table :caption="model.caption || 'Tabla'" variant="surface" density="compact" :column-count="headers.length" gridlines :hover="false" rounded="md" class="knote-editable-table" :class="{ 'knote-sized-table': widths }" :data-look="design.look" :data-first="design.firstColumn || undefined" :data-totals="design.totals || undefined" :data-compact="design.compact || undefined" :data-tinted="design.color ? '' : undefined" :style="design.color ? { '--table': design.color, '--table-ink': readableOn(design.color) } : undefined">
      <template #header>
        <thead v-if="!headerless">
          <tr>
            <th
              v-for="(cell, column) in headers" :key="cell.id" scope="col"
              contenteditable="true" tabindex="0" spellcheck="false" :data-cell="cell.id" data-table-row="-1" :data-table-column="column"
              :aria-label="`Encabezado ${column + 1}`" :data-painted="cell.color ? '' : undefined" :style="cellStyle(column)" v-html="cell.initial"
              @focus="selectCell(-1, column)" @input="updateCell($event, -1, column)" @keydown="handleCellKey($event, -1, column)"
              @compositionend="updateCell($event, -1, column)" @paste="pasteCell" @drop.prevent @blur="keepSelection"
            />
          </tr>
        </thead>
      </template>
      <tr v-for="(row, rowIndex) in rows" :key="row.id">
        <td
          v-for="(cell, column) in row.cells" :key="cell.id"
          contenteditable="true" tabindex="0" :data-cell="cell.id" :data-table-row="rowIndex" :data-table-column="column"
          :aria-label="`Fila ${rowIndex + 1}, columna ${column + 1}`" :data-painted="cell.color || row.color || headers[column].color ? '' : undefined" :style="cellStyle(column, cell.color || row.color)" v-html="cell.initial"
          @focus="selectCell(rowIndex, column)" @input="updateCell($event, rowIndex, column)" @keydown="handleCellKey($event, rowIndex, column)"
          @compositionend="updateCell($event, rowIndex, column)" @paste="pasteCell" @drop.prevent @blur="keepSelection"
        />
      </tr>
    </Table>
    <button v-if="rows.length < TABLE_LIMITS.rows" type="button" class="knote-table-add" data-add="row" contenteditable="false" aria-label="Añadir fila" title="Añadir fila" @click="addRow"><Plus :size="14" aria-hidden="true" /></button>
    <button v-if="headers.length < TABLE_LIMITS.columns" type="button" class="knote-table-add" data-add="column" contenteditable="false" aria-label="Añadir columna" title="Añadir columna" @click="addColumn"><Plus :size="14" aria-hidden="true" /></button>
  </div>
</template>
