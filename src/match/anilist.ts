import { getCachedJson, setCachedJson } from '../db/schema';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const TTL_7_DAYS = 7 * 24 * 60 * 60 * 1000;

let lastAniListRequestAt = 0;

async function throttleAniList(): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, 1050 - (now - lastAniListRequestAt));
  if (wait > 0) {
    await new Promise((r) => setTimeout(r, wait));
  }
  lastAniListRequestAt = Date.now();
}

export interface AniListMedia {
  id: number;
  title: {
    romaji?: string;
    english?: string;
    native?: string;
  };
  synonyms?: string[];
  coverImage?: {
    extraLarge?: string;
    large?: string;
    color?: string;
  };
  bannerImage?: string;
  format?: string;
  episodes?: number;
  duration?: number;
  season?: string;
  seasonYear?: number;
  status?: string;
  description?: string;
  genres?: string[];
  meanScore?: number;
  popularity?: number;
  trailer?: {
    id?: string;
    site?: string;
  };
  studios?: {
    nodes?: { name: string }[];
  };
  characters?: {
    edges?: {
      node?: { name?: { full?: string }; image?: { medium?: string } };
      voiceActors?: { name?: { full?: string }; image?: { medium?: string } }[];
    }[];
  };
  recommendations?: {
    nodes?: { mediaRecommendation?: { id: number } }[];
  };
  relations?: {
    edges?: {
      relationType: string;
      node: {
        id: number;
        format?: string;
        title?: { romaji?: string; english?: string };
      };
    }[];
  };
}

const SEARCH_QUERY = `
query ($search: String) {
  Page(page: 1, perPage: 8) {
    media(search: $search, type: ANIME, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
      id
      title { romaji english native }
      synonyms
      coverImage { extraLarge large color }
      bannerImage
      format
      episodes
      duration
      season
      seasonYear
      status
      description(asHtml: false)
      genres
      meanScore
      popularity
      trailer { id site }
      studios(isMain: true) { nodes { name } }
      characters(page: 1, perPage: 16, sort: [ROLE, RELEVANCE]) {
        edges {
          node { name { full } image { medium } }
          voiceActors(language: JAPANESE) { name { full } image { medium } }
        }
      }
      recommendations(page: 1, perPage: 10, sort: [RATING_DESC]) {
        nodes { mediaRecommendation { id } }
      }
      relations {
        edges {
          relationType
          node { id format title { romaji english } }
        }
      }
    }
  }
}
`;

const BY_ID_QUERY = `
query ($id: Int) {
  Media(id: $id, type: ANIME) {
    id
    title { romaji english native }
    synonyms
    coverImage { extraLarge large color }
    bannerImage
    format
    episodes
    duration
    season
    seasonYear
    status
    description(asHtml: false)
    genres
    meanScore
    popularity
    trailer { id site }
    studios(isMain: true) { nodes { name } }
    characters(page: 1, perPage: 16, sort: [ROLE, RELEVANCE]) {
      edges {
        node { name { full } image { medium } }
        voiceActors(language: JAPANESE) { name { full } image { medium } }
      }
    }
    recommendations(page: 1, perPage: 10, sort: [RATING_DESC]) {
      nodes { mediaRecommendation { id } }
    }
    relations {
      edges {
        relationType
        node { id format title { romaji english } }
      }
    }
  }
}
`;

async function queryAniList<T>(cacheKey: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const cached = await getCachedJson<T>(cacheKey, TTL_7_DAYS);
  if (cached) return cached;

  await throttleAniList();

  const res = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    throw new Error(`AniList request failed (${res.status})`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(json.errors[0].message || 'AniList GraphQL error');
  }

  await setCachedJson(cacheKey, json.data);
  return json.data as T;
}

export async function searchAniList(search: string): Promise<AniListMedia[]> {
  const data = await queryAniList<{ Page: { media: AniListMedia[] } }>(
    `anilist:search:${search.toLowerCase().trim()}`,
    SEARCH_QUERY,
    { search }
  );
  return data.Page?.media || [];
}

export async function getAniListById(id: number): Promise<AniListMedia | null> {
  const data = await queryAniList<{ Media: AniListMedia }>(
    `anilist:id:${id}`,
    BY_ID_QUERY,
    { id }
  );
  return data.Media || null;
}

/**
 * Walks PREQUEL edges backwards to find Season 1 root of a TV anime series,
 * so multi-season anime group under one unified series entry in the library.
 */
export async function resolveAniListSeriesRoot(media: AniListMedia): Promise<AniListMedia> {
  if (media.format === 'MOVIE') return media;

  let current = media;
  const visited = new Set<number>([current.id]);

  for (let depth = 0; depth < 6; depth++) {
    const prequelEdge = current.relations?.edges?.find(
      (e) =>
        e.relationType === 'PREQUEL' &&
        (e.node.format === 'TV' || e.node.format === 'TV_SHORT' || e.node.format === 'ONA') &&
        !visited.has(e.node.id)
    );
    if (!prequelEdge) break;
    visited.add(prequelEdge.node.id);
    try {
      const prev = await getAniListById(prequelEdge.node.id);
      if (!prev) break;
      current = prev;
    } catch {
      break;
    }
  }
  return current;
}

export function cleanAniListDescription(desc?: string): string {
  if (!desc) return '';
  return desc
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[^>]+(>|$)/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}
