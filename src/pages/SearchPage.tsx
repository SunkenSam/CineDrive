import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Search as SearchIcon, X } from 'lucide-react';
import { db } from '../db/schema';
import { searchLibrary } from '../search/searchIndex';
import { TitleRecord, UserStateRecord } from '../types';
import { PosterCard } from '../ui/PosterCard';

export const SearchPage: React.FC = () => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TitleRecord[]>([]);
  const [searching, setSearching] = useState(false);

  const userStates = useLiveQuery(() => db.userState.toArray(), []);
  const totalCount = useLiveQuery(() => db.titles.count(), [], 0);

  const stateMap = new Map<string, UserStateRecord>();
  const watchedCountMap = new Map<string, number>();
  for (const st of userStates || []) {
    if (!st.itemId) stateMap.set(st.titleId, st);
    else if (st.watched) watchedCountMap.set(st.titleId, (watchedCountMap.get(st.titleId) || 0) + 1);
  }

  // 150ms debounced local MiniSearch over title, original title, genres, and cast
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSearching(false);
      return;
    }

    setSearching(true);
    const timer = window.setTimeout(async () => {
      const hits = await searchLibrary(trimmed);
      setResults(hits);
      setSearching(false);
    }, 150);

    return () => window.clearTimeout(timer);
  }, [query]);

  const movies = results.filter((r) => r.kind === 'movie');
  const tv = results.filter((r) => r.kind === 'tv');
  const anime = results.filter((r) => r.kind === 'anime');

  return (
    <div className="px-5 md:px-10 py-6 md:py-8 max-w-7xl">
      <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-white">
        Search Library
      </h1>
      <p className="mt-1 text-sm text-slate-400 tabular-nums">
        Instant offline search across {totalCount} titles, original names, and cast in your Drive.
      </p>

      {/* Search Input */}
      <div className="mt-6 relative max-w-2xl">
        <SearchIcon className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search movies, TV shows, anime, or cast..."
          className="w-full h-13 pl-12 pr-12 rounded-2xl bg-[#0E131F] border border-white/12 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Results Grouped by Movies, TV, Anime */}
      <div className="mt-8 space-y-10">
        {!query.trim() ? (
          <p className="text-sm text-slate-500">
            Start typing a movie title, show, anime, director, or actor from your indexed library.
          </p>
        ) : searching ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="aspect-[2/3] rounded-xl bg-[#0E131F] animate-pulse" />
            ))}
          </div>
        ) : results.length === 0 ? (
          <div className="py-12">
            <p className="font-display text-lg font-semibold text-white">No titles found</p>
            <p className="mt-1 text-sm text-slate-400">
              No movies, TV shows, or anime in your Drive matched &ldquo;{query}&rdquo;.
            </p>
          </div>
        ) : (
          <>
            {movies.length > 0 && (
              <section>
                <h2 className="font-display text-lg font-semibold text-white mb-4">
                  Movies ({movies.length})
                </h2>
                <div
                  className="grid gap-4 md:gap-[18px]"
                  style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(144px, 1fr))' }}
                >
                  {movies.map((t) => (
                    <PosterCard
                      key={t.id}
                      title={t}
                      userState={stateMap.get(t.id)}
                      watchedEpisodesCount={watchedCountMap.get(t.id) || 0}
                    />
                  ))}
                </div>
              </section>
            )}

            {tv.length > 0 && (
              <section>
                <h2 className="font-display text-lg font-semibold text-white mb-4">
                  TV Shows ({tv.length})
                </h2>
                <div
                  className="grid gap-4 md:gap-[18px]"
                  style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(144px, 1fr))' }}
                >
                  {tv.map((t) => (
                    <PosterCard
                      key={t.id}
                      title={t}
                      userState={stateMap.get(t.id)}
                      watchedEpisodesCount={watchedCountMap.get(t.id) || 0}
                    />
                  ))}
                </div>
              </section>
            )}

            {anime.length > 0 && (
              <section>
                <h2 className="font-display text-lg font-semibold text-white mb-4">
                  Anime ({anime.length})
                </h2>
                <div
                  className="grid gap-4 md:gap-[18px]"
                  style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(144px, 1fr))' }}
                >
                  {anime.map((t) => (
                    <PosterCard
                      key={t.id}
                      title={t}
                      userState={stateMap.get(t.id)}
                      watchedEpisodesCount={watchedCountMap.get(t.id) || 0}
                    />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};
