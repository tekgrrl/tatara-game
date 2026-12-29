import { useEffect, useMemo, useState } from 'react';
import type { BuildingCategory } from '@tatara/contracts';
import { canAfford, formatResourceBundle } from '@tatara/sim-core';
import type { CityViewProps } from '../types';
import {
  CATEGORY_ORDER,
  classifyAlertSeverity,
  countAidedBuildings,
  formatBuildingSummary,
  formatDurationCompact,
  formatDurationLong,
  formatProductionOptionYield,
  getActiveProductionYieldInfo,
  getBuildingAidInfo,
  getBuildingCategoryLabel,
  getBuildingFacingDirection,
  getSellEligibility,
  getWorkshopStaffingInfo,
  groupBuildingsByStatus,
  indexBuildingDefs,
  indexPlacedBuildings,
  type BuildingStatusWithAid,
  type GridHighlightFilter,
} from './accessibleHelpers';
import { SmartBuildPanel } from './SmartBuildPanel';
import { SpatialGridExplorer } from './SpatialGridExplorer';
import './AccessibleCityView.css';

type TownSubView = 'grid' | 'build' | 'operations';

type AccessibleCityViewProps = CityViewProps & {
  readOnly?: boolean;
  visitingLabel?: string;
};

export function AccessibleCityView(props: AccessibleCityViewProps) {
  const {
    state,
    observation,
    gameData,
    highContrast,
    busy,
    onExecuteCommand,
    onAnnounce,
    readOnly = false,
    visitingLabel,
  } = props;

  const [subView, setSubView] = useState<TownSubView>('grid');
  const [highlightFilter, setHighlightFilter] = useState<GridHighlightFilter>('all');
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [directoryCategory, setDirectoryCategory] = useState<BuildingCategory | 'all'>('all');
  const [confirmSellId, setConfirmSellId] = useState<string | null>(null);

  // Reset to Town Grid whenever switching between own city and visited neighbor cities
  useEffect(() => {
    setSubView('grid');
    setHighlightFilter('all');
    setAlertsOpen(false);
    setDirectoryCategory('all');
    setConfirmSellId(null);
  }, [state.id]);

  // If entering readOnly while on Smart Build, return to Town Grid
  useEffect(() => {
    if (readOnly && subView === 'build') {
      setSubView('grid');
    }
  }, [readOnly, subView]);

  const defMap = useMemo(() => indexBuildingDefs(gameData.buildings), [gameData.buildings]);
  const placedMap = useMemo(
    () => indexPlacedBuildings(state.city.buildings),
    [state.city.buildings],
  );

  const groups = useMemo(
    () => groupBuildingsByStatus(observation.buildings, defMap),
    [observation.buildings, defMap],
  );

  const aidCounts = useMemo(
    () => countAidedBuildings(state, observation),
    [state, observation],
  );

  const presentCategories = useMemo(() => {
    const counts = new Map<BuildingCategory, number>();
    for (const b of observation.buildings) {
      counts.set(b.category, (counts.get(b.category) ?? 0) + 1);
    }
    return CATEGORY_ORDER.filter((cat) => (counts.get(cat) ?? 0) > 0).map((cat) => ({
      category: cat,
      label: getBuildingCategoryLabel(cat),
      count: counts.get(cat) ?? 0,
    }));
  }, [observation.buildings]);

  const filteredDirectory = useMemo(() => {
    const list =
      directoryCategory === 'all'
        ? observation.buildings
        : observation.buildings.filter((b) => b.category === directoryCategory);
    return [...list].sort(
      (a, b) => a.name.localeCompare(b.name) || a.row - b.row || a.col - b.col,
    );
  }, [observation.buildings, directoryCategory]);

  const handleCollectAll = async () => {
    if (readOnly) return;
    await onExecuteCommand({ type: 'collect_all' });
    onAnnounce(
      `Collected from all ${observation.counts.readyToCollect} ready building${observation.counts.readyToCollect === 1 ? '' : 's'}.`,
    );
  };

  const handleCollectOne = async (instanceId: string, name: string) => {
    if (readOnly) return;
    await onExecuteCommand({ type: 'collect_building', instanceId });
    onAnnounce(`Collected resources from ${name}.`);
  };

  const handleStartProduction = async (
    instanceId: string,
    buildingName: string,
    optionId: string,
    optionName: string,
  ) => {
    if (readOnly) return;
    await onExecuteCommand({ type: 'start_production', instanceId, optionId });
    onAnnounce(`Started ${optionName} at ${buildingName}.`);
  };

  const handleSellBuilding = async (instanceId: string, name: string) => {
    if (readOnly) return;
    await onExecuteCommand({ type: 'sell_building', instanceId });
    setConfirmSellId(null);
    onAnnounce(`Sold ${name}.`);
  };

  const jumpToGridHighlight = (filter: GridHighlightFilter, label: string) => {
    setSubView('grid');
    setHighlightFilter((prev) => (subView === 'grid' && prev === filter ? 'all' : filter));
    onAnnounce(`Town Grid: ${label}.`);
  };

  const criticalSummary = useMemo(() => {
    if (readOnly) return null;
    if (observation.counts.disconnected > 0) {
      return `${observation.counts.disconnected} building${observation.counts.disconnected === 1 ? '' : 's'} disconnected from road`;
    }
    if (observation.happiness.tier === 'unhappy') {
      return `Citizens unhappy (50% output) — add +${observation.happiness.required - observation.happiness.provided} happiness`;
    }
    return null;
  }, [readOnly, observation]);

  const opsAttentionCount = observation.counts.readyToCollect + observation.counts.idleProduction;
  const happinessPct = Math.round(observation.happiness.productivityMultiplier * 100);

  return (
    <div
      className={`town-overview-root ${highContrast ? 'a11y-hc' : ''}`}
      aria-label={
        readOnly
          ? `Visiting ${observation.cityName} — Town Overview (Read-Only)`
          : `${observation.cityName} Town Overview`
      }
    >
      {/* Compact Single-Row Top Strip: Sub-View Switcher + Status Pills + Expandable Alerts */}
      <div className="town-topbar card">
        <div className="town-topbar-left">
          <h2 className="sr-only">
            {readOnly
              ? `${visitingLabel ?? `Visiting ${observation.cityName}`} — Town Overview (Read-Only)`
              : `${observation.cityName} — Town Overview`}
          </h2>

          <div className="town-subtabs" role="tablist" aria-label="Town Overview sub-views">
            <button
              type="button"
              role="tab"
              id="town-tab-grid"
              aria-selected={subView === 'grid'}
              aria-controls="town-panel-grid"
              className={`town-subtab ${subView === 'grid' ? 'town-subtab-active' : ''}`}
              onClick={() => {
                setSubView('grid');
                onAnnounce('Opened Town Grid.');
              }}
            >
              Town Grid
            </button>

            {!readOnly && (
              <button
                type="button"
                role="tab"
                id="town-tab-build"
                aria-selected={subView === 'build'}
                aria-controls="town-panel-build"
                className={`town-subtab ${subView === 'build' ? 'town-subtab-active' : ''}`}
                onClick={() => {
                  setSubView('build');
                  onAnnounce('Opened Smart Build and City Expansions.');
                }}
              >
                Smart Build
                {observation.counts.availableExpansions > 0 && (
                  <span className="town-subtab-badge">
                    +{observation.counts.availableExpansions}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              role="tab"
              id="town-tab-operations"
              aria-selected={subView === 'operations'}
              aria-controls="town-panel-operations"
              className={`town-subtab ${subView === 'operations' ? 'town-subtab-active' : ''}`}
              onClick={() => {
                setSubView('operations');
                onAnnounce(readOnly ? 'Opened Building List.' : 'Opened Operations and Building List.');
              }}
            >
              {readOnly ? 'Buildings List' : 'Operations & List'}
              {!readOnly && opsAttentionCount > 0 && (
                <span className="town-subtab-badge">{opsAttentionCount}</span>
              )}
            </button>
          </div>

          {readOnly && (
            <span className="town-visit-summary">
              <strong>{visitingLabel ?? `Visiting ${observation.cityName}`}</strong> •{' '}
              {observation.eraName} • {observation.happiness.tier.toUpperCase()} ({happinessPct}%) •{' '}
              {observation.counts.totalBuildings} bldgs
              {aidCounts.totalAided > 0 &&
                ` • ★${aidCounts.motivatedCount} ✦${aidCounts.polishedCount}`}
            </span>
          )}
        </div>

        <div className="town-topbar-right">
          {/* Compact Interactive Status Pills */}
          <div className="town-status-pills" aria-label="Quick city status">
            <button
              type="button"
              className={`town-status-chip ${observation.counts.readyToCollect > 0 ? 'town-chip-ready' : ''}`}
              onClick={() => jumpToGridHighlight('ready', 'Highlighting ready buildings')}
              title="Highlight ready buildings on grid"
            >
              Ready <strong>{observation.counts.readyToCollect}</strong>
            </button>

            <button
              type="button"
              className={`town-status-chip ${observation.counts.idleProduction > 0 ? 'town-chip-idle' : ''}`}
              onClick={() => jumpToGridHighlight('idle', 'Highlighting idle workshops')}
              title="Highlight idle workshops on grid"
            >
              Idle <strong>{observation.counts.idleProduction}</strong>
            </button>

            <button
              type="button"
              className={`town-status-chip ${observation.counts.disconnected > 0 ? 'town-chip-danger' : ''}`}
              onClick={() => jumpToGridHighlight('disconnected', 'Highlighting disconnected buildings')}
              title="Highlight disconnected buildings on grid"
            >
              No Road <strong>{observation.counts.disconnected}</strong>
            </button>

            {aidCounts.totalAided > 0 && (
              <span className="badge a11y-badge-aid" title="Motivated and Polished buildings">
                ★ {aidCounts.motivatedCount} • ✦ {aidCounts.polishedCount}
              </span>
            )}
          </div>

          {!readOnly && observation.counts.readyToCollect > 0 && (
            <button
              type="button"
              className="btn btn-primary a11y-btn-sm"
              disabled={busy}
              onClick={() => void handleCollectAll()}
            >
              Collect All ({observation.counts.readyToCollect})
            </button>
          )}

          {!readOnly && (
            <button
              type="button"
              className={`btn a11y-btn-sm ${observation.alerts.length > 0 && criticalSummary ? 'a11y-btn-danger-outline' : ''}`}
              aria-expanded={alertsOpen}
              aria-controls="town-alerts-drawer"
              onClick={() => setAlertsOpen((open) => !open)}
            >
              Alerts ({observation.alerts.length}) {alertsOpen ? '▴' : '▾'}
            </button>
          )}
        </div>
      </div>

      {/* 1-Line Critical Alert Strip (only shown if disconnected or unhappy and drawer is collapsed) */}
      {!readOnly && criticalSummary && !alertsOpen && (
        <div className="town-critical-strip" role="status">
          <span className="badge a11y-alert-badge-warning">WARNING</span>
          <span>{criticalSummary}</span>
          <button
            type="button"
            className="btn a11y-btn-sm"
            onClick={() => setAlertsOpen(true)}
          >
            View All Alerts
          </button>
        </div>
      )}

      {/* Expandable Alerts Drawer (collapsed by default — no wall of boxes!) */}
      {!readOnly && alertsOpen && (
        <section
          id="town-alerts-drawer"
          aria-labelledby="a11y-alerts-heading"
          className="card town-alerts-drawer"
        >
          <div className="town-alerts-head">
            <h3 id="a11y-alerts-heading" className="a11y-heading-4">
              City Alerts ({observation.alerts.length})
            </h3>
            <button
              type="button"
              className="btn a11y-btn-sm"
              onClick={() => setAlertsOpen(false)}
            >
              Close
            </button>
          </div>
          {observation.alerts.length === 0 ? (
            <p className="a11y-empty-state">All clear — no urgent city alerts.</p>
          ) : (
            <ul className="a11y-alert-list">
              {observation.alerts.map((alert, index) => {
                const severity = classifyAlertSeverity(alert);
                const badgeText =
                  severity === 'warning' ? 'WARNING' : severity === 'action' ? 'ACTION' : 'TIP';
                return (
                  <li
                    key={`${index}-${alert}`}
                    className={`a11y-alert-card a11y-alert-${severity}`}
                  >
                    <span className={`badge a11y-alert-badge-${severity}`}>{badgeText}</span>
                    <span>{alert}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* SUB-VIEW 1 (DEFAULT): FoE-Style Town Grid + Side-by-Side Tile Inspector */}
      {subView === 'grid' && (
        <div id="town-panel-grid" role="tabpanel" aria-labelledby="town-tab-grid">
          <SpatialGridExplorer
            {...props}
            highlightFilter={highlightFilter}
            onChangeHighlightFilter={setHighlightFilter}
          />
        </div>
      )}

      {/* SUB-VIEW 2: Smart Build & City Expansions */}
      {!readOnly && subView === 'build' && (
        <div id="town-panel-build" role="tabpanel" aria-labelledby="town-tab-build">
          <SmartBuildPanel {...props} />
        </div>
      )}

      {/* SUB-VIEW 3: Compact Operations & Filterable Building List */}
      {subView === 'operations' && (
        <div
          id="town-panel-operations"
          role="tabpanel"
          aria-labelledby="town-tab-operations"
          className="town-ops-stack"
        >
          {/* Compact City Operations */}
          <section
            id="a11y-operations"
            aria-labelledby="a11y-operations-heading"
            className="card a11y-section"
          >
            <div className="a11y-section-header">
              <h3 id="a11y-operations-heading" className="a11y-heading-3">
                {readOnly ? `${observation.cityName} — Building Status` : 'City Operations'}
              </h3>
              {!readOnly && groups.ready.length > 0 && (
                <button
                  type="button"
                  className="btn btn-primary a11y-btn-sm"
                  disabled={busy}
                  onClick={() => void handleCollectAll()}
                >
                  Collect All Ready ({groups.ready.length})
                </button>
              )}
            </div>

            <div className="town-ops-columns">
              {/* Ready to Collect */}
              <div className="a11y-subsection">
                <h4 className="a11y-heading-4">Ready to Collect ({groups.ready.length})</h4>
                {groups.ready.length === 0 ? (
                  <p className="a11y-empty-state">No buildings ready to collect.</p>
                ) : (
                  <ul className="a11y-op-list">
                    {groups.ready.map((b) => {
                      const placed = placedMap.get(b.instanceId);
                      const aid = getBuildingAidInfo(
                        b as BuildingStatusWithAid,
                        placed,
                        observation.timestampMs,
                      );
                      return (
                        <li key={b.instanceId} className="a11y-op-card a11y-op-ready">
                          <div className="a11y-op-info">
                            <div className="a11y-op-title-row">
                              <strong>{b.name}</strong>
                              {aid.badgeLabel && (
                                <span className="badge a11y-badge-aid">{aid.badgeLabel}</span>
                              )}
                              <span className="a11y-coord">
                                ({b.col}, {b.row})
                              </span>
                            </div>
                          </div>
                          {!readOnly && (
                            <button
                              type="button"
                              className="btn btn-primary a11y-btn-sm"
                              disabled={busy}
                              onClick={() => void handleCollectOne(b.instanceId, b.name)}
                            >
                              Collect
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Under Construction & Producing */}
              <div className="a11y-subsection">
                <h4 className="a11y-heading-4">
                  Producing &amp; Building ({groups.inProgress.length})
                </h4>
                {groups.inProgress.length === 0 ? (
                  <p className="a11y-empty-state">No active timers.</p>
                ) : (
                  <ul className="a11y-op-list">
                    {groups.inProgress.map((b) => {
                      const def = defMap.get(b.defId);
                      const placed = placedMap.get(b.instanceId);
                      const aid = getBuildingAidInfo(
                        b as BuildingStatusWithAid,
                        placed,
                        observation.timestampMs,
                      );
                      const staffing = getWorkshopStaffingInfo(observation, def?.category);
                      const activeProd = getActiveProductionYieldInfo(
                        placed,
                        def,
                        observation,
                        aid.isMotivated,
                      );
                      return (
                        <li key={b.instanceId} className="a11y-op-card">
                          <div className="a11y-op-info">
                            <div className="a11y-op-title-row">
                              <strong>{b.name}</strong>
                              <span
                                className={`badge ${b.status === 'constructing' ? 'badge-warning' : 'badge-info'}`}
                              >
                                {b.status === 'constructing' ? 'Building' : 'Producing'}
                              </span>
                              {staffing.isUnderstaffed && (
                                <span className="badge badge-warning">
                                  ⚠ Understaffed ({staffing.staffingPct}%)
                                </span>
                              )}
                              {aid.badgeLabel && (
                                <span className="badge a11y-badge-aid">{aid.badgeLabel}</span>
                              )}
                              <span className="a11y-coord">
                                ({b.col}, {b.row})
                              </span>
                            </div>
                            <p className="a11y-muted">
                              {b.readyInSec !== undefined
                                ? `Ready in ${formatDurationLong(b.readyInSec)}`
                                : formatBuildingSummary(
                                    b as BuildingStatusWithAid,
                                    def,
                                    placed,
                                    observation.timestampMs,
                                  )}
                              {activeProd
                                ? ` • ${activeProd.optionName}: ${activeProd.yieldText}`
                                : ''}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            {/* Idle Workshops & Goods Buildings */}
            <div className="a11y-subsection">
              <h4 className="a11y-heading-4">
                Idle Workshops &amp; Goods Buildings ({groups.idleProduction.length})
              </h4>
              {groups.idleProduction.length === 0 ? (
                <p className="a11y-empty-state">
                  All workshops and goods buildings are currently producing or constructing.
                </p>
              ) : (
                <div className="a11y-idle-list">
                  {groups.idleProduction.map((b) => {
                    const def = defMap.get(b.defId);
                    const placed = placedMap.get(b.instanceId);
                    const aid = getBuildingAidInfo(
                      b as BuildingStatusWithAid,
                      placed,
                      observation.timestampMs,
                    );
                    const options = def?.productionOptions ?? [];
                    const disconnected = Boolean(def?.requiresRoad && !b.connected);
                    const staffing = getWorkshopStaffingInfo(observation, def?.category);

                    return (
                      <article
                        key={b.instanceId}
                        className="a11y-workshop-card"
                        aria-labelledby={`idle-${b.instanceId}`}
                      >
                        <div className="a11y-op-title-row">
                          <h5 id={`idle-${b.instanceId}`} className="a11y-heading-5">
                            {b.name}
                          </h5>
                          <span
                            className={`badge ${disconnected ? 'badge-danger' : 'badge-warning'}`}
                          >
                            {disconnected ? 'Disconnected' : 'Idle'}
                          </span>
                          {staffing.isUnderstaffed && (
                            <span className="badge badge-warning">
                              ⚠ Understaffed ({staffing.staffingPct}%)
                            </span>
                          )}
                          {aid.badgeLabel && (
                            <span className="badge a11y-badge-aid">{aid.badgeLabel}</span>
                          )}
                          <span className="a11y-coord">
                            ({b.col}, {b.row}) • {b.width}×{b.height}
                          </span>
                        </div>

                        {staffing.isUnderstaffed && staffing.calloutText && (
                          <p className="a11y-warning-note" role="status">
                            {staffing.calloutText}
                          </p>
                        )}

                        {readOnly ? (
                          <p className="a11y-muted">
                            {disconnected
                              ? 'Disconnected from road network.'
                              : 'Idle — awaiting a production order.'}
                          </p>
                        ) : disconnected ? (
                          <p className="a11y-disabled-note">
                            Connect this building’s entrance to a road before starting production.
                          </p>
                        ) : (
                          <div
                            className="a11y-prod-grid"
                            role="group"
                            aria-label={`Production options for ${b.name} at column ${b.col}, row ${b.row}`}
                          >
                            {options.map((opt) => {
                              const affordable = !opt.cost || canAfford(state.inventory, opt.cost);
                              const yieldText = def
                                ? formatProductionOptionYield(opt, def, observation, aid.isMotivated)
                                : `+${formatResourceBundle(opt.outputs)}`;
                              const costText = opt.cost ? formatResourceBundle(opt.cost) : null;

                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  className="btn a11y-prod-btn"
                                  disabled={busy || !affordable}
                                  onClick={() =>
                                    void handleStartProduction(
                                      b.instanceId,
                                      b.name,
                                      opt.id,
                                      opt.name,
                                    )
                                  }
                                >
                                  <span className="a11y-prod-title">
                                    {opt.name} ({formatDurationCompact(opt.durationSec)})
                                  </span>
                                  <span className="a11y-prod-detail">
                                    {yieldText}
                                    {costText ? ` • Cost: ${costText}` : ''}
                                  </span>
                                  {!affordable && (
                                    <span className="a11y-prod-warn">Need {costText}</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* All Buildings Directory Table */}
          <section
            id="a11y-all-buildings"
            aria-labelledby="a11y-all-buildings-heading"
            className="card a11y-section"
          >
            <div className="a11y-section-header">
              <h3 id="a11y-all-buildings-heading" className="a11y-heading-3">
                All Buildings ({observation.counts.totalBuildings})
              </h3>
            </div>

            <div
              className="a11y-filter-bar"
              role="group"
              aria-label="Filter city buildings by category"
            >
              <button
                type="button"
                className={`btn a11y-filter-btn ${directoryCategory === 'all' ? 'btn-primary' : ''}`}
                aria-pressed={directoryCategory === 'all'}
                onClick={() => setDirectoryCategory('all')}
              >
                All ({observation.buildings.length})
              </button>
              {presentCategories.map((cat) => (
                <button
                  key={cat.category}
                  type="button"
                  className={`btn a11y-filter-btn ${directoryCategory === cat.category ? 'btn-primary' : ''}`}
                  aria-pressed={directoryCategory === cat.category}
                  onClick={() => setDirectoryCategory(cat.category)}
                >
                  {cat.label} ({cat.count})
                </button>
              ))}
            </div>

            <div className="data-table-wrap">
              <table className="data-table a11y-buildings-table">
                <thead>
                  <tr>
                    <th scope="col">Building</th>
                    <th scope="col">Category</th>
                    <th scope="col">Location &amp; Facing</th>
                    <th scope="col">Road</th>
                    <th scope="col">Status</th>
                    <th scope="col">Aid Boost</th>
                    {!readOnly && <th scope="col">Manage</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredDirectory.map((b) => {
                    const def = defMap.get(b.defId);
                    const placed = placedMap.get(b.instanceId);
                    const aid = getBuildingAidInfo(
                      b as BuildingStatusWithAid,
                      placed,
                      observation.timestampMs,
                    );
                    const sell = readOnly ? null : getSellEligibility(b, def, observation);
                    const isConfirming = !readOnly && confirmSellId === b.instanceId;

                    return (
                      <tr key={b.instanceId}>
                        <td>
                          <strong>{b.name}</strong>
                        </td>
                        <td>{getBuildingCategoryLabel(b.category)}</td>
                        <td>
                          ({b.col}, {b.row}) • {b.width}×{b.height}
                          {def?.requiresRoad
                            ? ` • ${getBuildingFacingDirection(b, placed).label}`
                            : ''}
                        </td>
                        <td>
                          {def?.requiresRoad ? (
                            <span
                              className={`badge ${b.connected ? 'badge-ready' : 'badge-danger'}`}
                            >
                              {b.connected ? 'Connected' : 'Disconnected'}
                            </span>
                          ) : def?.category === 'road' ? (
                            <span
                              className={`badge ${b.connected ? 'badge-ready' : 'badge-warning'}`}
                            >
                              {b.connected ? 'Connected Road' : 'Unlinked Road'}
                            </span>
                          ) : (
                            <span className="badge badge-neutral">Not Required</span>
                          )}
                        </td>
                        <td>
                          {b.status === 'ready'
                            ? 'Ready to collect'
                            : b.status === 'constructing'
                              ? `Building (${formatDurationCompact(b.readyInSec ?? 0)} left)`
                              : b.status === 'producing'
                                ? `Producing (${formatDurationCompact(b.readyInSec ?? 0)} left)`
                                : b.status === 'idle'
                                  ? 'Idle'
                                  : 'Active'}
                        </td>
                        <td>
                          {aid.badgeLabel ? (
                            <span
                              className="badge a11y-badge-aid"
                              title={aid.ariaPhrase ?? undefined}
                            >
                              {aid.badgeLabel}
                            </span>
                          ) : (
                            <span className="a11y-muted">—</span>
                          )}
                        </td>
                        {!readOnly && sell && (
                          <td>
                            {sell.allowed ? (
                              isConfirming ? (
                                <div className="a11y-confirm-group">
                                  <button
                                    type="button"
                                    className="btn a11y-btn-danger a11y-btn-sm"
                                    disabled={busy}
                                    onClick={() => void handleSellBuilding(b.instanceId, b.name)}
                                  >
                                    Confirm Sell ({sell.refundSummary})
                                  </button>
                                  <button
                                    type="button"
                                    className="btn a11y-btn-sm"
                                    disabled={busy}
                                    onClick={() => setConfirmSellId(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  className="btn a11y-btn-danger-outline a11y-btn-sm"
                                  disabled={busy}
                                  onClick={() => setConfirmSellId(b.instanceId)}
                                >
                                  Sell
                                </button>
                              )
                            ) : (
                              <span className="a11y-muted" title={sell.reason}>
                                {def && !def.canSell ? 'Permanent' : 'Workers employed'}
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
