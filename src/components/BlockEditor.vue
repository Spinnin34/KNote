<script setup lang="ts">
import { caretRect, keyboardOverlap } from '@/lib/visible-area';
import { computed, createApp, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, Bold, Check, ChevronDown, Code2, Columns3, Copy, FileText, GripVertical, Highlighter, Image as ImageIcon, IndentDecrease, IndentIncrease, Italic,
  Heading1, Heading2, Heading3, Keyboard, Link2, List, ListOrdered, ListTodo, Minus, Plus, Quote, Repeat2, Sigma, Strikethrough, Table as TableIcon,
  BookOpen, ListTree, SeparatorHorizontal, Trash2, Type, Underline, Unlink, X,
  LayoutGrid,
} from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import CommandMenu from '@/components/ui/CommandMenu.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import Icon from '@/components/ui/Icon.vue';
import ColorPicker from '@/components/ui/ColorPicker.vue';
import Attachment from '@/components/ui/Attachment.vue';
import TableBlockEditor from '@/components/BlockTableEditor.vue';
import ComponentGallery from '@/components/document/ComponentGallery.vue';
import { componentHost } from '@/components/document/mount';
import { iconOf } from '@/components/document/tools';
import { COMPONENT_GROUPS, COMPONENTS, type ComponentShape } from '@/domain/components/catalog';
import type { CommandGroup, CommandItem } from '@/components/ui/command';
import type { MenuItem, MenuSelection } from '@/components/ui/menu';
import { CALL_OUT_ICONS, EMPTY_TABLE, LANGUAGE_IDS, LANGUAGES, RICH_PREFIX, TABLE_LIMITS, calloutGlyph, codeBlockText, initialHtml, normalizeTableData, safeBlockColor, safeFontSize, safeLanguage, sanitizeNodes, tableDataFromBlock, textAlignment, type EditorTableData } from '@/components/block-editor/content';
import { refreshDocumentOutline } from '@/components/block-editor/outline';
import { blankElement, createBlock, createTaskCheckbox, isColumnBlockId } from '@/components/block-editor/block-factory';
import { blockFromListItem, convertListItemsToList, listItemContent, mergeAdjacentLists, replaceSelectedListItems } from '@/components/block-editor/list-transformations';
import {
  cleanGeneratedStyles, deleteAcrossLines, isAtom, isCaretAtEnd, isCaretAtStart, isCaretOnTrailingBlankLine, isEmptyLine, joinLists,
  liftOut, lineAt, lineEnd, lineStart, linesIn, mergeLines, removeBlock, repairStructure, trimTrailingBreaks, type CaretPoint,
} from '@/components/block-editor/editing';
import { clipboardBlocks, insertBlocks, plainTextBlocks } from '@/components/block-editor/paste';
import { createLink, LINK_COLORS, linkAt, linkColor, linkNodes, setLinkColor, TEXT_COLORS, typedLink, unlink } from '@/components/block-editor/links';
import LinkCard from '@/components/block-editor/LinkCard.vue';
import { linkAddress, readAddress, shortAddress } from '@/domain/links';
import { findPages, openAddress, pageTitle } from '@/lib/open-link';
import { captureDocumentSelection, createDocumentHistory, restoreDocumentSelection } from '@/components/block-editor/history';
import { patchDocument, writtenOffset, writtenRange } from '@/components/block-editor/live-patch';
import LiveCarets from '@/components/live/LiveCarets.vue';
import { mergeText } from '@/domain/live/text-merge';
import { getBlockImage, retainBlockImage, saveBlockImage } from '@/lib/block-images';

const props = defineProps<{ modelValue: string; pageId: string; placeholder?: string; liveEntry?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: string]; notice: [title: string, description: string] }>();

const editor = ref<HTMLElement | null>(null);
const toolbar = ref<HTMLElement | null>(null);
const shell = ref<HTMLElement | null>(null);
const linkDraft = ref('');
const linkTint = ref<string | null>(null);
/** The caret is alone, so there is nothing to give a format to: only a link to write. */
const linkAlone = ref(false);
/** Words that are not an address look for a page of one's own. */
const linkPages = computed(() => linkEditorOpen.value && linkDraft.value.trim() && !readAddress(linkDraft.value) ? findPages(linkDraft.value) : []);
const linkEditorOpen = ref(false);
const linkInvalid = ref(false);
const selectionOpen = ref(false);
const selectedBold = ref(false);
const selectedItalic = ref(false);
const selectedUnderline = ref(false);
const selectedStrike = ref(false);
const selectedCode = ref(false);
const selectedLink = ref(false);
const formatBlocksOpen = ref(false);
const formatQuery = ref('');
const formatGroups = ref<readonly CommandGroup[]>([]);
const colorMenuOpen = ref(false);
// The formatting bar grows away from the selected text, so its drawer never covers it.
const toolbarPlacement = ref<'above' | 'below' | 'sheet'>('above');
const toolbarPosition = ref<Record<string, string>>({ left: '8px', top: '8px' });
const editorFocused = ref(false);
const keyboardInset = ref(0);
/** Where what can be seen ends, from the top: an iPhone is not always right about the height of its own window. */
const visibleEnd = ref(0);
const selectedBlockLabel = ref('Texto');
const formatDrawer = computed<'blocks' | 'color' | 'link' | null>(() =>
  formatBlocksOpen.value ? 'blocks' : colorMenuOpen.value ? 'color' : linkEditorOpen.value ? 'link' : null);
/** While the mouse is dragging over the text the floating controls stay away: the selection would jump into them. */
const selecting = ref(false);
let selectionPress: { x: number; y: number } | null = null;
const formatPanelVisible = computed(() => formatDrawer.value !== null || (selectionOpen.value && !touchInterface.value && !selecting.value));
const mobileBarVisible = computed(() => touchInterface.value && editorFocused.value && !insertMenu.value);
const insertMenu = ref<{ anchor: HTMLElement; source: 'slash' | 'button' } | null>(null);
const insertQuery = ref('');
const insertPosition = ref<Record<string, string>>({});
const hoveredBlock = ref<HTMLElement | null>(null);
const blockActionsPosition = ref<{ left: string; top: string } | null>(null);
// Hover controls are for a mouse. On touch screens they got in the way of every tap.
const touchInterface = ref(typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches === true);
function deviceCanHover(): boolean {
  return window.matchMedia?.('(hover: hover)').matches !== false;
}
const typingHidesBlockActions = ref(false);
const draggedBlock = ref<HTMLElement | null>(null);
const blockContextMenuOpen = ref(false);
const contextTargetBlock = ref<HTMLElement | null>(null);
const blockContextMenuId = `block-context-${props.pageId}-${Math.random().toString(36).slice(2, 8)}`;
const TURN_INTO_OPTIONS: readonly [string, string, MenuItem['icon']][] = [
  ['block:paragraph', 'Texto', Type], ['block:heading1', 'Encabezado 1', Heading1], ['block:heading2', 'Encabezado 2', Heading2],
  ['block:heading3', 'Encabezado 3', Heading3], ['block:bullet', 'Lista con viñetas', List], ['block:numbered', 'Lista numerada', ListOrdered],
  ['block:task', 'Lista de tareas', ListTodo], ['block:toggle', 'Desplegable', ChevronDown], ['block:quote', 'Cita', Quote],
  ['block:callout-icon', 'Destacado', Highlighter], ['block:code', 'Código', Code2],
];
const blockContextMenuItems = computed<readonly MenuItem[]>(() => {
  const block = contextTargetBlock.value ?? hoveredBlock.value;
  const turnInto = block ? TURN_INTO_OPTIONS.filter(([id]) => canApplyBlock(id, [block])) : [];
  return [
    ...(block?.matches('pre, .knote-callout, .knote-image-block, .knote-component') ? [{ id: 'settings', label: 'Configurar bloque' }] : []),
    ...(turnInto.length ? [{ id: 'turn-into', label: 'Convertir en', icon: Repeat2, type: 'submenu' as const, children: turnInto.map(([id, label, icon]) => ({ id: 'turn:' + id, label, icon })) }] : []),
    { id: 'duplicate', label: 'Duplicar', icon: Copy, shortcut: 'Ctrl+D' },
    { id: 'move-up', label: 'Mover arriba', icon: ArrowUp, disabled: !block?.previousElementSibling },
    { id: 'move-down', label: 'Mover abajo', icon: ArrowDown, disabled: !block?.nextElementSibling },
    { id: 'delete-block', label: 'Eliminar bloque', icon: Trash2, destructive: true },
  ];
});
const insertionAnchor = ref<HTMLElement | null>(null);
const imagePickerOpen = ref(false);
const imagePickerPosition = ref({ left: '0px', top: '0px' });
const selectedImageFiles = ref<readonly File[]>([]);
const imageError = ref('');
const activeCodeBlock = ref<HTMLElement | null>(null);
const codeToolbarPosition = ref({ left: '0px', top: '0px' });
const codeLanguageMenuOpen = ref(false);
const codeLanguageQuery = ref('');
const codeLanguageTrigger = ref<HTMLElement | null>(null);
const codeLanguagePosition = ref<Record<string, string>>({});
const copiedCode = ref(false);
const copyCodeUnavailable = ref(false);
const activeCallout = ref<HTMLElement | null>(null);
const calloutToolsPinned = ref(false);
const calloutColorDraft = ref('#d4d4d8');
const calloutIconMenuOpen = ref(false);
const activeImage = ref<HTMLElement | null>(null);
const imageToolsPinned = ref(false);
const imageToolbarPosition = ref({ left: '0px', top: '0px' });
const imageResizePosition = ref({ left: '0px', top: '0px', width: '0px', height: '0px' });
const imageResizeDirections = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
const imageResizeLabels: Record<(typeof imageResizeDirections)[number], string> = {
  nw: 'Cambiar tamaño desde arriba a la izquierda', n: 'Cambiar tamaño desde arriba', ne: 'Cambiar tamaño desde arriba a la derecha',
  e: 'Cambiar tamaño desde la derecha', se: 'Cambiar tamaño desde abajo a la derecha', s: 'Cambiar tamaño desde abajo',
  sw: 'Cambiar tamaño desde abajo a la izquierda', w: 'Cambiar tamaño desde la izquierda',
};
const tableApps = new Map<HTMLElement, ReturnType<typeof createApp>>();
const tableEditors = new WeakMap<HTMLElement, { update: (data: EditorTableData) => void }>();
let nextTableId = 0;
const components = componentHost(() => editor.value, { id: `${props.pageId}-${Math.random().toString(36).slice(2, 7)}`, changed: (group) => emitDocument(false, group) });
let savedRange: Range | null = null;
let savedSelectedBlocks: HTMLElement[] = [];
let lastModelValue = props.modelValue;
// What the page on screen reads as, without edits still to be reported (a half-written command, a composition).
let drawnValue = props.modelValue;
let waitingValue: string | null = null;
let history = createDocumentHistory(props.modelValue);
let composing = false;
let renderingVersion = false;
let selectionFrame = 0;
const imageObjectUrls = new Map<string, string>();
const imageLoads = new Map<string, Promise<string | null>>();
const retainedImages = new Map<string, () => void>();
let imageRequestVersion = 0;
const imageUploading = ref(false);
interface BlockPointerDragState { pointerId: number; block: HTMLElement; startX: number; startY: number }
let blockPointerDrag: BlockPointerDragState | null = null;
let suppressBlockClickUntil = 0;
let dismissedSlashBlock: HTMLElement | null = null;
let dropPlaceholder: HTMLElement | null = null;
let blockDragPreview: HTMLElement | null = null;
let dropAnchorTarget: HTMLElement | null = null;
let dropAnchorRect: { top: number; height: number } | null = null;
let dropBlockRects = new Map<HTMLElement, { documentTop: number; height: number }>();
interface ImageResizeState { pointerId: number; figure: HTMLElement; direction: (typeof imageResizeDirections)[number]; startX: number; startY: number; startWidth: number; startOffset: number; parentWidth: number; ratio: number }
let imageResizeState: ImageResizeState | null = null;

const codeLanguageGroups: readonly CommandGroup[] = [{
  id: 'code-languages', label: 'Lenguajes', items: LANGUAGES.map(([id, label]) => ({ id, label, keywords: ['lenguaje', id] })),
}];
const calloutIconItems: readonly MenuItem[] = CALL_OUT_ICONS.map((item) => ({ id: `callout-icon:${item.id}`, label: item.label, icon: item.icon }));

const slashBlockGroups: readonly CommandGroup[] = [{
  id: 'insert-text', label: 'Bloques básicos', items: [
    { id: 'block:paragraph', label: 'Texto', description: 'Empieza a escribir con texto normal.', keywords: ['párrafo', 'normal'], icon: Type },
    { id: 'block:heading1', label: 'Encabezado 1', description: 'Título grande de sección.', shortcut: '#', keywords: ['título', 'h1'], icon: Heading1 },
    { id: 'block:heading2', label: 'Encabezado 2', description: 'Título mediano de sección.', shortcut: '##', keywords: ['título', 'h2'], icon: Heading2 },
    { id: 'block:heading3', label: 'Encabezado 3', description: 'Título pequeño de sección.', shortcut: '###', keywords: ['título', 'h3'], icon: Heading3 },
    { id: 'block:heading4', label: 'Encabezado 4', description: 'Subtítulo discreto.', shortcut: '####', keywords: ['título', 'h4'], icon: Type },
    { id: 'block:bullet', label: 'Lista con viñetas', description: 'Una lista sencilla con puntos.', shortcut: '-', keywords: ['lista', 'puntos'], icon: List },
    { id: 'block:numbered', label: 'Lista numerada', description: 'Una lista con números.', shortcut: '1.', keywords: ['lista', 'orden'], icon: ListOrdered },
    { id: 'block:task', label: 'Lista de tareas', description: 'Pendientes con casilla para marcar.', shortcut: '[]', keywords: ['checkbox', 'pendientes', 'todo'], icon: ListTodo },
    { id: 'block:toggle', label: 'Lista desplegable', description: 'Oculta contenido dentro de un título.', keywords: ['plegable', 'toggle'], icon: ChevronDown },
    { id: 'block:quote', label: 'Cita', description: 'Resalta una frase o una cita.', shortcut: '"', keywords: ['bloque de cita'], icon: Quote },
    { id: 'block:highlight', label: 'Destacado', description: 'Marca el texto con un fondo.', keywords: ['resaltar', 'marca'], icon: Highlighter },
  ],
}, {
  id: 'insert-content', label: 'Contenido', items: [
    { id: 'block:callout-icon', label: 'Cita destacada con icono', description: 'Un aviso con icono para llamar la atención.', keywords: ['aviso', 'callout', 'icono'], icon: Quote },
    { id: 'block:callout-plain', label: 'Cita destacada', description: 'Un aviso con color, sin icono.', keywords: ['aviso', 'callout', 'color'], icon: Quote },
    { id: 'block:table', label: 'Tabla', description: 'Filas y columnas editables.', keywords: ['filas', 'columnas', 'tabla'], icon: TableIcon },
    { id: 'block:code', label: 'Código', description: 'Fragmento de código con resaltado.', shortcut: '```', keywords: ['programación', 'pre'], icon: Code2 },
    { id: 'block:image', label: 'Imagen', description: 'Sube o pega una imagen.', keywords: ['foto', 'archivo', 'media'], icon: ImageIcon },
    { id: 'link', label: 'Enlace', description: 'A una web, a un correo o a otra página.', keywords: ['link', 'url', 'dirección', 'página', 'web'], icon: Link2 },
    { id: 'block:equation', label: 'Ecuación en bloque', description: 'Una fórmula en su propia línea.', keywords: ['math', 'fórmula'], icon: Sigma },
  ],
}, {
  id: 'insert-layout', label: 'Estructura', items: [
    { id: 'block:divider', label: 'Divisor', description: 'Separa secciones con una línea.', shortcut: '---', keywords: ['línea', 'separador'], icon: Minus },
    { id: 'block:toc', label: 'Índice de contenidos', description: 'Enlaces a los encabezados de la página.', keywords: ['índice', 'encabezados', 'navegar'], icon: ListTree },
    { id: 'block:page-break', label: 'Salto de página', description: 'Empieza una página nueva al exportar a PDF.', keywords: ['pdf', 'imprimir', 'sección'], icon: SeparatorHorizontal },
    { id: 'block:definition', label: 'Definición', description: 'Un término y su explicación.', keywords: ['glosario', 'término'], icon: BookOpen },
    ...[2, 3, 4, 5].map((count) => ({ id: `block:columns:${count}`, label: `${count} columnas`, description: `Reparte el contenido en ${count} columnas.`, keywords: ['columnas', 'diseño'], icon: Columns3 })),
    { id: 'block:columns:wide-left', label: 'Columna lateral derecha', description: 'Columna principal ancha con un lateral a la derecha.', keywords: ['columnas', 'imagen', 'diseño'], icon: Columns3 },
    { id: 'block:columns:wide-right', label: 'Columna lateral izquierda', description: 'Columna principal ancha con un lateral a la izquierda.', keywords: ['columnas', 'imagen', 'diseño'], icon: Columns3 },
  ],
}, ...(Object.keys(COMPONENT_GROUPS) as ComponentShape['group'][]).map((group): CommandGroup => ({
  id: 'insert-' + group, label: COMPONENT_GROUPS[group],
  items: [...(group === 'content' ? [{ id: 'gallery', label: 'Ver todos los componentes', description: 'Elige por cómo se ven.', keywords: ['galería', 'componente', 'catálogo'], icon: LayoutGrid }] : []), ...COMPONENTS.filter((item) => item.group === group).map((item) => ({ id: 'block:component:' + item.id, label: item.name, description: item.description, keywords: [...item.keywords, 'componente'], icon: iconOf(item.icon) }))],
}))];

