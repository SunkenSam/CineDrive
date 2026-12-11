import { ensureToken } from '../auth/firebaseAuth';
import { db, getSettings, updateSettings } from '../db/schema';
import {
  AniListMedia,
  cleanAniListDescription,
  getAniListById,
  resolveAniListSeriesRoot,
  searchAniList,
} from '../match/anilist';
import { buildQueryVariants, classifyMatchScore, scoreMatchCandidate } from '../match/score';
import {
  extractMovieCertification,
  extractTvCertification,
  getTmdbMovieDetails,
  getTmdbSeasonDetails,
  getTmdbTvDetails,
  searchTmdbMovies,
  searchTmdbTv,
  tmdbBackdropUrl,
  tmdbPosterUrl,
  tmdbProfileUrl,
  tmdbStillUrl,
} from '../match/tmdb';
import {
  isSubtitleFile,
  isVideoFile,
  normalizeTitle,
  parseMediaFile,
  shouldSkipFile,
  shouldSkipFolder,
} from '../parse/parser';
import {
  DriveFileRecord,
  EpisodeMetaRecord,
  FileVersion,
  MatchStatus,
  MediaItem,
  MediaKind,
  OverrideRecord,
  ParsedMedia,
  PersonRecord,
  ScanProgressState,
  TitleRecord,
  VideoRecord,
} from '../types';
import { DriveApiFile, getFileMetadata, listFolderChildren } from './client';

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';
const SCAN_QUEUE_KEY = 'cinedrive_scan_queue_v1';

interface QueueNode {
  folderId: string;
  path: string;
}

interface ParsedFileEntry {
  file: DriveFileRecord;
  parsed: ParsedMedia;
}

interface TitleGroup {
  normalizedKey: string;
  kind: MediaKind;
  title: string;
  year?: number;
  isMovie: boolean;
  fallbackFolderTitle?: string;
  entries: ParsedFileEntry[];
}

const RES_RANK: Record<string, number> = {
  '4K': 5,
  '1440p': 4,
  '1080p': 3,
  '720p': 2,
  SD: 1,
};

function pickHighestResolution(versions: FileVersion[]): string | undefined {
  let best: string | undefined;
  let bestRank = 0;
  for (const v of versions) {
    if (v.resolution && (RES_RANK[v.resolution] || 0) > bestRank) {
      bestRank = RES_RANK[v.resolution] || 0;
      best = v.resolution;
    }
  }
  return best;
}

function savePendingQueue(rootFolderId: string, queue: QueueNode[]) {
  try {
    sessionStorage.setItem(SCAN_QUEUE_KEY, JSON.stringify({ rootFolderId, queue }));
  } catch {
    // ignore storage limits
  }
}

function clearPendingQueue() {
  try {
    sessionStorage.removeItem(SCAN_QUEUE_KEY);
  } catch {
    // ignore
  }
}

function loadPendingQueue(rootFolderId: string): QueueNode[] | null {
  try {
    const raw = sessionStorage.getItem(SCAN_QUEUE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.rootFolderId === rootFolderId && Array.isArray(parsed.queue) && parsed.queue.length > 0) {
      return parsed.queue;
    }
  } catch {
    // ignore
  }
  return null;
}

async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
  signal?: AbortSignal
): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      if (signal?.aborted) return;
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

/**
 * Matches one group of files (a movie, TV series, or anime) against TMDB or AniList and builds its DB records.
 */
