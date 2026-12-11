import React, { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ChevronRight,
  FolderOpen,
  Info,
  Play,
  RefreshCw,
  Shuffle,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../db/schema';
import { useAppStore } from '../state/store';
import { MediaItem, TitleRecord, UserStateRecord } from '../types';
import { PosterCard } from '../ui/PosterCard';
import { formatEpisodeCode, formatRuntime } from '../utils/format';

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const openPlaySheet = useAppStore((s) => s.openPlaySheet);
  const startScan = useAppStore((s) => s.startScan);
  const scan = useAppStore((s) => s.scan);
  const pushToast = useAppStore((s) => s.pushToast);

  const titles = useLiveQuery(() => db.titles.toArray(), []);
  const items = useLiveQuery(() => db.items.toArray(), []);
  const userStates = useLiveQuery(() => db.userState.toArray(), []);
  const settings = useLiveQuery(() => db.settings.get('main'), []);

  const data = useMemo(() => {
    if (!titles || !items || !userStates) return null;

    const stateMap = new Map<string, UserStateRecord>();
    const watchedCountMap = new Map<string, number>();
    const watchedItemIds = new Set<string>();

    for (const st of userStates) {
      if (!st.itemId) {
        stateMap.set(st.titleId, st);
      } else if (st.watched) {
        watchedItemIds.add(st.itemId);
        watchedCountMap.set(st.titleId, (watchedCountMap.get(st.titleId) || 0) + 1);
      }
    }

    const itemsByTitle = new Map<string, MediaItem[]>();
    for (const it of items) {
      const list = itemsByTitle.get(it.titleId) || [];
      list.push(it);
      itemsByTitle.set(it.titleId, list);
    }
    for (const list of itemsByTitle.values()) {
      list.sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0));
    }

    const recentlyAdded = [...titles].sort((a, b) => b.addedAt - a.addedAt);
    const heroTitle =
      recentlyAdded.find((t) => Boolean(t.backdrop && t.overview)) ||
      recentlyAdded[0];

    // Continue watching: series with >= 1 watched or played episode and an unwatched episode left
    const continueWatching: { title: TitleRecord; nextItem: MediaItem; lastPlayedAt: number }[] = [];
    for (const title of titles) {
      const tItems = itemsByTitle.get(title.id) || [];
      if (tItems.length <= 1) continue;
      const tState = stateMap.get(title.id);
      const watchedCount = watchedCountMap.get(title.id) || 0;
      const started = watchedCount > 0 || Boolean(tState?.lastPlayedAt);
      if (!started) continue;
      const nextUnwatched = tItems.find((i) => !watchedItemIds.has(i.id));
      if (nextUnwatched) {
        continueWatching.push({
          title,
          nextItem: nextUnwatched,
          lastPlayedAt: tState?.lastPlayedAt || title.addedAt,
        });
      }
    }
    continueWatching.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);

    const favorites = titles
      .filter((t) => stateMap.get(t.id)?.favorite)
      .sort((a, b) => b.addedAt - a.addedAt);

    const watchlist = titles
      .filter((t) => stateMap.get(t.id)?.watchlist)
      .sort((a, b) => b.addedAt - a.addedAt);

    const unwatchedTitles = titles.filter((t) => {
      const st = stateMap.get(t.id);
      const owned = t.ownedEpisodeCount || 1;
      const watched = watchedCountMap.get(t.id) || 0;
      return owned > 1 ? watched < owned : !st?.watched;
    });

    return {
      stateMap,
      watchedCountMap,
      itemsByTitle,
      heroTitle,
      continueWatching,
      recentlyAdded: recentlyAdded.slice(0, 20),
      favorites: favorites.slice(0, 20),
      watchlist: watchlist.slice(0, 20),
      unwatchedTitles,
    };
  }, [titles, items, userStates]);

  // Skeleton loading state
  if (!data) {
    return (
      <div className="p-5 md:p-8 space-y-8">
        <div className="h-[340px] md:h-[420px] rounded-2xl bg-[#0E131F] animate-pulse" />
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="aspect-[2/3] rounded-xl bg-[#0E131F] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  // Empty Library State
  if (titles && titles.length === 0) {
    const hasConfigured = Boolean(settings?.rootFolderId);
    return (
      <div className="min-h-[75vh] flex items-center justify-center px-6 py-12">
        <div className="max-w-lg w-full text-center">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#111725] border border-white/[0.08] flex items-center justify-center text-amber-400">
            <FolderOpen className="w-8 h-8" />
          </div>
          <h1 className="mt-6 font-display text-2xl md:text-3xl font-bold text-white [text-wrap:balance]">
            {hasConfigured ? 'Ready to scan your Drive folder' : 'Your personal cinema, straight from Drive'}
          </h1>
          <p className="mt-3 text-sm md:text-base text-slate-400 leading-relaxed">
            {hasConfigured
              ? `Folder "${settings?.rootFolderName || 'Drive Library'}" is connected. Run your first scan to index your movies, TV shows, and anime.`
              : 'Connect your Google Drive media folder and TMDB token to build your offline-ready library with original quality external playback.'}
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            {hasConfigured ? (
              <>
                <button
                  type="button"
                  disabled={scan.active}
                  onClick={() => startScan()}
                  className="min-h-[48px] px-6 rounded-xl bg-white text-[#080B12] font-semibold text-sm inline-flex items-center gap-2 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${scan.active ? 'animate-spin' : ''}`} />
                  {scan.active ? 'Scanning Drive...' : 'Start Scan Now'}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/setup')}
                  className="min-h-[48px] px-5 rounded-xl bg-white/[0.06] border border-white/10 text-sm font-medium text-white hover:bg-white/[0.1] cursor-pointer"
                >
                  Edit Setup
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/setup')}
                className="min-h-[48px] px-7 rounded-xl bg-white text-[#080B12] font-semibold text-sm hover:bg-slate-100 cursor-pointer"
              >
                Set Up Library
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const { heroTitle, continueWatching, recentlyAdded, favorites, watchlist, stateMap, watchedCountMap, itemsByTitle, unwatchedTitles } = data;

  const handlePlayHero = () => {
    if (!heroTitle) return;
    const tItems = itemsByTitle.get(heroTitle.id) || [];
    if (tItems.length === 0) return;
    openPlaySheet({
      title: heroTitle,
      item: tItems[0],
      allItems: tItems,
    });
  };

  const handleSurpriseMe = () => {
    const pool = unwatchedTitles.length > 0 ? unwatchedTitles : titles || [];
    if (pool.length === 0) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    pushToast(`Picked "${pick.name}" for you.`, 'info');
    navigate(`/title/${encodeURIComponent(pick.id)}`);
  };

  return (
    <div className="space-y-10 pb-8">
      {/* Cinematic Hero Banner */}
      {heroTitle && (
        <section className="relative min-h-[380px] md:min-h-[450px] flex items-end overflow-hidden border-b border-white/[0.06]">
          {heroTitle.backdrop ? (
            <img
              src={heroTitle.backdrop}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover object-center opacity-55"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#162038] via-[#0E131F] to-[#080B12]" />
          )}

          {/* Measured directional scrims for crisp WCAG AA contrast */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#080B12] via-[#080B12]/65 to-[#080B12]/25" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#080B12]/95 via-[#080B12]/55 to-transparent" />

          <div className="relative z-10 w-full max-w-6xl px-5 md:px-10 pb-8 pt-20">
            <p className="text-xs font-medium text-amber-400">Recently Added to Your Drive</p>
            <h1 className="mt-1.5 font-display text-3xl md:text-5xl font-bold tracking-tight text-white max-w-2xl [text-wrap:balance]">
              {heroTitle.name}
            </h1>

            {/* Clean unboxed metadata row */}
            <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs md:text-sm text-slate-300 tabular-nums">
              {heroTitle.year && <span>{heroTitle.year}</span>}
              <span aria-hidden="true">·</span>
              <span>
                {heroTitle.kind === 'movie'
                  ? 'Movie'
                  : heroTitle.kind === 'anime'
                    ? 'Anime'
                    : 'TV Series'}
              </span>
              {heroTitle.runtimeMin ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatRuntime(heroTitle.runtimeMin)}</span>
                </>
              ) : null}
              {heroTitle.rating ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300 font-medium">★ {heroTitle.rating.toFixed(1)}</span>
                </>
              ) : null}
              {heroTitle.maxResolution && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-200">{heroTitle.maxResolution}</span>
                </>
              )}
              {heroTitle.genres.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-400">{heroTitle.genres.slice(0, 3).join(', ')}</span>
                </>
              )}
            </div>

            {heroTitle.overview && (
              <p className="mt-3.5 text-sm md:text-base text-slate-300 max-w-2xl line-clamp-3 leading-relaxed">
                {heroTitle.overview}
              </p>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handlePlayHero}
                className="min-h-[46px] px-6 rounded-xl bg-white text-[#080B12] font-semibold text-sm inline-flex items-center gap-2 hover:bg-slate-100 active:scale-[0.99] transition-all cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-[#080B12]" />
                <span>Play</span>
              </button>

              <button
                type="button"
                onClick={() => navigate(`/title/${encodeURIComponent(heroTitle.id)}`)}
                className="min-h-[46px] px-5 rounded-xl bg-white/[0.08] border border-white/12 text-sm font-medium text-white inline-flex items-center gap-2 hover:bg-white/[0.14] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Info className="w-4 h-4" />
                <span>Details</span>
              </button>

              <button
                type="button"
                onClick={handleSurpriseMe}
                className="min-h-[46px] px-5 rounded-xl bg-transparent border border-white/12 text-sm font-medium text-slate-200 inline-flex items-center gap-2 hover:bg-white/[0.07] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Shuffle className="w-4 h-4 text-amber-400" />
                <span>Surprise me</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Horizontal Library Rows */}
      <div className="px-5 md:px-10 space-y-10">
        {/* Continue Watching */}
        {continueWatching.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-xl font-semibold text-white">Continue Watching</h2>
            </div>
            <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
              {continueWatching.map(({ title, nextItem }) => (
                <div key={title.id} className="w-[148px] sm:w-[162px] shrink-0 snap-start">
                  <PosterCard
                    title={title}
                    userState={stateMap.get(title.id)}
                    watchedEpisodesCount={watchedCountMap.get(title.id) || 0}
                    subtitleOverride={`Next ${formatEpisodeCode(nextItem.season, nextItem.episode, nextItem.episodeEnd)}`}
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Recently Added */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-xl font-semibold text-white">Recently Added</h2>
            <Link
              to="/recent"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-white transition-colors"
            >
              <span>View all</span>
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>
          <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
            {recentlyAdded.map((title) => (
              <div key={title.id} className="w-[148px] sm:w-[162px] shrink-0 snap-start">
                <PosterCard
                  title={title}
                  userState={stateMap.get(title.id)}
                  watchedEpisodesCount={watchedCountMap.get(title.id) || 0}
                />
              </div>
            ))}
          </div>
        </section>

        {/* Favorites */}
        {favorites.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-xl font-semibold text-white">Favorites</h2>
              <Link
                to="/favorites"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-white transition-colors"
              >
                <span>View all</span>
                <ChevronRight className="w-4 h-4" />
              </Link>
            </div>
            <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
              {favorites.map((title) => (
                <div key={title.id} className="w-[148px] sm:w-[162px] shrink-0 snap-start">
                  <PosterCard
                    title={title}
                    userState={stateMap.get(title.id)}
                    watchedEpisodesCount={watchedCountMap.get(title.id) || 0}
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Watchlist */}
        {watchlist.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-xl font-semibold text-white">Watchlist</h2>
              <Link
                to="/watchlist"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-white transition-colors"
              >
                <span>View all</span>
                <ChevronRight className="w-4 h-4" />
              </Link>
            </div>
            <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
              {watchlist.map((title) => (
                <div key={title.id} className="w-[148px] sm:w-[162px] shrink-0 snap-start">
                  <PosterCard
                    title={title}
                    userState={stateMap.get(title.id)}
                    watchedEpisodesCount={watchedCountMap.get(title.id) || 0}
                  />
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
