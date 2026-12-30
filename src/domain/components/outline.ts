/** Text with two spaces for each level, read as what hangs from what. */
export interface Branch { name: string; children: Branch[] }
export function readOutline(source: string): Branch[] {
  const roots: Branch[] = [];
  const open: { level: number; branch: Branch }[] = [];
  for (const line of source.replace(/\t/g, '  ').split('\n')) {
    const name = line.trim().replace(/^[-*]\s+/, '');
    if (!name) continue;
    const level = line.search(/\S/);
    while (open.length && open.at(-1)!.level >= level) open.pop();
    const branch: Branch = { name, children: [] };
    (open.at(-1)?.branch.children ?? roots).push(branch);
    open.push({ level, branch });
  }
  return roots;
}
/** One idea in the middle: the first line, or the title when several start at the edge. */
export function mindMap(source: string, title = ''): Branch | null {
  const roots = readOutline(source);
  return roots.length === 1 && !title ? roots[0] : roots.length ? { name: title || 'Idea', children: roots } : null;
}