async function matchAndHydrateGroup(
  group: TitleGroup,
  tmdbToken: string | undefined,
  override: OverrideRecord | undefined
): Promise<{
  title: TitleRecord;
  episodesMeta: EpisodeMetaRecord[];
  people: PersonRecord[];
  videos: VideoRecord[];
  matchStatus: MatchStatus;
  matchScore: number;
  tmdbSeasonCounts?: { seasonNumber: number; episodeCount: number }[];
}> {
  const allVersions = group.entries.map((e) => toFileVersion(e.file, e.parsed));
  const newestAddedAt = Math.max(
    ...group.entries.map((e) => new Date(e.file.createdTime || Date.now()).getTime())
  );
  const totalSize = group.entries.reduce((acc, e) => acc + (e.file.size || 0), 0);
  const audioSet = new Set<string>();
  const videoSet = new Set<string>();
  for (const v of allVersions) {
    v.audio.forEach((a) => audioSet.add(a));
    if (v.video) videoSet.add(v.video);
  }
  const ownedSeasons = Array.from(
    new Set(
      group.entries
        .map((e) => e.parsed.season)
        .filter((s): s is number => typeof s === 'number')
    )
  ).sort((a, b) => a - b);

  // Helper to build local fallback record when unmatched or offline
  const buildLocalFallback = (status: MatchStatus, score: number) => {
    const fallbackId = `local:${group.kind}:${group.normalizedKey}`;
    const titleRec: TitleRecord = {
      id: fallbackId,
      kind: group.kind,
      name: group.title,
      year: group.year,
      genres: [],
      addedAt: newestAddedAt,
      ownedSeasons,
      maxResolution: pickHighestResolution(allVersions),
      audioCodecs: Array.from(audioSet),
      videoCodecs: Array.from(videoSet),
      totalSize,
      matchConfidence: status,
      normalizedKey: group.normalizedKey,
    };
    return {
      title: titleRec,
      episodesMeta: [] as EpisodeMetaRecord[],
      people: [] as PersonRecord[],
      videos: [] as VideoRecord[],
      matchStatus: status,
      matchScore: score,
    };
  };

  // 1. Handle ANIME via AniList (+ optional TMDB episode stills/titles!)
  if ((override?.externalSource === 'anilist') || (!override && group.kind === 'anime')) {
    let chosen: AniListMedia | null = null;
    let bestScore = 0;

    try {
      if (override?.externalSource === 'anilist') {
        chosen = await getAniListById(override.externalId);
        bestScore = 1.1;
      } else {
        const variants = buildQueryVariants(group.title, group.year, group.fallbackFolderTitle);
        for (const v of variants) {
          const results = await searchAniList(v.query);
          for (const cand of results) {
            // Prefer MOVIE format if parsed as anime movie, TV/ONA otherwise
            if (!group.isMovie && cand.format === 'MUSIC') continue;
            const sc = scoreMatchCandidate({
              queryTitle: group.title,
              queryYear: group.year,
              candidateTitles: [cand.title?.english, cand.title?.romaji, ...(cand.synonyms || [])],
              candidateYear: cand.seasonYear,
              popularity: cand.popularity,
            });
            if (sc > bestScore) {
              bestScore = sc;
              chosen = cand;
            }
          }
          if (bestScore >= 0.9) break;
        }
      }
    } catch {
      return buildLocalFallback('unmatched', 0);
    }

    const status = override ? 'matched' : classifyMatchScore(bestScore);
    if (!chosen || status === 'unmatched') {
      return buildLocalFallback('unmatched', bestScore);
    }

    // Group multi-season anime under Season 1 root entry
    if (!group.isMovie && !override) {
      chosen = await resolveAniListSeriesRoot(chosen);
    }

    const titleId = `a:anilist:${chosen.id}`;
    const displayTitle = chosen.title?.english || chosen.title?.romaji || group.title;
    const episodesMeta: EpisodeMetaRecord[] = [];
    const people: PersonRecord[] = [];
    const videos: VideoRecord[] = [];
    let tmdbId: number | undefined;
    let tmdbSeasonCounts: { seasonNumber: number; episodeCount: number }[] | undefined;

    if (chosen.trailer?.site === 'youtube' && chosen.trailer.id) {
      videos.push({
        id: `${titleId}::${chosen.trailer.id}`,
        titleId,
        key: chosen.trailer.id,
        name: 'Official Trailer',
        type: 'Trailer',
      });
    }

    (chosen.characters?.edges || []).slice(0, 20).forEach((edge, i) => {
      const va = edge.voiceActors?.[0];
      const name = va?.name?.full || edge.node?.name?.full;
      if (!name) return;
      people.push({
        id: `${titleId}::${i}`,
        titleId,
        order: i,
        name,
        character: edge.node?.name?.full,
        profilePath: va?.image?.medium || edge.node?.image?.medium,
      });
    });

    // Optional enrichment of anime episode titles & stills via TMDB TV entry
    if (tmdbToken && !group.isMovie) {
      try {
        const tvResults = await searchTmdbTv(displayTitle, tmdbToken, chosen.seasonYear);
        const topTv = tvResults[0];
        if (topTv) {
          const tvScore = scoreMatchCandidate({
            queryTitle: displayTitle,
            queryYear: chosen.seasonYear,
            candidateTitles: [topTv.name, topTv.original_name],
            candidateYear: topTv.first_air_date ? parseInt(topTv.first_air_date.slice(0, 4), 10) : undefined,
          });
          if (tvScore >= 0.72) {
            tmdbId = topTv.id;
            const tvDet = await getTmdbTvDetails(topTv.id, tmdbToken);
            tmdbSeasonCounts = (tvDet.seasons || [])
              .filter((s) => s.season_number > 0)
              .map((s) => ({ seasonNumber: s.season_number, episodeCount: s.episode_count }));
            const seasonsToFetch = ownedSeasons.length > 0 ? ownedSeasons : [1];
            for (const sNum of seasonsToFetch.slice(0, 12)) {
              try {
                const sDet = await getTmdbSeasonDetails(topTv.id, sNum, tmdbToken);
                for (const ep of sDet.episodes || []) {
                  episodesMeta.push({
                    id: `${titleId}::${sNum}::${ep.episode_number}`,
                    titleId,
                    season: sNum,
                    episode: ep.episode_number,
                    name: ep.name,
                    overview: ep.overview,
                    airDate: ep.air_date,
                    runtime: ep.runtime,
                    still: tmdbStillUrl(ep.still_path),
                  });
                }
              } catch {
                // ignore missing season on TMDB
              }
            }
          }
        }
      } catch {
        // AniList metadata alone is still complete
      }
    }

    const titleRec: TitleRecord = {
      id: titleId,
      kind: 'anime',
      name: displayTitle,
      originalName: chosen.title?.native || chosen.title?.romaji,
      year: chosen.seasonYear || group.year,
      overview: cleanAniListDescription(chosen.description),
      genres: chosen.genres || [],
      rating: chosen.meanScore ? Number((chosen.meanScore / 10).toFixed(1)) : undefined,
      runtimeMin: chosen.duration,
      poster: chosen.coverImage?.extraLarge || chosen.coverImage?.large,
      backdrop: chosen.bannerImage || chosen.coverImage?.extraLarge,
      seasonCount: ownedSeasons.length || 1,
      episodeCount: chosen.episodes,
      ownedSeasons,
      status: chosen.status,
      studios: (chosen.studios?.nodes || []).map((s) => s.name),
      anilistId: chosen.id,
      tmdbId,
      recommendationIds: (chosen.recommendations?.nodes || [])
        .map((n) => n.mediaRecommendation?.id)
        .filter((id): id is number => Boolean(id))
        .map((id) => `a:anilist:${id}`),
      maxResolution: pickHighestResolution(allVersions),
      audioCodecs: Array.from(audioSet),
      videoCodecs: Array.from(videoSet),
      totalSize,
      addedAt: newestAddedAt,
      matchConfidence: status,
      normalizedKey: group.normalizedKey,
    };

    return { title: titleRec, episodesMeta, people, videos, matchStatus: status, matchScore: bestScore, tmdbSeasonCounts };
  }

  // 2. Movies & TV via TMDB
  if (!tmdbToken) {
    return buildLocalFallback('unmatched', 0);
  }

  const targetKind: 'movie' | 'tv' =
    override ? (override.kind === 'movie' ? 'movie' : 'tv') : group.kind === 'movie' ? 'movie' : 'tv';

  let matchedTmdbId: number | null = override?.externalSource === 'tmdb' ? override.externalId : null;
  let bestScore = override ? 1.1 : 0;

  if (!matchedTmdbId) {
    try {
      const variants = buildQueryVariants(group.title, group.year, group.fallbackFolderTitle);
      for (const v of variants) {
        if (targetKind === 'movie') {
          const results = await searchTmdbMovies(v.query, tmdbToken, v.year);
          for (const cand of results) {
            const cYear = cand.release_date ? parseInt(cand.release_date.slice(0, 4), 10) : undefined;
            const sc = scoreMatchCandidate({
              queryTitle: group.title,
              queryYear: group.year,
              candidateTitles: [cand.title, cand.original_title],
              candidateYear: cYear,
              popularity: cand.popularity,
            });
            if (sc > bestScore) {
              bestScore = sc;
              matchedTmdbId = cand.id;
            }
          }
        } else {
          const results = await searchTmdbTv(v.query, tmdbToken, v.year);
          for (const cand of results) {
            const cYear = cand.first_air_date ? parseInt(cand.first_air_date.slice(0, 4), 10) : undefined;
            const sc = scoreMatchCandidate({
              queryTitle: group.title,
              queryYear: group.year,
              candidateTitles: [cand.name, cand.original_name],
              candidateYear: cYear,
              popularity: cand.popularity,
            });
            if (sc > bestScore) {
              bestScore = sc;
              matchedTmdbId = cand.id;
            }
          }
        }
        if (bestScore >= 0.92) break;
      }
    } catch {
      return buildLocalFallback('unmatched', 0);
    }
  }

  const status = override ? 'matched' : classifyMatchScore(bestScore);
  if (!matchedTmdbId || status === 'unmatched') {
    return buildLocalFallback('unmatched', bestScore);
  }

  if (targetKind === 'movie') {
    try {
      const det = await getTmdbMovieDetails(matchedTmdbId, tmdbToken);
      const titleId = `m:tmdb:${det.id}`;
      const people: PersonRecord[] = (det.credits?.cast || []).slice(0, 20).map((c, idx) => ({
        id: `${titleId}::${idx}`,
        titleId,
        order: idx,
        name: c.name,
        character: c.character,
        profilePath: tmdbProfileUrl(c.profile_path),
      }));
      const videos: VideoRecord[] = (det.videos?.results || [])
        .filter((v) => v.site === 'YouTube')
        .slice(0, 8)
        .map((v) => ({
          id: `${titleId}::${v.key}`,
          titleId,
          key: v.key,
          name: v.name,
          type: v.type,
        }));

      const titleRec: TitleRecord = {
        id: titleId,
        kind: 'movie',
        name: det.title,
        originalName: det.original_title,
        year: det.release_date ? parseInt(det.release_date.slice(0, 4), 10) : group.year,
        overview: det.overview,
        genres: (det.genres || []).map((g) => g.name),
        rating: det.vote_average ? Number(det.vote_average.toFixed(1)) : undefined,
        votes: det.vote_count,
        certification: extractMovieCertification(det),
        runtimeMin: det.runtime,
        poster: tmdbPosterUrl(det.poster_path, 'w342'),
        backdrop: tmdbBackdropUrl(det.backdrop_path, 'w1280'),
        status: det.status,
        firstAirDate: det.release_date,
        studios: (det.production_companies || []).slice(0, 4).map((c) => c.name),
        countries: (det.production_countries || []).map((c) => c.name),
        languages: (det.spoken_languages || []).map((l) => l.english_name || l.name || '').filter(Boolean),
        tmdbId: det.id,
        recommendationIds: (det.recommendations?.results || []).map((r) => `m:tmdb:${r.id}`),
        maxResolution: pickHighestResolution(allVersions),
        audioCodecs: Array.from(audioSet),
        videoCodecs: Array.from(videoSet),
        totalSize,
        addedAt: newestAddedAt,
        matchConfidence: status,
        normalizedKey: group.normalizedKey,
      };
      return { title: titleRec, episodesMeta: [], people, videos, matchStatus: status, matchScore: bestScore };
    } catch {
      return buildLocalFallback('unmatched', bestScore);
    }
  } else {
    try {
      const det = await getTmdbTvDetails(matchedTmdbId, tmdbToken);
      const titleId = `t:tmdb:${det.id}`;
      const people: PersonRecord[] = (det.aggregate_credits?.cast || []).slice(0, 20).map((c, idx) => ({
        id: `${titleId}::${idx}`,
        titleId,
        order: idx,
        name: c.name,
        character: c.roles?.[0]?.character,
        profilePath: tmdbProfileUrl(c.profile_path),
      }));
      const videos: VideoRecord[] = (det.videos?.results || [])
        .filter((v) => v.site === 'YouTube')
        .slice(0, 8)
        .map((v) => ({
          id: `${titleId}::${v.key}`,
          titleId,
          key: v.key,
          name: v.name,
          type: v.type,
        }));

      const episodesMeta: EpisodeMetaRecord[] = [];
      const seasonsToFetch = ownedSeasons.length > 0 ? ownedSeasons : [1];
      for (const sNum of seasonsToFetch) {
        try {
          const sDet = await getTmdbSeasonDetails(det.id, sNum, tmdbToken);
          for (const ep of sDet.episodes || []) {
            episodesMeta.push({
              id: `${titleId}::${sNum}::${ep.episode_number}`,
              titleId,
              season: sNum,
              episode: ep.episode_number,
              name: ep.name,
              overview: ep.overview,
              airDate: ep.air_date,
              runtime: ep.runtime,
              still: tmdbStillUrl(ep.still_path),
            });
          }
        } catch {
          // ignore unavailable season
        }
      }

      const titleRec: TitleRecord = {
        id: titleId,
        kind: override?.kind || group.kind,
        name: det.name,
        originalName: det.original_name,
        year: det.first_air_date ? parseInt(det.first_air_date.slice(0, 4), 10) : group.year,
        overview: det.overview,
        genres: (det.genres || []).map((g) => g.name),
        rating: det.vote_average ? Number(det.vote_average.toFixed(1)) : undefined,
        votes: det.vote_count,
        certification: extractTvCertification(det),
        runtimeMin: det.episode_run_time?.[0],
        poster: tmdbPosterUrl(det.poster_path, 'w342'),
        backdrop: tmdbBackdropUrl(det.backdrop_path, 'w1280'),
        seasonCount: det.number_of_seasons,
        episodeCount: det.number_of_episodes,
        ownedSeasons,
        status: det.status,
        firstAirDate: det.first_air_date,
        studios: (det.networks || []).map((n) => n.name),
        countries: (det.production_countries || []).map((c) => c.name),
        languages: (det.spoken_languages || []).map((l) => l.english_name || l.name || '').filter(Boolean),
        tmdbId: det.id,
        recommendationIds: (det.recommendations?.results || []).map((r) => `t:tmdb:${r.id}`),
        maxResolution: pickHighestResolution(allVersions),
        audioCodecs: Array.from(audioSet),
        videoCodecs: Array.from(videoSet),
        totalSize,
        addedAt: newestAddedAt,
        matchConfidence: status,
        normalizedKey: group.normalizedKey,
      };
      return { title: titleRec, episodesMeta, people, videos, matchStatus: status, matchScore: bestScore };
    } catch {
      return buildLocalFallback('unmatched', bestScore);
    }
  }
}

