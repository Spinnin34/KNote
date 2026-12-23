import { describe, expect, it, vi } from 'vitest';
import { readBoardControls, useBoardControl } from './board-controls';

function host() {
  const element = document.createElement('div');
  element.innerHTML = `<div class="panelColumn">
    <fieldset><div class="buttonList"><button data-testid="fill-hachure"></button><button data-testid="fill-solid" class="active"></button></div></fieldset>
    <fieldset><div class="buttonList"><label><input type="radio" name="strokeStyle"></label><label><input type="radio" name="strokeStyle" checked></label></div></fieldset>
    <fieldset><div class="buttonList"><button class="ToolIcon" id="left"></button><button class="ToolIcon"></button><button class="ToolIcon"></button>
      <div></div><div><button class="ToolIcon" id="top"></button><button class="ToolIcon"></button><button class="ToolIcon"></button></div></div></fieldset>
    <fieldset><div class="buttonList"><button class="ToolIcon ToolIcon_type_button--hide" aria-label="Desagrupar selección"></button></div></fieldset>
  </div>`;
  return element;
}

describe('board controls', () => {
  it('tells what the selection offers and which option is in use', () => {
    const controls = readBoardControls(host());
    expect(controls).toMatchObject({ 'fill-hachure': false, 'fill-solid': true, 'line-solid': false, 'line-dashed': true, 'align-left': false, 'align-top': false });
    for (const missing of ['ungroup', 'spread-across', 'spread-down', 'size-m']) expect(controls).not.toHaveProperty(missing);
  });
  it('uses the right control even when both alignment rows look alike', () => {
    const element = host();
    const left = vi.fn();
    const top = vi.fn();
    element.querySelector('#left')!.addEventListener('click', left);
    element.querySelector('#top')!.addEventListener('click', top);
    expect(useBoardControl(element, 'align-top')).toBe(true);
    expect(top).toHaveBeenCalledOnce();
    expect(left).not.toHaveBeenCalled();
    expect(useBoardControl(element, 'group')).toBe(false);
  });
  it('offers nothing without a panel', () => expect(readBoardControls(document.createElement('div'))).toEqual({}));
});
