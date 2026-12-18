import type { WorkspacePage } from './types';

/** A page without its own icon or colour shows those of the closest folder that has them. */
export function pageAppearance(pages: readonly WorkspacePage[], page: WorkspacePage): { icon?: string; iconColor?: string } {
  let icon = page.icon;
  let iconColor = page.iconColor;
  const seen = new Set([page.id]);
  let parentId = page.parentId;
  while (parentId && !seen.has(parentId) && !(icon && iconColor)) {
    seen.add(parentId);
    const parent = pages.find((candidate) => candidate.id === parentId);
    if (!parent) break;
    icon ??= parent.icon;
    iconColor ??= parent.iconColor;
    parentId = parent.parentId;
  }
  return { icon, iconColor };
}