function toFileVersion(file: DriveFileRecord, parsed: ParsedMedia): FileVersion {
  const height = file.height;
  let resolution = parsed.tags.resolution;
  if (!resolution && height) {
    if (height >= 2000) resolution = '4K';
    else if (height >= 1350) resolution = '1440p';
    else if (height >= 1000) resolution = '1080p';
    else if (height >= 680) resolution = '720p';
    else resolution = 'SD';
  }
  return {
    fileId: file.targetId || file.id,
    name: file.name,
    path: file.path,
    resolution,
    source: parsed.tags.source,
    video: parsed.tags.video,
    audio: parsed.tags.audio,
    hdr: parsed.tags.hdr,
    size: file.size,
    durationMs: file.durationMs,
    part: parsed.part,
    group: parsed.group,
  };
}

function convertAbsoluteToSeasonEpisode(
  absEp: number,
  seasonCounts?: { seasonNumber: number; episodeCount: number }[]
): { season: number; episode: number } {
  if (!seasonCounts || seasonCounts.length === 0) {
    return { season: 1, episode: absEp };
  }
  let remaining = absEp;
  for (const s of seasonCounts) {
    if (remaining <= s.episodeCount) {
      return { season: s.seasonNumber, episode: remaining };
    }
    remaining -= s.episodeCount;
  }
  const last = seasonCounts[seasonCounts.length - 1];
  return { season: last.seasonNumber, episode: remaining };
}

