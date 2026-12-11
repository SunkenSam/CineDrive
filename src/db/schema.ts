import Dexie, { Table } from 'dexie';
import {
  AppSettings,
  CacheRecord,
  DriveFileRecord,
  EpisodeMetaRecord,
  MediaItem,
  OverrideRecord,
  PersonRecord,
  TitleRecord,
  UserStateRecord,
  VideoRecord,
} from '../types';

export class CineDriveDB extends Dexie {
  files!: Table<DriveFileRecord, string>;
  items!: Table<MediaItem, string>;
  titles!: Table<TitleRecord, string>;
  episodesMeta!: Table<EpisodeMetaRecord, string>;
  people!: Table<PersonRecord, string>;
  videos!: Table<VideoRecord, string>;
  overrides!: Table<OverrideRecord, string>;
  userState!: Table<UserStateRecord, string>;
  settings!: Table<AppSettings, string>;
  cache!: Table<CacheRecord, string>;

  constructor() {
    super('CineDriveLibraryDB');
    this.version(1).stores({
      files: 'id, parentId, lastSeenScan, path',
      items: 'id, titleId, kind, matchStatus, normalizedKey, [titleId+season+episode]',
      titles: 'id, kind, name, year, rating, addedAt, matchConfidence, normalizedKey',
      episodesMeta: 'id, titleId, [titleId+season+episode]',
      people: 'id, titleId, name',
      videos: 'id, titleId',
      overrides: 'key, titleId',
      userState: 'id, titleId, itemId, favorite, watchlist, watched, lastPlayedAt',
      settings: 'id',
      cache: 'key, fetchedAt',
    });
  }
}

export const db = new CineDriveDB();

export async function getSettings(): Promise<AppSettings> {
  const existing = await db.settings.get('main');
  if (existing) return existing;
  const defaults: AppSettings = {
    id: 'main',
    preferredPlayer: 'chooser',
    setupComplete: false,
  };
  await db.settings.put(defaults);
  return defaults;
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings();
  const next: AppSettings = { ...current, ...patch, id: 'main' };
  await db.settings.put(next);
  return next;
}

export async function getCachedJson<T>(key: string, ttlMs: number): Promise<T | null> {
  const entry = await db.cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > ttlMs) return null;
  return entry.json as T;
}

export async function setCachedJson(key: string, json: unknown): Promise<void> {
  await db.cache.put({ key, json, fetchedAt: Date.now() });
}

export async function toggleTitleFlag(
  titleId: string,
  field: 'favorite' | 'watchlist'
): Promise<boolean> {
  const existing = await db.userState.get(titleId);
  const nextVal = !(existing?.[field] ?? false);
  await db.userState.put({
    ...(existing || { id: titleId, titleId }),
    [field]: nextVal,
  });
  return nextVal;
}

export async function setItemWatched(
  titleId: string,
  itemId: string,
  watched: boolean
): Promise<void> {
  const existing = await db.userState.get(itemId);
  await db.userState.put({
    ...(existing || { id: itemId, titleId, itemId }),
    watched,
    lastPlayedAt: watched ? existing?.lastPlayedAt ?? Date.now() : existing?.lastPlayedAt,
  });
}

export async function markTitleWatched(titleId: string, watched: boolean): Promise<void> {
  const items = await db.items.where('titleId').equals(titleId).toArray();
  await db.transaction('rw', db.userState, async () => {
    const titleState = await db.userState.get(titleId);
    await db.userState.put({
      ...(titleState || { id: titleId, titleId }),
      watched,
    });
    for (const item of items) {
      const existing = await db.userState.get(item.id);
      await db.userState.put({
        ...(existing || { id: item.id, titleId, itemId: item.id }),
        watched,
      });
    }
  });
}

export async function markSeasonWatched(
  titleId: string,
  season: number,
  watched: boolean
): Promise<void> {
  const items = await db.items
    .where('titleId')
    .equals(titleId)
    .filter((it) => (it.season ?? 1) === season)
    .toArray();
  await db.transaction('rw', db.userState, async () => {
    for (const item of items) {
      const existing = await db.userState.get(item.id);
      await db.userState.put({
        ...(existing || { id: item.id, titleId, itemId: item.id }),
        watched,
      });
    }
  });
}

export async function recordPlayback(
  titleId: string,
  itemId: string,
  preferredVersionFileId?: string
): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.userState, async () => {
    const existingItem = await db.userState.get(itemId);
    await db.userState.put({
      ...(existingItem || { id: itemId, titleId, itemId }),
      lastPlayedAt: now,
      playCount: (existingItem?.playCount || 0) + 1,
      preferredVersionFileId: preferredVersionFileId ?? existingItem?.preferredVersionFileId,
    });

    const existingTitle = await db.userState.get(titleId);
    await db.userState.put({
      ...(existingTitle || { id: titleId, titleId }),
      lastPlayedAt: now,
      playCount: (existingTitle?.playCount || 0) + 1,
      preferredVersionFileId: preferredVersionFileId ?? existingTitle?.preferredVersionFileId,
    });
  });
}

export async function exportBackupJson(): Promise<string> {
  const [userState, overrides] = await Promise.all([
    db.userState.toArray(),
    db.overrides.toArray(),
  ]);
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      userState,
      overrides,
    },
    null,
    2
  );
}

export async function importBackupJson(raw: string): Promise<{ states: number; overrides: number }> {
  const parsed = JSON.parse(raw);
  const states: UserStateRecord[] = Array.isArray(parsed.userState) ? parsed.userState : [];
  const overrides: OverrideRecord[] = Array.isArray(parsed.overrides) ? parsed.overrides : [];

  await db.transaction('rw', db.userState, db.overrides, async () => {
    if (states.length) await db.userState.bulkPut(states);
    if (overrides.length) await db.overrides.bulkPut(overrides);
  });

  return { states: states.length, overrides: overrides.length };
}

export async function clearMetadataCache(): Promise<void> {
  await db.cache.clear();
}

export async function clearEntireLibrary(): Promise<void> {
  await db.transaction(
    'rw',
    [db.files, db.items, db.titles, db.episodesMeta, db.people, db.videos, db.cache],
    async () => {
      await Promise.all([
        db.files.clear(),
        db.items.clear(),
        db.titles.clear(),
        db.episodesMeta.clear(),
        db.people.clear(),
        db.videos.clear(),
        db.cache.clear(),
      ]);
    }
  );
}
