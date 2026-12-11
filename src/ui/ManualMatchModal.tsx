import React, { useEffect, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getSettings } from '../db/schema';
import { applyManualOverride } from '../drive/scanner';
import { searchAniList } from '../match/anilist';
import { searchTmdbMovies, searchTmdbTv, tmdbPosterUrl } from '../match/tmdb';
import { invalidateSearchIndex } from '../search/searchIndex';
import { useAppStore } from '../state/store';
import { MediaKind } from '../types';

interface CandidateItem {
  externalSource: 'tmdb' | 'anilist';
  externalId: number;
  kind: MediaKind;
  title: string;
  originalTitle?: string;
  year?: number;
  poster?: string;
  overview?: string;
}

export const ManualMatchModal: React.FC = () => {
  const req = useAppStore((s) => s.manualMatchRequest);
  const close = useAppStore((s) => s.closeManualMatch);
  const pushToast = useAppStore((s) => s.pushToast);
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [source, setSource] = useState<'tmdb_movie' | 'tmdb_tv' | 'anilist'>('tmdb_movie');
  const [results, setResults] = useState<CandidateItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!req) return;
    setQuery(req.defaultQuery);
    setSource(req.kind === 'anime' ? 'anilist' : req.kind === 'tv' ? 'tmdb_tv' : 'tmdb_movie');
    setResults([]);
    setError(null);
  }, [req]);

  if (!req) return null;

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const settings = await getSettings();
      if (source === 'anilist') {
        const list = await searchAniList(query.trim());
        setResults(
          list.map((a) => ({
            externalSource: 'anilist',
            externalId: a.id,
            kind: 'anime',
            title: a.title.english || a.title.romaji || 'Untitled',
            originalTitle: a.title.romaji,
            year: a.seasonYear,
            poster: a.coverImage?.large || a.coverImage?.extraLarge,
            overview: a.description?.replace(/<[^>]+>/g, '').slice(0, 140),
          }))
        );
      } else {
        if (!settings.tmdbToken) {
          setError('Add your TMDB token in Settings first to search TMDB.');
          setLoading(false);
          return;
        }
        if (source === 'tmdb_movie') {
          const list = await searchTmdbMovies(query.trim(), settings.tmdbToken);
          setResults(
            list.slice(0, 12).map((m) => ({
              externalSource: 'tmdb',
              externalId: m.id,
              kind: 'movie',
              title: m.title,
              originalTitle: m.original_title,
              year: m.release_date ? parseInt(m.release_date.slice(0, 4), 10) : undefined,
              poster: tmdbPosterUrl(m.poster_path, 'w342'),
              overview: m.overview?.slice(0, 140),
            }))
          );
        } else {
          const list = await searchTmdbTv(query.trim(), settings.tmdbToken);
          setResults(
            list.slice(0, 12).map((t) => ({
              externalSource: 'tmdb',
              externalId: t.id,
              kind: 'tv',
              title: t.name,
              originalTitle: t.original_name,
              year: t.first_air_date ? parseInt(t.first_air_date.slice(0, 4), 10) : undefined,
              poster: tmdbPosterUrl(t.poster_path, 'w342'),
              overview: t.overview?.slice(0, 140),
            }))
          );
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setLoading(false);
    }
  };

  const handlePick = async (cand: CandidateItem) => {
    setSavingId(cand.externalId);
    try {
      const newTitleId = await applyManualOverride({
        oldTitleId: req.titleId,
        normalizedKey: req.normalizedKey,
        externalSource: cand.externalSource,
        externalId: cand.externalId,
        kind: cand.kind,
      });
      invalidateSearchIndex();
      pushToast(`Relinked to "${cand.title}"`, 'success');
      close();
      navigate(`/title/${encodeURIComponent(newTitleId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply override.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/75 backdrop-blur-sm p-0 md:p-4">
      <div className="fixed inset-0" onClick={close} />
      <div className="relative z-10 w-full md:max-w-2xl max-h-[88vh] bg-[#0E131F] border-t md:border border-white/10 rounded-t-3xl md:rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.07]">
          <div>
            <h3 className="font-display text-lg font-semibold text-white">Fix Metadata Match</h3>
            <p className="text-xs text-slate-400">
              Saves an override for all files sharing this title key.
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close modal"
            className="w-10 h-10 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={runSearch} className="px-6 py-4 border-b border-white/[0.07] space-y-3">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#080B12] border border-white/[0.07] w-fit">
            {[
              { id: 'tmdb_movie', label: 'TMDB Movie' },
              { id: 'tmdb_tv', label: 'TMDB TV' },
              { id: 'anilist', label: 'AniList Anime' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSource(tab.id as typeof source)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  source === tab.id
                    ? 'bg-[#192136] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title..."
                className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#080B12] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="h-11 px-5 rounded-xl bg-white text-[#080B12] text-sm font-semibold hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              {loading ? 'Searching...' : 'Search'}
            </button>
          </div>
          {error && <p className="text-xs text-red-400">{error}</p>}
        </form>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2.5">
          {results.length === 0 && !loading && (
            <p className="text-sm text-slate-400 py-8 text-center">
              Enter a title above and tap Search to pick the exact match.
            </p>
          )}
          {results.map((cand) => (
            <div
              key={`${cand.externalSource}-${cand.externalId}`}
              className="flex items-center gap-3.5 p-3 rounded-xl bg-[#131928] border border-white/[0.06]"
            >
              <div className="w-12 h-18 rounded-lg overflow-hidden bg-[#080B12] shrink-0">
                {cand.poster && (
                  <img
                    src={cand.poster}
                    alt={cand.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-white truncate">{cand.title}</p>
                <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                  {[cand.year, cand.externalSource.toUpperCase(), cand.originalTitle !== cand.title ? cand.originalTitle : null]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {cand.overview && (
                  <p className="text-xs text-slate-400 mt-1 line-clamp-2">{cand.overview}</p>
                )}
              </div>
              <button
                type="button"
                disabled={savingId !== null}
                onClick={() => handlePick(cand)}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-400 text-[#080B12] text-xs font-semibold hover:bg-amber-300 shrink-0 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                {savingId === cand.externalId ? 'Saving...' : 'Pick'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
