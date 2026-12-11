export type MediaKind = 'movie' | 'tv' | 'anime';
export type ParsedKind = MediaKind | 'unclassified';

export interface DriveFileRecord {
  id: string;
  targetId?: string;
  name: string;
  path: string; // e.g. "Anime/Attack on Titan/S01/ep01.mkv"
  parentId: string;
  mime: string;
  size: number;
  md5?: string;
  createdTime: string;
  modifiedTime: string;
  width?: number;
  height?: number;
  durationMs?: number;
  lastSeenScan: number;
  isSubtitle?: boolean;
}

export interface MediaTags {
  resolution?: '4K' | '1440p' | '1080p' | '720p' | 'SD';
  source?: string;
  video?: string;
  audio: string[];
  hdr?: string;
}

export interface ParsedMedia {
  kind: ParsedKind;
  title: string;
  normalizedTitle: string;
  year?: number;
  season?: number;
  episode?: number;
  episodeEnd?: number;
  absoluteEpisode?: number;
  isSpecial?: boolean;
  isMovie?: boolean;
  part?: number;
  tags: MediaTags;
  group?: string;
  confidence: number;
  fallbackFolderTitle?: string;
}

export interface FileVersion {
  fileId: string;
  name: string;
  path: string;
  resolution?: string;
  source?: string;
  video?: string;
  audio: string[];
  hdr?: string;
  size: number;
  durationMs?: number;
  part?: number;
  group?: string;
}

export type MatchStatus = 'matched' | 'low_confidence' | 'unmatched';

export interface MediaItem {
  id: string; // generated stable key: `${titleId}::${season ?? 0}::${episode ?? 0}` or `unmatched::${fileId}`
  titleId: string;
  kind: ParsedKind;
  parsedTitle: string;
  parsedYear?: number;
  normalizedKey: string; // used for overrides
  season?: number;
  episode?: number;
  episodeEnd?: number;
  absoluteEpisode?: number;
  isSpecial?: boolean;
  fileIds: string[];
  versions: FileVersion[];
  matchStatus: MatchStatus;
  matchScore?: number;
  addedAt: number;
}

export interface TitleRecord {
  id: string; // m:tmdb:ID, t:tmdb:ID, a:anilist:ID, or local:slug
  kind: MediaKind;
  name: string;
  originalName?: string;
  year?: number;
  overview?: string;
  genres: string[];
  rating?: number; // 0-10 scale
  votes?: number;
  certification?: string;
  runtimeMin?: number;
  poster?: string; // full URL
  backdrop?: string; // full URL
  seasonCount?: number;
  episodeCount?: number;
  ownedEpisodeCount?: number;
  ownedSeasons?: number[];
  status?: string;
  firstAirDate?: string;
  studios?: string[];
  countries?: string[];
  languages?: string[];
  tmdbId?: number;
  anilistId?: number;
  recommendationIds?: string[]; // IDs of similar titles in TMDB/AniList
  maxResolution?: string;
  audioCodecs?: string[];
  videoCodecs?: string[];
  totalSize?: number;
  addedAt: number;
  matchConfidence?: MatchStatus;
  normalizedKey?: string;
}

export interface EpisodeMetaRecord {
  id: string; // `${titleId}::${season}::${episode}`
  titleId: string;
  season: number;
  episode: number;
  name: string;
  overview?: string;
  airDate?: string;
  runtime?: number;
  still?: string;
}

export interface PersonRecord {
  id: string; // `${titleId}::${order}`
  titleId: string;
  order: number;
  name: string;
  character?: string;
  profilePath?: string;
}

export interface VideoRecord {
  id: string; // `${titleId}::${key}`
  titleId: string;
  key: string;
  name: string;
  type: string;
}

export interface OverrideRecord {
  key: string; // normalizedTitle|year or folder path
  titleId: string;
  externalSource: 'tmdb' | 'anilist';
  externalId: number;
  kind: MediaKind;
  createdAt: number;
}

export interface UserStateRecord {
  id: string; // titleId for title-level flags, or itemId for episode watched
  titleId: string;
  itemId?: string;
  favorite?: boolean;
  watchlist?: boolean;
  watched?: boolean;
  lastPlayedAt?: number;
  playCount?: number;
  preferredVersionFileId?: string;
}

export interface AppSettings {
  id: 'main';
  rootFolderId?: string;
  rootFolderName?: string;
  tmdbToken?: string;
  preferredPlayer?: string;
  lastScanAt?: number;
  customClientId?: string;
  setupComplete?: boolean;
}

export interface CacheRecord {
  key: string;
  json: unknown;
  fetchedAt: number;
}

export type SortOption =
  | 'recent'
  | 'az'
  | 'year_desc'
  | 'year_asc'
  | 'rating'
  | 'episodes';

export interface LibraryFilters {
  genres: string[];
  yearMin?: number;
  yearMax?: number;
  resolutions: string[];
  audio: string[];
  videoCodecs: string[];
  minRating?: number;
  unwatchedOnly: boolean;
  favoritesOnly: boolean;
}

export interface ScanProgressState {
  active: boolean;
  stage: 'idle' | 'listing' | 'parsing' | 'matching' | 'saving' | 'done' | 'error' | 'cancelled';
  foldersScanned: number;
  filesFound: number;
  matchedCount: number;
  totalToMatch: number;
  currentLabel?: string;
  error?: string;
}

export interface WatchPromptState {
  titleId: string;
  itemId: string;
  label: string; // e.g. "S01 · E03" or movie title
  startedAt: number;
}