function buildItemsForGroup(
  titleId: string,
  group: TitleGroup,
  matchStatus: MatchStatus,
  matchScore: number,
  tmdbSeasonCounts?: { seasonNumber: number; episodeCount: number }[]
): MediaItem[] {
  const bySlot = new Map<string, MediaItem>();

  for (const entry of group.entries) {
    const version = toFileVersion(entry.file, entry.parsed);
    const addedAt = new Date(entry.file.createdTime || Date.now()).getTime();

    let season = entry.parsed.season;
    let episode = entry.parsed.episode;

    if (entry.parsed.absoluteEpisode && tmdbSeasonCounts?.length) {
      const mapped = convertAbsoluteToSeasonEpisode(entry.parsed.absoluteEpisode, tmdbSeasonCounts);
      season = mapped.season;
      episode = mapped.episode;
    }

    const slotKey = group.isMovie
      ? `${titleId}::movie`
      : `${titleId}::${season ?? 1}::${episode ?? 0}`;

    const existing = bySlot.get(slotKey);
    if (existing) {
      existing.fileIds.push(version.fileId);
      existing.versions.push(version);
      existing.addedAt = Math.max(existing.addedAt, addedAt);
    } else {
      bySlot.set(slotKey, {
        id: slotKey,
        titleId,
        kind: group.kind,
        parsedTitle: group.title,
        parsedYear: group.year,
        normalizedKey: group.normalizedKey,
        season: group.isMovie ? undefined : season ?? 1,
        episode: group.isMovie ? undefined : episode,
        episodeEnd: entry.parsed.episodeEnd,
        absoluteEpisode: entry.parsed.absoluteEpisode,
        isSpecial: entry.parsed.isSpecial,
        fileIds: [version.fileId],
        versions: [version],
        matchStatus,
        matchScore,
        addedAt,
      });
    }
  }

  // Sort versions inside each item: parts ascending if multi-part, otherwise resolution descending
  for (const item of bySlot.values()) {
    item.versions.sort((a, b) => {
      if (a.part !== undefined && b.part !== undefined) return a.part - b.part;
      return (RES_RANK[b.resolution || ''] || 0) - (RES_RANK[a.resolution || ''] || 0) || b.size - a.size;
    });
  }

  return Array.from(bySlot.values());
}

