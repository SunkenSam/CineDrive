import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  HardDrive,
  Play,
  X,
} from 'lucide-react';
import { db, getSettings, recordPlayback } from '../db/schema';
import {
  downloadM3U,
  downloadSeasonPlaylist,
  isAndroidDevice,
  launchPlayerIntent,
  PLAYER_OPTIONS,
  PlayerOption,
  prepareStreamUrl,
} from '../play/intent';
import { useAppStore } from '../state/store';
import { FileVersion } from '../types';
import { formatBytes, formatEpisodeCode } from '../utils/format';

export const PlaySheet: React.FC = () => {
  const playRequest = useAppStore((s) => s.playRequest);
  const closePlaySheet = useAppStore((s) => s.closePlaySheet);
  const pushToast = useAppStore((s) => s.pushToast);
  const setPendingWatchPrompt = useAppStore((s) => s.setPendingWatchPrompt);

  const [selectedFileId, setSelectedFileId] = useState<string>('');
  const [preferredPlayerId, setPreferredPlayerId] = useState<string>('chooser');
  const [busyPlayer, setBusyPlayer] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!playRequest) return;
    setErrorMsg(null);
    setCopied(false);

    const init = async () => {
      const [settings, state] = await Promise.all([
        getSettings(),
        db.userState.get(playRequest.item.id),
      ]);
      setPreferredPlayerId(settings.preferredPlayer || 'chooser');
      const remembered = state?.preferredVersionFileId;
      const validRemembered = playRequest.item.versions.find((v) => v.fileId === remembered);
      setSelectedFileId(validRemembered?.fileId || playRequest.item.versions[0]?.fileId || '');
    };
    init();
  }, [playRequest]);

  if (!playRequest) return null;

  const { title, item, allItems } = playRequest;
  const selectedVersion: FileVersion | undefined =
    item.versions.find((v) => v.fileId === selectedFileId) || item.versions[0];

  const displayLabel =
    item.season !== undefined && item.episode !== undefined
      ? `${title.name} ${formatEpisodeCode(item.season, item.episode, item.episodeEnd)}`
      : selectedVersion?.part !== undefined
        ? `${title.name} · Part ${selectedVersion.part}`
        : title.name;

  const shortPromptLabel =
    item.season !== undefined && item.episode !== undefined
      ? formatEpisodeCode(item.season, item.episode, item.episodeEnd)
      : title.name;

  const handleLaunchPlayer = async (player: PlayerOption) => {
    if (!selectedVersion) return;
    if (!navigator.onLine) {
      setErrorMsg('You are offline. Streaming from Google Drive requires an internet connection.');
      return;
    }

    setBusyPlayer(player.id);
    setErrorMsg(null);

    try {
      const streamUrl = await prepareStreamUrl(selectedVersion.fileId);
      await recordPlayback(title.id, item.id, selectedVersion.fileId);

      // Queue watched prompt when user returns from external player
      setPendingWatchPrompt({
        titleId: title.id,
        itemId: item.id,
        label: shortPromptLabel,
        startedAt: Date.now(),
      });

      const result = launchPlayerIntent(streamUrl, displayLabel, player.pkg);
      if (result.isAndroid) {
        pushToast(`Opening in ${player.name}...`, 'info');
        closePlaySheet();
      } else if (result.launched) {
        pushToast(`Downloaded .m3u stream for ${player.name}. Open it with VLC or mpv.`, 'success');
      } else {
        // Desktop fallback: download single-file M3U so any local player opens it immediately
        downloadM3U(
          [
            {
              title: displayLabel,
              url: streamUrl,
              durationSec: selectedVersion.durationMs ? selectedVersion.durationMs / 1000 : undefined,
            },
          ],
          `${displayLabel.replace(/[^a-zA-Z0-9._-]+/g, '_')}.m3u`
        );
        pushToast('Downloaded .m3u stream file. Open it in VLC, mpv, or Kodi.', 'info');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to prepare Drive stream link.';
      setErrorMsg(msg);
    } finally {
      setBusyPlayer(null);
    }
  };

  const handleCopyLink = async () => {
    if (!selectedVersion) return;
    if (!navigator.onLine) {
      setErrorMsg('You are offline. Cannot fetch a fresh Drive stream link.');
      return;
    }
    setBusyPlayer('copy');
    setErrorMsg(null);
    try {
      const streamUrl = await prepareStreamUrl(selectedVersion.fileId);
      await navigator.clipboard.writeText(streamUrl);
      await recordPlayback(title.id, item.id, selectedVersion.fileId);
      setCopied(true);
      pushToast('Direct stream link copied (valid for ~1 hour).', 'success');
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to copy stream link.');
    } finally {
      setBusyPlayer(null);
    }
  };

  const handleDownloadPlaylist = async () => {
    if (!navigator.onLine) {
      setErrorMsg('You are offline. Cannot generate a Drive playlist.');
      return;
    }
    setBusyPlayer('playlist');
    setErrorMsg(null);
    try {
      const itemsToUse = allItems && allItems.length > 0 ? allItems : [item];
      const count = await downloadSeasonPlaylist(title, itemsToUse, item.season);
      pushToast(`Downloaded .m3u playlist with ${count} file${count === 1 ? '' : 's'}.`, 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate playlist.');
    } finally {
      setBusyPlayer(null);
    }
  };

  const android = isAndroidDevice();
  const hasMultipleVersions = item.versions.length > 1;
  const canDownloadPlaylist = (allItems && allItems.length > 1) || hasMultipleVersions;

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/70 backdrop-blur-sm p-0 md:p-4">
      <div className="fixed inset-0" onClick={closePlaySheet} />
      <div className="relative z-10 w-full md:max-w-lg max-h-[90vh] bg-[#0E131F] border-t md:border border-white/10 rounded-t-3xl md:rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        <div className="md:hidden w-10 h-1.5 rounded-full bg-white/15 mx-auto mt-3" />

        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-white/[0.07]">
          <div className="min-w-0">
            <p className="text-xs text-amber-400 font-medium">Play External Stream</p>
            <h3 className="mt-0.5 font-display text-lg font-semibold text-white truncate">
              {displayLabel}
            </h3>
            {selectedVersion && (
              <p className="mt-1 text-xs font-mono text-slate-400 tabular-nums truncate">
                {[
                  selectedVersion.resolution,
                  selectedVersion.source,
                  selectedVersion.video,
                  selectedVersion.hdr,
                  selectedVersion.audio.slice(0, 2).join(' / '),
                  formatBytes(selectedVersion.size),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={closePlaySheet}
            aria-label="Close play sheet"
            className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {errorMsg && (
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <p>{errorMsg}</p>
            </div>
          )}

          {/* Version / Part Picker if multiple files exist */}
          {hasMultipleVersions && (
            <div>
              <p className="text-xs font-medium text-slate-400 mb-2">
                {item.versions.every((v) => v.part !== undefined)
                  ? 'Select Movie Part'
                  : 'Select File Version'}
              </p>
              <div className="space-y-2">
                {item.versions.map((ver) => {
                  const active = ver.fileId === selectedVersion?.fileId;
                  return (
                    <button
                      key={ver.fileId}
                      type="button"
                      onClick={() => setSelectedFileId(ver.fileId)}
                      className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-400/10 border-amber-400/60'
                          : 'bg-[#080B12]/70 border-white/[0.08] hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-white truncate">
                          {ver.part !== undefined ? `Part ${ver.part}` : ver.resolution || 'Original File'}
                          {ver.source ? ` · ${ver.source}` : ''}
                        </span>
                        <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                          {formatBytes(ver.size)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-mono text-slate-400 truncate">
                        {[ver.video, ver.hdr, ver.audio.join(', ')].filter(Boolean).join(' · ') || ver.name}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Player Roster */}
          <div>
            <p className="text-xs font-medium text-slate-400 mb-2.5">
              {android ? 'Open with installed Android player' : 'Open stream or download playlist'}
            </p>
            <div className="space-y-1.5">
              {PLAYER_OPTIONS.map((player) => {
                const isPreferred = player.id === preferredPlayerId;
                const isBusy = busyPlayer === player.id;
                return (
                  <button
                    key={player.id}
                    type="button"
                    disabled={busyPlayer !== null}
                    onClick={() => handleLaunchPlayer(player)}
                    className={`w-full min-h-[52px] flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border transition-colors text-left cursor-pointer disabled:opacity-50 ${
                      isPreferred
                        ? 'bg-white text-[#080B12] border-white hover:bg-slate-100'
                        : 'bg-[#131928] text-white border-white/[0.07] hover:bg-[#192136]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Play
                        className={`w-4 h-4 shrink-0 ${
                          isPreferred ? 'text-[#080B12] fill-[#080B12]' : 'text-amber-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">
                          {player.name}
                          {isPreferred ? ' (Preferred)' : ''}
                        </p>
                        <p
                          className={`text-xs truncate ${
                            isPreferred ? 'text-slate-600' : 'text-slate-400'
                          }`}
                        >
                          {player.subtitle}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-medium shrink-0 ${
                        isPreferred ? 'text-slate-700' : 'text-slate-400'
                      }`}
                    >
                      {isBusy ? 'Starting...' : <ExternalLink className="w-4 h-4" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Copy Link & Playlist Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={busyPlayer !== null}
              onClick={handleCopyLink}
              className="min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm font-medium text-slate-100 hover:bg-white/[0.1] transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-amber-400" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Link Copied' : 'Copy Stream Link'}</span>
            </button>

            {canDownloadPlaylist && (
              <button
                type="button"
                disabled={busyPlayer !== null}
                onClick={handleDownloadPlaylist}
                className="min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm font-medium text-slate-100 hover:bg-white/[0.1] transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{busyPlayer === 'playlist' ? 'Building...' : 'Playlist (.m3u)'}</span>
              </button>
            )}
          </div>

          {/* Helpful note */}
          <div className="flex items-start gap-2.5 text-xs text-slate-400 pt-1">
            <HardDrive className="w-4 h-4 shrink-0 mt-0.5 text-slate-500" />
            <p className="leading-relaxed">
              Streams original raw quality directly from Google Drive. If no player opens on Android, install VLC or copy the link into your player. Stream links stay valid for ~1 hour.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
