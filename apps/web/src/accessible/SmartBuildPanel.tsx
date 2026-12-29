import { useMemo, useState } from 'react';
import type { BuildingCategory, PlacementCandidate } from '@tatara/contracts';
import { formatFacingDirection, getAvailableExpansionPlots } from '@tatara/sim-core';
import type { CityViewProps } from '../types';
import {
  describeExpansionPlot,
  formatDurationCompact,
  formatRotationLabel,
  groupUnlockedBuildingsByCategory,
  ROTATION_FACING_MAP,
} from './accessibleHelpers';

type CandidateState = {
  loading: boolean;
  error: string | null;
  candidates: PlacementCandidate[] | null;
};

export function SmartBuildPanel({
  state,
  observation,
  gameData,
  busy,
  placingBuildingDefId,
  onSelectPlacingBuilding,
  onExecuteCommand,
  onFetchPlacementCandidates,
  onAnnounce,
}: CityViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<BuildingCategory | 'all'>('all');
  const [candidatesByDef, setCandidatesByDef] = useState<Record<string, CandidateState>>({});

  const catalogGroups = useMemo(
    () => groupUnlockedBuildingsByCategory(state, observation, gameData),
    [state, observation, gameData],
  );

  const visibleGroups = useMemo(
    () =>
      selectedCategory === 'all'
        ? catalogGroups
        : catalogGroups.filter((g) => g.category === selectedCategory),
    [catalogGroups, selectedCategory],
  );

  const expansionPlots = useMemo(() => {
    if (state.city.availableExpansions <= 0) return [];
    return getAvailableExpansionPlots(state.city).map((p) =>
      describeExpansionPlot(p, state.city.plotSize),
    );
  }, [state.city]);

  const handleFindBestSpots = async (defId: string, name: string) => {
    setCandidatesByDef((prev) => ({
      ...prev,
      [defId]: { loading: true, error: null, candidates: prev[defId]?.candidates ?? null },
    }));
    try {
      const candidates = await onFetchPlacementCandidates(defId);
      setCandidatesByDef((prev) => ({
        ...prev,
        [defId]: { loading: false, error: null, candidates },
      }));
      if (candidates.length === 0) {
        onAnnounce(
          `No valid road-connected spots found for ${name}. Try extending a road or placing a city expansion.`,
        );
      } else {
        onAnnounce(
          `Found ${candidates.length} ranked placement spot${candidates.length === 1 ? '' : 's'} for ${name}. Top spot: ${candidates[0]!.summary}.`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch placement spots.';
      setCandidatesByDef((prev) => ({
        ...prev,
        [defId]: { loading: false, error: msg, candidates: null },
      }));
      onAnnounce(`Could not find spots for ${name}: ${msg}`);
    }
  };

  const handleBuildAtCandidate = async (defId: string, name: string, cand: PlacementCandidate) => {
    const rotation = cand.rotation ?? 0;
    const facing = cand.facing ?? ROTATION_FACING_MAP[rotation];
    await onExecuteCommand({
      type: 'place_building',
      defId,
      col: cand.col,
      row: cand.row,
      rotation,
    });
    // Clear stale candidates for this building so next search reflects updated grid
    setCandidatesByDef((prev) => {
      const next = { ...prev };
      delete next[defId];
      return next;
    });
    onAnnounce(
      `Built ${name} at Column ${cand.col}, Row ${cand.row}, entrance facing ${formatFacingDirection(facing)}.`,
    );
  };

  const handlePlaceExpansion = async (px: number, py: number, label: string) => {
    await onExecuteCommand({ type: 'place_expansion', px, py });
    onAnnounce(`Expanded city land to ${label}.`);
  };

  return (
    <section
      id="a11y-smart-build"
      aria-labelledby="a11y-smart-build-heading"
      className="card a11y-section"
    >
      <div className="a11y-section-header">
        <div>
          <h3 id="a11y-smart-build-heading" className="a11y-heading-3">
            Smart Placement Assistant &amp; City Expansions
          </h3>
          <p className="a11y-muted">
            Build without manual map hunting. Select &ldquo;Find Best Spots&rdquo; for ranked,
            road-connected locations with one-click placement, or send any building to the Visual
            Map.
          </p>
        </div>
      </div>

      {/* City Expansions Sub-panel */}
      <div
        className={`a11y-expansion-box ${state.city.availableExpansions > 0 ? 'a11y-expansion-ready' : ''}`}
        role="region"
        aria-labelledby="a11y-expansions-heading"
      >
        <div className="a11y-expansion-header">
          <h4 id="a11y-expansions-heading" className="a11y-heading-4">
            City Expansions
          </h4>
          <span
            className={`badge ${state.city.availableExpansions > 0 ? 'badge-ready' : 'badge-neutral'}`}
          >
            {state.city.availableExpansions} Ready • {state.city.unlockedPlots.length} Plots
            Unlocked
          </span>
        </div>

        {state.city.availableExpansions > 0 ? (
          expansionPlots.length > 0 ? (
            <div className="a11y-expansion-grid">
              {expansionPlots.map((plot) => (
                <div key={plot.key} className="a11y-expansion-card">
                  <div>
                    <strong>{plot.label}</strong>
                    <div className="a11y-muted">{plot.tileRange}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => void handlePlaceExpansion(plot.px, plot.py, plot.label)}
                  >
                    Place Expansion
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="a11y-muted">All available plots on the city grid are already unlocked.</p>
          )
        ) : (
          <p className="a11y-muted">
            No expansions available right now. Research technologies like The Wheel or Cultivation
            &amp; Ritual in the Tech Tree to earn new 4×4 land plots.
          </p>
        )}
      </div>

      {/* Category Filter Pills */}
      <div className="a11y-filter-bar" role="group" aria-label="Filter buildable buildings by category">
        <button
          type="button"
          className={`btn a11y-filter-btn ${selectedCategory === 'all' ? 'btn-primary' : ''}`}
          aria-pressed={selectedCategory === 'all'}
          onClick={() => setSelectedCategory('all')}
        >
          All Categories ({catalogGroups.reduce((sum, g) => sum + g.entries.length, 0)})
        </button>
        {catalogGroups.map((group) => (
          <button
            key={group.category}
            type="button"
            className={`btn a11y-filter-btn ${selectedCategory === group.category ? 'btn-primary' : ''}`}
            aria-pressed={selectedCategory === group.category}
            onClick={() => setSelectedCategory(group.category)}
          >
            {group.label} ({group.entries.length})
          </button>
        ))}
      </div>

      {/* Grouped Unlocked Buildings */}
      <div className="a11y-catalog-groups">
        {visibleGroups.map((group) => (
          <div key={group.category} className="a11y-catalog-group">
            <h4 className="a11y-heading-4 a11y-group-title">{group.label}</h4>
            <div className="a11y-card-grid">
              {group.entries.map((entry) => {
                const { def } = entry;
                const candState = candidatesByDef[def.id];
                const isSelectedForVisualMap = placingBuildingDefId === def.id;

                return (
                  <article
                    key={def.id}
                    className={`a11y-build-card ${!entry.canBuildNow ? 'a11y-build-card-disabled' : ''}`}
                    aria-labelledby={`build-card-${def.id}`}
                  >
                    <div className="a11y-card-top">
                      <h5 id={`build-card-${def.id}`} className="a11y-heading-5">
                        {def.name}
                      </h5>
                      <div className="a11y-badge-row">
                        <span className="badge badge-neutral">
                          {def.footprint.width}×{def.footprint.height}
                        </span>
                        <span className="badge badge-info">
                          {def.requiresRoad ? 'Needs Road' : 'No Road Needed'}
                        </span>
                      </div>
                    </div>

                    <p className="a11y-card-summary">{def.accessibleSummary}</p>

                    <dl className="a11y-meta-list a11y-meta-compact">
                      <div>
                        <dt>Cost</dt>
                        <dd>{entry.costSummary}</dd>
                      </div>
                      <div>
                        <dt>Build Time</dt>
                        <dd>
                          {def.buildTimeSec > 0 ? formatDurationCompact(def.buildTimeSec) : 'Instant'}
                        </dd>
                      </div>
                      {def.populationProvided > 0 && (
                        <div>
                          <dt>Population</dt>
                          <dd>+{def.populationProvided} Citizens</dd>
                        </div>
                      )}
                      {def.populationRequired > 0 && (
                        <div>
                          <dt>Workers Needed</dt>
                          <dd>{def.populationRequired} Population</dd>
                        </div>
                      )}
                      {def.happinessProvided > 0 && (
                        <div>
                          <dt>Happiness</dt>
                          <dd>+{def.happinessProvided}</dd>
                        </div>
                      )}
                    </dl>

                    {!entry.canBuildNow && (
                      <ul className="a11y-reason-list" aria-label={`Why ${def.name} is unavailable`}>
                        {entry.disabledReasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    )}

                    <div className="a11y-action-row">
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy || !entry.canBuildNow || candState?.loading}
                        onClick={() => void handleFindBestSpots(def.id, def.name)}
                      >
                        {candState?.loading
                          ? 'Searching Spots…'
                          : candState?.candidates
                            ? 'Refresh Best Spots'
                            : 'Find Best Spots'}
                      </button>

                      <button
                        type="button"
                        className={`btn ${isSelectedForVisualMap ? 'btn-secondary' : ''}`}
                        aria-pressed={isSelectedForVisualMap}
                        disabled={busy || !entry.canBuildNow}
                        onClick={() => {
                          const next = isSelectedForVisualMap ? null : def.id;
                          onSelectPlacingBuilding(next);
                          onAnnounce(
                            next
                              ? `Selected ${def.name} for placement on the Visual Map or Spatial Grid.`
                              : `Cleared ${def.name} from placement mode.`,
                          );
                        }}
                      >
                        {isSelectedForVisualMap ? 'Placing on Visual Map (Cancel)' : 'Place on Visual Map'}
                      </button>
                    </div>

                    {/* Ranked Placement Candidates */}
                    {candState?.error && (
                      <p className="a11y-disabled-note" role="alert">
                        {candState.error}
                      </p>
                    )}

                    {candState?.candidates && (
                      <div
                        className="a11y-candidates-box"
                        role="region"
                        aria-label={`Ranked placement spots for ${def.name}`}
                      >
                        {candState.candidates.length === 0 ? (
                          <p className="a11y-disabled-note">
                            No valid spots found right now. Extend a road or place a City Expansion
                            to open more land.
                          </p>
                        ) : (
                          <ol className="a11y-candidate-list">
                            {candState.candidates.map((cand, idx) => {
                              const rot = cand.rotation ?? 0;
                              const facing = cand.facing ?? ROTATION_FACING_MAP[rot];
                              return (
                                <li
                                  key={`${cand.col},${cand.row},${rot}`}
                                  className="a11y-candidate-item"
                                >
                                  <span className="a11y-candidate-text">
                                    <strong>#{idx + 1}:</strong> {cand.summary}{' '}
                                    {def.requiresRoad && (
                                      <span className="badge badge-info">
                                        {formatRotationLabel(rot)} ({formatFacingDirection(facing)})
                                      </span>
                                    )}
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn-secondary a11y-btn-sm"
                                    disabled={busy || !entry.canBuildNow}
                                    onClick={() =>
                                      void handleBuildAtCandidate(def.id, def.name, cand)
                                    }
                                  >
                                    Build Here
                                  </button>
                                </li>
                              );
                            })}
                          </ol>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
