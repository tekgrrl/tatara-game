import { useCallback, useEffect, useState } from 'react';
import { AccessibleCityView } from './accessible/AccessibleCityView';
import { TechTreeView } from './accessible/TechTreeView';
import { CombatCampaignPanel } from './combat/CombatCampaignPanel';
import { CommandPalette } from './components/CommandPalette';
import { CommunityPanel } from './components/CommunityPanel';
import { GuildPanel } from './components/GuildPanel';
import { HudBar } from './components/HudBar';
import { TradeMarketPanel } from './components/TradeMarketPanel';
import { WondersPanel } from './components/WondersPanel';
import { useTataraWorld } from './hooks/useTataraWorld';
import { IsometricCityCanvas } from './isometric/IsometricCityCanvas';
import type { AppTab, CityViewMode, FontScale } from './types';

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function readStoredFontScale(): FontScale {
  try {
    const num = Number(window.localStorage.getItem('tatara_font_scale'));
    if (num === 100 || num === 125 || num === 150 || num === 175 || num === 200) {
      return num;
    }
  } catch {
    // ignore storage errors
  }
  return 100;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return target.isContentEditable;
}

function tabToCityMode(tab: AppTab, fallback: CityViewMode): CityViewMode {
  if (tab === 'city-visual') return 'visual';
  if (tab === 'city-accessible') return 'accessible';
  if (tab === 'city-split') return 'split';
  return fallback;
}

function cityModeToTab(mode: CityViewMode): AppTab {
  if (mode === 'visual') return 'city-visual';
  if (mode === 'accessible') return 'city-accessible';
  return 'city-split';
}

