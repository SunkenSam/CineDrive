import MiniSearch from 'minisearch';
import { db } from '../db/schema';
import { TitleRecord } from '../types';

interface SearchDoc {
  id: string;
  name: string;
  originalName: string;
  cast: string;
  genres: string;
  year: string;
}

let cachedIndex: MiniSearch<SearchDoc> | null = null;
let lastDocCount = -1;

export async function buildSearchIndex(force = false): Promise<MiniSearch<SearchDoc>> {
  const titleCount = await db.titles.count();
  if (!force && cachedIndex && lastDocCount === titleCount) {
    return cachedIndex;
  }

  const [titles, people] = await Promise.all([db.titles.toArray(), db.people.toArray()]);

  const castByTitle = new Map<string, string[]>();
  for (const p of people) {
    const arr = castByTitle.get(p.titleId) || [];
    arr.push(p.name);
    castByTitle.set(p.titleId, arr);
  }

  const mini = new MiniSearch<SearchDoc>({
    fields: ['name', 'originalName', 'cast', 'genres', 'year'],
    storeFields: ['id'],
    searchOptions: {
      boost: { name: 3, originalName: 2, cast: 1.5 },
      fuzzy: 0.2,
      prefix: true,
    },
  });

  const docs: SearchDoc[] = titles.map((t) => ({
    id: t.id,
    name: t.name,
    originalName: t.originalName || '',
    cast: (castByTitle.get(t.id) || []).join(' '),
    genres: (t.genres || []).join(' '),
    year: t.year ? String(t.year) : '',
  }));

  mini.addAll(docs);
  cachedIndex = mini;
  lastDocCount = titleCount;
  return mini;
}

export async function searchLibrary(query: string): Promise<TitleRecord[]> {
  const q = query.trim();
  if (!q) return [];
  const index = await buildSearchIndex();
  const hits = index.search(q).slice(0, 80);
  if (hits.length === 0) return [];

  const ids = hits.map((h) => h.id as string);
  const rows = await db.titles.bulkGet(ids);
  return rows.filter((r): r is TitleRecord => Boolean(r));
}

export function invalidateSearchIndex(): void {
  cachedIndex = null;
  lastDocCount = -1;
}
