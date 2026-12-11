import { getCachedJson, setCachedJson } from '../db/schema';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const IMAGE_BASE = 'https://image.tmdb.org/t/p';
const TTL_30_DAYS = 30 * 24 * 60 * 60 * 1000;

export function tmdbPosterUrl(path?: string | null, size: 'w342' | 'w500' = 'w342'): string | undefined {
  if (!path) return undefined;
  return `${IMAGE_BASE}/${size}${path}`;
}

export function tmdbBackdropUrl(path?: string | null, size: 'w1280' | 'w780' = 'w1280'): string | undefined {
  if (!path) return undefined;
  return `${IMAGE_BASE}/${size}${path}`;
}

export function tmdbStillUrl(path?: string | null): string | undefined {
  if (!path) return undefined;
  return `${IMAGE_BASE}/w300${path}`;
}

export function tmdbProfileUrl(path?: string | null): string | undefined {
  if (!path) return undefined;
  return `${IMAGE_BASE}/w185${path}`;
}

function isV4Token(token: string): boolean {
  return token.trim().length > 45 || token.trim().includes('.');
}

async function tmdbFetch<T>(
  endpoint: string,
  token: string,
  params: Record<string, string> = {},
  useCache = true
): Promise<T> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    throw new Error('TMDB API token is not configured.');
  }

  const url = new URL(`${TMDB_BASE}${endpoint}`);
  const headers: Record<string, string> = { Accept: 'application/json' };

  if (isV4Token(cleanToken)) {
    headers.Authorization = `Bearer ${cleanToken}`;
  } else {
    url.searchParams.set('api_key', cleanToken);
  }

  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v);
  }

  const cacheKey = `tmdb:${endpoint}?${new URLSearchParams(params).toString()}`;
  if (useCache) {
    const cached = await getCachedJson<T>(cacheKey, TTL_30_DAYS);
    if (cached) return cached;
  }

  const res = await fetch(url.toString(), { headers });
  if (!res.ok) {
    throw new Error(`TMDB request failed (${res.status})`);
  }
  const data = (await res.json()) as T;
  if (useCache) {
    await setCachedJson(cacheKey, data);
  }
  return data;
}

export async function testTmdbToken(token: string): Promise<{ ok: boolean; message: string }> {
  try {
    await tmdbFetch('/configuration', token, {}, false);
    return { ok: true, message: 'TMDB token verified.' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Invalid TMDB token.',
    };
  }
}

export interface TmdbSearchMovieResult {
  id: number;
  title: string;
  original_title?: string;
  release_date?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
}

export interface TmdbSearchTvResult {
  id: number;
  name: string;
  original_name?: string;
  first_air_date?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
}

export async function searchTmdbMovies(
  query: string,
  token: string,
  year?: number
): Promise<TmdbSearchMovieResult[]> {
  const params: Record<string, string> = { query, include_adult: 'false' };
  if (year) params.year = String(year);
  const res = await tmdbFetch<{ results: TmdbSearchMovieResult[] }>('/search/movie', token, params);
  return res.results || [];
}

export async function searchTmdbTv(
  query: string,
  token: string,
  year?: number
): Promise<TmdbSearchTvResult[]> {
  const params: Record<string, string> = { query, include_adult: 'false' };
  if (year) params.first_air_date_year = String(year);
  const res = await tmdbFetch<{ results: TmdbSearchTvResult[] }>('/search/tv', token, params);
  return res.results || [];
}

export interface TmdbMovieDetails {
  id: number;
  title: string;
  original_title?: string;
  release_date?: string;
  overview?: string;
  runtime?: number;
  status?: string;
  vote_average?: number;
  vote_count?: number;
  poster_path?: string | null;
  backdrop_path?: string | null;
  genres?: { id: number; name: string }[];
  production_companies?: { name: string }[];
  production_countries?: { name: string }[];
  spoken_languages?: { english_name?: string; name?: string }[];
  credits?: {
    cast?: { id: number; name: string; character?: string; profile_path?: string | null; order?: number }[];
  };
  videos?: {
    results?: { key: string; name: string; site: string; type: string }[];
  };
  release_dates?: {
    results?: {
      iso_3166_1: string;
      release_dates: { certification?: string }[];
    }[];
  };
  recommendations?: {
    results?: { id: number }[];
  };
}

export interface TmdbTvDetails {
  id: number;
  name: string;
  original_name?: string;
  first_air_date?: string;
  overview?: string;
  episode_run_time?: number[];
  number_of_seasons?: number;
  number_of_episodes?: number;
  status?: string;
  vote_average?: number;
  vote_count?: number;
  poster_path?: string | null;
  backdrop_path?: string | null;
  genres?: { id: number; name: string }[];
  networks?: { name: string }[];
  production_countries?: { name: string }[];
  spoken_languages?: { english_name?: string; name?: string }[];
  seasons?: { season_number: number; episode_count: number; air_date?: string }[];
  aggregate_credits?: {
    cast?: {
      id: number;
      name: string;
      roles?: { character?: string }[];
      profile_path?: string | null;
      order?: number;
    }[];
  };
  videos?: {
    results?: { key: string; name: string; site: string; type: string }[];
  };
  content_ratings?: {
    results?: { iso_3166_1: string; rating?: string }[];
  };
  recommendations?: {
    results?: { id: number }[];
  };
}

export interface TmdbSeasonDetails {
  season_number: number;
  episodes?: {
    episode_number: number;
    name: string;
    overview?: string;
    air_date?: string;
    runtime?: number;
    still_path?: string | null;
  }[];
}

export async function getTmdbMovieDetails(id: number, token: string): Promise<TmdbMovieDetails> {
  return tmdbFetch<TmdbMovieDetails>(`/movie/${id}`, token, {
    append_to_response: 'credits,videos,release_dates,recommendations',
  });
}

export async function getTmdbTvDetails(id: number, token: string): Promise<TmdbTvDetails> {
  return tmdbFetch<TmdbTvDetails>(`/tv/${id}`, token, {
    append_to_response: 'aggregate_credits,videos,content_ratings,recommendations',
  });
}

export async function getTmdbSeasonDetails(
  tvId: number,
  seasonNumber: number,
  token: string
): Promise<TmdbSeasonDetails> {
  return tmdbFetch<TmdbSeasonDetails>(`/tv/${tvId}/season/${seasonNumber}`, token);
}

export function extractMovieCertification(details: TmdbMovieDetails): string | undefined {
  const list = details.release_dates?.results || [];
  const preferred = list.find((r) => r.iso_3166_1 === 'US') || list.find((r) => r.iso_3166_1 === 'IN') || list[0];
  return preferred?.release_dates?.find((d) => d.certification)?.certification || undefined;
}

export function extractTvCertification(details: TmdbTvDetails): string | undefined {
  const list = details.content_ratings?.results || [];
  const preferred = list.find((r) => r.iso_3166_1 === 'US') || list.find((r) => r.iso_3166_1 === 'IN') || list[0];
  return preferred?.rating || undefined;
}
