import React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Wrench } from 'lucide-react';
import { db } from '../db/schema';
import { useAppStore } from '../state/store';

export const NeedsMatchPage: React.FC = () => {
  const openManualMatch = useAppStore((s) => s.openManualMatch);

  const needsMatchData = useLiveQuery(async () => {
    const flagged = await db.titles
      .filter((t) => t.matchConfidence === 'unmatched' || t.matchConfidence === 'low_confidence')
      .toArray();

    const enriched = await Promise.all(
      flagged.map(async (title) => {
        const items = await db.items.where('titleId').equals(title.id).limit(3).toArray();
        const samplePaths = items.flatMap((i) => i.versions.map((v) => v.path)).slice(0, 3);
        return { title, samplePaths, itemCount: items.length };
      })
    );

    return enriched;
  }, []);

  return (
    <div className="px-5 md:px-10 py-6 md:py-8 max-w-5xl">
      <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-white">
        Needs Match
      </h1>
      <p className="mt-1 text-sm text-slate-400">
        Titles with unmatched or low-confidence metadata. Picking a match saves an override for future scans.
      </p>

      <div className="mt-7 space-y-3">
        {!needsMatchData ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-24 rounded-2xl bg-[#0E131F] animate-pulse" />
            ))}
          </div>
        ) : needsMatchData.length === 0 ? (
          <div className="rounded-2xl bg-[#0E131F] border border-white/[0.07] p-10 text-center">
            <CheckCircle2 className="w-10 h-10 text-amber-400 mx-auto" />
            <p className="mt-3 font-display text-lg font-semibold text-white">
              Everything is matched
            </p>
            <p className="mt-1 text-sm text-slate-400">
              All titles in your library have confident TMDB or AniList metadata.
            </p>
          </div>
        ) : (
          needsMatchData.map(({ title, samplePaths }) => (
            <div
              key={title.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-[#0E131F] border border-white/[0.08]"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 text-xs text-amber-400 font-medium">
                  <span>
                    {title.matchConfidence === 'unmatched' ? 'Unmatched' : 'Low confidence'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="uppercase">{title.kind}</span>
                  {title.year && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{title.year}</span>
                    </>
                  )}
                </div>
                <p className="mt-1 font-display text-base font-semibold text-white">
                  {title.name}
                </p>
                <div className="mt-2 space-y-0.5">
                  {samplePaths.map((p, idx) => (
                    <p key={idx} className="text-xs font-mono text-slate-400 truncate">
                      {p}
                    </p>
                  ))}
                </div>
              </div>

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
                className="min-h-[44px] px-5 rounded-xl bg-white text-[#080B12] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-slate-100 shrink-0 cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Match Title</span>
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
