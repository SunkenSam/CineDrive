import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Clock,
  Download,
  Film,
  Home,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Star,
  Tv,
  WifiOff,
  X,
} from 'lucide-react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setItemWatched } from '../db/schema';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { useAppStore } from '../state/store';
import { ManualMatchModal } from './ManualMatchModal';
import { PlaySheet } from './PlaySheet';

export const AppShell: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const scan = useAppStore((s) => s.scan);
  const startScan = useAppStore((s) => s.startScan);
  const cancelScan = useAppStore((s) => s.cancelScan);
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const pendingWatchPrompt = useAppStore((s) => s.pendingWatchPrompt);
  const setPendingWatchPrompt = useAppStore((s) => s.setPendingWatchPrompt);
  const pushToast = useAppStore((s) => s.pushToast);

  const [showWatchPrompt, setShowWatchPrompt] = useState(false);

  const needsMatchCount = useLiveQuery(
    () =>
      db.titles
        .filter((t) => t.matchConfidence === 'unmatched' || t.matchConfidence === 'low_confidence')
        .count(),
    [],
    0
  );

  // Trigger watched prompt when user returns to the app from an external video player
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && pendingWatchPrompt) {
        setShowWatchPrompt(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [pendingWatchPrompt]);

  const handleWatchPromptAnswer = async (watched: boolean) => {
    if (pendingWatchPrompt && watched) {
      await setItemWatched(pendingWatchPrompt.titleId, pendingWatchPrompt.itemId, true);
      pushToast(`Marked ${pendingWatchPrompt.label} as watched.`, 'success');
    }
    setShowWatchPrompt(false);
    setPendingWatchPrompt(null);
  };

  const navItems = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: '/search', label: 'Search', icon: Search },
    { to: '/movies', label: 'Movies', icon: Film },
    { to: '/tv', label: 'TV Shows', icon: Tv },
    { to: '/anime', label: 'Anime', icon: Sparkles },
    { to: '/favorites', label: 'Favorites', icon: Star },
    { to: '/recent', label: 'New', icon: Clock },
    { to: '/watchlist', label: 'Watchlist', icon: Bookmark },
  ];

  const mobileNavItems = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: '/movies', label: 'Movies', icon: Film },
    { to: '/tv', label: 'TV', icon: Tv },
    { to: '/anime', label: 'Anime', icon: Sparkles },
    { to: '/search', label: 'Search', icon: Search },
  ];

  const handleRescanClick = () => {
    if (!isOnline) {
      pushToast('Cannot rescan while offline.', 'error');
      return;
    }
    if (scan.active) return;
    startScan();
  };

  return (
    <div className="min-h-screen bg-[#080B12] text-[#F4F6FA] flex flex-col md:flex-row">
      {/* Tablet & Desktop Slim Navigation Rail */}
      <aside className="hidden md:flex md:flex-col md:w-[76px] xl:w-[216px] shrink-0 sticky top-0 h-screen bg-[#0B0F1A] border-r border-white/[0.07] z-30 select-none">
        {/* Brand Wordmark */}
        <div className="h-16 flex items-center justify-center xl:justify-start xl:px-5 border-b border-white/[0.06]">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-amber-400 rounded-lg cursor-pointer"
          >
            <img src="/icon.svg" alt="" className="w-8 h-8 rounded-lg shrink-0" />
            <span className="hidden xl:inline font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
              CineDrive
            </span>
          </button>
        </div>

        {/* Main Navigation */}
        <nav className="flex-1 overflow-y-auto py-4 px-2.5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={item.label}
                className={({ isActive }) =>
                  `group relative flex items-center justify-center xl:justify-start gap-3 min-h-[44px] px-3 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-white/[0.07] text-white'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`w-5 h-5 shrink-0 transition-colors ${
                        isActive ? 'text-amber-400' : 'text-slate-400 group-hover:text-slate-200'
                      }`}
                    />
                    <span className="hidden xl:inline truncate">{item.label}</span>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="hidden xl:block ml-auto w-1.5 h-1.5 rounded-full bg-amber-400"
                      />
                    )}
                  </>
                )}
              </NavLink>
            );
          })}

          {needsMatchCount > 0 && (
            <NavLink
              to="/needs-match"
              title="Needs Match"
              className={({ isActive }) =>
                `group flex items-center justify-center xl:justify-start gap-3 min-h-[44px] px-3 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-amber-400/15 text-amber-300'
                    : 'text-amber-400/80 hover:text-amber-300 hover:bg-amber-400/10'
                }`
              }
            >
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span className="hidden xl:inline truncate">Needs Match</span>
              <span className="hidden xl:inline ml-auto font-mono text-xs tabular-nums text-amber-300">
                {needsMatchCount}
              </span>
            </NavLink>
          )}
        </nav>

        {/* Bottom Utility Actions */}
        <div className="p-2.5 border-t border-white/[0.06] space-y-1">
          {!isInstalled && (isInstallable || isIOS) && (
            <button
              type="button"
              onClick={() => (isInstallable ? install() : setShowIOSGuide(true))}
              title="Install App"
              className="flex w-full items-center justify-center xl:justify-start gap-3 min-h-[44px] px-3 rounded-xl text-sm font-medium text-amber-300 bg-amber-400/10 hover:bg-amber-400/20 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-5 h-5 shrink-0" />
              <span className="hidden xl:inline truncate">Install App</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleRescanClick}
            disabled={scan.active || !isOnline}
            title={scan.active ? 'Scanning Drive...' : 'Rescan Drive'}
            className="flex w-full items-center justify-center xl:justify-start gap-3 min-h-[44px] px-3 rounded-xl text-sm font-medium text-slate-400 hover:text-white hover:bg-white/[0.04] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-5 h-5 shrink-0 ${scan.active ? 'animate-spin text-amber-400' : ''}`} />
            <span className="hidden xl:inline truncate">
              {scan.active ? 'Scanning...' : 'Rescan'}
            </span>
          </button>

          <NavLink
            to="/settings"
            title="Settings"
            className={({ isActive }) =>
              `flex items-center justify-center xl:justify-start gap-3 min-h-[44px] px-3 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-white/[0.07] text-white'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Settings className={`w-5 h-5 shrink-0 ${isActive ? 'text-amber-400' : ''}`} />
                <span className="hidden xl:inline truncate">Settings</span>
              </>
            )}
          </NavLink>
        </div>
      </aside>

      {/* Mobile Compact Top Header */}
      <header className="md:hidden sticky top-0 z-30 h-14 px-4 bg-[#080B12]/90 backdrop-blur-md border-b border-white/[0.07] flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex items-center gap-2 cursor-pointer"
        >
          <img src="/icon.svg" alt="" className="w-7 h-7 rounded-md" />
          <span className="font-display text-base font-bold text-white whitespace-nowrap">
            CineDrive
          </span>
        </button>

        <div className="flex items-center gap-1">
          {!isInstalled && (isInstallable || isIOS) && (
            <button
              type="button"
              onClick={() => (isInstallable ? install() : setShowIOSGuide(true))}
              aria-label="Install App"
              className="w-10 h-10 flex items-center justify-center rounded-lg text-amber-400 hover:bg-white/[0.06]"
            >
              <Download className="w-5 h-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/favorites')}
            aria-label="Favorites"
            className={`w-10 h-10 flex items-center justify-center rounded-lg ${
              location.pathname === '/favorites' ? 'text-amber-400' : 'text-slate-300'
            }`}
          >
            <Star className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => navigate('/watchlist')}
            aria-label="Watchlist"
            className={`w-10 h-10 flex items-center justify-center rounded-lg ${
              location.pathname === '/watchlist' ? 'text-amber-400' : 'text-slate-300'
            }`}
          >
            <Bookmark className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-label="Settings"
            className={`w-10 h-10 flex items-center justify-center rounded-lg ${
              location.pathname === '/settings' ? 'text-amber-400' : 'text-slate-300'
            }`}
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 pb-24 md:pb-12">
        {/* Non-intrusive Offline Banner */}
        {!isOnline && (
          <div className="bg-amber-500/15 border-b border-amber-400/25 px-4 py-2 text-xs text-amber-200 flex items-center justify-center gap-2">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>Offline Mode — Browsing cached library. Play and Rescan require a connection.</span>
          </div>
        )}

        <Outlet />
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-16 pb-safe bg-[#0B0F1A]/95 backdrop-blur-md border-t border-white/[0.08] grid grid-cols-5 items-center"
      >
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center h-full gap-1 transition-colors ${
                  isActive ? 'text-amber-400' : 'text-slate-400'
                }`
              }
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium tracking-tight">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Active Scan Progress Bar */}
      {scan.active && (
        <div className="fixed bottom-20 md:bottom-5 left-4 right-4 md:left-auto md:right-6 md:w-[390px] z-40 rounded-2xl bg-[#131928]/95 backdrop-blur-md border border-white/12 p-4 shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
              <p className="text-xs font-semibold text-white truncate">
                {scan.stage === 'listing' &&
                  `Listing folders (${scan.foldersScanned} folders · ${scan.filesFound} files)`}
                {scan.stage === 'parsing' && `Parsing ${scan.filesFound} files...`}
                {scan.stage === 'matching' &&
                  `Matching metadata (${scan.matchedCount} of ${scan.totalToMatch})`}
                {scan.stage === 'saving' && 'Saving library offline...'}
              </p>
            </div>
            <button
              type="button"
              onClick={cancelScan}
              className="px-2.5 py-1 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              Cancel
            </button>
          </div>
          {scan.currentLabel && (
            <p className="mt-1.5 text-[11px] font-mono text-slate-400 truncate">
              {scan.currentLabel}
            </p>
          )}
          <div className="mt-2.5 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-all duration-200"
              style={{
                width:
                  scan.stage === 'matching' && scan.totalToMatch > 0
                    ? `${Math.max(8, Math.round((scan.matchedCount / scan.totalToMatch) * 100))}%`
                    : scan.stage === 'saving'
                      ? '96%'
                      : '35%',
              }}
            />
          </div>
        </div>
      )}

      {/* Mark as Watched Return Toast */}
      {showWatchPrompt && pendingWatchPrompt && (
        <div className="fixed bottom-20 md:bottom-6 left-4 right-4 md:left-1/2 md:-translate-x-1/2 md:w-auto md:min-w-[360px] z-50 rounded-2xl bg-[#161E31] border border-amber-400/30 px-4 py-3.5 shadow-2xl flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-amber-400 font-medium">Finished watching?</p>
            <p className="text-sm font-semibold text-white truncate">
              Mark {pendingWatchPrompt.label} as watched?
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleWatchPromptAnswer(false)}
              className="min-h-[38px] px-3.5 rounded-lg bg-white/[0.06] text-xs font-medium text-slate-300 hover:bg-white/[0.12] cursor-pointer"
            >
              No
            </button>
            <button
              type="button"
              onClick={() => handleWatchPromptAnswer(true)}
              className="min-h-[38px] px-4 rounded-lg bg-amber-400 text-[#080B12] text-xs font-semibold hover:bg-amber-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Yes
            </button>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed top-16 md:top-5 right-4 z-50 flex flex-col gap-2 max-w-sm">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-xs font-medium shadow-xl border backdrop-blur-md ${
                t.tone === 'error'
                  ? 'bg-red-950/90 border-red-500/30 text-red-100'
                  : t.tone === 'success'
                    ? 'bg-[#121A2B]/95 border-amber-400/30 text-slate-100'
                    : 'bg-[#121A2B]/95 border-white/10 text-slate-200'
              }`}
            >
              <span>{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* iOS Safari Install Guide */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#111725] border border-white/10 p-6 shadow-2xl">
            <h3 className="font-display text-lg font-semibold text-white">Install CineDrive</h3>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">
              1. Tap the <strong>Share</strong> button in your browser toolbar.<br />
              2. Scroll down and tap <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full h-11 rounded-xl bg-white text-[#080B12] text-sm font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Global Overlays */}
      <PlaySheet />
      <ManualMatchModal />
    </div>
  );
};
