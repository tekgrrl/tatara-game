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
  getBuildingAidInfo,
  getBuildingCategoryLabel,
  getBuildingFacingDirection,
  getSellEligibility,
  groupBuildingsByStatus,
  indexBuildingDefs,
  indexPlacedBuildings,
  type BuildingStatusWithAid,
} from './accessibleHelpers';
import { SmartBuildPanel } from './SmartBuildPanel';
import { SpatialGridExplorer } from './SpatialGridExplorer';
import './AccessibleCityView.css';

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

  const [directoryCategory, setDirectoryCategory] = useState<BuildingCategory | 'all'>('all');
  const [confirmSellId, setConfirmSellId] = useState<string | null>(null);

  // Reset local filter/sell confirmation state when switching between own city and visited neighbors
  useEffect(() => {
    setDirectoryCategory('all');
    setConfirmSellId(null);
  }, [state.id]);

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

  const happinessPct = Math.round(observation.happiness.productivityMultiplier * 100);
  const headingTitle = readOnly
    ? `${visitingLabel ?? `Visiting ${observation.cityName}`} — Semantic City View (Read-Only)`
    : `${observation.cityName} — Semantic City Dashboard`;

  return (
    <div
      className={`a11y-city-root ${highContrast ? 'a11y-hc' : ''}`}
      aria-label={
        readOnly
          ? `Visiting ${observation.cityName} in Read-Only Accessible Semantic Mode`
          : 'Accessible Semantic City Dashboard'
      }
    >
      {/* Top Quick Actions & Summary Bar */}
      <section aria-labelledby="a11y-dashboard-heading" className="card a11y-hero">
        <div className="a11y-hero-top">
          <div>
            <div className="a11y-op-title-row">
              <h2 id="a11y-dashboard-heading" className="a11y-heading-2">
                {headingTitle}
              </h2>
              {readOnly && <span className="badge badge-info">Read-Only Visit</span>}
            </div>
            <p className="a11y-muted">
              {readOnly ? `Ruler: ${observation.playerName} • ` : ''}
              {observation.eraName} • Score {observation.score} • Happiness:{' '}
              <strong>
                {observation.happiness.tier.toUpperCase()} ({happinessPct}% output)
              </strong>{' '}
              • Available Population: <strong>{observation.population.available}</strong> (
              {observation.population.used}/{observation.population.total} employed)
            </p>
          </div>

          {!readOnly && (
            <div className="a11y-quick-cta">
              <button
                type="button"
                className="btn btn-primary a11y-btn-lg"
                disabled={busy || observation.counts.readyToCollect === 0}
                onClick={() => void handleCollectAll()}
              >
                Collect All Ready ({observation.counts.readyToCollect})
              </button>
            </div>
          )}
        </div>

        {/* Summary Counters */}
        <ul className="a11y-stat-strip" aria-label="City status counts">
          <li className="a11y-stat-pill">
            <span className="a11y-stat-label">Total Buildings</span>
            <strong className="a11y-stat-value">{observation.counts.totalBuildings}</strong>
          </li>
          <li className="a11y-stat-pill">
            <span className="a11y-stat-label">Ready</span>
            <strong className="a11y-stat-value">{observation.counts.readyToCollect}</strong>
          </li>
          <li className="a11y-stat-pill">
            <span className="a11y-stat-label">Idle Workshops</span>
            <strong className="a11y-stat-value">{observation.counts.idleProduction}</strong>
          </li>
          <li className="a11y-stat-pill">
            <span className="a11y-stat-label">In Progress</span>
            <strong className="a11y-stat-value">{groups.inProgress.length}</strong>
          </li>
          <li className="a11y-stat-pill">
            <span className="a11y-stat-label">Disconnected</span>
            <strong className="a11y-stat-value">{observation.counts.disconnected}</strong>
          </li>
          <li className="a11y-stat-pill">
            <span className="a11y-stat-label">Motivated (★ 2×)</span>
            <strong className="a11y-stat-value">{aidCounts.motivatedCount}</strong>
          </li>
          <li className="a11y-stat-pill">
            <span className="a11y-stat-label">Polished (✦ 2×)</span>
            <strong className="a11y-stat-value">{aidCounts.polishedCount}</strong>
          </li>
          {!readOnly && (
            <li className="a11y-stat-pill">
              <span className="a11y-stat-label">Expansions Ready</span>
              <strong className="a11y-stat-value">{observation.counts.availableExpansions}</strong>
            </li>
          )}
        </ul>

        {/* Section Jump Navigation */}
        <nav aria-label="Jump to accessible city section" className="a11y-jump-nav">
          {!readOnly && (
            <a href="#a11y-alerts" className="a11y-jump-link">
              Alerts ({observation.alerts.length})
            </a>
          )}
          <a href="#a11y-operations" className="a11y-jump-link">
            {readOnly ? 'City Status' : 'City Operations'}
          </a>
          {!readOnly && (
            <a href="#a11y-smart-build" className="a11y-jump-link">
              Smart Placement
            </a>
          )}
          <a href="#a11y-spatial-grid" className="a11y-jump-link">
            Spatial Grid Map
          </a>
          <a href="#a11y-all-buildings" className="a11y-jump-link">
            All Buildings ({observation.counts.totalBuildings})
          </a>
        </nav>
      </section>

      {/* Alerts Region (own city only) */}
      {!readOnly && (
        <section
          id="a11y-alerts"
          aria-labelledby="a11y-alerts-heading"
          className="card a11y-section"
        >
          <h3 id="a11y-alerts-heading" className="a11y-heading-3">
            City Alerts ({observation.alerts.length})
          </h3>
          {observation.alerts.length === 0 ? (
            <p className="a11y-empty-state">
              All clear — your settlement has no urgent alerts right now.
            </p>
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

      {/* Grouped City Operations / Status */}
      <section
        id="a11y-operations"
        aria-labelledby="a11y-operations-heading"
        className="card a11y-section"
      >
        <h3 id="a11y-operations-heading" className="a11y-heading-3">
          {readOnly ? `${observation.cityName} — Grouped City Status` : 'City Operations'}
        </h3>

        {/* 1. Ready to Collect */}
        <div className="a11y-subsection">
          <div className="a11y-subsection-header">
            <h4 className="a11y-heading-4">Ready to Collect ({groups.ready.length})</h4>
            {!readOnly && groups.ready.length > 1 && (
              <button
                type="button"
                className="btn btn-primary a11y-btn-sm"
                disabled={busy}
                onClick={() => void handleCollectAll()}
              >
                Collect All ({groups.ready.length})
              </button>
            )}
          </div>

          {groups.ready.length === 0 ? (
            <p className="a11y-empty-state">No buildings are ready to collect yet.</p>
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
                        <span className="badge badge-ready">Ready</span>
                        {aid.badgeLabel && (
                          <span className="badge a11y-badge-aid">{aid.badgeLabel}</span>
                        )}
                        <span className="a11y-coord">
                          ({b.col}, {b.row})
                        </span>
                      </div>
                      <p className="a11y-muted">
                        {formatBuildingSummary(
                          b as BuildingStatusWithAid,
                          defMap.get(b.defId),
                          placed,
                          observation.timestampMs,
                        )}
                      </p>
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        className="btn btn-primary"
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

        {/* 2. Idle Workshops & Goods Buildings */}
        <div className="a11y-subsection">
          <h4 className="a11y-heading-4">
            Idle Workshops &amp; Goods Buildings ({groups.idleProduction.length})
          </h4>
          {groups.idleProduction.length === 0 ? (
            <p className="a11y-empty-state">
              All workshops and goods buildings are currently producing or under construction.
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
                      <span className={`badge ${disconnected ? 'badge-danger' : 'badge-warning'}`}>
                        {disconnected ? 'Disconnected' : 'Idle'}
                      </span>
                      {aid.badgeLabel && (
                        <span className="badge a11y-badge-aid">{aid.badgeLabel}</span>
                      )}
                      <span className="a11y-coord">
                        Col {b.col}, Row {b.row} • {b.width}×{b.height}
                      </span>
                    </div>

                    {readOnly ? (
                      <p className="a11y-muted">
                        {disconnected
                          ? 'Disconnected from road network.'
                          : 'Idle — awaiting a production order.'}
                        {aid.ariaPhrase ? ` ${aid.ariaPhrase}.` : ''}
                      </p>
                    ) : disconnected ? (
                      <p className="a11y-disabled-note">
                        This building is disconnected from the Town Hall road network. Build a road
                        adjacent to it before starting production.
                      </p>
                    ) : (
                      <div
                        className="a11y-prod-grid"
                        role="group"
                        aria-label={`Production options for ${b.name} at column ${b.col}, row ${b.row}`}
                      >
                        {options.map((opt) => {
                          const affordable = !opt.cost || canAfford(state.inventory, opt.cost);
                          const outputText = formatResourceBundle(opt.outputs);
                          const costText = opt.cost ? formatResourceBundle(opt.cost) : null;

                          return (
                            <button
                              key={opt.id}
                              type="button"
                              className="btn a11y-prod-btn"
                              disabled={busy || !affordable}
                              onClick={() =>
                                void handleStartProduction(b.instanceId, b.name, opt.id, opt.name)
                              }
                            >
                              <span className="a11y-prod-title">
                                {opt.name} ({formatDurationCompact(opt.durationSec)})
                              </span>
                              <span className="a11y-prod-detail">
                                Outputs: {outputText}
                                {costText ? ` • Costs: ${costText}` : ''}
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

        {/* 3. Under Construction & Producing */}
        <div className="a11y-subsection">
          <h4 className="a11y-heading-4">
            Under Construction &amp; Producing ({groups.inProgress.length})
          </h4>
          {groups.inProgress.length === 0 ? (
            <p className="a11y-empty-state">No buildings are currently constructing or producing.</p>
          ) : (
            <ul className="a11y-op-list">
              {groups.inProgress.map((b) => {
                const placed = placedMap.get(b.instanceId);
                const aid = getBuildingAidInfo(
                  b as BuildingStatusWithAid,
                  placed,
                  observation.timestampMs,
                );
                return (
                  <li key={b.instanceId} className="a11y-op-card">
                    <div className="a11y-op-info">
                      <div className="a11y-op-title-row">
                        <strong>{b.name}</strong>
                        <span
                          className={`badge ${b.status === 'constructing' ? 'badge-warning' : 'badge-info'}`}
                        >
                          {b.status === 'constructing' ? 'Constructing' : 'Producing'}
                        </span>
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
                              defMap.get(b.defId),
                              placed,
                              observation.timestampMs,
                            )}
                        {aid.ariaPhrase ? ` • ${aid.ariaPhrase}` : ''}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Embedded Smart Placement Assistant (hidden in read-only visit mode) */}
      {!readOnly && <SmartBuildPanel {...props} />}

      {/* Embedded WCAG ARIA Spatial Grid Explorer (always available, read-only aware) */}
      <SpatialGridExplorer {...props} />

      {/* All Buildings Directory */}
      <section
        id="a11y-all-buildings"
        aria-labelledby="a11y-all-buildings-heading"
        className="card a11y-section"
      >
        <div className="a11y-section-header">
          <div>
            <h3 id="a11y-all-buildings-heading" className="a11y-heading-3">
              All Buildings ({observation.counts.totalBuildings})
            </h3>
            <p className="a11y-muted">
              {readOnly
                ? 'Filter by category to inspect building locations, road connectivity, and active Motivate/Polish boosts.'
                : 'Filter by category to inspect coordinates, road connectivity, active aid boosts, and safely sell buildings with confirmation.'}
            </p>
          </div>
        </div>

        <div className="a11y-filter-bar" role="group" aria-label="Filter city buildings by category">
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
                <th scope="col">Location &amp; Size</th>
                <th scope="col">Road Status</th>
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
                        ? ` • Faces ${getBuildingFacingDirection(b, placed).label}`
                        : ''}
                    </td>
                    <td>
                      {def?.requiresRoad ? (
                        <span className={`badge ${b.connected ? 'badge-ready' : 'badge-danger'}`}>
                          {b.connected ? 'Connected' : 'Disconnected'}
                        </span>
                      ) : def?.category === 'road' ? (
                        <span className={`badge ${b.connected ? 'badge-ready' : 'badge-warning'}`}>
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
                          ? `Constructing (${formatDurationCompact(b.readyInSec ?? 0)} left)`
                          : b.status === 'producing'
                            ? `Producing (${formatDurationCompact(b.readyInSec ?? 0)} left)`
                            : b.status === 'idle'
                              ? 'Idle'
                              : 'Active'}
                    </td>
                    <td>
                      {aid.badgeLabel ? (
                        <span className="badge a11y-badge-aid" title={aid.ariaPhrase ?? undefined}>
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
  );
}