/**
 * Runs a full Drive folder scan, diff, parse, TMDB/AniList match, and IndexedDB update.
 */
export async function runDriveScan(
  onProgress: (p: ScanProgressState) => void,
  signal?: AbortSignal
): Promise<{ totalFiles: number; totalTitles: number; needsMatch: number }> {
  const settings = await getSettings();
  if (!settings.rootFolderId) {
    throw new Error('No Google Drive folder selected yet.');
  }

  // Ensure token has at least 5 minutes left for scanning
  await ensureToken(300);

  const scanStartedAt = Date.now();
  const rootFolderId = settings.rootFolderId;

  // Resume interrupted queue if present
  const savedQueue = loadPendingQueue(rootFolderId);
  const queue: QueueNode[] = savedQueue ? [...savedQueue] : [{ folderId: rootFolderId, path: '' }];
  const visitedFolders = new Set<string>(queue.map((q) => q.folderId));

  const seenFiles: DriveFileRecord[] = [];
  let foldersScanned = 0;

  onProgress({
    active: true,
    stage: 'listing',
    foldersScanned: 0,
    filesFound: 0,
    matchedCount: 0,
    totalToMatch: 0,
    currentLabel: 'Connecting to Google Drive...',
  });

  // BFS folder traversal with 6 concurrent workers
  const activeWorkers = new Set<Promise<void>>();
  const CONCURRENCY = 6;

  const processNode = async (node: QueueNode) => {
    if (signal?.aborted) return;
    let pageToken: string | undefined;

    do {
      if (signal?.aborted) return;
      const res = await listFolderChildren(node.folderId, pageToken, signal);
      pageToken = res.nextPageToken;

      for (const f of res.files || []) {
        if (signal?.aborted) return;
        await handleDriveEntry(f, node.path);
      }
    } while (pageToken);

    foldersScanned++;
    savePendingQueue(rootFolderId, queue);
    onProgress({
      active: true,
      stage: 'listing',
      foldersScanned,
      filesFound: seenFiles.length,
      matchedCount: 0,
      totalToMatch: 0,
      currentLabel: node.path || settings.rootFolderName || 'Root folder',
    });
  };

  const handleDriveEntry = async (f: DriveApiFile, parentPath: string) => {
    const relPath = parentPath ? `${parentPath}/${f.name}` : f.name;

    // Resolve shortcut
    if (f.mimeType === SHORTCUT_MIME && f.shortcutDetails?.targetId) {
      const { targetId, targetMimeType } = f.shortcutDetails;
      if (targetMimeType === FOLDER_MIME) {
        if (!shouldSkipFolder(f.name) && !visitedFolders.has(targetId)) {
          visitedFolders.add(targetId);
          queue.push({ folderId: targetId, path: relPath });
        }
      } else if (isVideoFile(f.name) && !shouldSkipFile(f.name)) {
        try {
          const targetMeta = await getFileMetadata(targetId, signal);
          seenFiles.push({
            id: targetMeta.id,
            targetId: targetMeta.id,
            name: targetMeta.name || f.name,
            path: relPath,
            parentId: f.parents?.[0] || '',
            mime: targetMeta.mimeType || targetMimeType,
            size: Number(targetMeta.size || 0),
            md5: targetMeta.md5Checksum,
            createdTime: targetMeta.createdTime || f.createdTime || new Date().toISOString(),
            modifiedTime: targetMeta.modifiedTime || f.modifiedTime || new Date().toISOString(),
            width: targetMeta.videoMediaMetadata?.width,
            height: targetMeta.videoMediaMetadata?.height,
            durationMs: targetMeta.videoMediaMetadata?.durationMillis
              ? Number(targetMeta.videoMediaMetadata.durationMillis)
              : undefined,
            lastSeenScan: scanStartedAt,
          });
        } catch {
          // ignore inaccessible shortcut target
        }
      }
      return;
    }

    if (f.mimeType === FOLDER_MIME) {
      if (!shouldSkipFolder(f.name) && !visitedFolders.has(f.id)) {
        visitedFolders.add(f.id);
        queue.push({ folderId: f.id, path: relPath });
      }
      return;
    }

    if (shouldSkipFile(f.name)) return;

    const video = isVideoFile(f.name);
    const sub = isSubtitleFile(f.name);
    if (!video && !sub) return;

    seenFiles.push({
      id: f.id,
      name: f.name,
      path: relPath,
      parentId: f.parents?.[0] || '',
      mime: f.mimeType,
      size: Number(f.size || 0),
      md5: f.md5Checksum,
      createdTime: f.createdTime || new Date().toISOString(),
      modifiedTime: f.modifiedTime || new Date().toISOString(),
      width: f.videoMediaMetadata?.width,
      height: f.videoMediaMetadata?.height,
      durationMs: f.videoMediaMetadata?.durationMillis
        ? Number(f.videoMediaMetadata.durationMillis)
        : undefined,
      lastSeenScan: scanStartedAt,
      isSubtitle: sub,
    });
  };

  while (queue.length > 0 || activeWorkers.size > 0) {
    if (signal?.aborted) {
      savePendingQueue(rootFolderId, queue);
      onProgress({
        active: false,
        stage: 'cancelled',
        foldersScanned,
        filesFound: seenFiles.length,
        matchedCount: 0,
        totalToMatch: 0,
      });
      throw new DOMException('Scan cancelled', 'AbortError');
    }

    while (queue.length > 0 && activeWorkers.size < CONCURRENCY) {
      const next = queue.shift()!;
      const p = processNode(next).finally(() => activeWorkers.delete(p));
      activeWorkers.add(p);
    }

    if (activeWorkers.size > 0) {
      await Promise.race(activeWorkers);
    }
  }

  clearPendingQueue();

  // Stage 2: Parse & Group video files
  onProgress({
    active: true,
    stage: 'parsing',
    foldersScanned,
    filesFound: seenFiles.length,
    matchedCount: 0,
    totalToMatch: 0,
    currentLabel: `Parsing ${seenFiles.length} media files...`,
  });

  const videoFiles = seenFiles.filter((f) => !f.isSubtitle);
  const groupsMap = new Map<string, TitleGroup>();

  for (const file of videoFiles) {
    const parsed = parseMediaFile(file.path, file.name);
    const resolvedKind: MediaKind =
      parsed.kind === 'unclassified' ? (parsed.episode !== undefined ? 'tv' : 'movie') : parsed.kind;

    const yearKey = resolvedKind === 'movie' && parsed.year ? `|${parsed.year}` : '';
    const normKey = `${resolvedKind}|${parsed.normalizedTitle}${yearKey}`;

    const existing = groupsMap.get(normKey);
    if (existing) {
      existing.entries.push({ file, parsed });
      if (!existing.year && parsed.year) existing.year = parsed.year;
    } else {
      groupsMap.set(normKey, {
        normalizedKey: normKey,
        kind: resolvedKind,
        title: parsed.title,
        year: parsed.year,
        isMovie: Boolean(parsed.isMovie),
        fallbackFolderTitle: parsed.fallbackFolderTitle,
        entries: [{ file, parsed }],
      });
    }
  }

  const groups = Array.from(groupsMap.values());
  const overridesList = await db.overrides.toArray();
  const overrideMap = new Map(overridesList.map((o) => [o.key, o]));

  // Stage 3: Match against TMDB (concurrency 5) & AniList (sequential 1/sec)
  let matchedCount = 0;
  const totalToMatch = groups.length;

  onProgress({
    active: true,
    stage: 'matching',
    foldersScanned,
    filesFound: seenFiles.length,
    matchedCount: 0,
    totalToMatch,
    currentLabel: `Matching ${totalToMatch} unique titles...`,
  });

  const allTitles = new Map<string, TitleRecord>();
  const allItems: MediaItem[] = [];
  const allEpisodesMeta: EpisodeMetaRecord[] = [];
  const allPeople: PersonRecord[] = [];
  const allVideos: VideoRecord[] = [];

  const animeGroups = groups.filter((g) => g.kind === 'anime' && overrideMap.get(g.normalizedKey)?.externalSource !== 'tmdb');
  const tmdbGroups = groups.filter((g) => !(g.kind === 'anime' && overrideMap.get(g.normalizedKey)?.externalSource !== 'tmdb'));

  const handleGroupResult = (
    group: TitleGroup,
    res: Awaited<ReturnType<typeof matchAndHydrateGroup>>
  ) => {
    const titleId = res.title.id;
    const items = buildItemsForGroup(titleId, group, res.matchStatus, res.matchScore, res.tmdbSeasonCounts);
    allItems.push(...items);

    const existingTitle = allTitles.get(titleId);
    if (existingTitle) {
      // Merge multiple folders that matched the same TMDB/AniList series!
      const mergedSeasons = Array.from(
        new Set([...(existingTitle.ownedSeasons || []), ...(res.title.ownedSeasons || [])])
      ).sort((a, b) => a - b);
      existingTitle.ownedSeasons = mergedSeasons;
      existingTitle.ownedEpisodeCount = (existingTitle.ownedEpisodeCount || 0) + items.length;
      existingTitle.addedAt = Math.max(existingTitle.addedAt, res.title.addedAt);
      existingTitle.totalSize = (existingTitle.totalSize || 0) + (res.title.totalSize || 0);
    } else {
      res.title.ownedEpisodeCount = items.length;
      allTitles.set(titleId, res.title);
    }

    allEpisodesMeta.push(...res.episodesMeta);
    allPeople.push(...res.people);
    allVideos.push(...res.videos);

    matchedCount++;
    onProgress({
      active: true,
      stage: 'matching',
      foldersScanned,
      filesFound: seenFiles.length,
      matchedCount,
      totalToMatch,
      currentLabel: res.title.name,
    });
  };

  await Promise.all([
    runPool(
      tmdbGroups,
      5,
      async (group) => {
        if (signal?.aborted) return;
        const res = await matchAndHydrateGroup(group, settings.tmdbToken, overrideMap.get(group.normalizedKey));
        handleGroupResult(group, res);
      },
      signal
    ),
    runPool(
      animeGroups,
      1,
      async (group) => {
        if (signal?.aborted) return;
        const res = await matchAndHydrateGroup(group, settings.tmdbToken, overrideMap.get(group.normalizedKey));
        handleGroupResult(group, res);
      },
      signal
    ),
  ]);

  if (signal?.aborted) {
    throw new DOMException('Scan cancelled', 'AbortError');
  }

  // Stage 4: Persist cleanly in IndexedDB (removing disappeared Drive files & orphaned titles)
  onProgress({
    active: true,
    stage: 'saving',
    foldersScanned,
    filesFound: seenFiles.length,
    matchedCount,
    totalToMatch,
    currentLabel: 'Saving library to offline storage...',
  });

  const titlesArray = Array.from(allTitles.values());
  // Recompute exact ownedEpisodeCount per title
  const epCountByTitle = new Map<string, number>();
  for (const item of allItems) {
    epCountByTitle.set(item.titleId, (epCountByTitle.get(item.titleId) || 0) + 1);
  }
  for (const t of titlesArray) {
    t.ownedEpisodeCount = epCountByTitle.get(t.id) || 0;
  }

  // Deduplicate episodesMeta, people, videos by id
  const uniqueEpMeta = Array.from(new Map(allEpisodesMeta.map((e) => [e.id, e])).values());
  const uniquePeople = Array.from(new Map(allPeople.map((p) => [p.id, p])).values());
  const uniqueVideos = Array.from(new Map(allVideos.map((v) => [v.id, v])).values());

  await db.transaction(
    'rw',
    [db.files, db.items, db.titles, db.episodesMeta, db.people, db.videos],
    async () => {
      await Promise.all([
        db.files.clear(),
        db.items.clear(),
        db.titles.clear(),
        db.episodesMeta.clear(),
        db.people.clear(),
        db.videos.clear(),
      ]);

      // Write in batches of 500
      const batchPut = async <T>(table: { bulkPut: (rows: T[]) => Promise<unknown> }, rows: T[]) => {
        for (let i = 0; i < rows.length; i += 500) {
          await table.bulkPut(rows.slice(i, i + 500));
        }
      };

      await batchPut(db.files, seenFiles);
      await batchPut(db.titles, titlesArray);
      await batchPut(db.items, allItems);
      await batchPut(db.episodesMeta, uniqueEpMeta);
      await batchPut(db.people, uniquePeople);
      await batchPut(db.videos, uniqueVideos);
    }
  );

  await updateSettings({ lastScanAt: Date.now(), setupComplete: true });

  const needsMatch = titlesArray.filter(
    (t) => t.matchConfidence === 'unmatched' || t.matchConfidence === 'low_confidence'
  ).length;

  onProgress({
    active: false,
    stage: 'done',
    foldersScanned,
    filesFound: seenFiles.length,
    matchedCount,
    totalToMatch,
    currentLabel: `Indexed ${titlesArray.length} titles from ${videoFiles.length} video files`,
  });

  return {
    totalFiles: videoFiles.length,
    totalTitles: titlesArray.length,
    needsMatch,
  };
}