function mountTableBlocks(root: HTMLElement): void {
  for (const [block, app] of tableApps) {
    if (!root.contains(block)) {
      app.unmount();
      tableApps.delete(block);
    }
  }
  root.querySelectorAll<HTMLElement>('.knote-table-block').forEach((block) => {
    if (tableApps.has(block)) return;
    const data = tableDataFromBlock(block);
    block.replaceChildren();
    block.contentEditable = 'false';
    block.dataset.knoteTable = JSON.stringify(data);
    const id = `table-${props.pageId}-${++nextTableId}`;
    const app = createApp(TableBlockEditor, {
      id,
      model: data,
      onChange: (value: EditorTableData, group?: string) => {
        block.dataset.knoteTable = JSON.stringify(value);
        emitDocument(false, group ? `${id}-${group}` : '');
      },
    });
    tableEditors.set(block, app.mount(block) as unknown as { update: (data: EditorTableData) => void });
    tableApps.set(block, app);
  });
  components.mount();
}
function unmountTableBlocks(): void {
  tableApps.forEach((app) => app.unmount());
  tableApps.clear();
  components.unmount();
}
function rootElement(): HTMLElement | null { return editor.value; }
function directBlock(node: Node | null): HTMLElement | null {
  const root = rootElement();
  if (!root || !node) return null;
  let element = node instanceof HTMLElement ? node : node.parentElement;
  while (element && element !== root) {
    const callout = element.closest<HTMLElement>('.knote-component') ?? element.closest<HTMLElement>('.knote-callout, .knote-toc, dl');
    if (callout instanceof HTMLElement && root.contains(callout)) return callout;
    // A list is one editor block. Returning each LI here created a fresh
    // manager for every line and made dragging/deleting a list unpredictable.
    if (element instanceof HTMLLIElement && element.parentElement
      && ['UL', 'OL'].includes(element.parentElement.tagName)) return element.parentElement;
    const figure = element.closest<HTMLElement>('figure.knote-image-block');
    if (figure && root.contains(figure)) return figure;
    if (['P', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'HR', 'DETAILS', 'FIGURE'].includes(element.tagName)) return element;
    if (element instanceof HTMLDivElement && (element.classList.contains('knote-table-block') || element.classList.contains('knote-component') || element.classList.contains('knote-preview-columns') || element.classList.contains('knote-equation'))) return element;
    if (element.parentElement === root && element.tagName !== 'DIV') return element;
    if (element.parentElement === root && element.tagName === 'DIV'
      && (element.classList.contains('knote-callout') || element.classList.contains('knote-table-block') || element.classList.contains('knote-component') || element.classList.contains('knote-preview-columns') || element.classList.contains('knote-equation'))) return element;
    element = element.parentElement;
  }
  return null;
}
function nearestBlockAtY(clientY: number): HTMLElement | null {
  const root = rootElement();
  if (!root) return null;
  const candidates = Array.from(root.querySelectorAll<HTMLElement>(
    'p, h1, h2, h3, h4, ul, ol, blockquote, pre, hr, details, figure, dl, .knote-toc, .knote-callout, .knote-table-block, .knote-component, .knote-preview-columns, .knote-equation',
  )).filter((candidate) => directBlock(candidate) === candidate);
  let nearest: HTMLElement | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  let nearestHeight = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const rect = candidate.getBoundingClientRect();
    const distance = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
    const style = getComputedStyle(candidate);
    const margin = Math.max(8, Number.parseFloat(style.marginTop) || 0, Number.parseFloat(style.marginBottom) || 0);
    if (distance > margin) continue;
    if (distance < nearestDistance || (distance === nearestDistance && rect.height < nearestHeight)) {
      nearest = candidate;
      nearestDistance = distance;
      nearestHeight = rect.height;
    }
  }
  return nearest;
}
function blockAtPointer(target: Element, clientY: number): HTMLElement | null {
  const root = rootElement();
  const block = directBlock(target);
  if (block) return block;
  if (!root || (!root.contains(target) && target !== shell.value)) return null;
  return nearestBlockAtY(clientY);
}
function editorHitAreaContains(clientX: number): boolean {
  const bounds = shell.value?.getBoundingClientRect();
  if (!bounds) return false;
  const sideReach = window.innerWidth <= 680 ? 12 : 90;
  return clientX >= bounds.left - sideReach && clientX <= bounds.right + sideReach;
}
function showBlockActions(block: HTMLElement): void {
  if (touchInterface.value) return;
  if (hoveredBlock.value === block && blockActionsPosition.value) return;
  hoveredBlock.value = block;
  blockActionsPosition.value = blockActionsAt(block);
}
function canDropBlock(dragged: HTMLElement, target: HTMLElement): boolean {
  if (dragged === target || dragged.contains(target) || !dragged.parentElement || !target.parentElement) return false;
  if (dragged instanceof HTMLLIElement) {
    return target instanceof HTMLLIElement
      && ['UL', 'OL'].includes(dragged.parentElement.tagName)
      && ['UL', 'OL'].includes(target.parentElement.tagName);
  }
  if (target instanceof HTMLLIElement || ['UL', 'OL'].includes(target.parentElement.tagName)) return false;
  const isBlockContainer = (element: HTMLElement): boolean =>
    element === rootElement()
    || element.classList.contains('knote-preview-column')
    || (element.tagName === 'DIV' && element.parentElement?.tagName === 'DETAILS');
  return isBlockContainer(dragged.parentElement) && isBlockContainer(target.parentElement);
}
function textBlockAt(node: Node | null): HTMLElement | null {
  const root = rootElement();
  const element = node instanceof HTMLElement ? node : node?.parentElement;
  const line = element?.closest('p, h1, h2, h3, h4, summary, figcaption');
  return line instanceof HTMLElement && root?.contains(line) ? line : directBlock(node);
}
/** Selecting a whole line with three clicks also takes the start of the next one, where nothing is selected. */
function trimmedSelection(root: HTMLElement, range: Range): Range {
  const next = range.cloneRange();
  if (range.collapsed || range.endContainer === root) return next;
  const line = lineAt(root, range.endContainer) ?? directBlock(range.endContainer);
  if (!line || line.contains(range.startContainer)) return next;
  const taken = document.createRange();
  taken.setStart(line, 0);
  taken.setEnd(range.endContainer, range.endOffset);
  if (hasVisibleEditorText(taken.toString()) || taken.cloneContents().querySelector('img, input')) return next;
  const from = writtenOffset(root, range.startContainer, range.startOffset);
  const to = writtenOffset(root, range.endContainer, range.endOffset);
  const end = to > from ? writtenRange(root, from, to) : null;
  if (end) next.setEnd(end.endContainer, end.endOffset);
  return next;
}
function rememberSelection(allowCollapsed = true): void {
  const root = rootElement();
  const selection = window.getSelection();
  if (!root || !selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return;
  if (range.collapsed && (!allowCollapsed || formatDrawer.value)) return;
  savedRange = trimmedSelection(root, range);
  if (!range.collapsed && selection.toString().trim()) {
    savedSelectedBlocks = resolveSelectedBlocks(root, savedRange);
  } else {
    savedSelectedBlocks = [];
  }
}
function restoreSelection(): Range | null {
  const root = rootElement();
  if (!root || !savedRange || !root.contains(savedRange.startContainer) || !root.contains(savedRange.endContainer)) return null;
  root.focus({ preventScroll: true });
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(savedRange);
  return savedRange;
}
function scheduleSelectionUpdate(): void {
  if (selectionFrame) cancelAnimationFrame(selectionFrame);
  selectionFrame = requestAnimationFrame(() => {
    selectionFrame = 0;
    updateSelectionToolbar();
    if (insertMenu.value?.anchor.isConnected) insertPosition.value = commandPosition(insertMenu.value.anchor);
    if (codeLanguageMenuOpen.value && codeLanguageTrigger.value) codeLanguagePosition.value = commandPosition(codeLanguageTrigger.value);
    if (hoveredBlock.value?.isConnected) blockActionsPosition.value = blockActionsAt(hoveredBlock.value);
    updateLinePlaceholder();
    if (linkCard.value) { if (linkCard.value.link.isConnected) placeLinkCard(linkCard.value.link); else hideLinkCard(); }
    if (activeImage.value?.isConnected) imageResizePosition.value = imageResizeHandlesAt(activeImage.value);
  });
}
function updateHoveredBlockFromSelection(): void {
  if (touchInterface.value) return;
  const root = rootElement();
  const selection = window.getSelection();
  if (!root || document.activeElement !== root || !selection?.anchorNode || !root.contains(selection.anchorNode)) return;
  const block = directBlock(selection.anchorNode);
  if (!block) return;
  hoveredBlock.value = block;
  blockActionsPosition.value = blockActionsAt(block);
}
function handleEditorFocus(): void {
  void nextTick(updateHoveredBlockFromSelection);
}
function handleEditorKeyup(): void {
  updateHoveredBlockFromSelection();
  scheduleSelectionUpdate();
}
function isBlankParagraph(element: HTMLElement): boolean {
  if (!['P', 'DIV'].includes(element.tagName) || hasVisibleEditorText(element.textContent)) return false;
  return Array.from(element.childNodes).every((node) =>
    node.nodeName === 'BR' || (node.nodeType === Node.TEXT_NODE && !hasVisibleEditorText(node.textContent)),
  );
}
function hasVisibleEditorText(value: string | null | undefined): boolean {
  return Boolean(value?.replace(/[\s\u00a0\u200b\ufeff]/g, ''));
}
function hasMeaningfulContent(root: HTMLElement): boolean {
  if (hasVisibleEditorText(root.textContent)) return true;
  return Array.from(root.children).some((child) => !isBlankParagraph(child as HTMLElement));
}
function updateEditorPlaceholder(root: HTMLElement): void {
  const isBlank = !hasMeaningfulContent(root);
  root.dataset.blank = String(isBlank);
  Array.from(root.children).forEach((child) => child.removeAttribute('data-knote-editor-placeholder'));
  if (!isBlank) return;
  const blankBlock = Array.from(root.children).find((child) => isBlankParagraph(child as HTMLElement));
  blankBlock?.setAttribute('data-knote-editor-placeholder', props.placeholder || 'Empieza a escribir…');
}
function bookmarkEditorSelection(root: HTMLElement): () => void {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return () => undefined;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return () => undefined;

  const endMarker = range.collapsed ? null : document.createComment('knote-selection-end');
  if (endMarker) {
    const end = range.cloneRange();
    end.collapse(false);
    end.insertNode(endMarker);
  }
  const startMarker = document.createComment('knote-selection-start');
  const start = range.cloneRange();
  start.collapse(true);
  start.insertNode(startMarker);

  return () => {
    if (!root.contains(startMarker)) {
      endMarker?.remove();
      return;
    }
    const restored = document.createRange();
    restored.setStartBefore(startMarker);
    if (endMarker && root.contains(endMarker)) restored.setEndBefore(endMarker);
    else restored.collapse(true);
    startMarker.remove();
    endMarker?.remove();
    selection.removeAllRanges();
    selection.addRange(restored);
  };
}
// Blocks the caret cannot leave with the keyboard alone when nothing follows them.
const exitableBlock = 'pre, dl, details, figure, hr, blockquote, .knote-toc, .knote-callout, .knote-table-block, .knote-component, .knote-preview-columns, .knote-equation';
const editorContainers = '.knote-preview-column, details > div';
const plainEditorDiv = 'div:not(.knote-toc, .knote-callout, .knote-table-block, .knote-component, .knote-preview-columns, .knote-equation)';
const inlineEditorNode = 'a, span, strong, b, em, i, u, s, del, strike, code, mark, img, br';

function normalizeEditorDom(root: HTMLElement): void {
  const containers = [root, ...Array.from(root.querySelectorAll<HTMLElement>(editorContainers)).filter((container) => !container.closest('.knote-component'))];
  const isInlineNode = (child: Node) => (child.nodeType === Node.TEXT_NODE && hasVisibleEditorText(child.textContent))
    || (child instanceof HTMLElement && child.matches(inlineEditorNode));
  const needsRepair = containers.some((container) => Array.from(container.childNodes).some((child) =>
    (child instanceof HTMLElement && child.matches(plainEditorDiv)) || isInlineNode(child),
  ));
  const restoreSelection = needsRepair ? bookmarkEditorSelection(root) : () => undefined;
  try {
    for (const container of containers) {
      let paragraph: HTMLElement | null = null;
      for (const child of Array.from(container.childNodes)) {
        if (child instanceof HTMLElement && child.matches(plainEditorDiv)) {
          paragraph = null;
          const wrapsBlocks = Boolean(child.querySelector(':scope > :is(p, h1, h2, h3, h4, ul, ol, blockquote, pre, details, figure, hr, div)'));
          if (wrapsBlocks) child.replaceWith(...Array.from(child.childNodes));
          else replaceTag(child, 'p');
        } else if (isInlineNode(child)) {
          if (!paragraph) {
            paragraph = document.createElement('p');
            container.insertBefore(paragraph, child);
          }
          paragraph.append(child);
        } else if (child.nodeType !== Node.COMMENT_NODE) paragraph = null;
      }
      if (!container.firstElementChild) container.append(blankElement('p'));
    }
    cleanGeneratedStyles(root);
    repairStructure(root);
    root.querySelectorAll<HTMLElement>('.knote-callout').forEach((callout) => {
      let body = callout.querySelector<HTMLElement>(':scope > p');
      if (!body) { body = blankElement('p'); callout.querySelector(':scope > .knote-callout-icon')?.after(body); if (!body.parentNode) callout.prepend(body); }
      callout.dataset.empty = String(!body.textContent?.trim());
    });
    root.querySelectorAll<HTMLElement>('pre').forEach((code) => { code.dataset.empty = String(!code.textContent?.trim()); });
    root.querySelectorAll<HTMLElement>('.knote-equation').forEach((equation) => { equation.dataset.empty = String(!equation.textContent?.trim()); });
    root.querySelectorAll<HTMLElement>('blockquote').forEach((quote) => { quote.dataset.empty = String(!quote.textContent?.trim()); });
    root.querySelectorAll<HTMLElement>('details').forEach((details) => {
      let summary = details.querySelector<HTMLElement>(':scope > summary');
      if (!summary) { summary = document.createElement('summary'); details.prepend(summary); }
      if (!summary.childNodes.length) summary.append(document.createElement('br'));
      summary.dataset.empty = String(!hasVisibleEditorText(summary.textContent));
    });
    root.querySelectorAll<HTMLElement>('figure.knote-image-block').forEach((figure) => {
      if (!figure.querySelector('img')) { figure.remove(); return; }
      const caption = figure.querySelector('figcaption');
      if (caption) caption.dataset.empty = String(!hasVisibleEditorText(caption.textContent));
    });
    root.querySelectorAll<HTMLElement>('ul, ol').forEach((list) => { if (!list.querySelector(':scope > li') && !list.closest('.knote-component')) list.remove(); });
  } finally {
    restoreSelection();
  }
}
const BLOCK_LABELS: readonly [string, string][] = [
  ['h1', 'Encabezado 1'], ['h2', 'Encabezado 2'], ['h3', 'Encabezado 3'], ['h4', 'Encabezado 4'],
  ['ul:has(> li[data-task]), li[data-task]', 'Tareas'], ['ol, ol > li', 'Lista numerada'], ['ul, ul > li', 'Lista'],
  ['blockquote', 'Cita'], ['.knote-callout', 'Destacado'], ['pre', 'Código'], ['details', 'Desplegable'], ['.knote-equation', 'Ecuación'],
];
function blockLabel(block: HTMLElement | undefined): string {
  if (!block) return 'Texto';
  return BLOCK_LABELS.find(([selector]) => block.matches(selector))?.[1] ?? 'Texto';
}
function viewportBox(): { top: number; left: number; width: number; height: number } {
  const viewport = window.visualViewport;
  return {
    top: viewport?.offsetTop ?? 0,
    left: viewport?.offsetLeft ?? 0,
    width: viewport?.width ?? document.documentElement.clientWidth,
    height: (viewport?.height ?? window.innerHeight) - keyboardOverlap(),
  };
}
function updateKeyboardInset(): void {
  const viewport = window.visualViewport;
  const view = viewportBox();
  visibleEnd.value = Math.round(view.top + view.height);
  keyboardInset.value = viewport ? Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height) + keyboardOverlap() : 0;
}
/** Positions the single formatting panel next to the selection: above it when there is room, otherwise below. */
let panelLeft: number | null = null;
function placeFormatPanel(range: Range | null): boolean {
  const view = viewportBox();
  const padding = 8;
  const panel = toolbar.value;
  const rowHeight = panel?.querySelector<HTMLElement>('.knote-format-row')?.offsetHeight || 40;
  if (touchInterface.value) {
    // On phones the drawer opens as a sheet just above the keyboard toolbar.
    toolbarPlacement.value = 'sheet';
    toolbarPosition.value = {
      left: `${padding}px`, right: `${padding}px`,
      bottom: `${keyboardInset.value + 62}px`,
      '--knote-format-drawer-max': `${Math.max(160, Math.min(view.height * .5, view.height - 140))}px`,
    };
    return true;
  }
  if (!range) return false;
  const rects = Array.from(range.getClientRects()).filter((rect) => rect.width || rect.height);
  // A caret on an empty line has no size: the line itself says where it is.
  const line = rects.length || !range.collapsed ? null : (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement);
  const union = (line ?? range).getBoundingClientRect();
  const first = rects[0] ?? union;
  const topLimit = view.top + 52;
  if (union.bottom < topLimit || union.top > view.top + view.height) return false;
  const width = Math.min(panel?.offsetWidth || 400, view.width - padding * 2);
  const spaceAbove = union.top - topLimit - padding;
  const spaceBelow = view.top + view.height - union.bottom - padding;
  // The side is chosen once, leaving room for the drawer to unfold, and then kept: opening or
  // switching a drawer only grows the panel away from the selection, it never jumps to the other side.
  const roomy = rowHeight + 240;
  const locked = Boolean(formatDrawer.value) && (toolbarPlacement.value === 'above' || toolbarPlacement.value === 'below');
  const placement: 'above' | 'below' = locked
    ? toolbarPlacement.value as 'above' | 'below'
    : spaceAbove >= roomy ? 'above' : spaceBelow >= roomy ? 'below' : spaceAbove >= spaceBelow ? 'above' : 'below';
  const left = locked && panelLeft !== null
    ? panelLeft
    : Math.max(view.left + padding, Math.min(view.left + view.width - width - padding, first.left - 6));
  panelLeft = left;
  const available = (placement === 'above' ? spaceAbove : spaceBelow) - rowHeight - 12;
  toolbarPlacement.value = placement;
  toolbarPosition.value = placement === 'above'
    ? { left: `${left}px`, bottom: `${window.innerHeight - Math.max(topLimit + rowHeight, union.top - 8)}px`, '--knote-format-drawer-max': `${Math.max(120, available)}px` }
    : { left: `${left}px`, top: `${Math.min(view.top + view.height - rowHeight - padding, union.bottom + 8)}px`, '--knote-format-drawer-max': `${Math.max(120, available)}px` };
  return true;
}
function updateSelectionToolbar(): void {
  if (insertMenu.value || blockContextMenuOpen.value) return;
  if (formatDrawer.value) {
    // While a drawer is open the selection lives in savedRange; keep the panel attached to it.
    if (!placeFormatPanel(savedRange)) closeFormatDrawers();
    return;
  }
  const root = rootElement();
  const selection = window.getSelection();
  if (!root || !selection?.rangeCount) { selectionOpen.value = false; return; }
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)
    || (document.activeElement !== root && !toolbar.value?.contains(document.activeElement))) {
    selectionOpen.value = false;
    return;
  }
  const selectedText = selection.toString();
  if (range.collapsed || !selectedText.trim()) {
    savedRange = range.cloneRange();
    savedSelectedBlocks = [];
    selectionOpen.value = false;
    return;
  }
  savedRange = trimmedSelection(root, range);
  savedSelectedBlocks = resolveSelectedBlocks(root, savedRange);
  selectedBold.value = document.queryCommandState?.('bold') ?? false;
  selectedItalic.value = document.queryCommandState?.('italic') ?? false;
  selectedUnderline.value = document.queryCommandState?.('underline') ?? false;
  selectedStrike.value = document.queryCommandState?.('strikeThrough') ?? false;
  const anchorElement = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  selectedCode.value = Boolean(anchorElement?.closest('code'));
  selectedLink.value = Boolean(anchorElement?.closest('a'));
  selectedBlockLabel.value = blockLabel(savedSelectedBlocks[0]);
  if (touchInterface.value) { selectionOpen.value = true; return; }
  if (!placeFormatPanel(range)) { selectionOpen.value = false; return; }
  selectionOpen.value = true;
}
function contentNodes(root: HTMLElement) {
  return Array.from(root.childNodes).filter((node) =>
    node instanceof HTMLElement || (node.nodeType === Node.TEXT_NODE && hasVisibleEditorText(node.textContent)));
}
function readDocument(root: HTMLElement): string {
  const nodes = contentNodes(root);
  return RICH_PREFIX + (nodes.length > 1 || hasMeaningfulContent(root) ? sanitizeNodes(nodes) : '');
}
function emitDocument(normalize = true, group = ''): void {
  const root = rootElement();
  if (!root || composing || renderingVersion) return;
  if (normalize) normalizeEditorDom(root);
  if ((activeCodeBlock.value && !root.contains(activeCodeBlock.value))
    || (activeCallout.value && !root.contains(activeCallout.value))
    || (activeImage.value && !root.contains(activeImage.value))) clearActiveComponentSettings();
  refreshDocumentOutline(root, props.pageId);
  mountTableBlocks(root);
  updateEditorPlaceholder(root);
  const value = readDocument(root);
  drawnValue = value;
  if (value === lastModelValue) return;
  history.record(value, captureDocumentSelection(root), group);
  lastModelValue = value;
  emit('update:modelValue', value);
}
function retainImage(id: string): void {
  if (!retainedImages.has(id)) retainedImages.set(id, retainBlockImage(id));
}
function loadImageUrl(id: string, root: HTMLElement): Promise<string | null> {
  const url = imageObjectUrls.get(id);
  if (url) return Promise.resolve(url);
  const pending = imageLoads.get(id);
  if (pending) return pending;
  const load = getBlockImage(id).then((asset) => {
    if (!asset || !root.isConnected) return null;
    const objectUrl = URL.createObjectURL(asset);
    imageObjectUrls.set(id, objectUrl);
    return objectUrl;
  }).catch(() => null).finally(() => imageLoads.delete(id));
  imageLoads.set(id, load);
  return load;
}
async function hydrateImageAssets(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll<HTMLImageElement>('img[data-asset-id]'));
  await Promise.all(images.map(async (image) => {
    const id = image.dataset.assetId;
    if (!id || image.src.startsWith('blob:')) return;
    retainImage(id);
    const url = await loadImageUrl(id, root);
    if (url && root.contains(image)) image.src = url;
  }));
  if (root.isConnected) scheduleSelectionUpdate();
}
function requestImageInsertion(anchor: HTMLElement | null): void {
  insertionAnchor.value = anchor;
  if (anchor) imagePickerPosition.value = positionInsideShell(anchor, Math.max(6, anchor.getBoundingClientRect().height + 6));
  else imagePickerPosition.value = { left: '36px', top: '8px' };
  imageError.value = '';
  selectedImageFiles.value = [];
  imagePickerOpen.value = true;
  codeLanguageMenuOpen.value = false;
}
function insertImageFile(file: File): void {
  const root = rootElement();
  if (!root || imageUploading.value) return;
  if (!file.type.startsWith('image/')) {
    imageError.value = 'Elige un archivo de imagen.';
    imagePickerOpen.value = true;
    return;
  }
  if (file.size > 12 * 1024 * 1024) {
    imageError.value = 'La imagen supera el límite de 12 MB.';
    imagePickerOpen.value = true;
    return;
  }
  const originalAnchor = insertionAnchor.value;
  const request = ++imageRequestVersion;
  imageUploading.value = true;
  void (async () => {
    try {
      const optimizedImage = await optimizeEditorImage(file);
      if (!root.isConnected || request !== imageRequestVersion) return;
      const id = crypto.randomUUID();
      const release = retainBlockImage(id);
      try {
        await saveBlockImage(optimizedImage, id);
        if (!root.isConnected || request !== imageRequestVersion) return;
        retainImage(id);
      } finally { release(); }
      const src = URL.createObjectURL(optimizedImage);
      imageObjectUrls.set(id, src);
      const figure = document.createElement('figure');
      figure.className = 'knote-image-block';
      figure.dataset.width = '100';
      figure.dataset.offset = '0';
      figure.style.setProperty('--knote-image-width', '100%');
      figure.style.setProperty('--knote-image-offset', '0%');
      const image = document.createElement('img');
      image.dataset.assetId = id;
      image.addEventListener('load', scheduleSelectionUpdate, { once: true });
      image.src = src;
      image.alt = file.name.replace(/\.[^.]+$/, '');
      image.contentEditable = 'false';
      const caption = document.createElement('figcaption');
      caption.append(document.createElement('br'));
      caption.dataset.placeholder = 'Añade un pie de foto…';
      figure.append(image, caption);

      let anchor = originalAnchor;
      if (anchor instanceof HTMLLIElement && anchor.parentElement && ['UL', 'OL'].includes(anchor.parentElement.tagName)) anchor = anchor.parentElement;
      if (anchor && !root.contains(anchor)) anchor = null;
      const trailingParagraph = blankElement('p');
      if (anchor?.parentNode) {
        if (isBlankParagraph(anchor)) anchor.replaceWith(figure, trailingParagraph);
        else anchor.after(figure, trailingParagraph);
      } else root.append(figure, trailingParagraph);

      imagePickerOpen.value = false;
      insertionAnchor.value = null;
      selectedImageFiles.value = [];
      imageError.value = '';
      placeCaretAtEnd(trailingParagraph);
      emitDocument();
      scheduleSelectionUpdate();
    } catch (error) {
      if (!root.isConnected || request !== imageRequestVersion) return;
      imagePickerOpen.value = true;
      imageError.value = error instanceof Error ? `No se pudo insertar la imagen: ${error.message}` : 'No se pudo guardar la imagen en este dispositivo.';
    } finally {
      if (request === imageRequestVersion) imageUploading.value = false;
    }
  })();
}
async function optimizeEditorImage(file: File): Promise<Blob> {
  // Keep animated GIFs intact; rasterizing them would silently discard animation.
  if (file.type === 'image/gif') return file;
  let bitmap: ImageBitmap | null = null;
  let canvas: HTMLCanvasElement | null = null;
  try {
    if (typeof createImageBitmap !== 'function') throw new Error('Este navegador no puede procesar la imagen.');
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / bitmap.width, 1800 / bitmap.height);
    canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo preparar la imagen.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const encode = (quality: number) => new Promise<Blob>((resolve, reject) => {
      canvas?.toBlob((blob) => blob ? resolve(blob) : reject(new Error('No se pudo comprimir la imagen.')), 'image/webp', quality);
    });
    const blob = await encode(.88);
    if (blob.size <= 6 * 1024 * 1024) return blob;
    const smaller = await encode(.72);
    if (smaller.size <= 6 * 1024 * 1024) return smaller;
    throw new Error('La imagen sigue siendo demasiado grande después de optimizarla.');
  } catch (error) {
    if (file.size <= 6 * 1024 * 1024) return file;
    throw error;
  } finally {
    bitmap?.close();
    if (canvas) { canvas.width = 1; canvas.height = 1; }
  }
}
function handleImageSelection(files: readonly File[]): void {
  selectedImageFiles.value = files;
  if (files[0]) insertImageFile(files[0]);
}
function cancelImageInsertion(): void {
  imageRequestVersion += 1;
  imageUploading.value = false;
  imagePickerOpen.value = false;
  insertionAnchor.value = null;
  selectedImageFiles.value = [];
}
function insertBlockAt(anchor: HTMLElement | null, id: string): void {
  const root = rootElement();
  if (!root || id === 'block:image') { requestImageInsertion(anchor); return; }
  const listItem = anchor instanceof HTMLLIElement ? anchor : null;
  const list = listItem?.parentElement;
  if (listItem && list && id === 'block:task' && list.tagName === 'UL') {
    const taskList = createBlock('block:task').querySelector('li') as HTMLLIElement;
    listItem.after(taskList);
    placeCaretAtEnd(taskList);
    emitDocument();
    scheduleSelectionUpdate();
    return;
  }
  if (listItem && list && id === 'block:bullet' && list.tagName === 'UL' && !listItem.hasAttribute('data-task')) {
    const item = document.createElement('li');
    item.append(document.createElement('br'));
    listItem.after(item);
    placeCaretAtEnd(item);
    emitDocument();
    scheduleSelectionUpdate();
    return;
  }
  if (listItem && list && id === 'block:numbered' && list.tagName === 'OL') {
    const item = document.createElement('li');
    item.append(document.createElement('br'));
    listItem.after(item);
    placeCaretAtEnd(item);
    emitDocument();
    scheduleSelectionUpdate();
    return;
  }

  let target = anchor;
  if (target instanceof HTMLLIElement && target.parentElement && ['UL', 'OL'].includes(target.parentElement.tagName)) target = target.parentElement;
  if (target && !root.contains(target)) target = null;
  const block = createBlock(id);
  const following = target ? target.nextElementSibling : null;
  const trailing = block.matches('hr, .knote-toc') || (!following && block.matches(exitableBlock)) ? blankElement('p') : null;
  if (target?.parentNode) {
    if (isBlankParagraph(target)) target.replaceWith(...(trailing ? [block, trailing] : [block]));
    else target.after(...(trailing ? [block, trailing] : [block]));
  } else root.append(...(trailing ? [block, trailing] : [block]));
  if (id === 'block:table' || block.matches('.knote-component')) mountTableBlocks(root);
  insertionAnchor.value = null;
  const caretTarget = (block.matches('hr, .knote-toc') && trailing) || block.querySelector<HTMLElement>(':scope > dd') || block;
  placeCaretAtEnd(caretTarget);
  emitDocument();
  scheduleSelectionUpdate();
}
function positionInsideShell(element: HTMLElement, topOffset = 0, align: 'start' | 'end' = 'start'): { left: string; top: string } {
  const bounds = shell.value?.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  if (!bounds) return { left: '0px', top: '0px' };
  const width = shell.value?.clientWidth || 0;
  const left = align === 'end' ? Math.max(0, Math.min(width - 240, rect.right - bounds.left - 240)) : Math.max(0, rect.left - bounds.left);
  return { left: `${left}px`, top: `${Math.max(0, rect.top - bounds.top + topOffset)}px` };
}
const BLOCK_ACTIONS_GAP = 6;
function blockActionsBoundary(): number {
  // The controls may only use empty space inside the page, never the sidebar or a panel edge.
  const container = shell.value?.closest<HTMLElement>('.knote-entry-inspector-scroll, .knote-main');
  return Math.max(0, container?.getBoundingClientRect().left ?? 0);
}
/** Places the block controls in the left gutter, centred on the block's first line, or nowhere when they would cover text. */
function blockActionsAt(block: HTMLElement): { left: string; top: string } | null {
  const shellElement = shell.value;
  if (!shellElement || !block.isConnected) return null;
  const bounds = shellElement.getBoundingClientRect();
  const actions = shellElement.querySelector<HTMLElement>('.knote-block-actions');
  const actionsWidth = actions?.offsetWidth || 46;
  const actionsHeight = actions?.offsetHeight || 24;
  if (bounds.left - blockActionsBoundary() < actionsWidth + BLOCK_ACTIONS_GAP + 2) return null;
  const rect = block.getBoundingClientRect();
  const blockStyle = getComputedStyle(block);
  const firstLine = block.matches('ul, ol') ? block.querySelector<HTMLElement>(':scope > li') ?? block : block;
  const lineStyle = firstLine === block ? blockStyle : getComputedStyle(firstLine);
  let lineHeight = Number.parseFloat(lineStyle.lineHeight);
  if (!Number.isFinite(lineHeight)) lineHeight = (Number.parseFloat(lineStyle.fontSize) || 16) * 1.5;
  const firstLineTop = firstLine === block
    ? rect.top + (Number.parseFloat(blockStyle.paddingTop) || 0) + (Number.parseFloat(blockStyle.borderTopWidth) || 0)
    : firstLine.getBoundingClientRect().top;
  const top = firstLineTop - bounds.top + (lineHeight - actionsHeight) / 2;
  return { left: `${-(actionsWidth + BLOCK_ACTIONS_GAP)}px`, top: `${Math.max(rect.top - bounds.top, top)}px` };
}
function handleBlockContextSelection(selection: MenuSelection): void {
  const block = contextTargetBlock.value ?? hoveredBlock.value;
  const root = rootElement();
  if (!block || !root?.contains(block)) return;
  if (selection.id === 'delete-block') deleteContextTargetBlock();
  if (selection.id === 'move-up' || selection.id === 'move-down') moveBlockByKeyboard(selection.id === 'move-up' ? -1 : 1, block);
  if (selection.id === 'settings') { if (block.matches('.knote-component')) components.edit(block); else showComponentSettings(block); }
  if (selection.id.startsWith('turn:')) {
    const range = document.createRange();
    range.selectNodeContents(block);
    savedRange = range;
    savedSelectedBlocks = [block];
    applyBlock(selection.id.slice('turn:'.length));
    return;
  }
  if (selection.id === 'duplicate') {
    const template = document.createElement('template');
    template.innerHTML = sanitizeNodes([block]);
    const copy = template.content.firstElementChild as HTMLElement | null;
    if (!copy) return;
    block.after(copy);
    if (copy.matches('.knote-table-block, .knote-component')) mountTableBlocks(root);
    finishBlockAction(copy);
    void hydrateImageAssets(root);
  }
}
function rememberBlockContextTarget(): void {
  contextTargetBlock.value = hoveredBlock.value;
}
function deleteContextTargetBlock(): void {
  const block = contextTargetBlock.value ?? hoveredBlock.value;
  const root = rootElement();
  if (!block || !root?.contains(block) || !block.parentElement) return;
  const parent = block.parentElement;
  const isList = parent.tagName === 'UL' || parent.tagName === 'OL';
  const isQuote = parent.tagName === 'BLOCKQUOTE';
  const nextInParent = block.nextElementSibling;
  const previousInParent = block.previousElementSibling;
  const wrapperFallback = isList || isQuote ? parent.nextElementSibling || parent.previousElementSibling : null;
  if (activeCodeBlock.value === block || activeCallout.value === block || activeImage.value === block) clearActiveComponentSettings();
  block.remove();
  if (isList && !parent.querySelector(':scope > li')) parent.remove();
  if (isQuote && !parent.children.length && !parent.textContent?.trim()) parent.remove();

  const candidate = (nextInParent || previousInParent || wrapperFallback) as HTMLElement | null;
  const focusTarget = candidate && root.contains(candidate)
    ? candidate
    : (() => {
      const paragraph = blankElement('p');
      (root.contains(parent) && parent.matches(editorContainers) ? parent : root).append(paragraph);
      return paragraph;
    })();
  contextTargetBlock.value = null;
  finishBlockAction(focusTarget);
}
function commandPosition(anchor: HTMLElement, align: 'start' | 'end' = 'start'): Record<string, string> {
  if (touchInterface.value && window.innerWidth <= 680) {
    // On a phone the picker rests on the keyboard, always in the same place, with room for a good few options.
    const view = viewportBox();
    return {
      left: '.5rem', right: '.5rem', width: 'auto', bottom: `${Math.max(0, window.innerHeight - view.top - view.height) + 8}px`,
      '--knote-command-list-height': `${Math.max(96, Math.min(view.height * .55, view.height - 130))}px`,
    };
  }
  const rect = anchor.getBoundingClientRect();
  const viewport = window.visualViewport;
  const viewportTop = viewport?.offsetTop ?? 0;
  const viewportHeight = viewport?.height ?? window.innerHeight;
  const viewportBottom = viewportTop + viewportHeight;
  const viewportLeft = viewport?.offsetLeft ?? 0;
  const viewportWidth = viewport?.width ?? document.documentElement.clientWidth;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const width = Math.max(0, Math.min(21 * rem, viewportWidth - 16));
  const left = align === 'end' ? rect.right - width : rect.left;
  const gap = 6;
  const below = viewportBottom - rect.bottom - gap - 8;
  const above = rect.top - viewportTop - gap - 8;
  const searchHeight = 2.5 * rem + 2;
  const listHeight = Math.min(22 * rem, viewportHeight * .5);
  // Like Notion, the picker opens below the line whenever a comfortable list fits there; it only
  // flips above when the bottom of the window is really too tight, and never covers the top bar.
  const comfortable = Math.min(listHeight, 13 * rem);
  const aboveRoom = above - (viewportTop === 0 ? 46 : 0);
  const showAbove = below < searchHeight + comfortable && aboveRoom > below;
  return {
    left: `${Math.max(viewportLeft + 8, Math.min(left, viewportLeft + viewportWidth - width - 8))}px`,
    width: `${width}px`,
    ...(showAbove
      ? { bottom: `${window.innerHeight - Math.min(rect.top - gap, viewportBottom - 8)}px` }
      : { top: `${Math.max(rect.bottom + gap, viewportTop + 8)}px` }),
    '--knote-command-list-height': `${Math.max(0, Math.min(listHeight, (showAbove ? aboveRoom : below) - searchHeight))}px`,
  };
}
function focusCommand(selector: string): void {
  void nextTick(() => shell.value?.querySelector<HTMLInputElement>(`${selector} [role="combobox"]`)?.focus({ preventScroll: true }));
}
function showInsertMenu(anchor: HTMLElement, source: 'slash' | 'button', query = ''): void {
  selectionOpen.value = false;
  linkEditorOpen.value = false;
  blockContextMenuOpen.value = false;
  clearActiveComponentSettings();
  insertMenu.value = { anchor, source };
  insertQuery.value = query;
  insertPosition.value = commandPosition(anchor);
  focusCommand('.knote-block-insert-menu');
}
function openBlockMenu(): void {
  if (insertMenu.value?.source === 'button') { closeInsertMenu(true); return; }
  const block = hoveredBlock.value;
  closeInsertMenu();
  if (block && editor.value?.contains(block)) showInsertMenu(block, 'button');
}
const galleryOpen = ref(false);
let galleryAnchor: HTMLElement | null = null;
function insertFromGallery(type: string): void {
  if (galleryAnchor && editor.value?.contains(galleryAnchor)) insertBlockAt(galleryAnchor, `block:component:${type}`);
}
function handleBlockMenuSelection(item: CommandItem): void {
  const menu = insertMenu.value;
  if (menu && item.id === 'gallery') {
    insertMenu.value = null;
    insertQuery.value = '';
    galleryAnchor = menu.anchor;
    galleryOpen.value = true;
    return;
  }
  if (menu && item.id === 'link') { insertLinkAt(menu.anchor, menu.source === 'slash'); return; }
  if (!menu || !item.id.startsWith('block:')) return;
  insertMenu.value = null;
  insertQuery.value = '';
  insertBlockAt(menu.anchor, item.id);
}
function closeInsertMenu(restoreFocus = false): void {
  const menu = insertMenu.value;
  if (!menu) return;
  const query = insertQuery.value;
  insertMenu.value = null;
  insertQuery.value = '';
  if (!editor.value?.contains(menu.anchor)) return;
  if (menu.source === 'slash') {
    menu.anchor.textContent = '/' + query;
    dismissedSlashBlock = menu.anchor;
    emitDocument();
  }
  if (restoreFocus) placeCaretAtEnd(menu.anchor);
  scheduleSelectionUpdate();
}
function updateCalloutColor(color: string): void {
  const callout = activeCallout.value;
  const safeColor = safeBlockColor(color);
  if (!callout || !safeColor) return;
  callout.dataset.knoteColor = safeColor;
  callout.style.setProperty('--knote-callout-color', safeColor);
  calloutColorDraft.value = safeColor;
  emitDocument();
}
function handleCalloutIconSelection(item: MenuSelection): void {
  const prefix = 'callout-icon:';
  if (!item.id.startsWith(prefix) || !activeCallout.value) return;
  const icon = item.id.slice(prefix.length);
  if (!CALL_OUT_ICONS.some((candidate) => candidate.id === icon)) return;
  activeCallout.value.dataset.knoteIcon = icon;
  const mark = activeCallout.value.querySelector<HTMLElement>(':scope > .knote-callout-icon');
  if (mark) {
    mark.dataset.knoteIcon = icon;
    mark.innerHTML = calloutGlyph(icon);
  }
  emitDocument();
}
function imageResizeHandlesAt(figure: HTMLElement): { left: string; top: string; width: string; height: string } {
  const bounds = shell.value?.getBoundingClientRect();
  const imageRect = figure.querySelector('img')?.getBoundingClientRect() || figure.getBoundingClientRect();
  if (!bounds) return { left: '0px', top: '0px', width: '0px', height: '0px' };
  return {
    left: `${imageRect.left - bounds.left}px`, top: `${imageRect.top - bounds.top}px`,
    width: `${imageRect.width}px`, height: `${imageRect.height}px`,
  };
}
function applyImageResize(event: PointerEvent): void {
  const state = imageResizeState;
  if (!state || event.pointerId !== state.pointerId) return;
  const direction = state.direction;
  const dx = event.clientX - state.startX;
  const dy = event.clientY - state.startY;
  const horizontal = direction.includes('e') ? dx : direction.includes('w') ? -dx : 0;
  const vertical = direction.includes('n') ? -dy * state.ratio : direction.includes('s') ? dy * state.ratio : 0;
  const delta = horizontal && vertical ? (Math.abs(horizontal) >= Math.abs(vertical) ? horizontal : vertical) : horizontal || vertical;
  const minWidth = Math.min(28, state.parentWidth);
  const nextWidth = Math.min(state.parentWidth, Math.max(minWidth, state.startWidth + delta));
  const widthPercent = Math.max(1, Math.min(100, Math.round((nextWidth / state.parentWidth) * 1000) / 10));
  const nextOffset = direction.includes('w')
    ? Math.max(0, Math.min(state.parentWidth - nextWidth, state.startOffset + state.startWidth - nextWidth))
    : state.startOffset;
  const offsetPercent = Math.min(100 - widthPercent, Math.max(0, Math.round((nextOffset / state.parentWidth) * 1000) / 10));
  setImageDimensions(state.figure, widthPercent, offsetPercent);
}
function setImageDimensions(figure: HTMLElement, width: number, offset: number): void {
  figure.dataset.width = String(width);
  figure.dataset.offset = String(offset);
  figure.style.setProperty('--knote-image-width', `${width}%`);
  figure.style.setProperty('--knote-image-offset', `${offset}%`);
  imageResizePosition.value = imageResizeHandlesAt(figure);
}
function alignImage(position: 'left' | 'center' | 'right'): void {
  const figure = activeImage.value;
  if (!figure) return;
  const width = Number(figure.dataset.width || 100);
  const offset = (100 - width) * (position === 'left' ? 0 : position === 'center' ? 0.5 : 1);
  setImageDimensions(figure, width, offset);
  imageToolbarPosition.value = positionInsideShell(figure, -48, 'end');
  emitDocument();
}
function resizeImageWithKeyboard(event: KeyboardEvent): void {
  const figure = activeImage.value;
  if (!figure || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const direction = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 1;
  const width = Math.max(1, Math.min(100, Number(figure.dataset.width || 100) + direction * (event.shiftKey ? 10 : 2)));
  setImageDimensions(figure, width, Math.min(Number(figure.dataset.offset || 0), 100 - width));
  emitDocument(false);
}
function finishImageResize(event?: PointerEvent): void {
  const state = imageResizeState;
  if (!state || (event && event.pointerId !== state.pointerId)) return;
  imageResizeState = null;
  document.removeEventListener('pointermove', applyImageResize);
  document.removeEventListener('pointerup', finishImageResize);
  document.removeEventListener('pointercancel', finishImageResize);
  if (event?.type === 'pointercancel') {
    const width = state.startWidth / state.parentWidth * 100;
    const offset = state.startOffset / state.parentWidth * 100;
    setImageDimensions(state.figure, width, offset);
    scheduleSelectionUpdate();
    return;
  }
  emitDocument();
}
function startImageResize(event: PointerEvent, direction: (typeof imageResizeDirections)[number]): void {
  const figure = activeImage.value;
  if (!figure || event.button !== 0) return;
  const image = figure.querySelector<HTMLImageElement>('img');
  const parentWidth = Math.max(1, figure.parentElement?.clientWidth || shell.value?.clientWidth || figure.clientWidth);
  const rect = figure.getBoundingClientRect();
  const startOffset = parentWidth * (Number.parseFloat(figure.dataset.offset || '0') / 100);
  const ratio = image?.naturalWidth && image.naturalHeight
    ? image.naturalWidth / image.naturalHeight
    : rect.width / Math.max(1, image?.getBoundingClientRect().height || rect.height);
  imageResizeState = {
    pointerId: event.pointerId,
    figure,
    direction,
    startX: event.clientX,
    startY: event.clientY,
    startWidth: rect.width,
    startOffset,
    parentWidth,
    ratio: Math.max(.1, ratio),
  };
  event.preventDefault();
  document.addEventListener('pointermove', applyImageResize, { passive: false });
  document.addEventListener('pointerup', finishImageResize);
  document.addEventListener('pointercancel', finishImageResize);
}
function clearActiveComponentSettings(): void {
  activeCodeBlock.value = null;
  activeCallout.value = null;
  activeImage.value = null;
  codeLanguageMenuOpen.value = false;
  calloutToolsPinned.value = false;
  imageToolsPinned.value = false;
  calloutIconMenuOpen.value = false;
}
function handleComponentContextMenu(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  const root = rootElement();
  if (!target || !root) return;
  if (showComponentSettings(target)) event.preventDefault();
}
function showComponentSettings(target: Element): boolean {
  const root = rootElement();
  if (!root) return false;
  const code = target.closest('pre');
  const callout = target.closest('.knote-callout');
  const image = target.closest('figure.knote-image-block');
  const nextCode = code instanceof HTMLElement && root.contains(code) ? code : null;
  const nextCallout = callout instanceof HTMLElement && root.contains(callout) ? callout : null;
  const nextImage = image instanceof HTMLElement && root.contains(image) ? image : null;
  if (!nextCode && !nextCallout && !nextImage) {
    if (shell.value?.contains(target)) clearActiveComponentSettings();
    return false;
  }

  activeCodeBlock.value = nextCode;
  activeCallout.value = nextCallout;
  activeImage.value = nextImage;
  codeLanguageMenuOpen.value = false;
  calloutIconMenuOpen.value = false;
  calloutToolsPinned.value = Boolean(nextCallout);
  imageToolsPinned.value = Boolean(nextImage);
  if (nextCode) codeToolbarPosition.value = positionInsideShell(nextCode, -42);
  if (nextCallout) {
    calloutColorDraft.value = safeBlockColor(nextCallout.dataset.knoteColor) || '#d4d4d8';
    calloutToolsPosition.value = positionInsideShell(nextCallout, -38, 'end');
  }
  if (nextImage) {
    imageToolbarPosition.value = positionInsideShell(nextImage, -48, 'end');
    imageResizePosition.value = imageResizeHandlesAt(nextImage);
  }
  return true;
}
function handleEditorPointerOver(event: PointerEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest('.knote-editor-control')) return;
  const root = rootElement();
  if (!root) return;

  const link = event.pointerType === 'mouse' ? target.closest<HTMLAnchorElement>('a[href]') : null;
  if (link && root.contains(link) && !link.closest('.knote-toc, .knote-component')) showLinkCard(link);
  else if (event.pointerType === 'mouse') hideLinkCard(250);
  const block = blockAtPointer(target, event.clientY);
  if (block) showBlockActions(block);
}
const calloutToolsPosition = ref({ left: '0px', top: '0px' });
function handleEditorPointerLeave(event: PointerEvent): void {
  if (event.pointerType === 'touch') return;
  hideLinkCard(250);
  const relatedTarget = event.relatedTarget;
  if (blockContextMenuOpen.value || insertMenu.value || imagePickerOpen.value || codeLanguageMenuOpen.value || calloutToolsPinned.value || imageToolsPinned.value) return;
  if (relatedTarget instanceof Node && shell.value?.contains(relatedTarget)) return;
  if (relatedTarget instanceof Element && relatedTarget.closest('.knote-editor-control, [data-balsa="menu-list"]')) return;
  if (editorHitAreaContains(event.clientX)) {
    const block = nearestBlockAtY(event.clientY);
    if (block) { showBlockActions(block); return; }
  }
  hoveredBlock.value = null;
}
function endTextSelection(): void {
  selectionPress = null;
  if (!selecting.value) return;
  selecting.value = false;
  scheduleSelectionUpdate();
}
function handleEditorPointerMove(event: PointerEvent): void {
  if (event.pointerType === 'touch') return;
  if (selectionPress && !(event.buttons & 1)) endTextSelection();
  if (selectionPress) {
    if (Math.hypot(event.clientX - selectionPress.x, event.clientY - selectionPress.y) > 3) selecting.value = true;
    return;
  }
  if (event.pointerType === 'mouse' && deviceCanHover()) {
    touchInterface.value = false;
    typingHidesBlockActions.value = false;
  }
  const target = event.target;
  if (target instanceof Element && (target.closest('.knote-editor-control, [data-balsa="menu-list"]') || blockContextMenuOpen.value || insertMenu.value)) return;
  if (editorHitAreaContains(event.clientX)) {
    const root = editor.value;
    const block = target instanceof Element && root?.contains(target)
      ? blockAtPointer(target, event.clientY)
      : nearestBlockAtY(event.clientY);
    if (block) { showBlockActions(block); return; }
  }
  if (editor.value !== document.activeElement) hoveredBlock.value = null;
}
function beginBlockPointerDrag(event: PointerEvent): void {
  if (!event.isPrimary || event.button !== 0 || !hoveredBlock.value) return;
  const root = rootElement();
  dropBlockRects = new Map(
    Array.from(root?.querySelectorAll<HTMLElement>(
      'p, h1, h2, h3, h4, ul, ol, blockquote, pre, hr, details, figure, dl, .knote-toc, .knote-callout, .knote-table-block, .knote-component, .knote-preview-columns, .knote-equation',
    ) ?? [])
      .filter((block) => directBlock(block) === block)
      .map((block) => {
        const rect = block.getBoundingClientRect();
        return [block, { documentTop: rect.top + window.scrollY, height: rect.height }] as const;
      }),
  );
  event.preventDefault();
  blockPointerDrag = { pointerId: event.pointerId, block: hoveredBlock.value, startX: event.clientX, startY: event.clientY };
  try { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); } catch { /* Document listeners still handle browsers without pointer capture. */ }
  document.addEventListener('pointermove', handleBlockPointerMove, { passive: false });
  document.addEventListener('pointerup', handleBlockPointerUp);
  document.addEventListener('pointercancel', handleBlockPointerUp);
}
function updateDropPlaceholder(target: HTMLElement, clientY: number): void {
  const placeholder = dropPlaceholder;
  const targetParent = target.parentElement;
  if (!placeholder || !targetParent) return;
  if (dropAnchorTarget !== target || !dropAnchorRect) {
    const rect = target.getBoundingClientRect();
    const initial = dropBlockRects.get(target);
    dropAnchorTarget = target;
    dropAnchorRect = {
      top: initial ? initial.documentTop - window.scrollY : rect.top,
      height: initial?.height ?? rect.height,
    };
  }
  const middle = dropAnchorRect.top + dropAnchorRect.height / 2;
  let after = clientY > middle;
  const dragged = draggedBlock.value ?? blockPointerDrag?.block;
  if (Math.abs(clientY - middle) <= 1 && dragged?.parentElement === target.parentElement) {
    // Dropping on the midpoint of the adjacent block must still allow the
    // dragged block to leave its current slot.
    if (dragged.nextElementSibling === target) after = true;
    else if (target.nextElementSibling === dragged) after = false;
  }
  const reference = after ? target.nextSibling : target;
  if (reference !== placeholder) targetParent.insertBefore(placeholder, reference);
}
function dropTargetAtPointer(clientX: number, clientY: number): HTMLElement | null {
  const element = document.elementFromPoint(clientX, clientY);
  const direct = element ? directBlock(element) : null;
  if (direct) return direct;
  const root = rootElement();
  const bounds = shell.value?.getBoundingClientRect();
  const dragged = draggedBlock.value ?? blockPointerDrag?.block;
  if (!root || !bounds || !editorHitAreaContains(clientX)) return null;
  const verticalReach = Math.max(64, Number.parseFloat(getComputedStyle(root).lineHeight) || 24);
  if (clientY < bounds.top - verticalReach || clientY > bounds.bottom + verticalReach) return null;

  // Resolve empty gaps and the space after the final block to the nearest
  // compatible block so the insertion marker can reach every slot.
  const candidates = Array.from(root.querySelectorAll<HTMLElement>(
    'p, h1, h2, h3, h4, ul, ol, blockquote, pre, hr, details, figure, dl, .knote-toc, .knote-callout, .knote-table-block, .knote-component, .knote-preview-columns, .knote-equation',
  )).filter((candidate) =>
    directBlock(candidate) === candidate
    && (!dragged || canDropBlock(dragged, candidate)),
  );
  let nearest: HTMLElement | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  let nearestHeight = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const rect = candidate.getBoundingClientRect();
    const distance = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
    if (distance < nearestDistance || (distance === nearestDistance && rect.height < nearestHeight)) {
      nearest = candidate;
      nearestDistance = distance;
      nearestHeight = rect.height;
    }
  }
  return nearest;
}
function createBlockDragPreview(block: HTMLElement, width: number): void {
  const preview = document.createElement('div');
  preview.className = 'knote-block-editor knote-block-drag-preview';
  preview.setAttribute('aria-hidden', 'true');
  preview.setAttribute('contenteditable', 'false');
  preview.style.width = `${Math.max(80, Math.min(width, window.innerWidth - 24))}px`;
  const clone = block.cloneNode(true) as HTMLElement;
  clone.classList.remove('knote-block-dragging');
  clone.removeAttribute('id');
  clone.querySelectorAll<HTMLElement>('[id]').forEach((element) => element.removeAttribute('id'));
  clone.querySelectorAll<HTMLElement>('a, button, input, select, textarea, [tabindex]').forEach((element) => element.tabIndex = -1);
  preview.append(clone);
  document.body.append(preview);
  blockDragPreview = preview;
}
function positionBlockDragPreview(clientX: number, clientY: number): void {
  if (!blockDragPreview) return;
  const gap = 14;
  const margin = 8;
  const width = blockDragPreview.offsetWidth;
  const height = blockDragPreview.offsetHeight;
  let left = clientX + gap;
  let top = clientY + gap;
  if (left + width > window.innerWidth - margin) left = clientX - width - gap;
  left = Math.max(margin, Math.min(window.innerWidth - width - margin, left));
  if (top + height > window.innerHeight - margin) top = window.innerHeight - height - margin;
  blockDragPreview.style.left = `${left}px`;
  blockDragPreview.style.top = `${Math.max(margin, top)}px`;
}
function commitDropPlaceholder(dragged: HTMLElement): boolean {
  if (!dropPlaceholder?.parentElement) return false;
  const destination = dropPlaceholder.parentElement;
  const reference = dropPlaceholder.nextSibling;
  const source = dragged.parentElement;
  dropPlaceholder.remove();
  destination.insertBefore(dragged, reference === dragged ? dragged : reference);
  if (source && source !== destination && ['UL', 'OL'].includes(source.tagName) && !source.querySelector(':scope > li')) source.remove();
  return true;
}
function handleBlockPointerMove(event: PointerEvent): void {
  const state = blockPointerDrag;
  if (!state || event.pointerId !== state.pointerId) return;
  if (!draggedBlock.value && Math.hypot(event.clientX - state.startX, event.clientY - state.startY) < 5) return;
  if (!draggedBlock.value) {
    const blockWidth = state.block.getBoundingClientRect().width;
    draggedBlock.value = state.block;
    state.block.classList.add('knote-block-dragging');
    rootElement()?.classList.add('knote-reordering');
    dropPlaceholder = document.createElement(state.block instanceof HTMLLIElement ? 'li' : 'div');
    dropPlaceholder.className = 'knote-block-drop-placeholder';
    dropPlaceholder.setAttribute('aria-hidden', 'true');
    dropPlaceholder.setAttribute('contenteditable', 'false');
    state.block.before(dropPlaceholder);
    createBlockDragPreview(state.block, blockWidth);
    dropAnchorTarget = null;
    dropAnchorRect = null;
  }
  event.preventDefault();
  positionBlockDragPreview(event.clientX, event.clientY);
  const target = dropTargetAtPointer(event.clientX, event.clientY);
  if (!target || !canDropBlock(state.block, target)) {
    return;
  }
  updateDropPlaceholder(target, event.clientY);
}
function handleBlockPointerUp(event: PointerEvent): void {
  const state = blockPointerDrag;
  if (!state || event.pointerId !== state.pointerId) return;
  const cancelled = event.type === 'pointercancel';
  const dragged = draggedBlock.value;
  let moved = false;
  if (dragged) suppressBlockClickUntil = performance.now() + 350;
  if (!cancelled && dragged && editorHitAreaContains(event.clientX)) {
    const target = dropTargetAtPointer(event.clientX, event.clientY);
    if (target && canDropBlock(dragged, target)) {
      updateDropPlaceholder(target, event.clientY);
      moved = Boolean(dropAnchorTarget && commitDropPlaceholder(dragged));
    }
  }
  blockPointerDrag = null;
  document.removeEventListener('pointermove', handleBlockPointerMove);
  document.removeEventListener('pointerup', handleBlockPointerUp);
  document.removeEventListener('pointercancel', handleBlockPointerUp);
  finishBlockDrag();
  if (dragged && moved) finishBlockAction(dragged);
}
function handleEditorDragOver(event: DragEvent): void {
  if (Array.from(event.dataTransfer?.files ?? []).some((file) => file.type.startsWith('image/'))) {
    event.preventDefault();
    return;
  }
  const dragged = draggedBlock.value;
  const target = dropTargetAtPointer(event.clientX, event.clientY);
  if (!dragged || !target || !canDropBlock(dragged, target)) return;
  event.preventDefault();
  updateDropPlaceholder(target, event.clientY);
}
function finishBlockDrag(): void {
  blockDragPreview?.remove();
  blockDragPreview = null;
  dropPlaceholder?.remove();
  dropPlaceholder = null;
  dropAnchorTarget = null;
  dropAnchorRect = null;
  dropBlockRects.clear();
  draggedBlock.value?.classList.remove('knote-block-dragging');
  rootElement()?.classList.remove('knote-reordering');
  draggedBlock.value = null;
}
function handleEditorDrop(event: DragEvent): void {
  const image = Array.from(event.dataTransfer?.files ?? []).find((file) => file.type.startsWith('image/'));
  if (image) {
    event.preventDefault();
    const target = document.elementFromPoint(event.clientX, event.clientY);
    insertionAnchor.value = target ? directBlock(target) : null;
    insertImageFile(image);
    return;
  }
  const dragged = draggedBlock.value;
  const target = dropTargetAtPointer(event.clientX, event.clientY);
  if (!dragged || !target || !canDropBlock(dragged, target)) { finishBlockDrag(); return; }
  event.preventDefault();
  updateDropPlaceholder(target, event.clientY);
  const moved = commitDropPlaceholder(dragged);
  finishBlockDrag();
  if (moved) finishBlockAction(dragged);
}
function finishBlockAction(block: HTMLElement): void {
  hoveredBlock.value = block;
  placeCaretAtEnd(block);
  emitDocument();
  scheduleSelectionUpdate();
}
function moveBlockByKeyboard(direction: -1 | 1, block = hoveredBlock.value): void {
  if (!block?.parentElement) return;
  const neighbor = direction < 0 ? block.previousElementSibling : block.nextElementSibling;
  if (!neighbor) return;
  if (direction < 0) neighbor.before(block); else neighbor.after(block);
  finishBlockAction(block);
}
function handleBlockHandlePointerDown(event: PointerEvent): void {
  suppressBlockClickUntil = 0;
  rememberBlockContextTarget();
  beginBlockPointerDrag(event);
}
function handleBlockHandleClick(event: MouseEvent): void {
  if (performance.now() >= suppressBlockClickUntil) return;
  event.preventDefault();
  event.stopPropagation();
}
async function copyCode(): Promise<void> {
  const block = activeCodeBlock.value;
  if (!block) return;
  const code = codeBlockText(block);
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    copiedCode.value = true;
    copyCodeUnavailable.value = false;
    window.setTimeout(() => { copiedCode.value = false; }, 1200);
  } catch {
    copyCodeUnavailable.value = true;
    window.setTimeout(() => { copyCodeUnavailable.value = false; }, 3200);
  }
}
function handleCodeLanguageSelection(item: CommandItem): void {
  if (!activeCodeBlock.value || !LANGUAGE_IDS.has(item.id)) return;
  activeCodeBlock.value.dataset.language = item.id;
  closeCodeLanguageMenu(true);
  emitDocument();
}
function toggleCodeLanguageMenu(event: MouseEvent): void {
  if (codeLanguageMenuOpen.value) { closeCodeLanguageMenu(true); return; }
  if (!(event.currentTarget instanceof HTMLElement)) return;
  codeLanguageTrigger.value = event.currentTarget;
  codeLanguagePosition.value = commandPosition(event.currentTarget);
  codeLanguageMenuOpen.value = true;
  focusCommand('.knote-code-language-menu');
}
function closeCodeLanguageMenu(restoreFocus = false): void {
  codeLanguageMenuOpen.value = false;
  if (restoreFocus) codeLanguageTrigger.value?.focus({ preventScroll: true });
}
function languageLabel(block: HTMLElement | null): string {
  const id = safeLanguage(block?.dataset.language || null);
  return LANGUAGES.find(([candidate]) => candidate === id)?.[1] || 'Texto sin formato';
}
function resolveSelectedBlocks(root: HTMLElement, range: Range): HTMLElement[] {
  const listItemFor = (node: Node): HTMLLIElement | null => {
    const element = node instanceof Element ? node : node.parentElement;
    const item = element?.closest('li');
    return item instanceof HTMLLIElement && root.contains(item) ? item : null;
  };
  const startItem = listItemFor(range.startContainer);
  const endItem = listItemFor(range.endContainer);
  if (startItem && startItem === endItem) return [startItem];
  if (startItem && endItem && startItem.parentElement === endItem.parentElement && startItem.parentElement && ['UL', 'OL'].includes(startItem.parentElement.tagName)) {
    const items = Array.from(startItem.parentElement.children).filter((child): child is HTMLLIElement => child instanceof HTMLLIElement);
    const start = items.indexOf(startItem);
    const end = items.indexOf(endItem);
    if (start >= 0 && end >= 0) return items.slice(Math.min(start, end), Math.max(start, end) + 1);
  }
  const start = directBlock(range.startContainer);
  const end = directBlock(range.endContainer);
  if (start && start === end) return [start];
  const container = start?.parentElement === end?.parentElement ? start?.parentElement ?? root : root;
  return Array.from(container.children).filter((child): child is HTMLElement => child instanceof HTMLElement && range.intersectsNode(child));
}
function getSelectedBlocks(): HTMLElement[] {
  const root = rootElement();
  const range = savedRange && restoreSelection() ? savedRange : null;
  if (!root || !range) return [];
  const captured = savedSelectedBlocks.filter((block) => root.contains(block));
  if (captured.length) return captured;
  return resolveSelectedBlocks(root, range);
}
function wrapSelected(tag: string, attributes: Record<string, string> = {}): void {
  const range = restoreSelection();
  if (!range || range.collapsed) return;
  const root = rootElement();
  if (!root) return;
  history.remember(captureDocumentSelection(root));
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const segments: { node: Text; start: number; end: number }[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!range.intersectsNode(node) || node.parentElement?.closest('[contenteditable="false"], pre')) continue;
    const start = range.startContainer === node ? range.startOffset : 0;
    const end = range.endContainer === node ? range.endOffset : node.length;
    if (start < end) segments.push({ node, start, end });
  }
  const editable = root;
  const formatted = ({ node }: { node: Text }): HTMLElement | null => {
    if (tag === 'span') return null;
    const match = node.parentElement?.closest<HTMLElement>(tag);
    return match && editable.contains(match) ? match : null;
  };
  // Applying the same format to text that already has it removes it, like bold and italic do.
  if ((tag === 'code' || tag === 'mark') && segments.length && segments.every(formatted)) {
    const nodes = segments.map(({ node, start, end }) => {
      const selected = end < node.length ? (node.splitText(end), node) : node;
      return start ? selected.splitText(start) : selected;
    });
    for (const node of nodes) {
      let wrapper = formatted({ node });
      while (wrapper) { liftOut(node, wrapper); wrapper = formatted({ node }); }
    }
    const next = document.createRange();
    next.setStart(nodes[0], 0);
    next.setEnd(nodes[nodes.length - 1], nodes[nodes.length - 1].length);
    savedRange = next;
    restoreSelection();
    emitDocument();
    scheduleSelectionUpdate();
    return;
  }
  const wrappers: HTMLElement[] = [];
  for (const segment of segments) {
    const { node, start, end } = segment;
    if (formatted(segment)) continue;
    const sized = tag === 'span' ? node.parentElement : null;
    if (sized?.tagName === 'SPAN' && sized.style.length === 1 && sized.style.fontSize && start === 0 && end === node.length && sized.childNodes.length === 1) {
      for (const [key, value] of Object.entries(attributes)) sized.setAttribute(key, value);
      wrappers.push(sized);
      continue;
    }
    const selected = document.createRange();
    selected.setStart(node, start);
    selected.setEnd(node, end);
    const wrapper = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) wrapper.setAttribute(key, value);
    selected.surroundContents(wrapper);
    wrappers.push(wrapper);
  }
  if (!wrappers.length) return;
  const next = document.createRange();
  next.setStart(wrappers[0], 0);
  const last = wrappers[wrappers.length - 1];
  next.setEnd(last, last.childNodes.length);
  savedRange = next;
  restoreSelection();
  emitDocument();
  scheduleSelectionUpdate();
}
function insertFragmentAtSelection(fragment: Node): boolean {
  const range = restoreSelection();
  if (!range) return false;
  const first = fragment instanceof DocumentFragment ? fragment.firstChild : fragment;
  const last = fragment instanceof DocumentFragment ? fragment.lastChild : fragment;
  if (!first || !last) return false;
  range.deleteContents();
  range.insertNode(fragment);
  range.setStartAfter(last);
  range.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  savedRange = range.cloneRange();
  savedSelectedBlocks = [];
  return true;
}
function unwrapSelectedFormatting(range: Range): void {
  const fragment = range.extractContents();
  const formatted = Array.from(fragment.querySelectorAll('strong,b,em,i,u,s,del,mark,code,a'));
  formatted.reverse().forEach((element) => element.replaceWith(...Array.from(element.childNodes)));
  const first = fragment.firstChild;
  const last = fragment.lastChild;
  if (!first || !last) return;
  range.insertNode(fragment);
  range.setStartBefore(first);
  range.setEndAfter(last);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  savedRange = range.cloneRange();
}
function applyInline(command: 'bold' | 'italic' | 'underline' | 'strikeThrough' | 'removeFormat' | 'hiliteColor' | 'insertHTML', value?: string): void {
  closeFormatMenu();
  const range = restoreSelection();
  if (!range || range.startContainer.parentElement?.closest('pre')) return;
  if (command === 'insertHTML') wrapSelected('code');
  else if (command === 'removeFormat') {
    if (!range.collapsed && textBlockAt(range.startContainer) === textBlockAt(range.endContainer)) unwrapSelectedFormatting(range);
  } else if (command === 'hiliteColor') {
    const color = safeBlockColor(value);
    if (color) wrapSelected('mark', { 'data-knote-color': color, style: '--knote-highlight-color:' + color });
  } else document.execCommand(command);
  rememberSelection();
  emitDocument();
  scheduleSelectionUpdate();
}
function selectLink(link: HTMLElement): void {
  savedRange = document.createRange();
  savedRange.selectNodeContents(link);
  savedSelectedBlocks = [];
  restoreSelection();
}
function applyLink(): void {
  // With words, Enter takes the first page found.
  const address = readAddress(linkDraft.value) ?? (linkPages.value[0] ? '#' + linkPages.value[0].id : null);
  if (!linkDraft.value.trim()) { removeLink(); return; }
  if (!address) { linkInvalid.value = true; return; }
  const root = rootElement();
  const range = restoreSelection();
  if (!root || !range) return;
  history.remember(captureDocumentSelection(root));
  if (range.collapsed) {
    const line = lineAt(root, range.startContainer);
    if (line && isEmptyLine(line)) line.querySelectorAll(':scope > br').forEach((blank) => blank.remove());
    const link = createLink(address, pageTitle(address) ?? shortAddress(address), linkTint.value);
    if (!insertFragmentAtSelection(link)) return;
    continueAfter(link);
  } else {
    const links = linkNodes(root, selectedTextNodes(range), address, linkTint.value);
    if (!links.length) { closeFormatDrawers(true); return; }
    const next = document.createRange();
    next.setStart(links[0], 0);
    next.setEnd(links.at(-1)!, links.at(-1)!.childNodes.length);
    savedRange = next;
    restoreSelection();
  }
  closeFormatDrawers();
  emitDocument();
}
function removeLink(): void {
  const root = rootElement();
  const range = restoreSelection();
  closeFormatDrawers();
  if (!root || !range || range.collapsed) return;
  history.remember(captureDocumentSelection(root));
  keepingSelection(() => {
    unlink(root, selectedTextNodes(range));
    emitDocument();
  });
}
/** Leaves the caret outside a link, so that what is written next is not part of it. */
function continueAfter(link: HTMLElement): void {
  const next = link.nextSibling;
  const after = next instanceof Text && next.data ? next : document.createTextNode('\u200b');
  if (after !== next) link.after(after);
  window.getSelection()?.collapse(after, after === next ? 0 : 1);
  rememberSelection();
}
function startLinkEdit(): void {
  if (linkEditorOpen.value) { closeFormatDrawers(true); return; }
  rememberSelection();
  const root = rootElement();
  if (!root || !savedRange || textElement(savedRange.startContainer)?.closest('pre, .knote-equation')) return;
  const [start, end] = [linkAt(root, savedRange.startContainer), linkAt(root, savedRange.endContainer)];
  // Inside a link it is the whole link that changes.
  if (start && (savedRange.collapsed || start === end)) selectLink(start);
  const range = savedRange;
  const link = start ?? end ?? Array.from(root.querySelectorAll('a')).find((item) => !range.collapsed && range.intersectsNode(item) && linkAt(root, item)) ?? null;
  linkDraft.value = link?.getAttribute('href') || '';
  linkTint.value = link && linkColor(link);
  linkInvalid.value = false;
  selectedLink.value = Boolean(link);
  linkAlone.value = range.collapsed;
  hideLinkCard();
  openFormatDrawer('link');
  void nextTick(() => document.getElementById(`block-link-${props.pageId}`)?.focus({ preventScroll: true }));
}
function textElement(node: Node): Element | null { return node instanceof Element ? node : node.parentElement; }
function insertLinkAt(anchor: HTMLElement, slash: boolean): void {
  insertMenu.value = null;
  insertQuery.value = '';
  let line = anchor;
  if (slash) line.replaceChildren(document.createElement('br'));
  else if (!line.matches('p, h1, h2, h3, h4') || !isEmptyLine(line)) { line = blankElement('p'); anchor.after(line); }
  placeCaretAtEnd(line);
  startLinkEdit();
}
/** The colour of an existing link changes at once; that of a new one waits for its address. */
function tintLink(color: string | null): void {
  linkTint.value = color;
  const root = rootElement();
  const range = savedRange;
  if (!root || !range || !selectedLink.value) return;
  const links = Array.from(root.querySelectorAll('a')).filter((link) => range.intersectsNode(link) && linkAt(root, link));
  history.remember(captureDocumentSelection(root));
  for (const link of links) {
    // Words that had a colour inside take the new one with the rest.
    link.querySelectorAll<HTMLElement>('span[data-knote-text-color]').forEach((span) => {
      delete span.dataset.knoteTextColor;
      span.style.color = '';
      if (!span.style.length) span.replaceWith(...Array.from(span.childNodes));
    });
    setLinkColor(link, color);
  }
  emitDocument(false, 'link-color');
}
function cancelLinkEdit(): void {
  closeFormatDrawers(true);
}
const linkCard = ref<{ link: HTMLAnchorElement; address: string; editable: boolean; position: Record<string, string> } | null>(null);
let linkCardTimer: number | undefined;
function hideLinkCard(delay = 0): void {
  window.clearTimeout(linkCardTimer);
  if (delay) linkCardTimer = window.setTimeout(() => { linkCard.value = null; }, delay);
  else linkCard.value = null;
}
function placeLinkCard(link: HTMLAnchorElement): void {
  const address = linkAddress(link.getAttribute('href') || '');
  const root = rootElement();
  if (!address || !root?.contains(link) || formatDrawer.value) return;
  const rect = link.getClientRects()[0] ?? link.getBoundingClientRect();
  const view = viewportBox();
  const below = link.getBoundingClientRect().bottom + 6;
  linkCard.value = {
    link, address, editable: Boolean(linkAt(root, link)),
    position: {
      left: `${Math.max(view.left + 8, Math.min(rect.left, view.left + view.width - 328))}px`,
      top: `${below + 44 > view.top + view.height ? rect.top - 46 : below}px`,
    },
  };
}
function showLinkCard(link: HTMLAnchorElement): void {
  window.clearTimeout(linkCardTimer);
  if (linkCard.value?.link !== link) linkCardTimer = window.setTimeout(() => { if (link.isConnected && !selecting.value) placeLinkCard(link); }, 350);
}
function editFromCard(edit: () => void): void {
  const link = linkCard.value?.link;
  hideLinkCard();
  if (!link?.isConnected) return;
  rootElement()?.focus({ preventScroll: true });
  selectLink(link);
  edit();
}
// The drawer keeps showing its last content while it folds away, so closing animates too.
const shownDrawer = ref<'blocks' | 'color' | 'link' | null>(null);
let shownDrawerTimer: number | undefined;
watch(formatDrawer, (kind) => {
  window.clearTimeout(shownDrawerTimer);
  if (kind) shownDrawer.value = kind;
  void nextTick(paintHeldSelection);
  if (!kind) shownDrawerTimer = window.setTimeout(() => { if (!formatDrawer.value) shownDrawer.value = null; }, 260);
});
function openFormatDrawer(kind: 'blocks' | 'color' | 'link'): void {
  formatBlocksOpen.value = kind === 'blocks';
  colorMenuOpen.value = kind === 'color';
  linkEditorOpen.value = kind === 'link';
  if (kind !== 'blocks') formatQuery.value = '';
  void nextTick(() => placeFormatPanel(savedRange));
}
function closeFormatDrawers(restoreFocus = false): void {
  const wasOpen = Boolean(formatDrawer.value);
  formatBlocksOpen.value = false;
  colorMenuOpen.value = false;
  linkEditorOpen.value = false;
  linkAlone.value = false;
  formatQuery.value = '';
  if (wasOpen && restoreFocus) restoreSelection();
  scheduleSelectionUpdate();
}
function toggleColorMenu(): void {
  if (colorMenuOpen.value) { closeFormatDrawers(true); return; }
  rememberSelection();
  openFormatDrawer('color');
}
/** Splits the text nodes at the selection edges and returns the ones fully inside it. */
function selectedTextNodes(range: Range): Text[] {
  const root = rootElement();
  if (!root) return [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const segments: { node: Text; start: number; end: number }[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!range.intersectsNode(node) || node.parentElement?.closest('[contenteditable="false"], pre')) continue;
    const start = range.startContainer === node ? range.startOffset : 0;
    const end = range.endContainer === node ? range.endOffset : node.length;
    if (start < end) segments.push({ node, start, end });
  }
  return segments.map(({ node, start, end }) => {
    const selected = end < node.length ? (node.splitText(end), node) : node;
    return start ? selected.splitText(start) : selected;
  });
}
function applyColor(kind: 'text' | 'background', color: string | null): void {
  const root = rootElement();
  const range = restoreSelection();
  if (!root || !range || range.collapsed) { closeFormatDrawers(); return; }
  history.remember(captureDocumentSelection(root));
  const selector = kind === 'text' ? 'span[data-knote-text-color]' : 'mark';
  const nodes = selectedTextNodes(range);
  if (!nodes.length) { closeFormatDrawers(); return; }
  // Replace the previous colour instead of nesting a new one inside it.
  for (const node of nodes) {
    let wrapper = node.parentElement?.closest<HTMLElement>(selector);
    while (wrapper && root.contains(wrapper)) {
      liftOut(node, wrapper);
      wrapper = node.parentElement?.closest<HTMLElement>(selector);
    }
  }
  // A link that is selected whole changes with its line; a few of its words are coloured as any others.
  const links = kind === 'text' ? new Set(nodes.map((node) => linkAt(root, node)).filter((link): link is HTMLAnchorElement => {
    if (!link) return false;
    const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) { const node = walker.currentNode as Text; if (node.data && !nodes.includes(node)) return false; }
    return true;
  })) : new Set<HTMLAnchorElement>();
  for (const link of links) setLinkColor(link, safeBlockColor(color));
  const next = document.createRange();
  next.setStart(nodes[0], 0);
  next.setEnd(nodes[nodes.length - 1], nodes[nodes.length - 1].length);
  savedRange = next;
  colorMenuOpen.value = false;
  const safeColor = safeBlockColor(color);
  const surfaces = kind === 'background' && nodes.map(node => node.parentElement?.closest<HTMLElement>('.knote-callout, blockquote, details'));
  if (surfaces && surfaces.some(Boolean)) {
    nodes.forEach((node, index) => {
      const block = surfaces[index];
      if (block) {
        const property = block.matches('.knote-callout') ? '--knote-callout-color' : '--knote-block-background';
        if (safeColor) {
          block.dataset.knoteColor = safeColor;
          block.style.setProperty(property, safeColor);
        } else {
          delete block.dataset.knoteColor;
          block.style.removeProperty(property);
        }
      } else if (safeColor) {
        const mark = document.createElement('mark');
        mark.dataset.knoteColor = safeColor;
        mark.style.setProperty('--knote-highlight-color', safeColor);
        node.replaceWith(mark);
        mark.append(node);
      }
    });
    next.setStart(nodes[0], 0);
    next.setEnd(nodes[nodes.length - 1], nodes[nodes.length - 1].length);
    restoreSelection();
    emitDocument();
    scheduleSelectionUpdate();
  } else if (safeColor && kind === 'background') {
    wrapSelected('mark', { 'data-knote-color': safeColor, style: `--knote-highlight-color:${safeColor}` });
  } else {
    for (const node of safeColor ? nodes : []) {
      const link = linkAt(root, node);
      if (link && links.has(link)) continue;
      // Words with a size of their own keep it.
      const sized = node.parentElement?.tagName === 'SPAN' && node.parentElement.childNodes.length === 1 ? node.parentElement : null;
      const wrapper = sized ?? document.createElement('span');
      if (!sized) { node.replaceWith(wrapper); wrapper.append(node); }
      wrapper.dataset.knoteTextColor = safeColor!;
      wrapper.style.color = safeColor!;
    }
    next.setStart(nodes[0], 0);
    next.setEnd(nodes[nodes.length - 1], nodes[nodes.length - 1].length);
    restoreSelection();
    emitDocument();
    scheduleSelectionUpdate();
  }
}

