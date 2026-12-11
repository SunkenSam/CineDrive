import React, { useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Film,
  MoreVertical,
  Play,
  Star,
  Tv,
  Wrench,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { db, markTitleWatched, toggleTitleFlag } from '../db/schema';
import { useAppStore } from '../state/store';
import { TitleRecord, UserStateRecord } from '../types';
import { isRecentlyAdded } from '../utils/format';

interface PosterCardProps {
  title: TitleRecord;
  userState?: UserStateRecord;
  watchedEpisodesCount?: number;
  subtitleOverride?: string;
}

export const PosterCard: React.FC<PosterCardProps> = ({
  title,
  userState,
  watchedEpisodesCount = 0,
  subtitleOverride,
}) => {
  const navigate = useNavigate();
  const openPlaySheet = useAppStore((s) => s.openPlaySheet);
  const openManualMatch = useAppStore((s) => s.openManualMatch);
  const pushToast = useAppStore((s) => s.pushToast);

  const [imgError, setImgError] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const longPressTimer = useRef<number | null>(null);
  const longPressTriggered = useRef(false);

  const totalOwned = title.ownedEpisodeCount || 1;
  const isSeries = title.kind !== 'movie' && totalOwned > 1;
  const progressPct = isSeries
    ? Math.min(100, Math.round((watchedEpisodesCount / totalOwned) * 100))
    : userState?.watched
      ? 100
      : 0;

  // Determine top-left quiet corner indicator
  let cornerLabel: string | null = null;
  if (isRecentlyAdded(title.addedAt)) {
    cornerLabel = 'NEW';
  } else if (title.kind === 'movie' && title.maxResolution === '4K') {
    cornerLabel = '4K';
  } else if (isSeries && title.ownedSeasons && title.ownedSeasons.length > 1) {
    cornerLabel = `${title.ownedSeasons.length}S · ${totalOwned} eps`;
  } else if (isSeries) {
    cornerLabel = `${totalOwned} eps`;
  } else if (title.maxResolution) {
    cornerLabel = title.maxResolution;
  }

  const handleTouchStart = () => {
    longPressTriggered.current = false;
    longPressTimer.current = window.setTimeout(() => {
      longPressTriggered.current = true;
      setMenuOpen(true);
    }, 520);
  };

  const handleTouchEnd = () => {
    if (longPressTimer.current) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleCardClick = () => {
    if (longPressTriggered.current) {
      longPressTriggered.current = false;
      return;
    }
    navigate(`/title/${encodeURIComponent(title.id)}`);
  };

  const handleQuickPlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuOpen(false);
    const items = await db.items.where('titleId').equals(title.id).toArray();
    if (items.length === 0) {
      pushToast('No playable files linked to this title.', 'error');
      return;
    }
    items.sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0));
    // Find first unwatched item for series
    const states = await db.userState.where('titleId').equals(title.id).toArray();
    const watchedSet = new Set(states.filter((s) => s.watched && s.itemId).map((s) => s.itemId!));
    const nextItem = items.find((i) => !watchedSet.has(i.id)) || items[0];
    openPlaySheet({
      title,
      item: nextItem,
      allItems: items,
    });
  };

  const handleFavorite = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const active = await toggleTitleFlag(title.id, 'favorite');
    pushToast(active ? `Added ${title.name} to Favorites` : `Removed ${title.name} from Favorites`);
    setMenuOpen(false);
  };

  const handleWatchlist = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const active = await toggleTitleFlag(title.id, 'watchlist');
    pushToast(active ? `Saved ${title.name} to Watchlist` : `Removed ${title.name} from Watchlist`);
    setMenuOpen(false);
  };

  const handleToggleWatched = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = progressPct < 100;
    await markTitleWatched(title.id, next);
    pushToast(next ? `Marked ${title.name} watched` : `Marked ${title.name} unwatched`);
    setMenuOpen(false);
  };

  const handleWrongMatch = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuOpen(false);
    openManualMatch({
      titleId: title.id,
      normalizedKey: title.normalizedKey || `${title.kind}|${title.name.toLowerCase()}`,
      defaultQuery: title.name,
      kind: title.kind,
    });
  };

  return (
    <div
      className="group relative flex flex-col select-none"
      onContextMenu={(e) => {
        e.preventDefault();
        setMenuOpen((prev) => !prev);
      }}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={handleCardClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleCardClick();
          }
        }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchMove={handleTouchEnd}
        className="relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-[#111725] border border-white/[0.07] transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:border-white/[0.16] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 cursor-pointer"
      >
        {title.poster && !imgError ? (
          <img
            src={title.poster}
            alt={title.name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-between p-4 bg-gradient-to-br from-[#161F33] via-[#101625] to-[#0B0F1A] text-center">
            <div className="mt-6 text-slate-500">
              {title.kind === 'movie' ? <Film className="w-8 h-8" /> : <Tv className="w-8 h-8" />}
            </div>
            <div className="mb-3">
              <p className="font-display text-sm font-semibold text-slate-200 line-clamp-3 leading-snug">
                {title.name}
              </p>
              {title.year && (
                <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">{title.year}</p>
              )}
            </div>
          </div>
        )}

        {/* Measured subtle scrim at top/bottom for legibility */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/65 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 via-black/25 to-transparent opacity-80 group-hover:opacity-100 transition-opacity" />

        {/* Quiet top-left corner label */}
        {cornerLabel && (
          <span
            className={`absolute top-2 left-2 px-1.5 py-0.5 rounded text-[11px] font-mono font-medium tracking-tight tabular-nums backdrop-blur-md ${
              cornerLabel === 'NEW'
                ? 'bg-amber-500/90 text-[#080B12]'
                : 'bg-[#080B12]/75 text-slate-100 border border-white/10'
            }`}
          >
            {cornerLabel}
          </span>
        )}

        {/* Quick menu button (visible on hover or touch focus) */}
        <button
          type="button"
          aria-label={`Actions for ${title.name}`}
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen((prev) => !prev);
          }}
          className="absolute top-1.5 right-1.5 w-9 h-9 rounded-lg flex items-center justify-center bg-[#080B12]/70 text-slate-200 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#080B12]/90 transition-opacity cursor-pointer"
        >
          <MoreVertical className="w-4 h-4" />
        </button>

        {/* Watched check mark when 100% watched */}
        {progressPct === 100 && (
          <span
            title="Watched"
            className="absolute bottom-2.5 right-2.5 w-6 h-6 rounded-md bg-amber-400/95 text-[#080B12] flex items-center justify-center shadow"
          >
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
          </span>
        )}

        {/* Progress bar for partly watched series */}
        {progressPct > 0 && progressPct < 100 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
            <div
              className="h-full bg-amber-400 transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Title & quiet metadata underneath */}
      <div className="mt-2 px-0.5">
        <p className="text-[13px] font-medium text-slate-100 truncate leading-snug">
          {title.name}
        </p>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400 tabular-nums truncate">
          {subtitleOverride ? (
            <span className="truncate text-amber-400/90">{subtitleOverride}</span>
          ) : (
            <>
              {title.year && <span>{title.year}</span>}
              {title.year && title.rating ? <span aria-hidden="true">·</span> : null}
              {title.rating ? <span>★ {title.rating.toFixed(1)}</span> : null}
              {!title.year && !title.rating && (
                <span className="capitalize">{title.kind === 'tv' ? 'TV Series' : title.kind}</span>
              )}
            </>
          )}
        </div>
      </div>

      {/* Context Action Menu (Long-press / Right-click / Three-dots) */}
      {menuOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(false);
            }}
          />
          <div
            role="menu"
            className="absolute right-0 top-10 z-50 w-48 rounded-xl bg-[#131928] border border-white/12 shadow-2xl py-1.5 text-sm text-slate-100"
          >
            <button
              type="button"
              role="menuitem"
              onClick={handleQuickPlay}
              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-white/[0.07] text-left cursor-pointer"
            >
              <Play className="w-4 h-4 text-amber-400" />
              <span>Play</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={handleFavorite}
              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-white/[0.07] text-left cursor-pointer"
            >
              <Star className={`w-4 h-4 ${userState?.favorite ? 'text-amber-400 fill-amber-400' : 'text-slate-400'}`} />
              <span>{userState?.favorite ? 'Unfavorite' : 'Favorite'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={handleWatchlist}
              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-white/[0.07] text-left cursor-pointer"
            >
              <Bookmark className={`w-4 h-4 ${userState?.watchlist ? 'text-amber-400 fill-amber-400' : 'text-slate-400'}`} />
              <span>{userState?.watchlist ? 'Remove Watchlist' : 'Add to Watchlist'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={handleToggleWatched}
              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-white/[0.07] text-left cursor-pointer"
            >
              <Check className="w-4 h-4 text-slate-400" />
              <span>{progressPct === 100 ? 'Mark unwatched' : 'Mark watched'}</span>
            </button>
            <div className="my-1 border-t border-white/[0.07]" />
            <button
              type="button"
              role="menuitem"
              onClick={handleWrongMatch}
              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-white/[0.07] text-left text-slate-300 cursor-pointer"
            >
              <Wrench className="w-4 h-4 text-slate-400" />
              <span>Wrong match</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};