/**
 * Re-links a title (and all files sharing its normalizedKey) to a manually picked TMDB or AniList result.
 */
export async function applyManualOverride(params: {
  oldTitleId: string;
  normalizedKey: string;
  externalSource: 'tmdb' | 'anilist';
  externalId: number;
  kind: MediaKind;
}): Promise<string> {
  const settings = await getSettings();
  const override: OverrideRecord = {
    key: params.normalizedKey,
    titleId:
      params.externalSource === 'anilist'
        ? `a:anilist:${params.externalId}`
        : `${params.kind === 'movie' ? 'm' : 't'}:tmdb:${params.externalId}`,
    externalSource: params.externalSource,
    externalId: params.externalId,
    kind: params.kind,
    createdAt: Date.now(),
  };

  await db.overrides.put(override);

  // Collect all files linked to oldTitleId
  const oldItems = await db.items.where('titleId').equals(params.oldTitleId).toArray();
  const fileIds = Array.from(new Set(oldItems.flatMap((i) => i.fileIds)));
  const files = (await db.files.bulkGet(fileIds)).filter((f): f is DriveFileRecord => Boolean(f));

  if (files.length === 0) return params.oldTitleId;

  const entries: ParsedFileEntry[] = files.map((file) => ({
    file,
    parsed: parseMediaFile(file.path, file.name),
  }));

  const group: TitleGroup = {
    normalizedKey: params.normalizedKey,
    kind: params.kind,
    title: entries[0].parsed.title,
    year: entries[0].parsed.year,
    isMovie: params.kind === 'movie',
    fallbackFolderTitle: entries[0].parsed.fallbackFolderTitle,
    entries,
  };

  const hydrated = await matchAndHydrateGroup(group, settings.tmdbToken, override);
  const newItems = buildItemsForGroup(
    hydrated.title.id,
    group,
    'matched',
    1.1,
    hydrated.tmdbSeasonCounts
  );
  hydrated.title.ownedEpisodeCount = newItems.length;

  await db.transaction(
    'rw',
    [db.titles, db.items, db.episodesMeta, db.people, db.videos],
    async () => {
      if (params.oldTitleId !== hydrated.title.id) {
        await db.titles.delete(params.oldTitleId);
      }
      await db.items.where('titleId').equals(params.oldTitleId).delete();
      await db.episodesMeta.where('titleId').equals(params.oldTitleId).delete();
      await db.people.where('titleId').equals(params.oldTitleId).delete();
      await db.videos.where('titleId').equals(params.oldTitleId).delete();

      await db.titles.put(hydrated.title);
      await db.items.bulkPut(newItems);
      if (hydrated.episodesMeta.length) await db.episodesMeta.bulkPut(hydrated.episodesMeta);
      if (hydrated.people.length) await db.people.bulkPut(hydrated.people);
      if (hydrated.videos.length) await db.videos.bulkPut(hydrated.videos);
    }
  );

  return hydrated.title.id;
}

