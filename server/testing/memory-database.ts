import type { Db } from 'mongodb';

type Doc = Record<string, unknown>;
const clone = <T>(value: T): T => structuredClone(value);

function read(document: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => (value as Doc | undefined)?.[key], document);
}
function write(document: Doc, path: string, value: unknown): void {
  const keys = path.split('.');
  const last = keys.pop()!;
  const target = keys.reduce<Doc>((current, key) => (current[key] ??= {}) as Doc, document);
  if (value === undefined) delete target[last];
  else target[last] = value;
}
function matches(document: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([path, expected]) => {
    const value = read(document, path);
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      return Object.entries(expected).every(([operator, operand]) => {
        if (operator === '$in') return (operand as unknown[]).includes(value);
        if (operator === '$ne') return value !== operand;
        if (operator === '$gt') return Number(value) > Number(operand);
        if (operator === '$exists') return (value !== undefined) === operand;
        throw new Error(`Operador no admitido: ${operator}`);
      });
    }
    return (value ?? null) === (expected ?? null);
  });
}

/** The few MongoDB operations KNote uses, in memory, so that several accounts can be tried without a server. */
export function createMemoryDatabase(unique: Record<string, string[]> = {
  pages: ['owner', 'pageId'], collaborators: ['owner', 'pageId', 'member'], assets: ['owner', 'assetId'], user_state: ['owner'], shares: ['owner', 'pageId'], trash: ['owner', 'pageId'],
}): Db {
  const collections = new Map<string, Doc[]>();
  const collection = (name: string) => {
    if (!collections.has(name)) collections.set(name, []);
    const documents = collections.get(name)!;
    let nextId = documents.length;
    const insert = (document: Doc) => {
      const keys = unique[name];
      if (documents.some((item) => (document._id !== undefined && item._id === document._id)
        || (keys && keys.every((key) => item[key] === document[key])))) throw Object.assign(new Error('Duplicate key'), { code: 11000 });
      documents.push(clone({ _id: `${name}-${nextId++}`, ...document }));
    };
    const update = (filter: Doc, change: Doc, options: { upsert?: boolean } | undefined, many: boolean) => {
      const found = documents.filter((item) => matches(item, filter)).slice(0, many ? undefined : 1);
      for (const item of found) {
        for (const [path, value] of Object.entries(change.$set as Doc ?? {})) write(item, path, clone(value));
        for (const path of Object.keys(change.$unset as Doc ?? {})) write(item, path, undefined);
      }
      if (!found.length && options?.upsert) {
        insert({ ...Object.fromEntries(Object.entries(filter).filter(([, value]) => typeof value !== 'object')), ...change.$setOnInsert as Doc, ...change.$set as Doc });
      }
      return { matchedCount: found.length, modifiedCount: found.length };
    };
    const remove = (filter: Doc, many: boolean) => {
      const found = documents.filter((item) => matches(item, filter)).slice(0, many ? undefined : 1);
      found.forEach((item) => documents.splice(documents.indexOf(item), 1));
      return { deletedCount: found.length };
    };
    return {
      findOne: async (filter: Doc) => clone(documents.find((item) => matches(item, filter)) ?? null),
      find: (filter: Doc) => {
        let found = documents.filter((item) => matches(item, filter));
        const cursor = {
          sort: (order: Doc) => {
            const [[path, direction]] = Object.entries(order);
            found = [...found].sort((left, right) => Number(direction) * (Number(read(left, path)) - Number(read(right, path))));
            return cursor;
          },
          limit: (count: number) => { found = found.slice(0, count); return cursor; },
          toArray: async () => clone(found),
        };
        return cursor;
      },
      insertOne: async (document: Doc) => { insert(document); return { acknowledged: true }; },
      updateOne: async (filter: Doc, change: Doc, options?: { upsert?: boolean }) => update(filter, change, options, false),
      replaceOne: async (filter: Doc, document: Doc) => { remove(filter, false); insert({ ...filter, ...document }); return { acknowledged: true }; },
      updateMany: async (filter: Doc, change: Doc) => update(filter, change, undefined, true),
      deleteOne: async (filter: Doc) => remove(filter, false),
      deleteMany: async (filter: Doc) => remove(filter, true),
      createIndex: async () => name,
    };
  };
  return { collection } as unknown as Db;
}
