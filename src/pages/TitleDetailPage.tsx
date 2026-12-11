import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  Bookmark,
  Check,
  CheckCheck,
  Download,
  ExternalLink,
  Film,
  HardDrive,
  Play,
  Star,
  Wrench,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  db,
  markSeasonWatched,
  markTitleWatched,
  setItemWatched,
  toggleTitleFlag,
} from '../db/schema';
import { downloadSeasonPlaylist } from '../play/intent';
import { useAppStore } from '../state/store';
import { EpisodeMetaRecord, MediaItem, UserStateRecord } from '../types';
import { PosterCard } from '../ui/PosterCard';
import { formatBytes, formatEpisodeCode, formatRuntime } from '../utils/format';

type DetailTab = 'episodes' | 'versions' | 'cast' | 'trailers' | 'more' | 'details';

export const TitleDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const titleId = id ? decodeURIComponent(id) : '';
  const navigate = useNavigate();

  const openPlaySheet = useAppStore((s) => s.openPlaySheet);
  const openManualMatch = useAppStore((s) => s.openManualMatch);
  const pushToast = useAppStore((s) => s.pushToast);

  const title = useLiveQuery(() => db.titles.get(titleId), [titleId]);
  const items = useLiveQuery(() => db.items.where('titleId').equals(titleId).toArray(), [titleId]);
  const episodesMeta = useLiveQuery(
    () => db.episodesMeta.where('titleId').equals(titleId).toArray(),
    [titleId]
  );
  const people = useLiveQuery(
    () => db.people.where('titleId').equals(titleId).sortBy('order'),
    [titleId]
  );
  const videos = useLiveQuery(
    () => db.videos.where('titleId').equals(titleId).toArray(),
    [titleId]
  );
  const userStates = useLiveQuery(
    () => db.userState.where('titleId').equals(titleId).toArray(),
    [titleId]
  );

  // Filter TMDB/AniList recommendations strictly to titles owned in the user's library
  const ownedRecommendations = useLiveQuery(async () => {
    if (!title?.recommendationIds || title.recommendationIds.length === 0) return [];
    const found = await db.titles.bulkGet(title.recommendationIds);
    return found.filter((r): r is NonNullable<typeof r> => r !== undefined && r.id !== title.id);
  }, [title?.id, title?.recommendationIds?.join(',')]);

  const isEpisodic = useMemo(() => {
    if (!title || !items) return false;
    if (title.kind === 'movie') return false;
    return items.some((i) => i.episode !== undefined);
  }, [title, items]);

  const [activeTab, setActiveTab] = useState<DetailTab>('episodes');
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>('');
  const [downloadingPlaylist, setDownloadingPlaylist] = useState(false);

  const { titleState, watchedItemSet, seasonsList, itemsBySeason, epMetaMap, nextPlayableItem } =
    useMemo(() => {
      let tState: UserStateRecord | undefined;
      const wSet = new Set<string>();
      for (const st of userStates || []) {
        if (!st.itemId) tState = st;
        else if (st.watched) wSet.add(st.itemId);
      }

      const sorted = [...(items || [])].sort(
        (a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0)
      );

      const bySeason = new Map<number, MediaItem[]>();
      for (const it of sorted) {
        const s = it.season ?? 1;
        const arr = bySeason.get(s) || [];
        arr.push(it);
        bySeason.set(s, arr);
      }
      const sList = Array.from(bySeason.keys()).sort((a, b) => a - b);

      const metaMap = new Map<string, EpisodeMetaRecord>();
      for (const em of episodesMeta || []) {
        metaMap.set(`${em.season}::${em.episode}`, em);
      }

      const nextItem = sorted.find((i) => !wSet.has(i.id)) || sorted[0];

      return {
        titleState: tState,
        watchedItemSet: wSet,
        seasonsList: sList,
        itemsBySeason: bySeason,
        epMetaMap: metaMap,
        nextPlayableItem: nextItem,
      };
    }, [items, userStates, episodesMeta]);

  useEffect(() => {
    setActiveTab(isEpisodic ? 'episodes' : 'versions');
  }, [titleId, isEpisodic]);

  useEffect(() => {
    if (seasonsList.length > 0 && !seasonsList.includes(selectedSeason)) {
      const targetSeason = nextPlayableItem?.season ?? seasonsList[0];
      setSelectedSeason(seasonsList.includes(targetSeason) ? targetSeason : seasonsList[0]);
    }
  }, [seasonsList, nextPlayableItem?.season]);

  const seasonItems = itemsBySeason.get(selectedSeason) || [];

  useEffect(() => {
    if (seasonItems.length > 0 && !seasonItems.some((i) => i.id === selectedEpisodeId)) {
      const firstUnwatched = seasonItems.find((i) => !watchedItemSet.has(i.id));
      setSelectedEpisodeId((firstUnwatched || seasonItems[0]).id);
    }
  }, [seasonItems, selectedEpisodeId, watchedItemSet]);

  if (title === undefined || items === undefined) {
    return (
      <div className="p-6 md:p-10 space-y-6">
        <div className="h-[340px] rounded-2xl bg-[#0E131F] animate-pulse" />
        <div className="h-40 rounded-2xl bg-[#0E131F] animate-pulse" />
      </div>
    );
  }

  if (!title) {
    return (
      <div className="p-10 text-center">
        <h1 className="font-display text-2xl font-bold text-white">Title not found</h1>
        <p className="mt-2 text-sm text-slate-400">
          This item may have been removed from your Google Drive during the latest scan.
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="mt-6 h-11 px-5 rounded-xl bg-white text-[#080B12] text-sm font-semibold cursor-pointer"
        >
          Back to Home
        </button>
      </div>
    );
  }

  const allWatched =
    items.length > 0 && items.every((it) => watchedItemSet.has(it.id)) ||
    (items.length <= 1 && Boolean(titleState?.watched));

  const selectedEpisodeItem =
    seasonItems.find((i) => i.id === selectedEpisodeId) || seasonItems[0];
  const selectedEpMeta = selectedEpisodeItem
    ? epMetaMap.get(`${selectedEpisodeItem.season ?? 1}::${selectedEpisodeItem.episode ?? 0}`)
    : undefined;

  const allVersionsFlat = items.flatMap((it) =>
    it.versions.map((v) => ({ item: it, version: v }))
  );

  const handlePrimaryPlay = () => {
    if (!nextPlayableItem) return;
    openPlaySheet({
      title,
      item: nextPlayableItem,
      allItems: items,
    });
  };

  const handleToggleFavorite = async () => {
    const active = await toggleTitleFlag(title.id, 'favorite');
    pushToast(active ? 'Added to Favorites' : 'Removed from Favorites');
  };

  const handleToggleWatchlist = async () => {
    const active = await toggleTitleFlag(title.id, 'watchlist');
    pushToast(active ? 'Saved to Watchlist' : 'Removed from Watchlist');
  };

  const handleToggleAllWatched = async () => {
    const next = !allWatched;
    await markTitleWatched(title.id, next);
    pushToast(next ? 'Marked all watched' : 'Marked all unwatched');
  };

  const handleDownloadPlaylist = async () => {
    if (!navigator.onLine) {
      pushToast('Cannot build playlist while offline.', 'error');
      return;
    }
    setDownloadingPlaylist(true);
    try {
      const count = await downloadSeasonPlaylist(
        title,
        items,
        isEpisodic ? selectedSeason : undefined
      );
      pushToast(`Downloaded .m3u playlist (${count} items).`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Playlist export failed.', 'error');
    } finally {
      setDownloadingPlaylist(false);
    }
  };

  const tabs: { id: DetailTab; label: string; show: boolean }[] = [
    { id: 'episodes', label: 'Episodes', show: isEpisodic },
    { id: 'versions', label: 'Versions', show: !isEpisodic },
    { id: 'cast', label: 'Cast', show: (people?.length || 0) > 0 },
    { id: 'trailers', label: 'Trailers', show: (videos?.length || 0) > 0 },
    {
      id: 'more',
      label: 'More like this',
      show: (ownedRecommendations?.length || 0) > 0,
    },
    { id: 'details', label: 'Details', show: true },
  ];

  return (
    <div className="pb-14">
      {/* Blurred Backdrop Hero */}
      <section className="relative overflow-hidden border-b border-white/[0.06]">
        {title.backdrop || title.poster ? (
          <img
            src={title.backdrop || title.poster}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-40 blur-[2px] scale-105"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#162038] via-[#0E131F] to-[#080B12]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#080B12] via-[#080B12]/75 to-[#080B12]/35" />

        <div className="relative z-10 max-w-6xl mx-auto px-5 md:px-10 pt-5 pb-8 md:pb-10">
          {/* Back Navigation */}
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-2 min-h-[40px] px-3 -ml-3 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <div className="mt-6 flex flex-col md:flex-row gap-6 md:gap-8 items-start">
            {/* Poster Thumbnail */}
            <div className="hidden sm:block w-36 md:w-44 aspect-[2/3] rounded-xl overflow-hidden bg-[#111725] border border-white/10 shrink-0 shadow-2xl">
              {title.poster ? (
                <img
                  src={title.poster}
                  alt={title.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-500">
                  <Film className="w-10 h-10" />
                </div>
              )}
            </div>

            {/* Title Info & Primary Controls */}
            <div className="flex-1 min-w-0">
              <h1 className="font-display text-3xl md:text-5xl font-bold tracking-tight text-white [text-wrap:balance]">
                {title.name}
              </h1>

              {/* Clean unboxed meta row */}
              <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs md:text-sm text-slate-300 tabular-nums">
                {title.year && <span>{title.year}</span>}
                <span aria-hidden="true">·</span>
                <span>
                  {title.kind === 'movie'
                    ? 'Movie'
                    : title.kind === 'anime'
                      ? 'Anime'
                      : 'Series'}
                </span>
                {title.runtimeMin ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatRuntime(title.runtimeMin)}
                      {isEpisodic ? '/ep' : ''}
                    </span>
                  </>
                ) : null}
                {isEpisodic && seasonsList.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {seasonsList.length} {seasonsList.length === 1 ? 'Season' : 'Seasons'} (
                      {items.length} eps owned)
                    </span>
                  </>
                )}
                {title.rating ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-300 font-medium">
                      ★ {title.rating.toFixed(1)}
                      {title.votes ? (
                        <span className="text-slate-400 font-normal">
                          {' '}
                          ({title.votes.toLocaleString()})
                        </span>
                      ) : null}
                    </span>
                  </>
                ) : null}
                {title.certification && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="px-1.5 py-0.5 rounded border border-white/20 text-[11px] font-mono text-slate-200">
                      {title.certification}
                    </span>
                  </>
                )}
              </div>

              {/* Clean unboxed genres line */}
              {title.genres.length > 0 && (
                <p className="mt-2 text-xs md:text-sm text-slate-400">
                  {title.genres.join(' / ')}
                </p>
              )}

              {title.overview && (
                <p className="mt-4 text-sm md:text-[15px] text-slate-200 max-w-3xl leading-relaxed">
                  {title.overview}
                </p>
              )}

              {/* Action Row */}
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handlePrimaryPlay}
                  disabled={!nextPlayableItem}
                  className="min-h-[46px] px-6 rounded-xl bg-white text-[#080B12] font-semibold text-sm inline-flex items-center gap-2 hover:bg-slate-100 active:scale-[0.99] transition-all cursor-pointer whitespace-nowrap disabled:opacity-40"
                >
                  <Play className="w-4 h-4 fill-[#080B12]" />
                  <span>
                    {isEpisodic && nextPlayableItem
                      ? `Play ${formatEpisodeCode(nextPlayableItem.season, nextPlayableItem.episode, nextPlayableItem.episodeEnd)}`
                      : 'Play'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleWatchlist}
                  className={`min-h-[46px] px-4 rounded-xl border text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                    titleState?.watchlist
                      ? 'bg-amber-400/15 border-amber-400/50 text-amber-300'
                      : 'bg-white/[0.06] border-white/10 text-white hover:bg-white/[0.12]'
                  }`}
                >
                  <Bookmark
                    className={`w-4 h-4 ${titleState?.watchlist ? 'fill-amber-400 text-amber-400' : ''}`}
                  />
                  <span>{titleState?.watchlist ? 'Saved' : 'Save'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleAllWatched}
                  className={`min-h-[46px] px-4 rounded-xl border text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                    allWatched
                      ? 'bg-amber-400/15 border-amber-400/50 text-amber-300'
                      : 'bg-white/[0.06] border-white/10 text-white hover:bg-white/[0.12]'
                  }`}
                >
                  <CheckCheck className="w-4 h-4" />
                  <span>{allWatched ? 'Watched' : 'Mark all watched'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleFavorite}
                  aria-label={titleState?.favorite ? 'Remove from favorites' : 'Add to favorites'}
                  title={titleState?.favorite ? 'Remove from favorites' : 'Add to favorites'}
                  className={`min-h-[46px] min-w-[46px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                    titleState?.favorite
                      ? 'bg-amber-400/15 border-amber-400/50 text-amber-400'
                      : 'bg-white/[0.06] border-white/10 text-slate-200 hover:bg-white/[0.12]'
                  }`}
                >
                  <Star className={`w-4 h-4 ${titleState?.favorite ? 'fill-amber-400' : ''}`} />
                </button>

                {(isEpisodic || allVersionsFlat.length > 1) && (
                  <button
                    type="button"
                    disabled={downloadingPlaylist}
                    onClick={handleDownloadPlaylist}
                    className="min-h-[46px] px-4 rounded-xl bg-white/[0.05] border border-white/10 text-sm font-medium text-slate-200 hover:bg-white/[0.1] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>{downloadingPlaylist ? 'Building...' : 'Playlist (.m3u)'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    openManualMatch({
                      titleId: title.id,
                      normalizedKey: title.normalizedKey || `${title.kind}|${title.name.toLowerCase()}`,
                      defaultQuery: title.name,
                      kind: title.kind,
                    })
                  }
                  className="min-h-[46px] px-3.5 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-white/[0.06] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Wrong match</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Tabs Strip */}
      <div className="max-w-6xl mx-auto px-5 md:px-10">
        <div className="flex items-center gap-6 border-b border-white/[0.07] overflow-x-auto no-scrollbar">
          {tabs
            .filter((t) => t.show)
            .map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative py-4 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 bg-amber-400 rounded-full" />
                  )}
                </button>
              );
            })}
        </div>

        {/* Tab Panel Content */}
        <div className="pt-7">
          {/* EPISODES TAB */}
          {activeTab === 'episodes' && isEpisodic && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
              {/* Left Column: Owned Seasons Only */}
              <div className="lg:col-span-4 space-y-2">
                <div className="flex items-center justify-between mb-2">
                  <h2 className="text-xs font-medium text-slate-400">Owned Seasons</h2>
                  <button
                    type="button"
                    onClick={async () => {
                      const allSeasonWatched = seasonItems.every((i) => watchedItemSet.has(i.id));
                      await markSeasonWatched(title.id, selectedSeason, !allSeasonWatched);
                      pushToast(
                        !allSeasonWatched
                          ? `Marked Season ${selectedSeason} watched`
                          : `Marked Season ${selectedSeason} unwatched`
                      );
                    }}
                    className="text-xs font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    Toggle S{selectedSeason} watched
                  </button>
                </div>

                <div className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible pb-2 lg:pb-0 no-scrollbar">
                  {seasonsList.map((sNum) => {
                    const sItems = itemsBySeason.get(sNum) || [];
                    const watchedInSeason = sItems.filter((i) => watchedItemSet.has(i.id)).length;
                    const active = sNum === selectedSeason;
                    return (
                      <button
                        key={sNum}
                        type="button"
                        onClick={() => setSelectedSeason(sNum)}
                        className={`min-w-[140px] lg:min-w-0 lg:w-full flex items-center justify-between gap-4 p-4 rounded-xl border text-left transition-colors cursor-pointer shrink-0 ${
                          active
                            ? 'bg-[#151D2F] border-amber-400/50 text-white'
                            : 'bg-[#0E131F] border-white/[0.06] text-slate-300 hover:border-white/15'
                        }`}
                      >
                        <div className="flex items-baseline gap-3">
                          <span
                            className={`font-display text-2xl font-bold tabular-nums ${
                              active ? 'text-amber-400' : 'text-slate-400'
                            }`}
                          >
                            {sNum === 0 ? 'SP' : String(sNum).padStart(2, '0')}
                          </span>
                          <div>
                            <p className="text-sm font-semibold text-white">
                              {sNum === 0 ? 'Specials' : `Season ${sNum}`}
                            </p>
                            <p className="text-xs text-slate-400 tabular-nums">
                              {sItems.length} {sItems.length === 1 ? 'episode' : 'episodes'}
                              {watchedInSeason > 0 ? ` · ${watchedInSeason} watched` : ''}
                            </p>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Column: Selected Episode Spotlight + Owned Episodes List */}
              <div className="lg:col-span-8 space-y-5">
                {selectedEpisodeItem && (
                  <div className="rounded-2xl bg-[#0E131F] border border-white/[0.08] overflow-hidden">
                    <div className="grid grid-cols-1 md:grid-cols-12">
                      <div className="md:col-span-5 relative aspect-video md:aspect-auto bg-[#131A2A]">
                        {selectedEpMeta?.still ? (
                          <img
                            src={selectedEpMeta.still}
                            alt={selectedEpMeta.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : title.backdrop ? (
                          <img
                            src={title.backdrop}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover opacity-50"
                          />
                        ) : (
                          <div className="w-full h-full min-h-[160px] flex items-center justify-center text-slate-500">
                            <Film className="w-8 h-8" />
                          </div>
                        )}
                      </div>

                      <div className="md:col-span-7 p-5 flex flex-col justify-between gap-4">
                        <div>
                          <div className="flex items-center justify-between gap-2 text-xs font-mono text-amber-400 tabular-nums">
                            <span>
                              {formatEpisodeCode(
                                selectedEpisodeItem.season,
                                selectedEpisodeItem.episode,
                                selectedEpisodeItem.episodeEnd
                              )}
                            </span>
                            <span className="text-slate-400">
                              {[
                                selectedEpMeta?.airDate,
                                selectedEpMeta?.runtime ? `${selectedEpMeta.runtime}m` : null,
                                selectedEpisodeItem.versions[0]?.resolution,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </div>
                          <h3 className="mt-1.5 font-display text-lg font-semibold text-white">
                            {selectedEpMeta?.name || `Episode ${selectedEpisodeItem.episode ?? 1}`}
                          </h3>
                          {selectedEpMeta?.overview && (
                            <p className="mt-2 text-xs md:text-sm text-slate-300 leading-relaxed line-clamp-3">
                              {selectedEpMeta.overview}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              openPlaySheet({
                                title,
                                item: selectedEpisodeItem,
                                allItems: seasonItems,
                              })
                            }
                            className="min-h-[42px] px-5 rounded-xl bg-white text-[#080B12] text-xs font-semibold inline-flex items-center gap-2 hover:bg-slate-100 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 fill-[#080B12]" />
                            <span>Play E{selectedEpisodeItem.episode ?? 1}</span>
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              const next = !watchedItemSet.has(selectedEpisodeItem.id);
                              await setItemWatched(title.id, selectedEpisodeItem.id, next);
                            }}
                            className="min-h-[42px] px-3.5 rounded-xl bg-white/[0.06] border border-white/10 text-xs font-medium text-slate-200 hover:bg-white/[0.12] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>
                              {watchedItemSet.has(selectedEpisodeItem.id)
                                ? 'Watched'
                                : 'Mark watched'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Owned Episodes List */}
                <div className="divide-y divide-white/[0.06] rounded-2xl bg-[#0E131F] border border-white/[0.07] overflow-hidden">
                  {seasonItems.map((epItem) => {
                    const meta = epMetaMap.get(`${epItem.season ?? 1}::${epItem.episode ?? 0}`);
                    const watched = watchedItemSet.has(epItem.id);
                    const isSelected = epItem.id === selectedEpisodeItem?.id;
                    const primaryVer = epItem.versions[0];

                    return (
                      <div
                        key={epItem.id}
                        onClick={() => setSelectedEpisodeId(epItem.id)}
                        className={`flex items-center justify-between gap-3 px-4 py-3.5 transition-colors cursor-pointer ${
                          isSelected ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <span className="w-9 font-mono text-xs text-slate-400 tabular-nums shrink-0">
                            E{String(epItem.episode ?? 0).padStart(2, '0')}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-white truncate">
                              {meta?.name || `Episode ${epItem.episode ?? 1}`}
                            </p>
                            <p className="mt-0.5 text-xs font-mono text-slate-400 tabular-nums truncate">
                              {[
                                primaryVer?.resolution,
                                primaryVer?.video,
                                primaryVer?.audio.slice(0, 2).join('/'),
                                formatBytes(primaryVer?.size),
                                epItem.versions.length > 1
                                  ? `${epItem.versions.length} versions`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            aria-label={watched ? 'Mark unwatched' : 'Mark watched'}
                            onClick={async (e) => {
                              e.stopPropagation();
                              await setItemWatched(title.id, epItem.id, !watched);
                            }}
                            className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                              watched
                                ? 'text-amber-400 bg-amber-400/12'
                                : 'text-slate-500 hover:text-slate-200 hover:bg-white/[0.06]'
                            }`}
                          >
                            <Check className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            aria-label={`Play episode ${epItem.episode}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              openPlaySheet({
                                title,
                                item: epItem,
                                allItems: seasonItems,
                              });
                            }}
                            className="w-10 h-10 rounded-lg bg-white/[0.08] text-white hover:bg-white hover:text-[#080B12] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Play className="w-4 h-4 fill-current" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* VERSIONS TAB (Movies / Single-file Anime Movies / Multi-Part) */}
          {activeTab === 'versions' && !isEpisodic && (
            <div className="space-y-3 max-w-3xl">
              {allVersionsFlat.map(({ item, version }) => (
                <div
                  key={version.fileId}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-[#0E131F] border border-white/[0.08]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <span>
                        {version.part !== undefined
                          ? `Part ${version.part}`
                          : version.resolution || 'Original Quality'}
                      </span>
                      {version.source && (
                        <>
                          <span className="text-slate-500">·</span>
                          <span className="text-amber-400 font-mono text-xs">{version.source}</span>
                        </>
                      )}
                      {version.hdr && (
                        <>
                          <span className="text-slate-500">·</span>
                          <span className="text-slate-300 font-mono text-xs">{version.hdr}</span>
                        </>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-mono text-slate-400 tabular-nums">
                      {[version.video, version.audio.join(', '), formatBytes(version.size)]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 truncate">{version.name}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => openPlaySheet({ title, item, allItems: items })}
                    className="min-h-[42px] px-5 rounded-xl bg-white text-[#080B12] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-slate-100 shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-[#080B12]" />
                    <span>{version.part !== undefined ? `Play Part ${version.part}` : 'Play'}</span>
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* CAST TAB */}
          {activeTab === 'cast' && people && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
              {people.map((person) => (
                <div
                  key={person.id}
                  className="flex flex-col items-center text-center p-4 rounded-2xl bg-[#0E131F] border border-white/[0.06]"
                >
                  <div className="w-18 h-18 rounded-full overflow-hidden bg-[#151D2F] border border-white/10 flex items-center justify-center shrink-0">
                    {person.profilePath ? (
                      <img
                        src={person.profilePath}
                        alt={person.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="font-display text-lg font-semibold text-slate-400">
                        {person.name.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <p className="mt-3 text-sm font-medium text-white line-clamp-1">{person.name}</p>
                  {person.character && (
                    <p className="mt-0.5 text-xs text-slate-400 line-clamp-2">{person.character}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* TRAILERS TAB */}
          {activeTab === 'trailers' && videos && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {videos.map((v) => (
                <a
                  key={v.id}
                  href={`https://www.youtube.com/watch?v=${encodeURIComponent(v.key)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group rounded-2xl overflow-hidden bg-[#0E131F] border border-white/[0.08] hover:border-white/20 transition-colors"
                >
                  <div className="relative aspect-video bg-[#131928]">
                    <img
                      src={`https://img.youtube.com/vi/${encodeURIComponent(v.key)}/hqdefault.jpg`}
                      alt={v.name}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                      <div className="w-12 h-12 rounded-full bg-white/95 text-[#080B12] flex items-center justify-center shadow-xl">
                        <Play className="w-5 h-5 fill-[#080B12] ml-0.5" />
                      </div>
                    </div>
                  </div>
                  <div className="p-3.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{v.name}</p>
                      <p className="text-xs text-slate-400">{v.type}</p>
                    </div>
                    <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
                  </div>
                </a>
              ))}
            </div>
          )}

          {/* MORE LIKE THIS (LIBRARY-ONLY) */}
          {activeTab === 'more' && ownedRecommendations && (
            <div
              className="grid gap-4 md:gap-[18px]"
              style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(144px, 1fr))' }}
            >
              {ownedRecommendations.map((rec) => (
                <PosterCard key={rec.id} title={rec} />
              ))}
            </div>
          )}

          {/* DETAILS & DRIVE FILES TAB */}
          {activeTab === 'details' && (
            <div className="space-y-8">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 rounded-2xl bg-[#0E131F] border border-white/[0.07] p-6 text-sm">
                <div>
                  <p className="text-xs text-slate-400">Original Title</p>
                  <p className="mt-1 font-medium text-white">{title.originalName || title.name}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Status</p>
                  <p className="mt-1 font-medium text-white">{title.status || 'Unknown'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Release / First Air Date</p>
                  <p className="mt-1 font-mono text-white tabular-nums">
                    {title.firstAirDate || title.year || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Networks / Studios</p>
                  <p className="mt-1 font-medium text-white">
                    {title.studios?.length ? title.studios.join(', ') : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Countries & Languages</p>
                  <p className="mt-1 font-medium text-white">
                    {[
                      title.countries?.join(', '),
                      title.languages?.join(', '),
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Total Size on Google Drive</p>
                  <p className="mt-1 font-mono text-amber-400 tabular-nums">
                    {formatBytes(title.totalSize)} ({allVersionsFlat.length}{' '}
                    {allVersionsFlat.length === 1 ? 'file' : 'files'})
                  </p>
                </div>
              </div>

              <div>
                <h3 className="font-display text-base font-semibold text-white mb-3 flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-slate-400" />
                  <span>Indexed Drive Files ({allVersionsFlat.length})</span>
                </h3>
                <div className="divide-y divide-white/[0.06] rounded-2xl bg-[#0E131F] border border-white/[0.07] overflow-hidden">
                  {allVersionsFlat.map(({ version }) => (
                    <div key={version.fileId} className="px-4 py-3 text-xs">
                      <div className="flex items-center justify-between gap-4">
                        <p className="font-medium text-slate-100 break-all">{version.name}</p>
                        <span className="font-mono text-slate-400 tabular-nums shrink-0">
                          {formatBytes(version.size)}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-slate-500 truncate">{version.path}</p>
                      <p className="mt-1 font-mono text-slate-400">
                        {[
                          version.resolution,
                          version.source,
                          version.video,
                          version.hdr,
                          version.audio.join(', '),
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Raw media file'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