/**
 * Utility for Diagnostics / Phase 0 Spike S6: parses a Drive `tree` text dump and returns summary metrics.
 */
export function benchmarkFolderTreeText(treeText: string): {
  totalVideos: number;
  movies: number;
  tv: number;
  anime: number;
  unclassified: number;
  uniqueTitles: number;
  samples: { path: string; parsed: ParsedMedia }[];
} {
  const lines = treeText.split(/\r?\n/);
  const stack: string[] = [];
  let totalVideos = 0;
  let movies = 0;
  let tv = 0;
  let anime = 0;
  let unclassified = 0;
  const uniqueSet = new Set<string>();
  const samples: { path: string; parsed: ParsedMedia }[] = [];

  for (const rawLine of lines) {
    const match = rawLine.match(/^([│ ]*)[├└]── (.+)$/);
    if (!match) continue;
    const depth = Math.floor(match[1].length / 4);
    const name = match[2].trim();
    const isDir = name.endsWith('/');
    const cleanName = isDir ? name.slice(0, -1) : name;

    stack.length = depth;
    if (isDir) {
      stack[depth] = cleanName;
      continue;
    }

    if (stack.some((dir) => shouldSkipFolder(dir))) continue;
    if (!isVideoFile(cleanName) || shouldSkipFile(cleanName)) continue;

    const relPath = [...stack, cleanName].join('/');
    const parsed = parseMediaFile(relPath, cleanName);
    totalVideos++;

    if (parsed.kind === 'movie') movies++;
    else if (parsed.kind === 'tv') tv++;
    else if (parsed.kind === 'anime') anime++;
    else unclassified++;

    const key = `${parsed.kind}|${normalizeTitle(parsed.title)}|${parsed.kind === 'movie' ? parsed.year || '' : ''}`;
    uniqueSet.add(key);

    if (samples.length < 40) {
      samples.push({ path: relPath, parsed });
    }
  }

  return {
    totalVideos,
    movies,
    tv,
    anime,
    unclassified,
    uniqueTitles: uniqueSet.size,
    samples,
  };
}
