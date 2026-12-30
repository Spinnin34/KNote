import { initialHtml, tableCellHtml, tableDataFromBlock } from '@/components/block-editor/content';
import { cellColor, readableOn } from '@/domain/components/table-style';
import { refreshDocumentOutline } from '@/components/block-editor/outline';

/** Read-only HTML of a published block document, with images served through its share link. */
export function renderPublicContent(content: string, token: string): string {
  const template = document.createElement('template');
  template.innerHTML = initialHtml(content);
  template.content.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((checkbox) => { checkbox.disabled = true; });
  template.content.querySelectorAll<HTMLImageElement>('img').forEach((image) => {
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
  });
  template.content.querySelectorAll<HTMLImageElement>('img[data-asset-id]').forEach((image) => {
    const assetId = image.dataset.assetId;
    if (!assetId || !/^[\da-f-]{20,64}$/i.test(assetId)) { image.remove(); return; }
    image.src = `/api/public/${encodeURIComponent(token)}/assets/${encodeURIComponent(assetId)}`;
    image.removeAttribute('data-asset-id');
  });
  template.content.querySelectorAll<HTMLElement>('.knote-table-block').forEach((block) => {
    const data = tableDataFromBlock(block);
    const table = document.createElement('table');
    if (data.caption) table.createCaption().textContent = data.caption;
    else table.setAttribute('aria-label', 'Tabla');
    table.dataset.look = data.look ?? 'grid';
    if (data.firstColumn) table.dataset.first = '';
    if (data.totals) table.dataset.totals = '';
    if (data.compact) table.dataset.compact = '';
    if (data.color) { table.dataset.tinted = ''; table.style.setProperty('--table', data.color); table.style.setProperty('--table-ink', readableOn(data.color)); }
    const paint = (cell: HTMLTableCellElement, column: number, color?: string) => {
      if (color) { cell.dataset.painted = ''; cell.style.setProperty('--cell', color); cell.style.setProperty('--cell-ink', readableOn(color)); }
      const align = data.align?.[column];
      if (align && align !== 'left') cell.style.textAlign = align;
    };
    if (data.columnWidths) {
      table.classList.add('knote-sized-table');
      const columns = document.createElement('colgroup');
      const total = data.columnWidths.reduce((sum, width) => sum + width, 0);
      data.columnWidths.forEach((width) => {
        const column = document.createElement('col');
        column.style.width = `${width / total * 100}%`;
        columns.append(column);
      });
      table.append(columns);
    }
    if (!data.headerless) {
      const headRow = table.createTHead().insertRow();
      data.headers.forEach((value, index) => {
        const cell = document.createElement('th');
        cell.scope = 'col';
        cell.innerHTML = tableCellHtml(value, data.headerHtml?.[index]);
        paint(cell, index, data.columnColors?.[index]);
        headRow.append(cell);
      });
    }
    const tbody = table.createTBody();
    data.rows.forEach((row, index) => {
      const tr = tbody.insertRow();
      row.forEach((value, column) => {
        const cell = tr.insertCell();
        cell.innerHTML = tableCellHtml(value, data.rowHtml?.[index]?.[column]);
        paint(cell, column, cellColor(data, index, column));
      });
    });
    const scroller = document.createElement('div');
    scroller.className = 'knote-public-table-scroll';
    if (data.widthPercent) {
      scroller.style.setProperty('--knote-table-width', `${data.widthPercent}%`);
      scroller.style.setProperty('--knote-table-offset', `${data.offsetPercent ?? 0}%`);
    }
    scroller.append(table);
    block.replaceWith(scroller);
  });
  refreshDocumentOutline(template.content, 'public');
  return template.innerHTML;
}
