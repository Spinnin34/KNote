import { describe, expect, it } from 'vitest';
import { calculate, componentProblems, COMPONENTS, newComponent } from './catalog';
import { mindMap, readOutline } from './outline';

describe('components', () => {
  it('has a sample without problems for each one', () => {
    for (const { id } of COMPONENTS) expect(componentProblems(newComponent(id)), id).toEqual([]);
  });

  it('works out the results of a calculator, each with those before it', () => {
    const data = {
      type: 'calculator', items: [{ title: 'Precio', value: 1000 }, { title: 'Unidades', value: 3 }],
      results: [{ title: 'Base', formula: '{Precio} * {Unidades}', unit: '€' }, { title: 'Con IVA', formula: '{Base} * 1.21', unit: '€', decimals: 0 }],
    };
    expect(calculate(data).map((result) => result.text)).toEqual(['3.000 €', '3.630 €']);
    const wrong = { ...data, results: [{ title: 'Mal', formula: '{Coste} * 2' }] };
    expect(calculate(wrong)[0]).toMatchObject({ text: '', wrong: true });
    expect(componentProblems(wrong)[0]).toContain('Mal');
  });

  it('draws a mind map from an outline, whatever its indentation', () => {
    const source = 'Uno\n  Dos\n    Tres\nCuatro';
    expect(readOutline(source).map((branch) => [branch.name, branch.children.length])).toEqual([['Uno', 1], ['Cuatro', 0]]);
    expect(mindMap(source, 'Centro')).toMatchObject({ name: 'Centro' });
  });
});
