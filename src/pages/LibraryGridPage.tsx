import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { SlidersHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { db } from '../db/schema';
import { useAppStore } from '../state/store';
import { MediaKind, SortOption, UserStateRecord } from '../types';
import { FilterSheet } from '../ui/FilterSheet';
import { VirtualPosterGrid } from '../ui/VirtualPosterGrid';

export type GridMode = MediaKind | 'recent' | 'favorites' | 'watchlist';

interface LibraryGridPageProps {
  mode: GridMode;
}

const MODE_LABELS: Record<GridMode, { heading: string; subtitlePrefix: string }> = {
  movie: { heading: 'Movies', subtitlePrefix: 'Movies' },
  tv: { heading: 'TV Shows', subtitlePrefix: 'TV Shows' },
  anime: { heading: 'Anime', subtitlePrefix: 'Anime' },
  recent: { heading: 'Recently Added', subtitlePrefix: 'All titles' },
  favorites: { heading: 'Favorites', subtitlePrefix: 'Saved favorites' },
  watchlist: { heading: 'Watchlist', subtitlePrefix: 'Saved to watch' },
};

const SORT_TABS: { id: SortOption; label: string; hideForMovies?: boolean }[] = [
  { id: 'recent', label: 'Recently added' },
  { id: 'az', label: 'A–Z' },
  { id: 'year_desc', label: 'Year (newest)' },
  { id: 'year_asc', label: 'Year (oldest)' },
  { id: 'rating', label: 'Rating' },
  { id: 'episodes', label: 'Most episodes', hideForMovies: true },
];

export const LibraryGridPage: React.FC<LibraryGridPageProps> = ({ mode }) => {
  const navigate = useNavigate();
  const sortBy = useAppStore((s) => s.sortBy);
  const setSortBy = useAppStore((s) => s.setSortBy);
  const filters = useAppStore((s) => s.filters);
  const setFilters = useAppStore((s) => s.setFilters);
  const resetFilters = useAppStore((s) => s.resetFilters);

  const [filterOpen, setFilterOpen] = useState(false);

  const allTitles = useLiveQuery(() => db.titles.toArray(), []);
  const userStates = useLiveQuery(() => db.userState.toArray(), []);

  const { userStateMap, watchedCountMap, baseTitles, filteredTitles } = useMemo(() => {
    const uMap = new Map<string, UserStateRecord>();
    const wMap = new Map<string, number>();

    for (const st of userStates || []) {
      if (!st.itemId) uMap.set(st.titleId, st);
      else if (st.watched) wMap.set(st.titleId, (wMap.get(st.titleId) || 0) + 1);
    }

    const base = (allTitles || []).filter((t) => {
      if (mode === 'movie' || mode === 'tv' || mode === 'anime') return t.kind === mode;
      if (mode === 'favorites') return Boolean(uMap.get(t.id)?.favorite);
      if (mode === 'watchlist') return Boolean(uMap.get(t.id)?.watchlist);
      return true;
    });

    const filtered = base.filter((t) => {
      if (filters.genres.length > 0 && !filters.genres.some((g) => t.genres.includes(g))) {
        return false;
      }
      if (filters.yearMin && (!t.year || t.year < filters.yearMin)) return false;
      if (filters.yearMax && (!t.year || t.year > filters.yearMax)) return false;
      if (
        filters.resolutions.length > 0 &&
        (!t.maxResolution || !filters.resolutions.includes(t.maxResolution))
      ) {
        return false;
      }
      if (
        filters.audio.length > 0 &&
        !filters.audio.some((a) => (t.audioCodecs || []).includes(a))
      ) {
        return false;
      }
      if (
        filters.videoCodecs.length > 0 &&
        !filters.videoCodecs.some((v) => (t.videoCodecs || []).includes(v))
      ) {
        return false;
      }
      if (filters.minRating && (!t.rating || t.rating < filters.minRating)) return false;
      if (filters.favoritesOnly && !uMap.get(t.id)?.favorite) return false;
      if (filters.unwatchedOnly) {
        const owned = t.ownedEpisodeCount || 1;
        const watched = wMap.get(t.id) || 0;
        const fullyWatched = owned > 1 ? watched >= owned : Boolean(uMap.get(t.id)?.watched);
        if (fullyWatched) return false;
      }
      return true;
    });

    const effectiveSort: SortOption = mode === 'recent' ? 'recent' : sortBy;

    filtered.sort((a, b) => {
      switch (effectiveSort) {
        case 'az':
          return a.name.localeCompare(b.name);
        case 'year_desc':
          return (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name);
        case 'year_asc':
          return (a.year || 9999) - (b.year || 9999) || a.name.localeCompare(b.name);
        case 'rating':
          return (b.rating || 0) - (a.rating || 0) || (b.votes || 0) - (a.votes || 0);
        case 'episodes':
          return (b.ownedEpisodeCount || 0) - (a.ownedEpisodeCount || 0);
        case 'recent':
        default:
          return b.addedAt - a.addedAt;
      }
    });

    return {
      userStateMap: uMap,
      watchedCountMap: wMap,
      baseTitles: base,
      filteredTitles: filtered,
    };
  }, [allTitles, userStates, mode, filters, sortBy]);

  const activeFilterCount =
    filters.genres.length +
    filters.resolutions.length +
    filters.audio.length +
    filters.videoCodecs.length +
    (filters.yearMin ? 1 : 0) +
    (filters.yearMax ? 1 : 0) +
    (filters.minRating ? 1 : 0) +
    (filters.unwatchedOnly ? 1 : 0) +
    (filters.favoritesOnly ? 1 : 0);

  const meta = MODE_LABELS[mode];

  if (allTitles === undefined) {
    return (
      <div className="px-5 md:px-10 py-8 space-y-6">
        <div className="h-10 w-48 rounded-lg bg-[#0E131F] animate-pulse" />
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="aspect-[2/3] rounded-xl bg-[#0E131F] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="px-5 md:px-10 py-6 md:py-8">
      {/* Page Title & Count */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-white">
            {meta.heading}
          </h1>
          <p className="mt-1 text-sm text-slate-400 tabular-nums">
            {meta.subtitlePrefix}, {filteredTitles.length}{' '}
            {filteredTitles.length === 1 ? 'title' : 'titles'}
            {activeFilterCount > 0 ? ` (filtered from ${baseTitles.length})` : ''}
          </p>
        </div>

        {/* Filter Drawer Trigger */}
        <button
          type="button"
          onClick={() => setFilterOpen(true)}
          className={`self-start sm:self-auto min-h-[42px] px-4 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeFilterCount > 0
              ? 'bg-amber-400/15 border-amber-400/50 text-amber-300'
              : 'bg-[#0E131F] border-white/10 text-slate-200 hover:bg-[#151C2C]'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>Filters</span>
          {activeFilterCount > 0 && (
            <span className="font-mono text-amber-300 tabular-nums">({activeFilterCount})</span>
          )}
        </button>
      </div>

      {/* Sort Segmented Bar */}
      {mode !== 'recent' && (
        <div className="mb-6 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {SORT_TABS.filter((tab) => !(mode === 'movie' && tab.hideForMovies)).map((tab) => {
            const active = sortBy === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSortBy(tab.id)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#172033] text-white border border-white/12'
                    : 'bg-transparent text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                {active && <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Grid or Empty State */}
      {filteredTitles.length === 0 ? (
        <div className="py-20 text-center max-w-md mx-auto">
          <p className="font-display text-lg font-semibold text-white">
            {baseTitles.length === 0 ? `No ${meta.heading.toLowerCase()} yet` : 'No matching titles'}
          </p>
          <p className="mt-2 text-sm text-slate-400">
            {baseTitles.length === 0
              ? mode === 'favorites' || mode === 'watchlist'
                ? 'Tap the star or bookmark button on any title to save it here.'
                : 'Scan your Google Drive folder to populate this section.'
              : 'Try adjusting or resetting your active library filters.'}
          </p>
          <div className="mt-5">
            {activeFilterCount > 0 ? (
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-[44px] px-5 rounded-xl bg-white text-[#080B12] text-sm font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Reset Filters
              </button>
            ) : baseTitles.length === 0 && mode !== 'favorites' && mode !== 'watchlist' ? (
              <button
                type="button"
                onClick={() => navigate('/setup')}
                className="min-h-[44px] px-5 rounded-xl bg-white text-[#080B12] text-sm font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Open Setup
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <VirtualPosterGrid
          titles={filteredTitles}
          userStateMap={userStateMap}
          watchedCountMap={watchedCountMap}
        />
      )}

      <FilterSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        titles={baseTitles}
        filters={filters}
        onChange={setFilters}
        onReset={resetFilters}
      />
    </div>
  );
};
