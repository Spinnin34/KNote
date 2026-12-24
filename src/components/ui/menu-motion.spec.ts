import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { glideStyle } from './menu-motion';

function sized(width: number, height: number, left = 0, top = 0): HTMLElement {
  const element = document.createElement('div');
  Object.entries({ offsetWidth: width, offsetHeight: height, offsetLeft: left, offsetTop: top })
    .forEach(([name, value]) => Object.defineProperty(element, name, { value }));
  return element;
}

describe('first opening of a menu', () => {
  it('does not place the highlight before the menu has a size', () => {
    expect(glideStyle(sized(0, 0), sized(0, 0))).toBeNull();
  });

  it('covers the option once the menu is laid out', () => {
    expect(glideStyle(sized(180, 160), sized(155, 35, 5, 77))).toEqual({ width: '155px', height: '35px', transform: 'translate(5px, 77px)' });
  });

  it('never animates the position of a component by default', () => {
    const theme = readFileSync('src/styles/balsa-theme.css', 'utf8');
    const rule = theme.match(/:where\(\[data-balsa\]\) \{[^}]*transition-duration[^}]*\}/)?.[0] ?? '';
    const properties = rule.match(/transition-property:([^;]+);/)?.[1].split(',').map((name) => name.trim()) ?? ['all'];
    expect(properties.filter((name) => ['all', 'left', 'top', 'width', 'height', 'inset'].includes(name))).toEqual([]);
  });
});