/** A component has no line to write in: the first thing that can be used takes the focus. */
function focusComponent(block: HTMLElement, last: boolean): void {
  const controls = Array.from(block.querySelectorAll<HTMLElement>('input, textarea, button, a[href], [tabindex="0"], summary')).filter((control) => !control.matches(':disabled'));
  (last ? controls.at(-1) : controls[0])?.focus({ preventScroll: true });
}
function placeCaretAtEnd(target: HTMLElement | null, atStart = false): void {
  const root = rootElement();
  const selection = window.getSelection();
  if (!root || !selection) return;
  let block = target && root.contains(target) ? target : root.lastElementChild as HTMLElement | null;
  if (!block) return;
  if (block.matches('.knote-component')) { focusComponent(block, false); return; }
  if (block.matches('.knote-table-block')) {
    const cell = block.querySelector<HTMLElement>('[data-table-row="0"][data-table-column="0"]');
    cell?.focus({ preventScroll: true });
    if (cell) {
      const range = document.createRange();
      range.selectNodeContents(cell);
      range.collapse(atStart);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    return;
  }
  if (block instanceof HTMLDetailsElement) block = block.querySelector('summary') ?? block;
  if (block.matches('.knote-preview-columns')) block = block.querySelector<HTMLElement>('.knote-preview-column > p') ?? block;
  if (block.matches('ul, ol')) block = block.querySelector<HTMLElement>(':scope > li:last-child') ?? block;
  if (block.matches('.knote-callout')) block = block.querySelector('p') ?? block;
  if (block.matches('pre')) block = block.querySelector('code') ?? block;
  if (block.matches('figure')) block = block.querySelector('figcaption') ?? block;
  if (block.matches('p:has(> mark:only-child)') && !hasVisibleEditorText(block.textContent)) block = block.firstElementChild as HTMLElement;
  const range = document.createRange();
  range.selectNodeContents(block);
  const nestedList = block.querySelector(':scope > :is(ul, ol)');
  if (nestedList) range.setEndBefore(nestedList);
  range.collapse(atStart);
  if (atStart && block.firstChild instanceof HTMLInputElement) range.setStartAfter(block.firstChild);
  root.focus({ preventScroll: true });
  selection.removeAllRanges();
  selection.addRange(range);
  savedRange = range.cloneRange();
  savedSelectedBlocks = [];
}

const LINE_PLACEHOLDERS: Record<string, string> = {
  P: 'Escribe «/» para ver los comandos…', H1: 'Encabezado 1', H2: 'Encabezado 2', H3: 'Encabezado 3', H4: 'Encabezado 4', LI: 'Lista',
};
let linePlaceholderTarget: HTMLElement | null = null;
/** Shows a hint on the empty line that holds the caret, like Notion's "Type '/' for commands". */
function updateLinePlaceholder(): void {
  const root = rootElement();
  const selection = window.getSelection();
  let next: HTMLElement | null = null;
  if (root && document.activeElement === root && selection?.isCollapsed && selection.anchorNode && root.contains(selection.anchorNode) && !insertMenu.value && root.dataset.blank !== 'true') {
    const line = lineAt(root, selection.anchorNode);
    if (line?.matches('p, h1, h2, h3, h4, li') && isEmptyLine(line) && !line.closest('.knote-callout, blockquote, figure, summary, dl')) next = line;
  }
  if (next === linePlaceholderTarget) return;
  linePlaceholderTarget?.removeAttribute('data-knote-line-placeholder');
  linePlaceholderTarget = next;
  if (next) next.setAttribute('data-knote-line-placeholder', next.matches('li[data-task]') ? 'Tarea' : LINE_PLACEHOLDERS[next.tagName] ?? '');
}
function caretBlock(): HTMLElement | null {
  const root = rootElement();
  const node = window.getSelection()?.anchorNode ?? null;
  if (!root || !node || !root.contains(node)) return null;
  const element = node instanceof Element ? node : node.parentElement;
  const item = element?.closest('li');
  return item instanceof HTMLLIElement && root.contains(item) ? item : directBlock(node);
}
function openMobileInsertMenu(): void {
  rememberSelection();
  const block = caretBlock() ?? rootElement()?.lastElementChild as HTMLElement | null;
  if (block) showInsertMenu(block, 'button');
}
function indentAtCaret(outdent: boolean): void {
  const item = caretBlock();
  if (item instanceof HTMLLIElement) changeListIndent([item], outdent);
}
function handleShellFocusIn(): void {
  editorFocused.value = document.activeElement === rootElement() || Boolean(shell.value?.contains(document.activeElement));
  updateKeyboardInset();
  paintHeldSelection();
}
function handleShellFocusOut(event: FocusEvent): void {
  const next = event.relatedTarget;
  if (next instanceof Node && shell.value?.contains(next)) return;
  editorFocused.value = false;
  linePlaceholderTarget?.removeAttribute('data-knote-line-placeholder');
  linePlaceholderTarget = null;
}
function focusEnd(): void {
  const root = rootElement();
  if (!root) return;
  if (!root.firstChild) root.replaceChildren(blankElement('p'));
  placeCaretAtEnd(root.lastElementChild as HTMLElement | null);
  selectionOpen.value = false;
  linkEditorOpen.value = false;
  scheduleSelectionUpdate();
}

defineExpose({ focusEnd });

function canApplyBlock(id: string, targets: readonly HTMLElement[]): boolean {
  if (['block:toc', 'block:page-break', 'block:definition'].includes(id)) return false;
  if (['block:image', 'block:divider', 'block:highlight'].includes(id)) return true;
  if (targets.some((target) => target.matches('figure, .knote-table-block, .knote-component, .knote-preview-columns, details, hr'))) return false;
  return !targets.some((target) => target.matches('ul, ol'))
    || ['block:paragraph', 'block:bullet', 'block:numbered', 'block:task', 'block:table'].includes(id);
}
function convertBlocksToTable(targets: HTMLElement[]): void {
  const items = targets.flatMap((target) => target.matches('ul, ol')
    ? Array.from(target.querySelectorAll<HTMLLIElement>(':scope > li'))
    : [target]);
  const nestedLists: HTMLElement[] = [];
  const rows = items.map((item) => {
    if (!(item instanceof HTMLLIElement)) return [item.innerText, '', ''];
    const { content, nestedLists: nested } = listItemContent(item);
    nestedLists.push(...nested);
    return [content.map((node) => node.nodeName === 'BR' ? '\n' : node.textContent ?? '').join(''), '', ''];
  });
  if (rows.length > TABLE_LIMITS.rows || rows.some(([value]) => value.length > TABLE_LIMITS.cell)) {
    insertBlockAt(targets[targets.length - 1], 'block:table');
    return;
  }
  const tableBlock = createBlock('block:table');
  tableBlock.dataset.knoteTable = JSON.stringify(normalizeTableData({ ...EMPTY_TABLE, rows }));
  const replacement = [tableBlock, ...nestedLists];
  if (targets.every((target): target is HTMLLIElement => target instanceof HTMLLIElement)) {
    if (!replaceSelectedListItems(targets, () => replacement)) return;
  } else {
    targets[0].before(...replacement);
    targets.forEach((target) => target.remove());
  }
  emitDocument();
  placeCaretAtEnd(tableBlock);
  scheduleSelectionUpdate();
}
function textLinesFromWrapper(wrapper: HTMLElement): HTMLElement[] {
  const lines: HTMLElement[] = [];
  let inlineLine: HTMLParagraphElement | null = null;
  for (const node of Array.from(wrapper.childNodes)) {
    if (node instanceof HTMLElement && node.matches('.knote-callout-icon')) continue;
    if (node instanceof HTMLElement && !node.matches(inlineEditorNode)) {
      lines.push(node);
      inlineLine = null;
    } else {
      if (!inlineLine) {
        inlineLine = document.createElement('p');
        lines.push(inlineLine);
      }
      inlineLine.append(node);
    }
  }
  return lines.length ? lines : [blankElement('p')];
}
function changeTextBlockTag(block: HTMLElement, tag: string): HTMLElement {
  if (!block.matches('blockquote, .knote-callout')) return replaceTag(block, tag);
  const lines = textLinesFromWrapper(block).map((line) => line.matches('p, h1, h2, h3, h4') ? replaceTag(line, tag) : line);
  block.replaceWith(...lines);
  return lines[0];
}
function applyBlock(id: string, caretAtStart = false): HTMLElement | null {
  const root = rootElement();
  if (!root) return null;
  if (id === 'block:highlight' && savedRange && !savedRange.collapsed) { wrapSelected('mark'); return null; }
  const targets = getSelectedBlocks();
  if (!targets.length || !canApplyBlock(id, targets)) return null;
  history.remember(captureDocumentSelection(root));
  if (id === 'block:image') { requestImageInsertion(targets[0]); return null; }
  if (id === 'block:table') { convertBlocksToTable(targets); return null; }
  let focusTarget: HTMLElement | null = null;
  const heading = /^block:heading([1-4])$/.exec(id);
  const listItems = targets.filter((target): target is HTMLLIElement => target instanceof HTMLLIElement);
  if (listItems.length && listItems.length === targets.length) {
    if (id === 'block:bullet' || id === 'block:numbered' || id === 'block:task') {
      focusTarget = convertListItemsToList(listItems, id);
    } else if (id === 'block:divider') {
      const lastList = listItems[listItems.length - 1].parentElement;
      if (lastList) insertBlockAt(lastList, id);
      return null;
    } else if (id === 'block:paragraph' || heading || id === 'block:quote' || id === 'block:callout-icon' || id === 'block:callout-plain' || id === 'block:code' || id === 'block:toggle' || id === 'block:equation' || isColumnBlockId(id)) {
      focusTarget = replaceSelectedListItems(listItems, (selected) => selected.flatMap((item) => blockFromListItem(id, item)));
    }
    if (id === 'block:highlight') {
      listItems.forEach((item) => {
        const { content, nestedLists, checkbox } = listItemContent(item);
        const mark = document.createElement('mark');
        content.forEach((node) => mark.append(node));
        if (!mark.childNodes.length) mark.append(document.createElement('br'));
        item.replaceChildren(...(checkbox ? [checkbox] : []), mark, ...nestedLists);
      });
      focusTarget = listItems[0];
    }
    if (focusTarget) {
      placeCaretAtEnd(focusTarget, caretAtStart);
      emitDocument();
      scheduleSelectionUpdate();
    }
    return focusTarget;
  }
  if (id === 'block:paragraph') {
    targets.forEach((node) => {
      if (node.matches('h1, h2, h3, h4, blockquote, .knote-callout')) {
        const paragraph = changeTextBlockTag(node, 'p');
        focusTarget ??= paragraph;
      } else if (node.tagName === 'UL' || node.tagName === 'OL') {
        const paragraphs = Array.from(node.querySelectorAll<HTMLLIElement>(':scope > li'))
          .flatMap((item) => blockFromListItem('block:paragraph', item));
        if (!paragraphs.length) paragraphs.push(blankElement('p'));
        node.replaceWith(...paragraphs);
        focusTarget ??= paragraphs[0];
      } else if (node.matches('pre, .knote-equation')) {
        const paragraph = document.createElement('p');
        paragraph.append(...textWithBreaks(node.matches('pre') ? codeBlockText(node) : node.innerText));
        node.replaceWith(paragraph);
        focusTarget ??= paragraph;
      } else {
        focusTarget ??= node;
      }
    });
  } else if (heading) {
    targets.forEach((node) => { const block = changeTextBlockTag(node, `h${heading[1]}`); focusTarget ??= block; });
  } else if (id === 'block:bullet' || id === 'block:numbered' || id === 'block:task') {
    const groups = new Map<Node, HTMLElement[]>();
    targets.forEach((node) => {
      const parent = node.parentNode;
      if (!parent) return;
      const group = groups.get(parent) || [];
      group.push(node);
      groups.set(parent, group);
    });
    for (const [parent, group] of groups) {
      const list = document.createElement(id === 'block:numbered' ? 'ol' : 'ul');
      for (const node of group) {
        const sourceItems = ['UL', 'OL'].includes(node.tagName) ? Array.from(node.querySelectorAll(':scope > li')) as HTMLElement[] : [node];
        sourceItems.forEach((source) => {
          const item = document.createElement('li');
          const content = source.matches('blockquote, .knote-callout')
            ? textLinesFromWrapper(source)
            : Array.from(source.childNodes).filter((child) => !(child instanceof HTMLInputElement));
          if (id === 'block:task') {
            const checked = source.querySelector<HTMLInputElement>(':scope > input[type="checkbox"]')?.checked ?? false;
            item.dataset.task = String(checked);
            item.append(createTaskCheckbox(checked));
          }
          content.forEach((child) => item.append(child.cloneNode(true)));
          list.append(item);
        });
      }
      parent.insertBefore(list, group[0]);
      group.forEach((node) => node.remove());
      focusTarget ??= mergeAdjacentLists(list);
    }
  } else if (id === 'block:quote') {
    targets.forEach((node) => {
      const quote = document.createElement('blockquote');
      quote.append(...(node.matches('.knote-callout') ? textLinesFromWrapper(node) : Array.from(node.childNodes)));
      node.replaceWith(quote);
      focusTarget ??= quote;
    });
  } else if (id === 'block:callout-icon' || id === 'block:callout-plain') {
    targets.forEach((node) => {
      const callout = createBlock(id);
      const body = callout.querySelector('p');
      const lines = node.matches('blockquote, .knote-callout') ? textLinesFromWrapper(node) : [node];
      for (const line of lines) {
        if (line.matches('p, h1, h2, h3, h4, pre, .knote-equation') && body) {
          if (line !== lines[0]) body.append(document.createElement('br'));
          if (line === lines[0]) body.replaceChildren();
          if (line.matches('pre, .knote-equation')) body.append(line.innerText);
          else body.append(...line.childNodes);
        } else callout.append(line);
      }
      node.replaceWith(callout);
      focusTarget ??= callout;
    });
  } else if (id === 'block:highlight') {
    targets.forEach((node) => { const mark = document.createElement('mark'); mark.innerHTML = node.innerHTML; node.replaceChildren(mark); focusTarget ??= node; });
  } else if (id === 'block:code') {
    const pre = document.createElement('pre');
    pre.dataset.language = 'plaintext';
    const code = document.createElement('code');
    code.textContent = targets.map((node) => node.matches('pre') ? codeBlockText(node) : node.innerText).join('\n');
    pre.append(code);
    targets[0].before(pre);
    targets.forEach((node) => node.remove());
    focusTarget = pre;
  } else if (id === 'block:divider') {
    const divider = document.createElement('hr');
    const paragraph = blankElement('p');
    const last = targets[targets.length - 1];
    if (isBlankParagraph(last)) last.replaceWith(divider, paragraph);
    else last.after(divider, paragraph);
    focusTarget = paragraph;
  } else if (id === 'block:toggle') {
    const details = document.createElement('details');
    details.open = true;
    const summary = document.createElement('summary'); summary.append(document.createElement('br'));
    const body = document.createElement('div');
    targets[0].before(details);
    body.append(...targets);
    details.append(summary, body);
    focusTarget = details;
  } else if (id === 'block:equation' || isColumnBlockId(id)) {
    const replacement = createBlock(id);
    if (id === 'block:equation') replacement.textContent = targets.map((node) => node.innerText).join('\n');
    else {
      const firstColumn = replacement.querySelector('.knote-preview-column');
      if (firstColumn) firstColumn.replaceChildren(...targets.map((node) => node.cloneNode(true)));
    }
    targets[0].before(replacement);
    targets.forEach((node) => node.remove());
    focusTarget = replacement;
  } else return null;
  placeCaretAtEnd(focusTarget, caretAtStart);
  emitDocument();
  scheduleSelectionUpdate();
  return focusTarget;
}
function textWithBreaks(text: string): Node[] {
  return text.split('\n').flatMap((line, index) => index ? [document.createElement('br'), document.createTextNode(line)] : [document.createTextNode(line)]);
}
function replaceTag(node: HTMLElement, tag: string): HTMLElement {
  if (node.tagName.toLowerCase() === tag) return node;
  const replacement = document.createElement(tag);
  if (textAlignment(node.style.textAlign)) replacement.style.textAlign = node.style.textAlign;
  replacement.append(...node.childNodes);
  if (!replacement.childNodes.length) replacement.append(document.createElement('br'));
  node.replaceWith(replacement);
  return replacement;
}
function toggleFormatMenu(): void {
  if (formatBlocksOpen.value) { closeFormatDrawers(true); return; }
  rememberSelection();
  const root = rootElement();
  const targets = savedSelectedBlocks.length || !root || !savedRange ? savedSelectedBlocks : resolveSelectedBlocks(root, savedRange);
  const formats: CommandGroup = {
    id: 'text-size', label: 'Tamaño de letra',
    items: [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64].map((size) => ({ id: `size:${size}`, label: `${size} pt`, icon: Type })),
  };
  const alignment: CommandGroup = {
    id: 'text-alignment', label: 'Alineación', items: [
      { id: 'align:left', label: 'Alinear texto a la izquierda', icon: AlignLeft },
      { id: 'align:center', label: 'Centrar texto', icon: AlignCenter },
      { id: 'align:right', label: 'Alinear texto a la derecha', icon: AlignRight },
      { id: 'align:justify', label: 'Justificar texto' },
    ],
  };
  formatGroups.value = [...slashBlockGroups.map((group) => ({
    ...group,
    label: group.id === 'insert-text' ? 'Convertir en' : group.label,
    items: group.items.filter((item) => canApplyBlock(item.id, targets)),
  })).filter((group) => group.items.length), alignment, formats];
  openFormatDrawer('blocks');
  // On touch screens focusing the search box would hide the list behind the keyboard.
  if (!touchInterface.value) focusCommand('.knote-selection-format-menu');
}
function closeFormatMenu(restoreFocus = false): void {
  if (!formatBlocksOpen.value) return;
  closeFormatDrawers(restoreFocus);
}
/** Runs an edit that rebuilds the lines and leaves the same words selected, so another format can follow. */
function keepingSelection(edit: () => HTMLElement | null | void): void {
  const root = rootElement();
  const range = savedRange;
  if (!root || !range || range.collapsed || !root.contains(range.commonAncestorContainer)) { edit(); return; }
  const from = writtenOffset(root, range.startContainer, range.startOffset);
  const to = writtenOffset(root, range.endContainer, range.endOffset);
  const block = edit();
  if (block === null) return;
  let next = to > from ? writtenRange(root, from, to) : null;
  if (block instanceof HTMLElement && block.isConnected && block.matches('pre, .knote-equation')) {
    next = document.createRange();
    next.selectNodeContents(block);
  }
  if (!next) return;
  savedRange = next;
  restoreSelection();
  rememberSelection();
  scheduleSelectionUpdate();
}
/** Keeps the selected text lit while the caret is in the search box or the link field of the panel. */
function paintHeldSelection(): void {
  const highlights = typeof CSS === 'undefined' ? undefined : CSS.highlights;
  if (!highlights) return;
  if (formatDrawer.value && savedRange && !savedRange.collapsed && document.activeElement !== rootElement()) highlights.set('knote-held', new Highlight(savedRange.cloneRange()));
  else highlights.delete('knote-held');
}
function convertSelection(id: string): void {
  if (id === 'block:divider') applyBlock(id);
  else keepingSelection(() => applyBlock(id));
}
function handleFormatSelection(item: CommandItem): void {
  closeFormatMenu();
  const [action, value] = item.id.split(':');
  if (action === 'size') {
    const size = safeFontSize(value);
    if (size) wrapSelected('span', { style: `font-size:${size}pt` });
    return;
  }
  if (action === 'align') {
    const alignment = textAlignment(value);
    const targets = getSelectedBlocks().filter((block) => block.matches('p,div:not([class]),h1,h2,h3,h4,li,dt,dd'));
    if (!alignment || !targets.length) return;
    targets.forEach((target) => { target.style.textAlign = alignment; });
    restoreSelection();
    emitDocument();
    scheduleSelectionUpdate();
    return;
  }
  convertSelection(item.id);
}
function handleCommandEscape(event: KeyboardEvent, close: () => void): void {
  if (event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  close();
}
function openSlashMenuFromCaret(): boolean {
  const root = rootElement();
  const selection = window.getSelection();
  if (!root || !selection?.rangeCount || insertMenu.value) return false;
  const range = selection.getRangeAt(0);
  if (!range.collapsed || !root.contains(range.startContainer)) return false;
  const block = textBlockAt(range.startContainer);
  if (!block || block.tagName !== 'P' || !block.parentElement?.matches('.knote-block-editor, ' + editorContainers)) return false;
  const suffix = document.createRange();
  suffix.selectNodeContents(block);
  suffix.setStart(range.endContainer, range.endOffset);
  if (suffix.toString()) return false;
  const prefix = document.createRange();
  prefix.selectNodeContents(block);
  prefix.setEnd(range.startContainer, range.startOffset);
  const match = /^\/([^\s/]*)$/.exec(prefix.toString());
  if (!match) { dismissedSlashBlock = null; return false; }
  if (dismissedSlashBlock === block) return false;

  const commandRange = document.createRange();
  commandRange.setStart(block, 0);
  commandRange.setEnd(range.startContainer, range.startOffset);
  commandRange.deleteContents();
  if (!block.textContent?.length) block.replaceChildren(document.createElement('br'));
  const caret = document.createRange();
  caret.setStart(block, 0);
  caret.collapse(true);
  savedRange = caret.cloneRange();

  showInsertMenu(block, 'slash', match[1]);
  return true;
}
function applyTypedBlockShortcut(): boolean {
  const root = rootElement();
  const selection = window.getSelection();
  if (!root || !selection?.rangeCount) return false;
  const range = selection.getRangeAt(0);
  if (!range.collapsed || !root.contains(range.startContainer)) return false;
  const block = lineAt(root, range.startContainer);
  const item = block?.tagName === 'LI' && !block.hasAttribute('data-task');
  if (!block || (!item && (block.tagName !== 'P' || !block.parentElement?.matches('.knote-block-editor, ' + editorContainers)))) return false;

  const prefix = document.createRange();
  prefix.selectNodeContents(block);
  prefix.setEnd(range.startContainer, range.startOffset);
  const marker = prefix.toString();
  // "---" draws a divider and "```" opens a code block as soon as the third character is typed.
  if (!item && (marker === '---' || marker === '```') && block.textContent === marker) {
    prefix.deleteContents();
    if (!block.querySelector('br')) block.append(document.createElement('br'));
    savedRange = document.createRange();
    savedRange.setStart(block, 0);
    savedRange.collapse(true);
    savedSelectedBlocks = [block];
    if (marker === '---') insertBlockAt(block, 'block:divider');
    else applyBlock('block:code', true);
    return true;
  }
  const match = (item ? /^(\[[\sxX]?\])\s$/ : /^(#{1,4}|[-*+]|>|"|\d{1,9}\.|(?:[-*+]\s*)?\[[\sxX]?\])\s$/).exec(marker);
  if (!match) return false;

  const token = match[1];
  const blockId = token.startsWith('#')
    ? `block:heading${token.length}`
    : token === '>' || token === '"'
      ? 'block:quote'
      : /^\d+\.$/.test(token)
        ? 'block:numbered'
        : token.endsWith(']') ? 'block:task' : 'block:bullet';

  prefix.deleteContents();
  if (!block.textContent && !block.querySelector('br, img')) block.prepend(document.createElement('br'));
  const caret = document.createRange();
  caret.setStart(block, 0);
  caret.collapse(true);
  selection.removeAllRanges();
  selection.addRange(caret);
  savedRange = caret.cloneRange();
  savedSelectedBlocks = [];
  const result = applyBlock(blockId, true);
  const start = Number.parseInt(token, 10);
  if (result instanceof HTMLOListElement && result.children.length === 1 && start > 1) {
    result.start = start;
    emitDocument();
  }
  const checkbox = /x/i.test(token) ? lineAt(root, window.getSelection()?.anchorNode ?? null)?.querySelector<HTMLInputElement>(':scope > input') : null;
  if (checkbox?.parentElement) {
    checkbox.checked = true;
    checkbox.toggleAttribute('checked', true);
    checkbox.parentElement.dataset.task = 'true';
    emitDocument();
  }
  return true;
}
const INLINE_MARKDOWN: readonly { marker: string; tag: string; pattern: RegExp }[] = [
  { marker: '**', tag: 'strong', pattern: /(?:^|[^*])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/ },
  { marker: '~~', tag: 's', pattern: /(?:^|[^~])~~([^~\s](?:[^~]*[^~\s])?)~~$/ },
  { marker: '`', tag: 'code', pattern: /(?:^|[^`])`([^`\s](?:[^`]*[^`\s])?)`$/ },
  { marker: '*', tag: 'em', pattern: /(?:^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*$/ },
  { marker: '_', tag: 'em', pattern: /(?:^|[^_\w])_([^_\s](?:[^_]*[^_\s])?)_$/ },
];
/** Turns **bold**, *italic*, `code` and ~~strike~~ into formatting when the closing marker is typed. */
function applyInlineMarkdown(data: string | null | undefined): boolean {
  if (!data || !'*_`~) '.includes(data)) return false;
  const root = rootElement();
  const selection = window.getSelection();
  if (!root || !selection?.rangeCount || !selection.isCollapsed) return false;
  const node = selection.anchorNode;
  if (!(node instanceof Text) || !root.contains(node) || node.parentElement?.closest('pre, code, .knote-equation, summary')) return false;
  const offset = selection.anchorOffset;
  const before = node.data.slice(0, offset);
  if (data === ')' || data === ' ') {
    const typed = linkAt(root, node) ? null : typedLink(before);
    if (!typed) return false;
    history.remember(captureDocumentSelection(root));
    const after = node.splitText(typed.end);
    const link = createLink(typed.address, typed.text);
    node.splitText(typed.start).replaceWith(link);
    if (after.data) { selection.collapse(after, offset - typed.end); rememberSelection(); } else continueAfter(link);
    emitDocument();
    return true;
  }
  for (const { marker, tag, pattern } of INLINE_MARKDOWN) {
    const match = pattern.exec(before);
    if (!match) continue;
    const inner = match[1];
    const start = offset - inner.length - marker.length * 2;
    if (start < 0) continue;
    history.remember(captureDocumentSelection(root));
    const after = node.splitText(offset);
    const formatted = node.splitText(start);
    const element = document.createElement(tag);
    element.textContent = inner;
    formatted.replaceWith(element);
    // Keep typing outside the new formatting, like Notion does.
    if (!after.data) after.data = '\u200b';
    selection.collapse(after, after.data === '\u200b' ? 1 : 0);
    rememberSelection();
    emitDocument();
    return true;
  }
  return false;
}
/** Keeps the line being written around the upper two thirds of the screen instead of at the very bottom. */
function keepCaretComfortable(): void {
  // With a keyboard on the screen the page already follows the caret (showTypingPlace): two would pull against each other.
  if (touchInterface.value) return;
  const selection = window.getSelection();
  const root = rootElement();
  if (!root || !selection?.rangeCount || !root.contains(selection.anchorNode)) return;
  const caret = caretRect();
  if (!caret) return;
  const inspector = root.closest<HTMLElement>('.knote-entry-inspector-scroll');
  const frame = inspector?.getBoundingClientRect();
  const view = viewportBox();
  const top = Math.max(view.top, frame?.top ?? view.top);
  const bottom = Math.min(view.top + view.height, frame?.bottom ?? Infinity);
  const overflow = caret.bottom - (top + (bottom - top) * .68);
  if (overflow > 0) (inspector ?? window).scrollBy({ top: overflow });
}
function handleEditorInput(event?: InputEvent): void {
  void nextTick(keepCaretComfortable);
  hideLinkCard();
  const root = rootElement();
  if (!root || composing || event?.isComposing || renderingVersion) return;
  normalizeEditorDom(root);
  updateEditorPlaceholder(root);
  rememberSelection();
  const typing = !event || event.inputType === 'insertText' || event.inputType === 'insertCompositionText';
  if (typing && openSlashMenuFromCaret()) {
    selectionOpen.value = false;
    return;
  }
  if (typing && applyTypedBlockShortcut()) return;
  if (event?.inputType === 'insertText' && applyInlineMarkdown(event.data)) return;
  const type = event?.inputType;
  const group = type === 'insertText' || type === 'deleteContentBackward' || type === 'deleteContentForward' ? type : '';
  emitDocument(false, group);
  scheduleSelectionUpdate();
}
function finishComposition(): void {
  composing = false;
  if (waitingValue !== null) {
    const value = waitingValue;
    waitingValue = null;
    followDocument(value);
  }
  handleEditorInput();
}
function startComposition(): void {
  if (editor.value) history.remember(captureDocumentSelection(editor.value));
  composing = true;
}
function moveListItem(item: HTMLLIElement, outdent: boolean): boolean {
  const list = item.parentElement;
  if (!list || !['UL', 'OL'].includes(list.tagName)) return false;

  if (outdent) {
    const parentItem = list.parentElement;
    const parentList = parentItem?.parentElement;
    if (parentItem?.tagName !== 'LI' || !parentList || !['UL', 'OL'].includes(parentList.tagName)) return false;
    if (item.nextElementSibling) {
      const tail = list.cloneNode(false) as HTMLElement;
      if (list instanceof HTMLOListElement && tail instanceof HTMLOListElement) {
        const offset = Array.from(list.children).indexOf(item) + 1;
        tail.start = list.start + (list.reversed ? -offset : offset);
      }
      while (item.nextElementSibling) tail.append(item.nextElementSibling);
      item.append(tail);
    }
    parentList.insertBefore(item, parentItem.nextSibling);
    if (!list.querySelector(':scope > li')) list.remove();
  } else {
    const previousItem = item.previousElementSibling;
    if (!(previousItem instanceof HTMLLIElement)) return false;
    let nestedList = Array.from(previousItem.children).find((child) => child.tagName === list.tagName) as HTMLOListElement | HTMLUListElement | undefined;
    if (!nestedList) {
      nestedList = document.createElement(list.tagName.toLowerCase()) as HTMLOListElement | HTMLUListElement;
      previousItem.append(nestedList);
    }
    nestedList.append(item);
  }
  return true;
}
function changeListIndent(items: HTMLLIElement[], outdent: boolean): boolean {
  const root = rootElement();
  if (!root) return false;
  const selection = window.getSelection();
  const anchor = selection?.anchorNode;
  const focus = selection?.focusNode;
  const anchorOffset = selection?.anchorOffset ?? 0;
  const focusOffset = selection?.focusOffset ?? 0;
  history.remember(captureDocumentSelection(root));
  if (!items.map((item) => moveListItem(item, outdent)).includes(true)) return false;

  if (selection && anchor && focus && root.contains(anchor) && root.contains(focus)) {
    selection.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset);
    rememberSelection();
  } else placeCaretAtEnd(items[0]);
  emitDocument();
  scheduleSelectionUpdate();
  return true;
}
function insertSoftBreak(range: Range): void {
  if (document.execCommand('insertLineBreak')) return;
  range.deleteContents();
  const lineBreak = document.createElement('br');
  range.insertNode(lineBreak);
  const caret = document.createRange();
  caret.setStartAfter(lineBreak);
  caret.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(caret);
  savedRange = caret.cloneRange();
}
function caretLineText(block: HTMLElement, range: Range, side: 'before' | 'after'): string {
  const part = document.createRange();
  part.selectNodeContents(block);
  if (side === 'before') part.setEnd(range.startContainer, range.startOffset);
  else part.setStart(range.startContainer, range.startOffset);
  return part.toString();
}
function insertCodeText(block: HTMLElement, range: Range, text: string): void {
  const source = codeBlockText(block);
  const before = caretLineText(block, range, 'before').length;
  const throughSelection = document.createRange();
  throughSelection.selectNodeContents(block);
  throughSelection.setEnd(range.endContainer, range.endOffset);
  const end = throughSelection.toString().length;
  const node = document.createTextNode(source.slice(0, before) + text + source.slice(end));
  const code = document.createElement('code');
  code.append(node);
  if (node.data.endsWith('\n')) code.append(document.createElement('br'));
  block.replaceChildren(code);
  window.getSelection()?.collapse(node, before + text.length);
  rememberSelection();
  emitDocument();
}
function indentCode(block: HTMLElement, range: Range, outdent: boolean): void {
  const source = codeBlockText(block);
  const { collapsed } = range;
  const start = caretLineText(block, range, 'before').length;
  const end = start + range.toString().length;
  const first = source.lastIndexOf('\n', start - 1) + 1;
  const lines = source.slice(first, end).split('\n');
  const tail = source.slice(end);
  const changed = lines.map((line) => outdent ? line.replace(/^(?: {1,4}|\t)/, '') : `    ${line}`);
  const text = changed.join('\n');
  const code = document.createElement('code');
  const node = document.createTextNode(source.slice(0, first) + text + tail);
  code.append(node);
  block.replaceChildren(code);
  const nextStart = Math.max(first, start + changed[0].length - lines[0].length);
  const nextEnd = Math.max(nextStart, first + text.length);
  window.getSelection()?.setBaseAndExtent(node, nextStart, node, collapsed ? nextStart : nextEnd);
  rememberSelection();
  emitDocument();
}
function insertAfterBlock(block: HTMLElement): HTMLElement {
  const next = block.nextElementSibling as HTMLElement | null;
  const paragraph = next && isBlankParagraph(next) ? next : blankElement('p');
  if (paragraph !== next) block.after(paragraph);
  placeCaretAtEnd(paragraph);
  emitDocument();
  scheduleSelectionUpdate();
  return paragraph;
}
function setCaret([node, offset]: CaretPoint): void {
  const root = rootElement();
  if (!root) return;
  root.focus({ preventScroll: true });
  window.getSelection()?.collapse(node, offset);
  rememberSelection();
}
function commitEdit(caret: CaretPoint | null): void {
  if (caret) setCaret(caret);
  emitDocument();
  scheduleSelectionUpdate();
}
/** Removes a selection that covers more than one block. Native deletion is kept inside a single one. */
function deleteCrossBlockSelection(): boolean {
  const root = rootElement();
  const selection = window.getSelection();
  if (!root || !selection?.rangeCount) return false;
  const range = selection.getRangeAt(0);
  if (range.collapsed || !root.contains(range.startContainer) || !root.contains(range.endContainer)) return false;
  history.remember(captureDocumentSelection(root));
  const caret = deleteAcrossLines(root, range);
  if (!caret) return false;
  commitEdit(caret);
  return true;
}
/** Places the caret at the edge of a neighbouring block whose content must not be merged. */
function enterBlock(block: HTMLElement, side: 'start' | 'end'): void {
  if (block.matches('.knote-component')) { focusComponent(block, side === 'end'); return; }
  if (block.matches('.knote-table-block')) {
    const cells = block.querySelectorAll<HTMLElement>('[data-table-row]');
    const cell = side === 'start' ? cells[0] : cells[cells.length - 1];
    if (!cell) return;
    cell.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.collapse(side === 'start');
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    return;
  }
  const lines = block.matches('details:not([open])') ? linesIn(block).slice(0, 1) : linesIn(block);
  const line = side === 'start' ? lines[0] : lines.at(-1);
  if (line) setCaret(side === 'start' ? lineStart(line) : lineEnd(line));
}
const separateBlock = 'pre, details, figure, .knote-equation, .knote-preview-columns, .knote-table-block, .knote-component';

function deleteBackwardAtBlockStart(): boolean {
  const root = rootElement();
  const selection = window.getSelection();
  if (!root || !selection?.rangeCount || !selection.isCollapsed) return false;
  let { startContainer: node, startOffset: offset } = selection.getRangeAt(0);
  if (!root.contains(node)) return false;
  if (node === root) {
    const child = root.childNodes[offset] ?? root.childNodes[offset - 1];
    const line = child instanceof HTMLElement ? linesIn(child).at(-1) : null;
    if (!line) return false;
    [node, offset] = lineEnd(line);
  }
  const line = lineAt(root, node);
  if (!line || !isCaretAtStart(line, [node, offset])) return false;
  history.remember(captureDocumentSelection(root));

  const item = line.closest<HTMLLIElement>('li');
  const isFirstInItem = item && root.contains(item) && (line === item || item.querySelector('p, h1, h2, h3, h4') === line);
  if (item && isFirstInItem) {
    if (item.parentElement?.parentElement?.tagName === 'LI') { changeListIndent([item], true); return true; }
    const paragraph = replaceSelectedListItems([item], (items) => items.flatMap((entry) => blockFromListItem('block:paragraph', entry)));
    if (!paragraph) return false;
    if (!paragraph.childNodes.length) paragraph.append(document.createElement('br'));
    commitEdit(lineStart(paragraph));
    return true;
  }
  if (line.matches('h1, h2, h3, h4')) { commitEdit(lineStart(replaceTag(line, 'p'))); return true; }
  if (line.matches('pre, .knote-equation')) {
    const paragraph = document.createElement('p');
    paragraph.append(...textWithBreaks(line.matches('pre') ? codeBlockText(line) : line.innerText));
    if (!paragraph.textContent) paragraph.replaceChildren(document.createElement('br'));
    line.replaceWith(paragraph);
    commitEdit([paragraph, 0]);
    return true;
  }
  if (line.matches('summary')) {
    const details = line.parentElement as HTMLElement;
    const paragraph = replaceTag(line, 'p');
    const body = details.querySelector<HTMLElement>(':scope > div');
    const content = Array.from(body?.childNodes ?? []).filter((child) => !(child instanceof HTMLElement && isBlankParagraph(child)));
    details.replaceWith(paragraph, ...content);
    commitEdit(lineStart(paragraph));
    return true;
  }
  if (line.matches('figcaption')) return true;

  const quote = line.closest<HTMLElement>('blockquote, .knote-callout');
  if (quote && root.contains(quote) && linesIn(quote)[0] === line) {
    commitEdit(lineStart(changeTextBlockTag(quote, 'p')));
    return true;
  }
  const definition = line.closest<HTMLElement>('dl');
  if (definition && linesIn(definition)[0] === line) {
    if (linesIn(definition).every(isEmptyLine)) {
      const paragraph = blankElement('p');
      definition.replaceWith(paragraph);
      commitEdit([paragraph, 0]);
    }
    return true;
  }

  const previous = line.previousElementSibling as HTMLElement | null;
  const next = line.nextElementSibling;
  const empty = isEmptyLine(line);
  if (!previous) {
    const container = line.parentElement;
    if (container?.matches('details > div')) {
      const summary = container.parentElement?.querySelector<HTMLElement>(':scope > summary');
      if (empty && next) line.remove();
      commitEdit(summary ? lineEnd(summary) : null);
    } else if (empty && next instanceof HTMLElement) {
      line.remove();
      emitDocument();
      enterBlock(next, 'start');
    }
    return true;
  }
  if (previous.matches('.knote-table-block') || previous.matches(separateBlock)) {
    if (empty) { line.remove(); emitDocument(); }
    enterBlock(previous, 'end');
    return true;
  }
  if (isAtom(previous)) {
    previous.remove();
    commitEdit(lineStart(line));
    return true;
  }
  const target = linesIn(previous).at(-1);
  if (!target) return false;
  const caret = mergeLines(target, line);
  joinLists(previous, previous.nextElementSibling === next ? next : null);
  commitEdit(caret);
  return true;
}
function deleteForwardAtBlockEnd(): boolean {
  const root = rootElement();
  const selection = window.getSelection();
  if (!root || !selection?.rangeCount || !selection.isCollapsed) return false;
  const { startContainer, startOffset } = selection.getRangeAt(0);
  const line = lineAt(root, startContainer);
  if (!line || !isCaretAtEnd(line, [startContainer, startOffset])) return false;
  history.remember(captureDocumentSelection(root));
  const empty = isEmptyLine(line);
  const sibling = line.tagName === 'LI' ? null : line.nextElementSibling as HTMLElement | null;
  if (sibling && isAtom(sibling) && !sibling.matches('.knote-table-block, .knote-component')) {
    sibling.remove();
    commitEdit(null);
    return true;
  }
  if (sibling?.matches(separateBlock)) {
    if (empty && line.matches('p')) { line.remove(); emitDocument(); enterBlock(sibling, 'start'); }
    return true;
  }
  const lines = linesIn(root);
  const next = lines[lines.indexOf(line) + 1];
  const container = (element: HTMLElement) => element.closest(editorContainers + ', details, figure, pre, .knote-equation') ?? root;
  if (!next || container(next) !== container(line)) return true;
  // Anything that sits between both lines, such as a table after a list, stays in place.
  const between = document.createRange();
  between.setStartAfter(line);
  between.setEndBefore(next);
  if (!line.contains(next) && between.cloneContents().querySelector('hr, figure, .knote-table-block, .knote-component, .knote-toc, .knote-preview-columns')) return true;
  if (line.matches('pre, .knote-equation, summary, figcaption') || next.matches('pre, .knote-equation, summary, figcaption')) return true;
  const list = line.closest('ul, ol');
  const caret = mergeLines(line, next);
  if (list?.isConnected) joinLists(list, list.nextElementSibling);
  commitEdit(caret);
  return true;
}
/** Ctrl/Cmd + Enter ticks the task the caret is in. */
function toggleTaskAtCaret(): boolean {
  const node = window.getSelection()?.anchorNode;
  const task = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLLIElement>('li[data-task]');
  const checkbox = task?.querySelector<HTMLInputElement>(':scope > input[type="checkbox"]');
  if (!task || !checkbox || !rootElement()?.contains(task)) return false;
  checkbox.checked = !checkbox.checked;
  checkbox.toggleAttribute('checked', checkbox.checked);
  task.dataset.task = String(checkbox.checked);
  emitDocument();
  return true;
}
function leaveBlock(line: HTMLElement, block: HTMLElement): void {
  if (line !== block && isEmptyLine(line) && linesIn(block).length > 1) removeBlock(line);
  else trimTrailingBreaks(line);
  insertAfterBlock(block);
}
function handleEditorKeydown(event: KeyboardEvent): void {
  if (event.isComposing || composing || event.defaultPrevented) return;
  // Like Notion, the block controls step aside while you type and come back when the mouse moves.
  if (!event.ctrlKey && !event.metaKey && !event.altKey && (event.key.length === 1 || ['Enter', 'Backspace', 'Delete', 'Tab'].includes(event.key))) {
    typingHidesBlockActions.value = true;
  }
  if (event.altKey && event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    const block = directBlock(window.getSelection()?.anchorNode ?? null);
    if (!block) return;
    event.preventDefault();
    moveBlockByKeyboard(event.key === 'ArrowUp' ? -1 : 1, block);
    return;
  }
  if (event.key === 'Backspace' || event.key === 'Delete') {
    if (deleteCrossBlockSelection() || (event.key === 'Backspace' ? deleteBackwardAtBlockStart() : deleteForwardAtBlockEnd())) event.preventDefault();
    return;
  }
  if (event.key === 'ArrowDown' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const root = rootElement();
    const selection = window.getSelection();
    const last = root?.lastElementChild;
    const line = root && selection?.isCollapsed ? lineAt(root, selection.anchorNode) : null;
    if (last instanceof HTMLElement && line && selection?.anchorNode && last.contains(line) && last.matches(exitableBlock)
      && (linesIn(last).at(-1) === line || last.matches('details:not([open])'))
      && isCaretAtEnd(line, [selection.anchorNode, selection.anchorOffset])) {
      event.preventDefault();
      insertAfterBlock(last);
    }
    return;
  }
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.shiftKey && toggleTaskAtCaret()) {
    event.preventDefault();
    return;
  }
  if (event.key === 'Enter') {
    const root = rootElement();
    const selection = window.getSelection();
    const anchor = selection?.anchorNode instanceof HTMLElement ? selection.anchorNode : selection?.anchorNode?.parentElement;
    if (!root || !selection?.rangeCount || !anchor || !root.contains(anchor)) return;
    if (deleteCrossBlockSelection()) {
      // The rest of the key press now acts on a plain caret, exactly like a fresh Enter.
      event.preventDefault();
      const retry = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: event.shiftKey, cancelable: true });
      handleEditorKeydown(retry);
      if (!retry.defaultPrevented) document.execCommand(event.shiftKey ? 'insertLineBreak' : 'insertParagraph');
      return;
    }
    const range = selection.getRangeAt(0);
    const currentLine = lineAt(root, range.startContainer);
    const onBlankLastLine = !event.shiftKey && range.collapsed && currentLine && isCaretAtEnd(currentLine, [range.startContainer, range.startOffset])
      && (isEmptyLine(currentLine) || isCaretOnTrailingBlankLine(currentLine, [range.startContainer, range.startOffset]));

    const summary = anchor.closest('summary');
    if (summary instanceof HTMLElement && root.contains(summary)) {
      event.preventDefault();
      const details = summary.closest('details');
      if (details && (event.ctrlKey || event.metaKey)) { details.open = !details.open; return; }
      const body = details?.querySelector<HTMLElement>(':scope > div');
      if (details) details.open = true;
      if (body) {
        if (!body.firstElementChild) body.append(blankElement('p'));
        placeCaretAtEnd(body.firstElementChild as HTMLElement, true);
      } else insertAfterBlock(summary);
      return;
    }

    const pre = anchor.closest('pre');
    if (pre instanceof HTMLElement && root.contains(pre) && pre.contains(range.startContainer) && pre.contains(range.endContainer)) {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        insertAfterBlock(pre);
      } else {
        insertCodeText(pre, range, '\n');
      }
      return;
    }

    const item = anchor.closest('li');
    if (item instanceof HTMLLIElement && root.contains(item) && item.parentElement && ['UL', 'OL'].includes(item.parentElement.tagName)) {
      const end = range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement;
      if (!range.collapsed && end?.closest('li') !== item) return;
      const list = item.parentElement;
      const task = item.hasAttribute('data-task');
      if (event.shiftKey) {
        event.preventDefault();
        insertSoftBreak(range);
        emitDocument();
        scheduleSelectionUpdate();
        return;
      }
      event.preventDefault();
      const hasNestedItems = Boolean(item.querySelector(':scope > ul li, :scope > ol li'));
      const content = Array.from(item.childNodes).filter((node) => !(node instanceof HTMLInputElement) && node.nodeName !== 'BR' && !(node instanceof HTMLElement && ['UL', 'OL'].includes(node.tagName)));
      const empty = !content.some((node) => hasVisibleEditorText(node.textContent)) && !hasNestedItems;
      if (empty) {
        const parentItem = list.parentElement instanceof HTMLLIElement ? list.parentElement : null;
        if (parentItem) {
          changeListIndent([item], true);
          return;
        }
        const paragraph = replaceSelectedListItems([item], () => [blankElement('p')]);
        // The blank item disappears, so the numbering after it continues without a gap.
        if (paragraph?.nextElementSibling instanceof HTMLOListElement && list.tagName === 'OL') paragraph.nextElementSibling.start -= 1;
        placeCaretAtEnd(paragraph);
      } else {
        if (!range.collapsed) { range.deleteContents(); range.collapse(true); }
        const tailRange = document.createRange();
        tailRange.selectNodeContents(item);
        tailRange.setStart(range.startContainer, range.startOffset);
        const tail = tailRange.extractContents();
        Array.from(tail.children).filter((child) => child.matches('input[type="checkbox"]')).forEach((input) => input.remove());
        const nextItem = document.createElement('li');
        if (task) {
          nextItem.dataset.task = 'false';
          nextItem.append(createTaskCheckbox());
        }
        nextItem.append(tail);
        if (!nextItem.textContent?.trim() && !nextItem.querySelector('ul, ol')) nextItem.append(document.createElement('br'));
        if (!item.textContent?.trim() && !item.querySelector('br, ul, ol')) item.append(document.createElement('br'));
        item.after(nextItem);
        placeCaretAtEnd(nextItem, true);
      }
      emitDocument();
      scheduleSelectionUpdate();
      return;
    }

    const wrapper = currentLine?.closest<HTMLElement>('blockquote, .knote-callout');
    if (wrapper && currentLine && root.contains(wrapper) && currentLine.contains(range.endContainer)) {
      const isLast = linesIn(wrapper).at(-1) === currentLine;
      if (!event.shiftKey && (event.ctrlKey || event.metaKey || (onBlankLastLine && isLast))) {
        event.preventDefault();
        leaveBlock(currentLine, wrapper);
        return;
      }
      if (currentLine === wrapper || currentLine.matches('.knote-callout > p')) {
        event.preventDefault();
        insertSoftBreak(range);
        emitDocument();
        scheduleSelectionUpdate();
        return;
      }
    }
    const definition = currentLine?.closest<HTMLElement>('dl');
    if (definition && currentLine && onBlankLastLine && linesIn(definition).at(-1) === currentLine) {
      event.preventDefault();
      leaveBlock(currentLine, definition);
      return;
    }

    const caption = anchor.closest('figcaption');
    const figure = caption?.closest('figure.knote-image-block');
    const equation = anchor.closest('.knote-equation');
    if (!event.shiftKey && ((caption instanceof HTMLElement && figure instanceof HTMLElement) || equation instanceof HTMLElement)) {
      event.preventDefault();
      insertAfterBlock((caption ? figure : equation) as HTMLElement);
      return;
    }

    const detailsBody = anchor.closest<HTMLElement>('details > div');
    const details = detailsBody?.parentElement;
    if (onBlankLastLine && detailsBody && details && root.contains(details) && currentLine?.parentElement === detailsBody && detailsBody.lastElementChild === currentLine) {
      event.preventDefault();
      leaveBlock(currentLine, details);
      return;
    }
  }
  if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const root = rootElement();
    const selection = window.getSelection();
    if (!root || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return;
    const anchor = range.startContainer instanceof HTMLElement ? range.startContainer : range.startContainer.parentElement;
    const codeBlock = anchor?.closest('pre');
    if (codeBlock instanceof HTMLElement && root.contains(codeBlock) && codeBlock.contains(range.endContainer)) {
      event.preventDefault();
      if (event.shiftKey || !range.collapsed) indentCode(codeBlock, range, event.shiftKey);
      else insertCodeText(codeBlock, range, '    ');
      return;
    }
    const items = range.collapsed
      ? [anchor?.closest('li')]
      : resolveSelectedBlocks(root, range).flatMap((block) => block.matches('ul, ol') ? Array.from(block.children) : [block]);
    const selected = items.filter((item): item is HTMLLIElement => item instanceof HTMLLIElement && root.contains(item));
    if (!selected.length) return;
    // Keep the focus in the list even when the item cannot move any further.
    event.preventDefault();
    changeListIndent(selected, event.shiftKey);
    return;
  }
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey) {
    const key = event.key.toLowerCase();
    const root = rootElement();
    if (key === 'a' && !event.altKey && root && [root.firstElementChild, root.lastElementChild].some((block) => block?.matches('[contenteditable="false"]'))) {
      // Chrome cannot select past a table placed at the edge of the document.
      event.preventDefault();
      window.getSelection()?.setBaseAndExtent(root, 0, root, root.childNodes.length);
      scheduleSelectionUpdate();
      return;
    }
    const command = key === 'b' ? 'bold' : key === 'i' ? 'italic' : key === 'u' ? 'underline' : key === 'e' ? 'insertHTML' : null;
    if (command && !event.altKey) {
      event.preventDefault();
      rememberSelection();
      applyInline(command);
      return;
    }
    if (key === 'k' && !event.altKey) {
      rememberSelection();
      // With the caret alone it is the search of the whole space, as in the rest of KNote.
      const root = rootElement();
      if (!root || !savedRange || (savedRange.collapsed && !linkAt(root, savedRange.startContainer))) return;
      event.preventDefault();
      startLinkEdit();
      return;
    }
    if (key === 'd' && !event.altKey) {
      const block = directBlock(window.getSelection()?.anchorNode ?? null);
      if (block) {
        event.preventDefault();
        contextTargetBlock.value = block;
        handleBlockContextSelection({ id: 'duplicate', type: 'action' });
      }
      return;
    }
    // Ctrl/Cmd + Alt + 0-8 turns the current block into another type, as in Notion.
    const turnInto = event.altKey ? ({ '0': 'block:paragraph', '1': 'block:heading1', '2': 'block:heading2', '3': 'block:heading3', '4': 'block:task', '5': 'block:bullet', '6': 'block:numbered', '7': 'block:toggle', '8': 'block:code' } as Record<string, string>)[event.code.replace('Digit', '').replace('Numpad', '')] : undefined;
    if (turnInto) {
      event.preventDefault();
      rememberSelection();
      applyBlock(turnInto);
      return;
    }
  }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === 's' || key === 'x') {
      event.preventDefault();
      rememberSelection();
      applyInline('strikeThrough');
      return;
    }
    if (key === 'h') {
      event.preventDefault();
      rememberSelection();
      if (savedRange && !savedRange.collapsed) applyColor('background', '#ca9849');
      return;
    }
  }
  if (event.key === 'Escape') { selectionOpen.value = false; closeFormatDrawers(); }
}
function handleEditorBeforeInput(event: InputEvent): void {
  if (event.defaultPrevented || event.isComposing || composing) return;
  if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak') {
    const selection = window.getSelection();
    if (!selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    const block = range.startContainer.parentElement?.closest('pre');
    if (block instanceof HTMLElement && editor.value?.contains(block) && block.contains(range.endContainer) && event.cancelable) {
      event.preventDefault();
      insertCodeText(block, range, '\n');
    }
    return;
  }
  if (event.inputType === 'insertText' || (event.inputType.startsWith('delete') && event.cancelable)) {
    const deleted = deleteCrossBlockSelection();
    if (event.inputType === 'insertText' && deleted && event.data && event.cancelable) {
      event.preventDefault();
      document.execCommand('insertText', false, event.data);
      return;
    }
    if (deleted) { event.preventDefault(); return; }
  }
  if (event.inputType !== 'deleteContentBackward' && event.inputType !== 'deleteContentForward') return;
  const fallback = new KeyboardEvent('keydown', { key: event.inputType === 'deleteContentBackward' ? 'Backspace' : 'Delete', cancelable: true });
  handleEditorKeydown(fallback);
  if (fallback.defaultPrevented) event.preventDefault();
}
function handleHistoryBeforeInput(event: InputEvent): void {
  const root = editor.value;
  if (!root || !(event.target instanceof Node) || !root.contains(event.target) || composing || event.isComposing) return;
  if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
    if (!event.cancelable) return;
    event.preventDefault();
    changeVersion(event.inputType === 'historyUndo' ? 'undo' : 'redo');
  } else history.remember(captureDocumentSelection(root));
}
function handleHistoryKey(event: KeyboardEvent): void {
  const root = editor.value;
  if (!root || !(event.target instanceof HTMLElement) || !root.contains(event.target)
    || event.isComposing || composing || !(event.metaKey || event.ctrlKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key !== 'z' && key !== 'y') return;
  event.preventDefault();
  event.stopPropagation();
  changeVersion(key === 'y' || event.shiftKey ? 'redo' : 'undo');
}
function changeVersion(direction: 'undo' | 'redo'): void {
  const root = editor.value;
  if (!root) return;
  const version = history.step(direction);
  if (!version) return;
  lastModelValue = version.value;
  renderDocument(root, version.value);
  if (version.selection) restoreDocumentSelection(root, version.selection);
  else focusEnd();
  rememberSelection();
  emit('update:modelValue', version.value);
}
function handlePaste(event: ClipboardEvent): void {
  const clipboard = event.clipboardData;
  if (!clipboard) return;
  const root = editor.value;
  if (!root) return;
  rememberSelection();
  const range = restoreSelection();
  if (!range) return;
  history.remember(captureDocumentSelection(root));
  const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const textOnly = start?.closest<HTMLElement>('pre, summary, figcaption, .knote-equation');
  const pastedImage = Array.from(clipboard.files).find((file) => file.type.startsWith('image/'))
    ?? Array.from(clipboard.items).find((item) => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile()
    ?? null;
  if (pastedImage && !textOnly) {
    event.preventDefault();
    const selection = window.getSelection();
    insertionAnchor.value = selection?.anchorNode ? directBlock(selection.anchorNode) : null;
    insertImageFile(pastedImage);
    return;
  }
  event.preventDefault();
  const plainTextValue = clipboard.getData('text/plain');
  const plainText = plainTextValue.trim();
  if (textOnly?.contains(range.endContainer)) {
    const text = textOnly.matches('summary, figcaption') ? plainTextValue.replace(/\r?\n/g, ' ') : plainTextValue.replaceAll('\r', '');
    if (textOnly.tagName === 'PRE') {
      if (text) insertCodeText(textOnly, range, text);
      return;
    }
    if (textOnly.matches('.knote-equation')) {
      const fragment = document.createDocumentFragment();
      fragment.append(...textWithBreaks(text.replace(/\n$/, '')));
      if (text) insertFragmentAtSelection(fragment);
    } else if (text && !document.execCommand('insertText', false, text)) insertFragmentAtSelection(document.createTextNode(text));
    emitDocument();
    return;
  }
  const insideLink = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest('a');
  const url = !insideLink && /^(?:https?:\/\/|www\.)[^\s]+$/i.test(plainText) ? readAddress(plainText) : null;
  const sameLine = lineAt(root, range.startContainer) === lineAt(root, range.endContainer);
  if (url && !range.collapsed && sameLine && range.toString().trim()) {
    history.remember(captureDocumentSelection(root));
    linkNodes(root, selectedTextNodes(trimmedSelection(root, range)), url, null);
    emitDocument();
    return;
  }
  let blocks: Node[] = [];
  let refused = false;
  if (url) blocks = [createLink(url, pageTitle(url) ?? plainText)];
  else {
    const html = clipboard.getData('text/html');
    if (html) blocks = clipboardBlocks(html, (notice) => { refused = notice.refused; emit('notice', notice.title, notice.description); });
    if (!blocks.length && !refused && plainTextValue) blocks = plainTextBlocks(plainTextValue);
  }
  if (!blocks.length) return;
  if (!deleteCrossBlockSelection()) range.deleteContents();
  const caretRange = window.getSelection()?.getRangeAt(0) ?? range;
  let line = lineAt(root, caretRange.startContainer);
  if (!line) {
    const child = caretRange.startContainer === root ? root.childNodes[caretRange.startOffset] : null;
    if (child instanceof HTMLElement && child.matches('p')) line = child;
    else {
      line = blankElement('p');
      root.insertBefore(line, child ?? null);
    }
    caretRange.setStart(line, 0);
    caretRange.collapse(true);
  }
  commitEdit(insertBlocks(caretRange, line, blocks));
  void hydrateImageAssets(root);
}
function handleEditorClick(event: MouseEvent): void {
  const outlineLink = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('.knote-toc a') : null;
  if (outlineLink) {
    event.preventDefault();
    document.getElementById(outlineLink.hash.slice(1))?.scrollIntoView({ block: 'center' });
    return;
  }
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target instanceof HTMLImageElement && target.closest('figure.knote-image-block')) {
    showComponentSettings(target);
    return;
  }
  const root = rootElement();
  const last = root?.lastElementChild;
  if (root && target === root && last instanceof HTMLElement && event.clientY > last.getBoundingClientRect().bottom && window.getSelection()?.isCollapsed !== false) {
    if (!last.matches('p, h1, h2, h3, h4')) insertAfterBlock(last);
    else placeCaretAtEnd(last);
    return;
  }
  updateHoveredBlockFromSelection();
  const checkbox = target instanceof HTMLInputElement && target.type === 'checkbox' ? target : null;
  if (checkbox) {
    const item = checkbox.closest('li');
    if (item) {
      item.dataset.task = String(checkbox.checked);
      checkbox.toggleAttribute('checked', checkbox.checked);
    }
    emitDocument();
    return;
  }
  const summary = target.closest('summary');
  if (summary && root?.contains(summary)) {
    // The title is editable text: only the arrow in its left margin folds the block.
    const textStart = summary.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(summary).paddingLeft);
    if (event.clientX >= textStart) event.preventDefault();
  }
  const link = target.closest('a');
  if (link instanceof HTMLAnchorElement) {
    event.preventDefault();
    const address = linkAddress(link.getAttribute('href') || '');
    // With a finger the first tap shows where it leads; with Alt the caret goes inside to write.
    if (touchInterface.value && event.detail) placeLinkCard(link);
    else if (address && !event.altKey && (event.detail === 0 || window.getSelection()?.isCollapsed !== false)) {
      hideLinkCard();
      openAddress(address, event.ctrlKey || event.metaKey);
    }
  }
}
function handleDisclosureToggle(event: Event): void {
  const details = event.target;
  if (details instanceof HTMLDetailsElement && editor.value?.contains(details)) emitDocument(false);
}
function handleImageRejected(rejections: readonly { message: string }[]): void {
  imageError.value = rejections[0]?.message || 'No se pudo añadir esa imagen.';
}
function handleOutsidePointerDown(event: PointerEvent): void {
  if (event.pointerType === 'touch' || event.pointerType === 'pen') {
    touchInterface.value = true;
    hoveredBlock.value = null;
  } else if (event.pointerType === 'mouse' && deviceCanHover()) touchInterface.value = false;
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (!target.closest('.knote-link-card')) hideLinkCard();
  selectionPress = event.pointerType === 'mouse' && event.button === 0 && rootElement()?.contains(target)
    ? { x: event.clientX, y: event.clientY } : null;
  if (!target.closest('.knote-block-insert-menu, .knote-block-actions, .knote-mobile-bar')) closeInsertMenu();
  if (!target.closest('.knote-format-panel, .knote-mobile-bar, [data-balsa-color-picker-popover]') && formatDrawer.value) closeFormatDrawers();
  if (target.closest('[data-balsa="menu-list"], [data-balsa="popup-panel"], .knote-format-panel, [data-balsa-color-picker-popover], .knote-mobile-bar, .knote-editor-control')) return;
  selectionOpen.value = false;
  if (imagePickerOpen.value) cancelImageInsertion();
  if (shell.value?.contains(target)) {
    const isActiveComponent = activeCodeBlock.value?.contains(target)
      || activeCallout.value?.contains(target)
      || activeImage.value?.contains(target);
    if (!isActiveComponent) clearActiveComponentSettings();
    return;
  }
  codeLanguageMenuOpen.value = false;
  calloutIconMenuOpen.value = false;
  clearActiveComponentSettings();
  hoveredBlock.value = null;
  savedSelectedBlocks = [];
}
function renderDocument(root: HTMLElement, value: string): void {
  renderingVersion = true;
  try {
    savedRange = null;
    savedSelectedBlocks = [];
    hoveredBlock.value = null;
    insertMenu.value = null;
    insertQuery.value = '';
    blockContextMenuOpen.value = false;
    selectionOpen.value = false;
    linkEditorOpen.value = false;
    formatBlocksOpen.value = false;
    formatQuery.value = '';
    cancelImageInsertion();
    clearActiveComponentSettings();
    unmountTableBlocks();
    const template = document.createElement('template');
    template.innerHTML = initialHtml(value);
    template.content.querySelectorAll('img[data-asset-id]').forEach((image) => image.removeAttribute('src'));
    root.replaceChildren(template.content);
    refreshDocumentOutline(root, props.pageId);
    normalizeEditorDom(root);
    mountTableBlocks(root);
    updateEditorPlaceholder(root);
    void hydrateImageAssets(root);
  } finally {
    renderingVersion = false;
    drawnValue = readDocument(root);
  }
}
/** Shows an edit made elsewhere without moving the caret or losing what is being written here. */
function followDocument(value: string): void {
  const root = editor.value;
  if (!root) { lastModelValue = value; return; }
  if (composing) { waitingValue = value; return; }
  const current = readDocument(root);
  const next = current === drawnValue ? value : mergeText(drawnValue, current, value);
  const updateTable = (block: HTMLElement, source: HTMLElement) => {
    if (block.matches('.knote-component')) {
      block.dataset.knoteData = source.dataset.knoteData ?? '{}';
      components.follow(block);
      return;
    }
    const data = tableDataFromBlock(source);
    block.dataset.knoteTable = JSON.stringify(data);
    tableEditors.get(block)?.update(data);
  };
  const [before, after] = [initialHtml(current), initialHtml(next)];
  renderingVersion = true;
  let patched: boolean;
  try { patched = patchDocument(root, contentNodes(root), before, after, updateTable); }
  finally { renderingVersion = false; }
  if (patched) {
    if (hoveredBlock.value && !root.contains(hoveredBlock.value)) hoveredBlock.value = null;
    if (savedRange && !root.contains(savedRange.commonAncestorContainer)) savedRange = null;
    savedSelectedBlocks = savedSelectedBlocks.filter((block) => root.contains(block));
    if ([activeCodeBlock.value, activeCallout.value, activeImage.value].some((block) => block && !root.contains(block))) clearActiveComponentSettings();
    refreshDocumentOutline(root, props.pageId);
    mountTableBlocks(root);
    updateEditorPlaceholder(root);
    void hydrateImageAssets(root);
  } else {
    const selection = captureDocumentSelection(root);
    renderDocument(root, next);
    if (selection) restoreDocumentSelection(root, selection);
  }
  drawnValue = current === drawnValue || !patched ? readDocument(root) : value;
  lastModelValue = value;
  history.follow(value, captureDocumentSelection(root));
}
watch(() => [props.pageId, props.modelValue] as const, ([id, value], [previousId]) => {
  if (id === previousId && value === lastModelValue) return;
  if (id === previousId && lastModelValue.startsWith(RICH_PREFIX) && value.startsWith(RICH_PREFIX)) { followDocument(value); return; }
  lastModelValue = value;
  history = createDocumentHistory(value);
  if (editor.value) renderDocument(editor.value, value);
});
watch(() => props.placeholder, () => {
  if (editor.value) updateEditorPlaceholder(editor.value);
});
watch(blockContextMenuOpen, (open) => { if (!open) contextTargetBlock.value = null; });
watch(codeLanguageMenuOpen, (open) => { if (!open) codeLanguageQuery.value = ''; });
watch(selectionOpen, (open) => {
  if (open) void nextTick(updateSelectionToolbar);
});
onMounted(() => {
  if (editor.value) renderDocument(editor.value, props.modelValue);
  document.addEventListener('selectionchange', scheduleSelectionUpdate, { passive: true });
  document.addEventListener('pointerdown', handleOutsidePointerDown);
  document.addEventListener('pointerup', endTextSelection, true);
  document.addEventListener('pointercancel', endTextSelection, true);
  document.addEventListener('pointermove', handleEditorPointerMove, { passive: true });
  window.addEventListener('scroll', scheduleSelectionUpdate, { passive: true, capture: true });
  window.addEventListener('resize', scheduleSelectionUpdate, { passive: true });
  window.visualViewport?.addEventListener('resize', scheduleSelectionUpdate);
  window.visualViewport?.addEventListener('scroll', scheduleSelectionUpdate);
  window.visualViewport?.addEventListener('resize', updateKeyboardInset);
  window.visualViewport?.addEventListener('scroll', updateKeyboardInset);
});
onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', scheduleSelectionUpdate);
  document.removeEventListener('pointerdown', handleOutsidePointerDown);
  document.removeEventListener('pointerup', endTextSelection, true);
  document.removeEventListener('pointercancel', endTextSelection, true);
  window.visualViewport?.removeEventListener('resize', scheduleSelectionUpdate);
  window.visualViewport?.removeEventListener('scroll', scheduleSelectionUpdate);
  window.visualViewport?.removeEventListener('resize', updateKeyboardInset);
  window.visualViewport?.removeEventListener('scroll', updateKeyboardInset);
  document.removeEventListener('pointermove', handleEditorPointerMove);
  document.removeEventListener('pointermove', handleBlockPointerMove);
  document.removeEventListener('pointerup', handleBlockPointerUp);
  document.removeEventListener('pointercancel', handleBlockPointerUp);
  document.removeEventListener('pointermove', applyImageResize);
  document.removeEventListener('pointerup', finishImageResize);
  document.removeEventListener('pointercancel', finishImageResize);
  window.removeEventListener('scroll', scheduleSelectionUpdate, true);
  window.removeEventListener('resize', scheduleSelectionUpdate);
  blockPointerDrag = null;
  imageResizeState = null;
  formatBlocksOpen.value = colorMenuOpen.value = linkEditorOpen.value = false;
  hideLinkCard();
  paintHeldSelection();
  unmountTableBlocks();
  finishBlockDrag();
  if (selectionFrame) cancelAnimationFrame(selectionFrame);
  imageObjectUrls.forEach((url) => URL.revokeObjectURL(url));
  imageObjectUrls.clear();
  retainedImages.forEach((release) => release());
  retainedImages.clear();
  imageRequestVersion += 1;
});
</script>

