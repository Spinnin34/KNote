import { describe, expect, it } from 'vitest';
import { linkAddress, pageOf, readAddress } from './links';

describe('links', () => {
  it('completes what people write and refuses what is not safe', () => {
    expect(readAddress(' example.com/a?b=1 ')).toBe('https://example.com/a?b=1');
    expect(readAddress('ana@casa.es')).toBe('mailto:ana@casa.es');
    expect(readAddress('localhost:5173/x')).toBe('http://localhost:5173/x');
    expect(readAddress('page-12ab')).toBe('#page-12ab');
    for (const address of ['https://a.com/x_(y)', 'mailto:a@b.es', 'tel:+34600', '#folder-programacion']) expect(readAddress(address)).toBe(address);
    for (const address of ['', '#', 'javascript:alert(1)', 'data:text/html,x', 'https://', '/docs/a', 'dos palabras', 'https://a.com/"onclick="x']) expect(readAddress(address)).toBeNull();
  });
  it('does not take the name of a file for a web', () => {
    expect(linkAddress('README.md')).toBeNull();
    expect(linkAddress('mailto:ana@casa.rs')).toBe('mailto:ana@casa.rs');
    expect(linkAddress('https://a.com/README.md')).toBe('https://a.com/README.md');
  });
  it('knows the pages of KNote by any of their addresses', () => {
    expect(pageOf('#page-1')).toBe('page-1');
    expect(pageOf('https://knote.karmancos.space/#page-1')).toBe('page-1');
    expect(pageOf('http://localhost:5173/#page-1', 'http://localhost:5173')).toBe('page-1');
    expect(pageOf('https://example.com/#page-1')).toBeNull();
  });
});
