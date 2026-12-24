export type MenuItemType =
  | "action"
  | "checkbox"
  | "radio"
  | "label"
  | "separator"
  | "submenu";

export interface MenuItem {
  id: string;
  label?: string;
  type?: MenuItemType;
  icon?: IconComponent;
  iconColor?: string;
  /** Optional font preview for the visible item label. */
  labelFontFamily?: string;
  shortcut?: string;
  /** A second line that tells apart options with the same name. */
  description?: string;
  /** A short word at the end of the row, such as why it cannot be chosen. */
  hint?: string;
  disabled?: boolean;
  destructive?: boolean;
  checked?: boolean;
  value?: string;
  group?: string;
  children?: readonly MenuItem[];
}

export interface MenuSelection {
  id: string;
  type: Exclude<MenuItemType, "label" | "separator" | "submenu">;
  value?: string;
  checked?: boolean;
}

export type MenuVariant = "surface" | "outline" | "soft" | "glass";

export function isInteractiveMenuItem(item: MenuItem): boolean {
  return item.type !== "label" && item.type !== "separator" && !item.disabled;
}
import type { IconComponent } from "./Icon.vue";