<template>
  <div
    ref="shell"
    class="knote-block-editor-shell"
    @contextmenu="handleComponentContextMenu"
    @focusin="handleShellFocusIn"
    @focusout="handleShellFocusOut"
    @keydown.esc="clearActiveComponentSettings"
    @keydown.capture="handleHistoryKey"
    @beforeinput.capture="handleHistoryBeforeInput"
    @pointerover="handleEditorPointerOver"
    @pointerleave="handleEditorPointerLeave"
    @dragover="handleEditorDragOver"
    @drop="handleEditorDrop"
  >
    <div
      ref="editor"
      class="knote-block-editor"
      contenteditable="true"
      role="textbox"
      aria-multiline="true"
      :aria-label="placeholder || 'Documento editable'"
      :data-placeholder="placeholder || 'Empieza a escribir…'"
      :data-page-id="pageId"
      spellcheck="true"
      @input="handleEditorInput"
      @beforeinput="handleEditorBeforeInput"
      @compositionstart.self="startComposition"
      @compositionend.self="finishComposition"
      @keydown="handleEditorKeydown"
      @focus="handleEditorFocus"
      @keyup="handleEditorKeyup"
      @mouseup="scheduleSelectionUpdate"
      @pointerup="scheduleSelectionUpdate"
      @paste="handlePaste"
      @click="handleEditorClick"
      @toggle.capture="handleDisclosureToggle"
    />
    <LiveCarets :root="editor" :entry="liveEntry" />

    <div
      v-if="hoveredBlock && blockActionsPosition && !selectionOpen && !selecting && !touchInterface && (!typingHidesBlockActions || blockContextMenuOpen || insertMenu?.source === 'button')"
      class="knote-block-actions knote-editor-control"
      :style="blockActionsPosition"
      role="toolbar"
      aria-label="Acciones del bloque"
      @pointerdown.stop
    >
      <Button variant="glass" color="neutral" size="sm" aria-label="Añadir un bloque debajo" title="Añadir un bloque" :aria-expanded="insertMenu?.source === 'button'" @click="openBlockMenu">
        <Icon :icon="Plus" size="sm" />
      </Button>
      <DropdownMenu
        :id="blockContextMenuId"
        :press-to-select="false"
        label="Opciones del bloque"
        :items="blockContextMenuItems"
        variant="surface"
        color="neutral"
        rounded="md"
        v-model="blockContextMenuOpen"
        @update:model-value="(open) => open && rememberBlockContextTarget()"
        @select="handleBlockContextSelection"
      >
        <template #trigger>
          <span
          class="knote-block-drag-grip"
          title="Arrastra para mover o pulsa para ver las acciones"
          @pointerdown.stop="handleBlockHandlePointerDown"
          @click.capture="handleBlockHandleClick"
          ><Icon :icon="GripVertical" size="sm" /></span>
        </template>
      </DropdownMenu>
    </div>

    <ComponentGallery :id="`component-gallery-${pageId}`" v-model="galleryOpen" @select="insertFromGallery" />
    <div v-if="insertMenu" class="knote-editor-command knote-block-insert-menu knote-editor-control" :style="insertPosition" @keydown.esc.capture="handleCommandEscape($event, () => closeInsertMenu(true))">
      <CommandMenu
        :id="`insert-blocks-${pageId}`"
        :model-value="true"
        v-model:query="insertQuery"
        :label="insertMenu.source === 'slash' ? 'Insertar un bloque' : 'Añadir un bloque'"
        placeholder="Buscar bloques…"
        :groups="slashBlockGroups"
        size="sm"
        variant="surface"
        rounded="lg"
        panel
        @update:model-value="(open) => !open && closeInsertMenu()"
        @select="handleBlockMenuSelection"
      ><template #empty>No se encontraron bloques.</template></CommandMenu>
    </div>

    <div v-if="activeCodeBlock" class="knote-code-tools knote-editor-control" :style="codeToolbarPosition" @pointerdown.stop>
      <Button variant="glass" color="neutral" size="sm" aria-label="Elegir lenguaje del código" :aria-expanded="codeLanguageMenuOpen" @click="toggleCodeLanguageMenu">
        {{ languageLabel(activeCodeBlock) }}<Icon :icon="ChevronDown" size="xs" />
      </Button>
      <Button variant="glass" color="neutral" size="sm" :aria-label="copiedCode ? 'Código copiado' : copyCodeUnavailable ? 'No se pudo copiar el código' : 'Copiar código'" :title="copiedCode ? 'Copiado' : copyCodeUnavailable ? 'Permite el portapapeles en el navegador' : 'Copiar código'" @click="copyCode">
        <Icon :icon="Copy" size="xs" />
      </Button>
      <span v-if="copiedCode" class="knote-code-copied" role="status">Copiado</span>
      <span v-else-if="copyCodeUnavailable" class="knote-code-copied" role="status">No se pudo acceder al portapapeles</span>
      <Button variant="soft" color="neutral" size="sm" shape="fab" aria-label="Cerrar opciones del código" title="Cerrar" @click="clearActiveComponentSettings"><Icon :icon="X" size="xs" /></Button>
    </div>
    <div v-if="codeLanguageMenuOpen" class="knote-editor-command knote-code-language-menu knote-editor-control" :style="codeLanguagePosition" @keydown.esc.capture="handleCommandEscape($event, () => closeCodeLanguageMenu(true))">
      <CommandMenu
        :id="`code-languages-${pageId}`"
        v-model="codeLanguageMenuOpen"
        v-model:query="codeLanguageQuery"
        label="Lenguaje del bloque de código"
        placeholder="Buscar lenguajes…"
        :groups="codeLanguageGroups"
        size="sm"
        variant="surface"
        rounded="lg"
        panel
        @select="handleCodeLanguageSelection"
      ><template #empty>No se encontraron lenguajes.</template></CommandMenu>
    </div>

    <div v-if="activeCallout" class="knote-callout-tools knote-editor-control" :style="calloutToolsPosition" @pointerdown.stop="calloutToolsPinned = true">
      <DropdownMenu :id="`callout-icon-${pageId}`" v-if="activeCallout.dataset.knoteCallout === 'icon'" v-model="calloutIconMenuOpen" label="Cambiar icono de la cita" :items="calloutIconItems" side="bottom" align="start" variant="surface" rounded="lg" @select="handleCalloutIconSelection">
        <template #trigger><span class="knote-callout-tool-glyph" v-html="calloutGlyph(activeCallout.dataset.knoteIcon)" /><Icon :icon="ChevronDown" size="xs" /></template>
      </DropdownMenu>
      <ColorPicker :id="`callout-color-${pageId}`" v-model="calloutColorDraft" label="Color de la cita" type="palette" variant="glass" rounded="md" @update:model-value="updateCalloutColor" />
      <Button variant="soft" color="neutral" size="sm" shape="fab" aria-label="Cerrar opciones de la cita" title="Cerrar" @click="clearActiveComponentSettings"><Icon :icon="X" size="xs" /></Button>
    </div>

    <div v-if="activeImage" class="knote-image-tools knote-editor-control" role="toolbar" aria-label="Posición de imagen" :style="imageToolbarPosition" @pointerdown.stop="imageToolsPinned = true">
      <Button variant="soft" color="neutral" size="sm" shape="fab" :prefix-icon="AlignLeft" aria-label="Alinear imagen a la izquierda" title="Alinear a la izquierda" @click="alignImage('left')" />
      <Button variant="soft" color="neutral" size="sm" shape="fab" :prefix-icon="AlignCenter" aria-label="Centrar imagen" title="Centrar" @click="alignImage('center')" />
      <Button variant="soft" color="neutral" size="sm" shape="fab" :prefix-icon="AlignRight" aria-label="Alinear imagen a la derecha" title="Alinear a la derecha" @click="alignImage('right')" />
      <Button variant="soft" color="neutral" size="sm" shape="fab" aria-label="Cerrar opciones de imagen" title="Cerrar" @click="clearActiveComponentSettings"><Icon :icon="X" size="xs" /></Button>
    </div>

    <div v-if="activeImage" class="knote-image-resize-handles knote-editor-control" :style="imageResizePosition" @pointerdown.stop>
      <button
        v-for="direction in imageResizeDirections"
        :key="direction"
        type="button"
        class="knote-image-resize-handle"
        :class="`knote-image-resize-handle--${direction}`"
        :aria-label="imageResizeLabels[direction]"
        :title="imageResizeLabels[direction]"
        @pointerdown.stop.prevent="startImageResize($event, direction)"
        @keydown="resizeImageWithKeyboard"
      />
    </div>

    <div v-if="imagePickerOpen" class="knote-image-picker knote-editor-control" :style="imagePickerPosition" @pointerdown.stop>
      <div class="knote-image-picker-heading">
        <strong>Añadir imagen</strong>
        <Button variant="soft" color="neutral" size="sm" shape="fab" aria-label="Cerrar selector de imagen" @click="cancelImageInsertion"><Icon :icon="Minus" size="xs" /></Button>
      </div>
      <Attachment :id="`block-image-${pageId}`" v-model="selectedImageFiles" label="Seleccionar imagen" hint="JPG, PNG, GIF o WebP · hasta 12 MB" accept="image/*" :max-size="12 * 1024 * 1024" :max-files="1" size="sm" @update:model-value="handleImageSelection" @reject="handleImageRejected" />
      <p v-if="imageError" class="knote-image-error" role="alert">{{ imageError }}</p>
      <p v-if="imageUploading" role="status">Preparando imagen…</p>
    </div>


    <div
      v-if="formatPanelVisible"
      ref="toolbar"
      class="knote-format-panel"
      :data-placement="toolbarPlacement"
      :data-expanded="formatDrawer ? 'true' : 'false'"
      :data-drawer="formatDrawer || undefined"
      :data-alone="linkAlone || undefined"
      :style="toolbarPosition"
      @pointerdown.stop
      @keydown.esc.stop.prevent="formatDrawer ? closeFormatDrawers(true) : (selectionOpen = false)"
    >
      <div v-if="!touchInterface && !linkAlone" class="knote-format-row" role="toolbar" aria-label="Formato del texto seleccionado">
        <button type="button" class="knote-format-button knote-format-button--wide" :aria-expanded="formatBlocksOpen" aria-haspopup="listbox" title="Convertir en otro tipo de bloque, tamaño y alineación" @pointerdown.prevent @click="toggleFormatMenu">
          <span>{{ selectedBlockLabel }}</span><Icon :icon="ChevronDown" size="xs" class="knote-format-chevron" />
        </button>
        <span class="knote-format-divider" aria-hidden="true" />
        <button type="button" class="knote-format-button" :aria-pressed="selectedBold" aria-label="Negrita" title="Negrita · Ctrl+B" @pointerdown.prevent @click="applyInline('bold')"><Icon :icon="Bold" size="sm" /></button>
        <button type="button" class="knote-format-button" :aria-pressed="selectedItalic" aria-label="Cursiva" title="Cursiva · Ctrl+I" @pointerdown.prevent @click="applyInline('italic')"><Icon :icon="Italic" size="sm" /></button>
        <button type="button" class="knote-format-button" :aria-pressed="selectedUnderline" aria-label="Subrayado" title="Subrayado · Ctrl+U" @pointerdown.prevent @click="applyInline('underline')"><Icon :icon="Underline" size="sm" /></button>
        <button type="button" class="knote-format-button" :aria-pressed="selectedStrike" aria-label="Tachado" title="Tachado · Ctrl+Shift+S" @pointerdown.prevent @click="applyInline('strikeThrough')"><Icon :icon="Strikethrough" size="sm" /></button>
        <button type="button" class="knote-format-button" :aria-pressed="selectedCode" aria-label="Código en línea" title="Código en línea · Ctrl+E" @pointerdown.prevent @click="applyInline('insertHTML')"><Icon :icon="Code2" size="sm" /></button>
        <span class="knote-format-divider" aria-hidden="true" />
        <button type="button" class="knote-format-button" :aria-pressed="selectedLink" :aria-expanded="linkEditorOpen" aria-label="Enlace" title="Enlace · Ctrl+K" @pointerdown.prevent @click="startLinkEdit"><Icon :icon="Link2" size="sm" /></button>
        <button type="button" class="knote-format-button knote-format-color-trigger" :aria-expanded="colorMenuOpen" aria-label="Color del texto y del fondo" title="Color" @pointerdown.prevent @click="toggleColorMenu"><span aria-hidden="true">A</span></button>
      </div>
      <div class="knote-format-drawer" :aria-hidden="formatDrawer ? 'false' : 'true'">
        <div class="knote-format-drawer-inner">
          <div v-if="shownDrawer === 'blocks'" key="blocks" class="knote-selection-format-menu knote-format-drawer-content">
            <CommandMenu
              :id="`selection-formats-${pageId}`"
              :model-value="true"
              v-model:query="formatQuery"
              label="Convertir el bloque y cambiar el formato"
              placeholder="Convertir en…"
              :groups="formatGroups"
              size="sm"
              variant="surface"
              rounded="lg"
              panel
              @update:model-value="(open) => !open && closeFormatDrawers(true)"
              @select="handleFormatSelection"
            ><template #empty>No se encontraron formatos.</template></CommandMenu>
          </div>
          <div v-else-if="shownDrawer === 'color'" key="color" class="knote-format-colors knote-format-drawer-content">
            <p class="knote-format-section-title">Color del texto</p>
            <div class="knote-format-swatches" role="group" aria-label="Color del texto">
              <button v-for="option in TEXT_COLORS" :key="'text-' + option.id" type="button" class="knote-format-swatch" :style="option.color ? { color: option.color } : undefined" :aria-label="'Texto ' + option.label.toLowerCase()" :title="option.label" @pointerdown.prevent @click="applyColor('text', option.color)">A</button>
            </div>
            <p class="knote-format-section-title">Color de fondo</p>
            <div class="knote-format-swatches" role="group" aria-label="Color de fondo">
              <button v-for="option in TEXT_COLORS" :key="'background-' + option.id" type="button" class="knote-format-swatch knote-format-swatch--background" :style="option.color ? { '--knote-swatch': option.color } : undefined" :aria-label="'Fondo ' + option.label.toLowerCase()" :title="option.label" @pointerdown.prevent @click="applyColor('background', option.color)">A</button>
            </div>
          </div>
          <form v-else-if="shownDrawer === 'link'" key="link" class="knote-format-link knote-format-drawer-content" novalidate @submit.prevent="applyLink">
            <input :id="`block-link-${pageId}`" v-model="linkDraft" type="text" inputmode="url" autocomplete="off" spellcheck="false" aria-label="Dirección del enlace" placeholder="Pega una dirección o busca una página…" :aria-invalid="linkInvalid" @input="linkInvalid = false" @keydown.esc.stop.prevent="cancelLinkEdit" />
            <button type="submit" class="knote-format-button knote-format-button--accent" aria-label="Aplicar enlace" title="Aplicar"><Icon :icon="Check" size="sm" /></button>
            <button v-if="selectedLink" type="button" class="knote-format-button" aria-label="Quitar enlace" title="Quitar enlace" @pointerdown.prevent @click="removeLink"><Icon :icon="Unlink" size="sm" /></button>
            <span v-if="linkInvalid" class="knote-link-error" role="alert">Escribe una dirección web, un correo o elige una página.</span>
            <ul v-if="linkPages.length" class="knote-link-pages" aria-label="Páginas">
              <li v-for="page in linkPages" :key="page.id"><Button variant="soft" color="neutral" size="sm" @click="linkDraft = '#' + page.id; applyLink()"><Icon :icon="FileText" size="xs" /><span>{{ page.title }}</span></Button></li>
            </ul>
            <div class="knote-format-swatches knote-link-colors" role="group" aria-label="Color del enlace">
              <button v-for="option in LINK_COLORS" :key="option.id" type="button" class="knote-format-swatch" :style="{ color: option.color ?? 'var(--balsa-role-accent)' }" :aria-pressed="linkTint === option.color" :aria-label="'Enlace ' + option.label.toLowerCase()" :title="option.label" @pointerdown.prevent @click="tintLink(option.color)">A</button>
            </div>
            <ColorPicker :id="`link-color-${pageId}`" label="Otro color" accessible-label="Elegir otro color para el enlace" label-position="inside" size="sm" variant="glass" rounded="md" :model-value="linkTint ?? '#df5452'" @update:model-value="tintLink(safeBlockColor($event))" />
          </form>
        </div>
      </div>
    </div>

    <LinkCard
      v-if="linkCard" :address="linkCard.address" :editable="linkCard.editable" :style="linkCard.position"
      @pointerenter="showLinkCard(linkCard.link)" @pointerleave="hideLinkCard(250)"
      @edit="editFromCard(startLinkEdit)" @remove="editFromCard(removeLink)" @close="hideLinkCard()"
    />

    <Transition name="knote-bar">
    <div
      v-if="mobileBarVisible"
      class="knote-mobile-bar"
      role="toolbar"
      aria-label="Herramientas del editor"
      :style="{ bottom: keyboardInset + 'px', '--knote-visible-end': visibleEnd + 'px' }"
      @pointerdown.prevent.stop
    >
      <button type="button" class="knote-format-button" aria-label="Insertar bloque" @click="openMobileInsertMenu"><Icon :icon="Plus" size="sm" /></button>
      <button type="button" class="knote-format-button" :aria-expanded="formatBlocksOpen" aria-label="Convertir en" @click="toggleFormatMenu"><Icon :icon="Repeat2" size="sm" /></button>
      <span class="knote-format-divider" aria-hidden="true" />
      <button type="button" class="knote-format-button" aria-label="Negrita" @click="rememberSelection(); applyInline('bold')"><Icon :icon="Bold" size="sm" /></button>
      <button type="button" class="knote-format-button" aria-label="Cursiva" @click="rememberSelection(); applyInline('italic')"><Icon :icon="Italic" size="sm" /></button>
      <button type="button" class="knote-format-button" aria-label="Tachado" @click="rememberSelection(); applyInline('strikeThrough')"><Icon :icon="Strikethrough" size="sm" /></button>
      <button type="button" class="knote-format-button" aria-label="Enlace" @click="startLinkEdit"><Icon :icon="Link2" size="sm" /></button>
      <button type="button" class="knote-format-button knote-format-color-trigger" aria-label="Color" @click="toggleColorMenu"><span aria-hidden="true">A</span></button>
      <span class="knote-format-divider" aria-hidden="true" />
      <button type="button" class="knote-format-button" aria-label="Lista de tareas" @click="rememberSelection(); convertSelection('block:task')"><Icon :icon="ListTodo" size="sm" /></button>
      <button type="button" class="knote-format-button" aria-label="Reducir sangría" @click="indentAtCaret(true)"><Icon :icon="IndentDecrease" size="sm" /></button>
      <button type="button" class="knote-format-button" aria-label="Aumentar sangría" @click="indentAtCaret(false)"><Icon :icon="IndentIncrease" size="sm" /></button>
      <button type="button" class="knote-format-button knote-mobile-bar-close" aria-label="Ocultar teclado" @click="editor?.blur()"><Icon :icon="Keyboard" size="sm" /></button>
    </div>
    </Transition>
  </div>
</template>
