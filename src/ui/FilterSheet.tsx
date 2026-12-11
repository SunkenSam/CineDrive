import React from 'react';
import { RotateCcw, X } from 'lucide-react';
import { LibraryFilters, TitleRecord } from '../types';

interface FilterSheetProps {
  open: boolean;
  onClose: () => void;
  titles: TitleRecord[];
  filters: LibraryFilters;
  onChange: (next: LibraryFilters) => void;
  onReset: () => void;
}

export const FilterSheet: React.FC<FilterSheetProps> = ({
  open,
  onClose,
  titles,
  filters,
  onChange,
  onReset,
}) => {
  if (!open) return null;

  // Compute available facet values strictly from titles owned in the user's library
  const genreSet = new Set<string>();
  const resSet = new Set<string>();
  const audioSet = new Set<string>();
  const videoSet = new Set<string>();
  let minYear = 2030;
  let maxYear = 1920;

  for (const t of titles) {
    (t.genres || []).forEach((g) => genreSet.add(g));
    if (t.maxResolution) resSet.add(t.maxResolution);
    (t.audioCodecs || []).forEach((a) => audioSet.add(a));
    (t.videoCodecs || []).forEach((v) => videoSet.add(v));
    if (t.year) {
      if (t.year < minYear) minYear = t.year;
      if (t.year > maxYear) maxYear = t.year;
    }
  }

  const availableGenres = Array.from(genreSet).sort();
  const resOrder = ['4K', '1440p', '1080p', '720p', 'SD'];
  const availableRes = resOrder.filter((r) => resSet.has(r));
  const availableAudio = Array.from(audioSet).sort();
  const availableVideo = Array.from(videoSet).sort();

  const toggleItem = (key: 'genres' | 'resolutions' | 'audio' | 'videoCodecs', val: string) => {
    const list = filters[key];
    const exists = list.includes(val);
    onChange({
      ...filters,
      [key]: exists ? list.filter((x) => x !== val) : [...list, val],
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end bg-black/65 backdrop-blur-sm">
      <div className="fixed inset-0" onClick={onClose} />
      <aside className="relative z-10 w-full md:w-[400px] max-h-[85vh] md:max-h-full bg-[#0E131F] border-t md:border-t-0 md:border-l border-white/[0.09] rounded-t-3xl md:rounded-none flex flex-col">
        {/* Grab handle on mobile */}
        <div className="md:hidden w-10 h-1.5 rounded-full bg-white/15 mx-auto mt-3" />

        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.07]">
          <h2 className="font-display text-lg font-semibold text-white">Filter Library</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close filters"
              className="w-10 h-10 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Quick Status Toggles */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onChange({ ...filters, unwatchedOnly: !filters.unwatchedOnly })}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                filters.unwatchedOnly
                  ? 'bg-amber-400/15 border-amber-400/60 text-amber-300'
                  : 'bg-white/[0.03] border-white/[0.09] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              Unwatched only
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...filters, favoritesOnly: !filters.favoritesOnly })}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                filters.favoritesOnly
                  ? 'bg-amber-400/15 border-amber-400/60 text-amber-300'
                  : 'bg-white/[0.03] border-white/[0.09] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              Favorites only
            </button>
          </div>

          {/* Minimum Rating */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <label className="text-xs font-medium text-slate-400">Minimum Rating</label>
              <span className="text-xs font-mono text-amber-400 tabular-nums">
                {filters.minRating ? `${filters.minRating.toFixed(1)}+` : 'Any'}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {[0, 6, 7, 7.5, 8].map((val) => {
                const active = (filters.minRating || 0) === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => onChange({ ...filters, minRating: val || undefined })}
                    className={`min-h-[40px] rounded-lg text-xs font-mono tabular-nums border transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-400 text-[#080B12] border-amber-400 font-semibold'
                        : 'bg-white/[0.03] border-white/[0.09] text-slate-300 hover:bg-white/[0.07]'
                    }`}
                  >
                    {val === 0 ? 'Any' : `${val}+`}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Year Range */}
          {minYear <= maxYear && (
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-2.5">Release Year</label>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min={minYear}
                  max={maxYear}
                  placeholder={`From ${minYear}`}
                  value={filters.yearMin ?? ''}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      yearMin: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  className="h-11 px-3 rounded-lg bg-[#080B12] border border-white/10 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-amber-400"
                />
                <input
                  type="number"
                  min={minYear}
                  max={maxYear}
                  placeholder={`To ${maxYear}`}
                  value={filters.yearMax ?? ''}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      yearMax: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  className="h-11 px-3 rounded-lg bg-[#080B12] border border-white/10 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>
          )}

          {/* Resolution */}
          {availableRes.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-2.5">Resolution</label>
              <div className="flex flex-wrap gap-2">
                {availableRes.map((res) => {
                  const active = filters.resolutions.includes(res);
                  return (
                    <button
                      key={res}
                      type="button"
                      onClick={() => toggleItem('resolutions', res)}
                      className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-400/15 border-amber-400/60 text-amber-300'
                          : 'bg-white/[0.03] border-white/[0.09] text-slate-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      {res}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Audio Codecs */}
          {availableAudio.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-2.5">Audio Track</label>
              <div className="flex flex-wrap gap-2">
                {availableAudio.map((a) => {
                  const active = filters.audio.includes(a);
                  return (
                    <button
                      key={a}
                      type="button"
                      onClick={() => toggleItem('audio', a)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-400/15 border-amber-400/60 text-amber-300'
                          : 'bg-white/[0.03] border-white/[0.09] text-slate-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      {a}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Video Codecs */}
          {availableVideo.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-2.5">Video Codec</label>
              <div className="flex flex-wrap gap-2">
                {availableVideo.map((v) => {
                  const active = filters.videoCodecs.includes(v);
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => toggleItem('videoCodecs', v)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-400/15 border-amber-400/60 text-amber-300'
                          : 'bg-white/[0.03] border-white/[0.09] text-slate-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      {v}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Genres */}
          {availableGenres.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-2.5">Genres</label>
              <div className="flex flex-wrap gap-2">
                {availableGenres.map((g) => {
                  const active = filters.genres.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => toggleItem('genres', g)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-400/15 border-amber-400/60 text-amber-300'
                          : 'bg-white/[0.03] border-white/[0.09] text-slate-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-white/[0.07] bg-[#0B0F1A]">
          <button
            type="button"
            onClick={onClose}
            className="w-full h-12 rounded-xl bg-white text-[#080B12] font-semibold text-sm hover:bg-slate-100 active:scale-[0.99] transition-all cursor-pointer"
          >
            Show Results
          </button>
        </div>
      </aside>
    </div>
  );
};