function formatCooldownShort(sec: number): string {
  if (sec <= 0) return 'ready';
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${sec}s`;
}

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('city-visual');
  const [preferredCityMode, setPreferredCityMode] = useState<CityViewMode>('visual');
  const [placingBuildingDefId, setPlacingBuildingDefId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [highContrast, setHighContrast] = useState<boolean>(() =>
    readStoredBool('tatara_high_contrast', false),
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    const osPrefers =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return readStoredBool('tatara_reduced_motion', osPrefers);
  });
  const [fontScale, setFontScale] = useState<FontScale>(() => readStoredFontScale());

  // Persistent polite status announcer (suffix toggles invisible space so repeated messages still announce)
  const [announcement, setAnnouncement] = useState('');
  const [announceToggle, setAnnounceToggle] = useState(false);

  const handleAnnounce = useCallback((message: string) => {
    setAnnounceToggle((prev) => !prev);
    setAnnouncement(message);
  }, []);

  const worldData = useTataraWorld({
    worldId: 'default',
    onAnnounce: handleAnnounce,
  });

  // Sync theme, reduced motion, and font scale attributes to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', highContrast ? 'high-contrast' : 'standard');
    root.setAttribute('data-reduced-motion', reducedMotion ? 'true' : 'false');
    root.style.setProperty('--font-scale', String(fontScale / 100));
    try {
      window.localStorage.setItem('tatara_high_contrast', String(highContrast));
      window.localStorage.setItem('tatara_reduced_motion', String(reducedMotion));
      window.localStorage.setItem('tatara_font_scale', String(fontScale));
    } catch {
      // ignore storage errors
    }
  }, [highContrast, reducedMotion, fontScale]);

  const cityViewMode = tabToCityMode(activeTab, preferredCityMode);
  const visitingCity = worldData.visitingCity;
  const isVisiting = visitingCity !== null;

  const handleSelectCityViewMode = useCallback(
    (mode: CityViewMode) => {
      setPreferredCityMode(mode);
      setActiveTab(cityModeToTab(mode));
      const label =
        mode === 'visual'
          ? 'Visual Isometric city view'
          : mode === 'accessible'
            ? 'Accessible Semantic city view'
            : 'Split city view';
      handleAnnounce(`Switched to ${label}.`);
    },
    [handleAnnounce],
  );

  const handleSelectTab = useCallback((tab: AppTab) => {
    setActiveTab(tab);
    if (tab === 'city-visual') setPreferredCityMode('visual');
    if (tab === 'city-accessible') setPreferredCityMode('accessible');
    if (tab === 'city-split') setPreferredCityMode('split');
  }, []);

  const handleVisitNeighbor = useCallback(
    async (targetPlayerId: string) => {
      setPlacingBuildingDefId(null);
      const ok = await worldData.visitNeighbor(targetPlayerId);
      if (ok) {
        setActiveTab(cityModeToTab(preferredCityMode));
      }
    },
    [preferredCityMode, worldData],
  );

  const handleReturnHome = useCallback(() => {
    worldData.returnHome();
  }, [worldData]);

  const handleCollectAll = useCallback(() => {
    if (!worldData.observation || worldData.busy) return;
    if (isVisiting) {
      handleAnnounce(
        `You are visiting ${visitingCity.player.cityName} in read-only mode. Return to your city to collect resources.`,
      );
      return;
    }
    if (worldData.observation.counts.readyToCollect === 0) {
      handleAnnounce('No buildings are ready to collect right now.');
      return;
    }
    void worldData.executeCommand({ type: 'collect_all' });
  }, [handleAnnounce, isVisiting, visitingCity, worldData]);

  // Global keyboard shortcuts: Ctrl+K or '/' command palette, 'C' collect all, 'M' toggle visual/accessible
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }

      if (paletteOpen || isEditableTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }

      if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleCollectAll();
        return;
      }

      if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        const nextMode: CityViewMode = cityViewMode === 'accessible' ? 'visual' : 'accessible';
        handleSelectCityViewMode(nextMode);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cityViewMode, handleCollectAll, handleSelectCityViewMode, paletteOpen]);

  const readyCount = worldData.observation?.counts.readyToCollect ?? 0;
  const openTradesCount = worldData.trades.filter((t) => t.status === 'open').length;
  const conqueredCount = worldData.campaignSectors.filter((s) => s.conquered).length;
  const totalSectors = worldData.campaignSectors.length;

  const activeCityState = visitingCity ? visitingCity.state : worldData.state;
  const activeCityObservation = visitingCity ? visitingCity.observation : worldData.observation;
  const visitingLabel = visitingCity
    ? `${visitingCity.player.cityName} (${visitingCity.player.eraName}) — ${visitingCity.player.name}`
    : undefined;
  const visitingNeighborInfo = visitingCity
    ? worldData.neighbors.find((n) => n.playerId === visitingCity.player.id)
    : undefined;
  const canAidVisited = visitingNeighborInfo ? visitingNeighborInfo.canAid : true;

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Persistent polite live region for screen readers */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement ? `${announcement}${announceToggle ? '\u200B' : ''}` : ''}
      </div>

      {worldData.observation && (
        <HudBar
          observation={worldData.observation}
          nextRpInSec={worldData.nextRpInSec}
          cityViewMode={cityViewMode}
          highContrast={highContrast}
          reducedMotion={reducedMotion}
          fontScale={fontScale}
          busy={worldData.busy}
          onChangeCityViewMode={handleSelectCityViewMode}
          onToggleHighContrast={() => {
            setHighContrast((prev) => {
              const next = !prev;
              handleAnnounce(next ? 'High contrast theme enabled.' : 'Standard theme enabled.');
              return next;
            });
          }}
          onToggleReducedMotion={() => {
            setReducedMotion((prev) => {
              const next = !prev;
              handleAnnounce(next ? 'Reduced motion enabled.' : 'Standard motion enabled.');
              return next;
            });
          }}
          onChangeFontScale={(scale) => {
            setFontScale(scale);
            handleAnnounce(`Text size set to ${scale} percent.`);
          }}
          onDevTick={() => void worldData.devTick(60)}
        />
      )}

      {worldData.observation && (
        <nav className="app-nav" aria-label="Primary sections">
          <div className="tab-list" role="tablist" aria-label="Game views">
            <button
              type="button"
              role="tab"
              id="tab-city-visual"
              aria-selected={activeTab === 'city-visual'}
              aria-controls="panel-main"
              className="tab-btn"
              onClick={() => handleSelectTab('city-visual')}
            >
              City Visual
            </button>
            <button
              type="button"
              role="tab"
              id="tab-city-accessible"
              aria-selected={activeTab === 'city-accessible'}
              aria-controls="panel-main"
              className="tab-btn"
              onClick={() => handleSelectTab('city-accessible')}
            >
              City Accessible
            </button>
            <button
              type="button"
              role="tab"
              id="tab-city-split"
              aria-selected={activeTab === 'city-split'}
              aria-controls="panel-main"
              className="tab-btn"
              onClick={() => handleSelectTab('city-split')}
            >
              Split View
            </button>
            <button
              type="button"
              role="tab"
              id="tab-tech-tree"
              aria-selected={activeTab === 'tech-tree'}
              aria-controls="panel-main"
              className="tab-btn"
              onClick={() => handleSelectTab('tech-tree')}
            >
              Tech Tree
            </button>
            <button
              type="button"
              role="tab"
              id="tab-trade-market"
              aria-selected={activeTab === 'trade-market'}
              aria-controls="panel-main"
              className="tab-btn"
              onClick={() => handleSelectTab('trade-market')}
            >
              Trade Market
              {openTradesCount > 0 && <span className="badge badge-info">{openTradesCount}</span>}
            </button>
            <button
              type="button"
              role="tab"
              id="tab-guilds"
              aria-selected={activeTab === 'guilds'}
              aria-controls="panel-main"
              className="tab-btn"
              onClick={() => handleSelectTab('guilds')}
            >
              Guilds
            </button>
            <button
              type="button"
              role="tab"
              id="tab-wonders"
              aria-selected={activeTab === 'wonders'}
              aria-controls="panel-main"
              className="tab-btn"
              onClick={() => handleSelectTab('wonders')}
            >
              Wonders
              {worldData.wonders.length > 0 && (
                <span className="badge badge-neutral">{worldData.wonders.length}</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              id="tab-campaign"
              aria-selected={activeTab === 'campaign'}
              aria-controls="panel-main"
              className="tab-btn"
              onClick={() => handleSelectTab('campaign')}
            >
              Campaign
              {worldData.activeBattle && worldData.activeBattle.status === 'active' ? (
                <span className="badge badge-warning">Battle</span>
              ) : totalSectors > 0 ? (
                <span className="badge badge-neutral">
                  {conqueredCount}/{totalSectors}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              role="tab"
              id="tab-community"
              aria-selected={activeTab === 'community'}
              aria-controls="panel-main"
              className="tab-btn"
              onClick={() => handleSelectTab('community')}
            >
              Community
            </button>
          </div>

          <div className="quick-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={worldData.busy || readyCount === 0 || isVisiting}
              onClick={handleCollectAll}
              title={
                isVisiting
                  ? 'Return to your city to collect resources'
                  : 'Collect all finished buildings (Shortcut: C)'
              }
            >
              Collect All {readyCount > 0 ? `(${readyCount})` : ''}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setPaletteOpen(true)}
              title="Open Command Palette (Ctrl+K or /)"
            >
              Commands <kbd className="kbd">Ctrl+K</kbd>
            </button>
          </div>
        </nav>
      )}

      <main id="main-content" className="app-main" tabIndex={-1}>
        {worldData.loading && !worldData.observation && (
          <section className="status-panel" role="status" aria-live="polite">
            <h2>Loading Tatara: Ages of Making…</h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
              Connecting to the Tatara world server and loading Hearthstone…
            </p>
          </section>
        )}

        {worldData.error && !worldData.observation && (
          <section className="status-panel" role="alert">
            <h2>Unable to Connect to Tatara Server</h2>
            <p style={{ margin: 0 }}>{worldData.error}</p>
            <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              Start the backend with <code>npm run start:server</code> (default port 3001), then
              retry.
            </p>
            <div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void worldData.refreshAll()}
              >
                Retry Connection
              </button>
            </div>
          </section>
        )}

        {worldData.actionError && (
          <div className="banner banner-error" role="alert">
            <span>{worldData.actionError}</span>
            <button type="button" className="btn" onClick={worldData.clearActionError}>
              Dismiss
            </button>
          </div>
        )}

        {visitingCity && (
          <section
            className="visiting-banner"
            role="region"
            aria-label="Visiting neighbor city"
          >
            <div className="visiting-banner-info">
              <span className="badge badge-warning">Read-Only Visit</span>
              <strong>
                Visiting {visitingCity.player.cityName} ({visitingCity.player.eraName}) — Read-Only
              </strong>
              <span className="visiting-banner-sub">
                Led by {visitingCity.player.name} &middot; Score{' '}
                {visitingCity.player.score.toLocaleString()}
              </span>
            </div>
            <div className="visiting-banner-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={worldData.busy || !canAidVisited}
                onClick={() => void worldData.aidNeighbor(visitingCity.player.id)}
              >
                {canAidVisited
                  ? `Aid ${visitingCity.player.name}`
                  : `Aided (${formatCooldownShort(visitingNeighborInfo?.nextAidInSec ?? 0)})`}
              </button>
              <button type="button" className="btn btn-secondary" onClick={handleReturnHome}>
                Return to My City
              </button>
            </div>
          </section>
        )}

        {worldData.state &&
          worldData.observation &&
          worldData.gameData &&
          activeCityState &&
          activeCityObservation && (
            <div id="panel-main" role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
              {activeTab === 'city-visual' && (
                <IsometricCityCanvas
                  state={activeCityState}
                  observation={activeCityObservation}
                  gameData={worldData.gameData}
                  highContrast={highContrast}
                  reducedMotion={reducedMotion}
                  busy={worldData.busy}
                  placingBuildingDefId={isVisiting ? null : placingBuildingDefId}
                  onSelectPlacingBuilding={isVisiting ? () => undefined : setPlacingBuildingDefId}
                  onExecuteCommand={worldData.executeCommand}
                  onFetchPlacementCandidates={worldData.fetchPlacementCandidates}
                  onAnnounce={handleAnnounce}
                  readOnly={isVisiting}
                  visitingLabel={visitingLabel}
                />
              )}

              {activeTab === 'city-accessible' && (
                <AccessibleCityView
                  state={activeCityState}
                  observation={activeCityObservation}
                  gameData={worldData.gameData}
                  highContrast={highContrast}
                  reducedMotion={reducedMotion}
                  busy={worldData.busy}
                  placingBuildingDefId={isVisiting ? null : placingBuildingDefId}
                  onSelectPlacingBuilding={isVisiting ? () => undefined : setPlacingBuildingDefId}
                  onExecuteCommand={worldData.executeCommand}
                  onFetchPlacementCandidates={worldData.fetchPlacementCandidates}
                  onAnnounce={handleAnnounce}
                  readOnly={isVisiting}
                  visitingLabel={visitingLabel}
                />
              )}

              {activeTab === 'city-split' && (
                <div className="split-view-grid">
                  <div className="split-pane">
                    <IsometricCityCanvas
                      state={activeCityState}
                      observation={activeCityObservation}
                      gameData={worldData.gameData}
                      highContrast={highContrast}
                      reducedMotion={reducedMotion}
                      busy={worldData.busy}
                      placingBuildingDefId={isVisiting ? null : placingBuildingDefId}
                      onSelectPlacingBuilding={
                        isVisiting ? () => undefined : setPlacingBuildingDefId
                      }
                      onExecuteCommand={worldData.executeCommand}
                      onFetchPlacementCandidates={worldData.fetchPlacementCandidates}
                      onAnnounce={handleAnnounce}
                      readOnly={isVisiting}
                      visitingLabel={visitingLabel}
                    />
                  </div>
                  <div className="split-pane">
                    <AccessibleCityView
                      state={activeCityState}
                      observation={activeCityObservation}
                      gameData={worldData.gameData}
                      highContrast={highContrast}
                      reducedMotion={reducedMotion}
                      busy={worldData.busy}
                      placingBuildingDefId={isVisiting ? null : placingBuildingDefId}
                      onSelectPlacingBuilding={
                        isVisiting ? () => undefined : setPlacingBuildingDefId
                      }
                      onExecuteCommand={worldData.executeCommand}
                      onFetchPlacementCandidates={worldData.fetchPlacementCandidates}
                      onAnnounce={handleAnnounce}
                      readOnly={isVisiting}
                      visitingLabel={visitingLabel}
                    />
                  </div>
                </div>
              )}

              {activeTab === 'tech-tree' && (
                <TechTreeView
                  state={worldData.state}
                  observation={worldData.observation}
                  gameData={worldData.gameData}
                  busy={worldData.busy}
                  onExecuteCommand={worldData.executeCommand}
                  onAnnounce={handleAnnounce}
                />
              )}

              {activeTab === 'trade-market' && (
                <TradeMarketPanel
                  currentPlayerId={worldData.playerId}
                  goodsInventory={worldData.observation.resources.goods}
                  trades={worldData.trades}
                  busy={worldData.busy}
                  onCreateTrade={worldData.createTrade}
                  onAcceptTrade={worldData.acceptTrade}
                  onCancelTrade={worldData.cancelTrade}
                  onRefresh={() => void worldData.refreshAll()}
                  onAnnounce={handleAnnounce}
                />
              )}

              {activeTab === 'guilds' && (
                <GuildPanel
                  currentPlayerId={worldData.playerId}
                  guilds={worldData.guilds}
                  busy={worldData.busy}
                  onCreateGuild={worldData.createGuild}
                  onJoinGuild={worldData.joinGuild}
                  onLeaveGuild={worldData.leaveGuild}
                  onPostMessage={worldData.postGuildMessage}
                  onDevTick={() => void worldData.devTick(60)}
                  onRefresh={() => void worldData.refreshAll()}
                  onAnnounce={handleAnnounce}
                />
              )}

              {activeTab === 'wonders' && (
                <WondersPanel
                  currentPlayerId={worldData.playerId}
                  availableRp={worldData.observation.resources.researchPoints}
                  coins={worldData.observation.resources.coins}
                  supplies={worldData.observation.resources.supplies}
                  goodsInventory={worldData.observation.resources.goods}
                  wonders={worldData.wonders}
                  wonderDefs={worldData.wonderDefs}
                  busy={worldData.busy}
                  onBuildWonder={worldData.buildWonder}
                  onContributeWonder={worldData.contributeWonder}
                  onDevTick={() => void worldData.devTick(60)}
                  onRefresh={() => void worldData.refreshAll()}
                />
              )}

              {activeTab === 'campaign' && (
                <CombatCampaignPanel
                  campaignSectors={worldData.campaignSectors}
                  activeBattle={worldData.activeBattle}
                  busy={worldData.busy}
                  highContrast={highContrast}
                  reducedMotion={reducedMotion}
                  onStartBattle={worldData.startBattle}
                  onBattleAction={worldData.executeBattleAction}
                  onAutoResolve={worldData.autoResolveBattle}
                  onRetreat={worldData.retreatBattle}
                  onCloseBattle={worldData.clearBattle}
                  onAnnounce={handleAnnounce}
                />
              )}

              {activeTab === 'community' && (
                <CommunityPanel
                  world={worldData.world}
                  currentPlayerId={worldData.playerId}
                  viewerEra={worldData.observation.era}
                  visitingPlayerId={visitingCity?.player.id ?? null}
                  gameData={worldData.gameData}
                  leaderboard={worldData.leaderboard}
                  neighbors={worldData.neighbors}
                  feed={worldData.feed}
                  telemetry={worldData.telemetry}
                  lastTickReport={worldData.lastTickReport}
                  busy={worldData.busy}
                  onDevTick={() => void worldData.devTick(60)}
                  onRefresh={() => void worldData.refreshAll()}
                  onVisitNeighbor={(pid) => void handleVisitNeighbor(pid)}
                  onAidNeighbor={(pid) => void worldData.aidNeighbor(pid)}
                  onReturnHome={handleReturnHome}
                />
              )}
            </div>
          )}
      </main>

      <footer className="shortcut-bar" aria-label="Keyboard shortcuts">
        <span>
          <kbd className="kbd">C</kbd> Collect All
        </span>
        <span>
          <kbd className="kbd">Ctrl+K</kbd> or <kbd className="kbd">/</kbd> Command Palette
        </span>
        <span>
          <kbd className="kbd">M</kbd> Toggle Visual / Accessible Mode
        </span>
        <span>
          <kbd className="kbd">R</kbd> Rotate Building (in placement mode)
        </span>
      </footer>

      <CommandPalette
        open={paletteOpen}
        legalActions={worldData.observation?.legalActions ?? []}
        busy={worldData.busy}
        onClose={() => setPaletteOpen(false)}
        onExecuteCommand={worldData.executeCommand}
        onAnnounce={handleAnnounce}
      />
    </div>
  );
}

export default App;
