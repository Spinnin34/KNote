import { visibleArea } from "@/lib/visible-area";

export type AnchoredSide = "top" | "right" | "bottom" | "left";
export type AnchoredAlign = "start" | "center" | "end";
export type LayerVariant = "surface" | "outline" | "soft" | "glass";

export interface AnchoredLayerPosition {
  left: number;
  top: number;
  side: AnchoredSide;
  maxWidth: number;
  maxHeight: number;
}

interface PositionOptions {
  side: AnchoredSide;
  align: AnchoredAlign;
  sideOffset: number;
  alignOffset: number;
  viewportPadding?: number;
}

function opposite(side: AnchoredSide): AnchoredSide {
  if (side === "top") return "bottom";
  if (side === "bottom") return "top";
  if (side === "left") return "right";
  return "left";
}

function availableSpace(
  anchor: DOMRect,
  side: AnchoredSide,
  padding: number,
): number {
  const area = visibleArea();
  if (side === "top") return anchor.top - area.top - padding;
  if (side === "bottom") return area.bottom - anchor.bottom - padding;
  if (side === "left") return anchor.left - padding;
  return window.innerWidth - anchor.right - padding;
}

export function getAnchoredLayerPosition(
  anchor: HTMLElement,
  layer: HTMLElement,
  options: PositionOptions,
): AnchoredLayerPosition {
  const padding = options.viewportPadding ?? 8;
  const area = visibleArea();
  const anchorRect = anchor.getBoundingClientRect();
  const layerRect = layer.getBoundingClientRect();
  const width = Math.min(
    // Layout size, not the painted one: the layer may still be growing out of its trigger.
    layer.offsetWidth || layerRect.width || 320,
    Math.max(0, window.innerWidth - padding * 2),
  );
  const height = Math.min(
    layer.offsetHeight || layerRect.height || 240,
    Math.max(0, area.height - padding * 2),
  );
  const alternate = opposite(options.side);
  const required = (
    options.side === "top" || options.side === "bottom" ? height : width
  ) + options.sideOffset;
  const side = availableSpace(anchorRect, options.side, padding) >= required
    || availableSpace(anchorRect, options.side, padding)
      >= availableSpace(anchorRect, alternate, padding)
    ? options.side
    : alternate;

  // Rather than sliding over its own trigger, a tall layer stays beside it and scrolls.
  const vertical = side === "top" || side === "bottom";
  const maxHeight = vertical
    ? Math.min(area.height - padding * 2, Math.max(220, availableSpace(anchorRect, side, padding) - options.sideOffset))
    : area.height - padding * 2;
  const shownHeight = Math.min(height, maxHeight);

  let left = anchorRect.left;
  let top = anchorRect.bottom + options.sideOffset;

  if (side === "top") top = anchorRect.top - shownHeight - options.sideOffset;
  if (side === "left") left = anchorRect.left - width - options.sideOffset;
  if (side === "right") left = anchorRect.right + options.sideOffset;

  if (side === "top" || side === "bottom") {
    left = options.align === "start"
      ? anchorRect.left
      : options.align === "end"
        ? anchorRect.right - width
        : anchorRect.left + (anchorRect.width - width) / 2;
    left += options.alignOffset;
  } else {
    top = options.align === "start"
      ? anchorRect.top
      : options.align === "end"
        ? anchorRect.bottom - height
        : anchorRect.top + (anchorRect.height - height) / 2;
    top += options.alignOffset;
  }

  return {
    side,
    left: Math.min(
      Math.max(left, padding),
      Math.max(padding, window.innerWidth - width - padding),
    ),
    top: Math.min(
      Math.max(top, area.top + padding),
      Math.max(area.top + padding, area.bottom - shownHeight - padding),
    ),
    maxWidth: window.innerWidth - padding * 2,
    maxHeight,
  };
}
