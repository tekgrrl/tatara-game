import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { BuildingRotation } from '@tatara/contracts';
import {
  ALL_ROTATIONS,
  canAfford,
  formatResourceBundle,
  getRotatedFootprint,
} from '@tatara/sim-core';
import type { CityViewProps } from '../types';
import {
  buildSpatialGrid,
  evaluatePlacementWithRotation,
  formatBuildingSummary,
  formatDurationCompact,
  formatDurationLong,
  formatProductionOptionYield,
  formatRotationLabel,
  getActiveProductionYieldInfo,
  getBuildingCategoryLabel,
  getBuildingFacingDirection,
  getGridFilterCounts,
  getNextRotation,
  getSellEligibility,
  getWorkshopStaffingInfo,
  GRID_FILTER_OPTIONS,
  groupUnlockedBuildingsByCategory,
  indexBuildingDefs,
  matchesGridHighlightFilter,
  moveGridCursor,
  type GridHighlightFilter,
  type SpatialCell,
} from './accessibleHelpers';

export type SpatialGridExplorerProps = CityViewProps & {
  readOnly?: boolean;
  visitingLabel?: string;
  highlightFilter?: GridHighlightFilter;
  onChangeHighlightFilter?: (filter: GridHighlightFilter) => void;
};

export function SpatialGridExplorer({
  state,
  observation,
  gameData,
  highContrast,
  busy,
  placingBuildingDefId,
  onSelectPlacingBuilding,
  onExecuteCommand,
  onAnnounce,
  readOnly = false,
  highlightFilter: controlledFilter,
  onChangeHighlightFilter,
}: SpatialGridExplorerProps) {
  const [internalFilter, setInternalFilter] = useState<GridHighlightFilter>('all');
  const activeFilter = controlledFilter ?? internalFilter;
  const setActiveFilter = (next: GridHighlightFilter) => {
    if (onChangeHighlightFilter) {
      onChangeHighlightFilter(next);
    } else {
      setInternalFilter(next);
    }
  };

  const defMap = useMemo(() => indexBuildingDefs(gameData.buildings), [gameData.buildings]);

  const grid = useMemo(
    () => buildSpatialGrid(state, observation, gameData),
    [state, observation, gameData],
  );

  const filterCounts = useMemo(
    () => getGridFilterCounts(observation.buildings, defMap),
    [observation.buildings, defMap],
  );

  const initialCoord = useMemo(() => {
    const th = observation.buildings.find((b) => b.category === 'town_hall');
    if (th) return { col: th.col, row: th.row };
    return { col: grid.bounds.minCol, row: grid.bounds.minRow };
  }, [observation.buildings, grid.bounds.minCol, grid.bounds.minRow]);

  const [focusedCoord, setFocusedCoord] = useState<{ col: number; row: number }>(initialCoord);
  const [selectedCoord, setSelectedCoord] = useState<{ col: number; row: number }>(initialCoord);
  const [confirmSellId, setConfirmSellId] = useState<string | null>(null);
  const [localBuildDefId, setLocalBuildDefId] = useState<string>('');
  const [placingRotation, setPlacingRotation] = useState<BuildingRotation>(0);

  const cellRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Reset selection to Town Hall when switching between own city and visited neighbor cities
  useEffect(() => {
    setFocusedCoord(initialCoord);
    setSelectedCoord(initialCoord);
    setConfirmSellId(null);
  }, [state.id]);

  // Clamp coordinates if grid bounds shrink or change
  useEffect(() => {
    setFocusedCoord((prev) => ({
      col: Math.min(grid.bounds.maxCol, Math.max(grid.bounds.minCol, prev.col)),
      row: Math.min(grid.bounds.maxRow, Math.max(grid.bounds.minRow, prev.row)),
    }));
    setSelectedCoord((prev) => ({
      col: Math.min(grid.bounds.maxCol, Math.max(grid.bounds.minCol, prev.col)),
      row: Math.min(grid.bounds.maxRow, Math.max(grid.bounds.minRow, prev.row)),
    }));
  }, [grid.bounds.minCol, grid.bounds.maxCol, grid.bounds.minRow, grid.bounds.maxRow]);

  const unlockedCatalog = useMemo(
    () => (readOnly ? [] : groupUnlockedBuildingsByCategory(state, observation, gameData)),
    [readOnly, state, observation, gameData],
  );

  const allUnlockedEntries = useMemo(
    () => unlockedCatalog.flatMap((group) => group.entries),
    [unlockedCatalog],
  );

  const activeBuildDefId =
    placingBuildingDefId ?? (localBuildDefId || (allUnlockedEntries[0]?.def.id ?? ''));

  const activeBuildEntry = useMemo(
    () => allUnlockedEntries.find((e) => e.def.id === activeBuildDefId) ?? null,
    [allUnlockedEntries, activeBuildDefId],
  );

  useEffect(() => {
    setPlacingRotation(0);
  }, [activeBuildDefId]);

  const selectedCell: SpatialCell | null = useMemo(() => {
    const rIdx = selectedCoord.row - grid.bounds.minRow;
    const cIdx = selectedCoord.col - grid.bounds.minCol;
    return grid.rows[rIdx]?.[cIdx] ?? null;
  }, [grid, selectedCoord]);

  const selectedBuildingId = selectedCell?.building?.instanceId ?? null;

  const colHeaders = useMemo(() => {
    const cols: number[] = [];
    for (let c = grid.bounds.minCol; c <= grid.bounds.maxCol; c++) {
      cols.push(c);
    }
    return cols;
  }, [grid.bounds.minCol, grid.bounds.maxCol]);

  const focusCell = (col: number, row: number) => {
    setFocusedCoord({ col, row });
    setSelectedCoord({ col, row });
    setConfirmSellId(null);
    const el = cellRefs.current.get(`${col},${row}`);
    if (el) {
      el.focus();
    }
  };

  const handleCellKeyDown = (e: KeyboardEvent<HTMLDivElement>, cell: SpatialCell) => {
    const next = moveGridCursor({ col: cell.col, row: cell.row }, e.key, grid.bounds, e.ctrlKey);
    if (next) {
      e.preventDefault();
      focusCell(next.col, next.row);
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedCoord({ col: cell.col, row: cell.row });
      setConfirmSellId(null);
      onAnnounce(`Selected ${cell.ariaLabel}`);
    }
  };

  const handleCollect = async (instanceId: string, name: string) => {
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

  const handleSell = async (instanceId: string, name: string) => {
    if (readOnly) return;
    await onExecuteCommand({ type: 'sell_building', instanceId });
    setConfirmSellId(null);
    onAnnounce(`Sold ${name}.`);
  };

  const handleRotateSelection = (nextRot: BuildingRotation) => {
    setPlacingRotation(nextRot);
    if (activeBuildEntry) {
      const nextFootprint = getRotatedFootprint(activeBuildEntry.def.footprint, nextRot);
      onAnnounce(
        `Rotated ${activeBuildEntry.def.name} to ${formatRotationLabel(nextRot)} (${nextFootprint.width} by ${nextFootprint.height}).`,
      );
    }
  };

  const handlePlaceAtSelected = async () => {
    if (readOnly || !selectedCell || !activeBuildEntry) return;
    await onExecuteCommand({
      type: 'place_building',
      defId: activeBuildEntry.def.id,
      col: selectedCell.col,
      row: selectedCell.row,
      rotation: placingRotation,
    });
    if (placingBuildingDefId === activeBuildEntry.def.id) {
      onSelectPlacingBuilding(null);
    }
    onAnnounce(
      `Placed ${activeBuildEntry.def.name} at Column ${selectedCell.col}, Row ${selectedCell.row} (${formatRotationLabel(placingRotation)}).`,
    );
  };

  const placementEval = useMemo(() => {
    if (
      readOnly ||
      !selectedCell ||
      !selectedCell.unlocked ||
      selectedCell.building ||
      !activeBuildEntry
    ) {
      return null;
    }
    return evaluatePlacementWithRotation(
      state.city,
      observation.buildings,
      activeBuildEntry.def,
      selectedCell.col,
      selectedCell.row,
      placingRotation,
    );
  }, [readOnly, selectedCell, activeBuildEntry, state.city, observation.buildings, placingRotation]);

  const sellEligibility = useMemo(() => {
    if (readOnly || !selectedCell?.building) return null;
    return getSellEligibility(
      selectedCell.building,
      selectedCell.buildingDef ?? undefined,
      observation,
    );
  }, [readOnly, selectedCell, observation]);

  const selectedStaffingInfo = useMemo(
    () => getWorkshopStaffingInfo(observation, selectedCell?.buildingDef?.category),
    [observation, selectedCell?.buildingDef?.category],
  );

  const selectedActiveProduction = useMemo(
    () =>
      getActiveProductionYieldInfo(
        selectedCell?.placedBuilding,
        selectedCell?.buildingDef,
        observation,
        selectedCell?.aid.isMotivated ?? false,
      ),
    [selectedCell, observation],
  );

  return (
    <section
      id="a11y-spatial-grid"
      aria-labelledby="a11y-spatial-grid-heading"
      className={`town-grid-workspace ${highContrast ? 'a11y-hc' : ''}`}
    >
      {/* FoE Helper-Style Category + Status Color & Symbol Highlight Bar */}
      <div className="town-highlight-bar card">
        <div className="town-highlight-head">
          <h3 id="a11y-spatial-grid-heading" className="town-grid-title">
            {observation.cityName} — Town Grid ({grid.bounds.width}×{grid.bounds.height})
          </h3>
          {!readOnly && placingBuildingDefId && activeBuildEntry && (
            <div className="a11y-placing-banner" role="status">
              <span>
                Placing: <strong>{activeBuildEntry.def.name}</strong> (
                {getRotatedFootprint(activeBuildEntry.def.footprint, placingRotation).width}×
                {getRotatedFootprint(activeBuildEntry.def.footprint, placingRotation).height},{' '}
                {formatRotationLabel(placingRotation)})
              </span>
              <button
                type="button"
                className="btn a11y-btn-sm"
                onClick={() => handleRotateSelection(getNextRotation(placingRotation))}
              >
                Rotate 90°
              </button>
              <button
                type="button"
                className="btn a11y-btn-sm"
                onClick={() => {
                  onSelectPlacingBuilding(null);
                  onAnnounce('Exited placement mode.');
                }}
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        <div
          className="town-filter-pills"
          role="group"
          aria-label="Highlight buildings on town grid by category or status"
        >
          {GRID_FILTER_OPTIONS.map((opt) => {
            const count = filterCounts[opt.id];
            const isSelected = activeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                className={`town-filter-pill ${isSelected ? 'town-filter-pill-active' : ''}`}
                aria-pressed={isSelected}
                onClick={() => {
                  const next = isSelected && opt.id !== 'all' ? 'all' : opt.id;
                  setActiveFilter(next);
                  onAnnounce(
                    next === 'all'
                      ? 'Showing all buildings on the town grid.'
                      : `Highlighting ${opt.label}: ${count} building${count === 1 ? '' : 's'}.`,
                  );
                }}
              >
                <span className={`town-swatch ${opt.swatchClass}`} aria-hidden="true">
                  {opt.symbol}
                </span>
                <span>{opt.label}</span>
                <span className="town-pill-count">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Two-Column FoE Town Overview Split: Left Grid (~67%) + Right Sticky Inspector (~33%) */}
      <div className="town-split-layout">
        {/* Left: Crisp Blueprint Spatial Grid */}
        <div className="card town-grid-pane">
          <div className="a11y-grid-scroll">
            <div
              role="grid"
              aria-label={`${observation.cityName} town overview spatial grid${readOnly ? ' (read-only visit)' : ''}, ${grid.bounds.width} columns by ${grid.bounds.height} rows`}
              aria-rowcount={grid.bounds.height + 1}
              aria-colcount={grid.bounds.width + 1}
              className="town-spatial-grid"
              style={{
                gridTemplateColumns: `2rem repeat(${grid.bounds.width}, minmax(2.55rem, 1fr))`,
              }}
            >
              {/* Header Row */}
              <div role="row" aria-rowindex={1} className="a11y-grid-row">
                <div role="columnheader" aria-colindex={1} className="a11y-grid-corner">
                  R\C
                </div>
                {colHeaders.map((col, idx) => (
                  <div
                    key={col}
                    role="columnheader"
                    aria-colindex={idx + 2}
                    className="a11y-grid-col-header"
                  >
                    {col}
                  </div>
                ))}
              </div>

              {/* Tile Rows */}
              {grid.rows.map((rowCells, rIdx) => {
                const rowNumber = grid.bounds.minRow + rIdx;
                return (
                  <div
                    key={rowNumber}
                    role="row"
                    aria-rowindex={rIdx + 2}
                    className="a11y-grid-row"
                  >
                    <div role="rowheader" aria-colindex={1} className="a11y-grid-row-header">
                      {rowNumber}
                    </div>
                    {rowCells.map((cell, cIdx) => {
                      const isFocused =
                        focusedCoord.col === cell.col && focusedCoord.row === cell.row;
                      const isSelectedTile =
                        selectedCoord.col === cell.col && selectedCoord.row === cell.row;
                      const isPartOfSelectedBuilding = Boolean(
                        selectedBuildingId && cell.building?.instanceId === selectedBuildingId,
                      );
                      const isHighlighted = matchesGridHighlightFilter(cell, activeFilter);
                      const isDimmed = activeFilter !== 'all' && !isHighlighted;
                      const cellKey = `${cell.col},${cell.row}`;

                      const showStatusIcon = Boolean(
                        cell.statusMarker &&
                          (cell.isOrigin || cell.building?.width === 1 && cell.building?.height === 1),
                      );
                      const showAidIcon = Boolean(cell.aid.gridMarker && cell.isOrigin);
                      const showAbbreviation =
                        !cell.building || cell.isLabelTile || cell.building.category === 'road';

                      return (
                        <div
                          key={cellKey}
                          ref={(node) => {
                            if (node) {
                              cellRefs.current.set(cellKey, node);
                            } else {
                              cellRefs.current.delete(cellKey);
                            }
                          }}
                          role="gridcell"
                          aria-colindex={cIdx + 2}
                          tabIndex={isFocused ? 0 : -1}
                          aria-label={cell.ariaLabel}
                          aria-selected={isSelectedTile}
                          data-status={cell.statusTag}
                          data-category={cell.categoryGroup}
                          className={[
                            'town-cell',
                            `town-cat-${cell.categoryGroup}`,
                            `town-status-${cell.statusTag}`,
                            cell.edges.top ? 'town-edge-t' : 'town-join-t',
                            cell.edges.right ? 'town-edge-r' : 'town-join-r',
                            cell.edges.bottom ? 'town-edge-b' : 'town-join-b',
                            cell.edges.left ? 'town-edge-l' : 'town-join-l',
                            cell.isEntranceTile ? 'town-cell-entrance' : '',
                            cell.aid.gridMarker ? 'town-cell-aided' : '',
                            isPartOfSelectedBuilding ? 'town-cell-building-selected' : '',
                            isSelectedTile ? 'town-cell-selected' : '',
                            isHighlighted && activeFilter !== 'all' ? 'town-cell-highlighted' : '',
                            isDimmed ? 'town-cell-dimmed' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          onClick={() => {
                            focusCell(cell.col, cell.row);
                            onAnnounce(`Selected ${cell.ariaLabel}`);
                          }}
                          onKeyDown={(e) => handleCellKeyDown(e, cell)}
                        >
                          {showAidIcon && (
                            <span className="town-cell-boost" aria-hidden="true">
                              {cell.aid.gridMarker}
                            </span>
                          )}

                          {showStatusIcon && (
                            <span
                              className={`town-cell-status town-marker-${cell.statusTag}`}
                              aria-hidden="true"
                            >
                              {cell.statusMarker}
                            </span>
                          )}

                          {showAbbreviation && (
                            <span
                              className={`town-cell-abbr ${cell.isLabelTile ? 'town-cell-abbr-main' : ''}`}
                              aria-hidden="true"
                            >
                              {cell.abbreviation}
                            </span>
                          )}

                          {cell.isEntranceTile && cell.entranceFacing && (
                            <span
                              className={`town-door town-door-${cell.entranceFacing.toLowerCase()} ${cell.building?.connected ? 'town-door-ok' : 'town-door-bad'}`}
                              aria-hidden="true"
                            >
                              {cell.entranceArrow}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Compact Single-Row Legend & Keyboard Hint */}
          <div className="town-grid-footer">
            <ul className="town-legend" aria-label="Grid symbols">
              <li>
                <span className="town-legend-sym town-marker-ready" aria-hidden="true">
                  !
                </span>{' '}
                Ready
              </li>
              <li>
                <span className="town-legend-sym town-marker-idle" aria-hidden="true">
                  Z
                </span>{' '}
                Idle
              </li>
              <li>
                <span className="town-legend-sym town-marker-producing" aria-hidden="true">
                  P/C
                </span>{' '}
                Active/Build
              </li>
              <li>
                <span className="town-legend-sym town-marker-disconnected" aria-hidden="true">
                  !
                </span>{' '}
                No Road
              </li>
              <li>
                <span className="town-legend-sym town-legend-aid" aria-hidden="true">
                  ★/✦
                </span>{' '}
                2× Aid
              </li>
              <li>
                <span className="town-legend-sym town-legend-door" aria-hidden="true">
                  ◀
                </span>{' '}
                Doorway
              </li>
            </ul>
            <span className="town-key-hint">Arrows / Home / End to navigate • Enter to inspect</span>
          </div>
        </div>

        {/* Right: Compact Side-by-Side Tile & Building Inspector */}
        <aside
          className="card town-inspector-pane"
          aria-labelledby="a11y-inspector-heading"
        >
          {selectedCell ? (
            <>
              <div className="town-inspector-head">
                <div>
                  <h4 id="a11y-inspector-heading" className="town-inspector-title">
                    {selectedCell.unlocked
                      ? selectedCell.building
                        ? selectedCell.building.name
                        : 'Empty Unlocked Tile'
                      : 'Locked Land'}
                  </h4>
                  <span className="a11y-coord">
                    Col {selectedCell.col}, Row {selectedCell.row}
                  </span>
                </div>
                <div className="a11y-badge-row">
                  {selectedStaffingInfo.isUnderstaffed && (
                    <span className="badge badge-warning">
                      ⚠ Understaffed ({selectedStaffingInfo.staffingPct}%)
                    </span>
                  )}
                  {selectedCell.aid.badgeLabel && (
                    <span className="badge a11y-badge-aid">{selectedCell.aid.badgeLabel}</span>
                  )}
                  <span className={`badge a11y-badge-${selectedCell.statusTag}`}>
                    {selectedCell.unlocked
                      ? selectedCell.building
                        ? selectedCell.statusTag === 'disconnected'
                          ? 'Disconnected'
                          : selectedCell.statusTag === 'ready'
                            ? 'Ready'
                            : selectedCell.statusTag === 'idle'
                              ? 'Idle'
                              : selectedCell.statusTag === 'producing'
                                ? 'Producing'
                                : selectedCell.statusTag === 'constructing'
                                  ? 'Building'
                                  : 'Active'
                        : 'Buildable'
                      : 'Locked'}
                  </span>
                </div>
              </div>

              {!selectedCell.unlocked && (
                <p className="a11y-muted">
                  {readOnly
                    ? 'Outside this neighbor city’s unlocked plots.'
                    : 'Outside your unlocked plots. Place a City Expansion from the Smart Build tab to unlock adjacent land.'}
                </p>
              )}

              {selectedCell.unlocked && selectedCell.building && (
                <div className="a11y-inspector-body">
                  {selectedStaffingInfo.isUnderstaffed && selectedStaffingInfo.calloutText && (
                    <p className="a11y-warning-note" role="status">
                      {selectedStaffingInfo.calloutText}
                    </p>
                  )}
                  <p className="a11y-inspector-summary">
                    {formatBuildingSummary(
                      selectedCell.building,
                      selectedCell.buildingDef,
                      selectedCell.placedBuilding,
                      observation.timestampMs,
                    )}
                  </p>

                  <dl className="a11y-meta-list town-meta-compact">
                    <div>
                      <dt>Category</dt>
                      <dd>{getBuildingCategoryLabel(selectedCell.building.category)}</dd>
                    </div>
                    <div>
                      <dt>Footprint</dt>
                      <dd>
                        {selectedCell.buildingDef
                          ? `${getRotatedFootprint(selectedCell.buildingDef.footprint, selectedCell.rotation).width}×${getRotatedFootprint(selectedCell.buildingDef.footprint, selectedCell.rotation).height}`
                          : `${selectedCell.building.width}×${selectedCell.building.height}`}{' '}
                        at ({selectedCell.building.col},{selectedCell.building.row})
                      </dd>
                    </div>
                    {selectedCell.buildingDef?.requiresRoad && (
                      <div>
                        <dt>Entrance</dt>
                        <dd>
                          {formatRotationLabel(
                            getBuildingFacingDirection(
                              selectedCell.building,
                              selectedCell.placedBuilding,
                            ).rotation,
                          )}
                          {selectedCell.entranceInfo
                            ? ` (${selectedCell.entranceInfo.entranceTile.col},${selectedCell.entranceInfo.entranceTile.row})`
                            : ''}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>Road</dt>
                      <dd>
                        {selectedCell.buildingDef?.requiresRoad
                          ? selectedCell.building.connected
                            ? 'Connected'
                            : 'Disconnected'
                          : 'Not required'}
                      </dd>
                    </div>
                    {selectedActiveProduction && (
                      <div>
                        <dt>Active Order</dt>
                        <dd>
                          {selectedActiveProduction.optionName} •{' '}
                          {selectedActiveProduction.yieldText}
                        </dd>
                      </div>
                    )}
                    {selectedCell.building.readyInSec !== undefined &&
                      selectedCell.building.readyInSec > 0 && (
                        <div>
                          <dt>Remaining</dt>
                          <dd>{formatDurationLong(selectedCell.building.readyInSec)}</dd>
                        </div>
                      )}
                    {selectedCell.aid.ariaPhrase && (
                      <div>
                        <dt>Aid Boost</dt>
                        <dd>{selectedCell.aid.ariaPhrase}</dd>
                      </div>
                    )}
                  </dl>

                  {!readOnly && (
                    <>
                      <div className="a11y-action-row">
                        {selectedCell.building.status === 'ready' && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={busy}
                            onClick={() =>
                              void handleCollect(
                                selectedCell.building!.instanceId,
                                selectedCell.building!.name,
                              )
                            }
                          >
                            Collect
                          </button>
                        )}

                        {sellEligibility?.allowed &&
                          (confirmSellId === selectedCell.building.instanceId ? (
                            <div className="a11y-confirm-group" role="group" aria-label="Confirm sell">
                              <button
                                type="button"
                                className="btn a11y-btn-danger a11y-btn-sm"
                                disabled={busy}
                                onClick={() =>
                                  void handleSell(
                                    selectedCell.building!.instanceId,
                                    selectedCell.building!.name,
                                  )
                                }
                              >
                                Confirm Sell ({sellEligibility.refundSummary})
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
                              onClick={() => setConfirmSellId(selectedCell.building!.instanceId)}
                            >
                              Sell Building
                            </button>
                          ))}

                        {sellEligibility && !sellEligibility.allowed && (
                          <span className="a11y-disabled-note">{sellEligibility.reason}</span>
                        )}
                      </div>

                      {selectedCell.building.status === 'idle' &&
                        selectedCell.buildingDef?.productionOptions &&
                        selectedCell.buildingDef.productionOptions.length > 0 && (
                          <div className="a11y-prod-picker">
                            <h5 className="a11y-heading-5">Start Production</h5>
                            {!selectedCell.building.connected &&
                            selectedCell.buildingDef.requiresRoad ? (
                              <p className="a11y-disabled-note">
                                Connect the building entrance to a road before starting production.
                              </p>
                            ) : (
                              <div className="town-inspector-prod-grid">
                                {selectedCell.buildingDef.productionOptions.map((opt) => {
                                  const affordable =
                                    !opt.cost || canAfford(state.inventory, opt.cost);
                                  const yieldText = formatProductionOptionYield(
                                    opt,
                                    selectedCell.buildingDef!,
                                    observation,
                                    selectedCell.aid.isMotivated,
                                  );
                                  const costText = opt.cost
                                    ? formatResourceBundle(opt.cost)
                                    : null;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      className="btn a11y-prod-btn"
                                      disabled={busy || !affordable}
                                      onClick={() =>
                                        void handleStartProduction(
                                          selectedCell.building!.instanceId,
                                          selectedCell.building!.name,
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
                          </div>
                        )}
                    </>
                  )}
                </div>
              )}

              {selectedCell.unlocked && !selectedCell.building && (
                <div className="a11y-inspector-body">
                  {readOnly ? (
                    <p className="a11y-muted">
                      Empty unlocked land in {observation.cityName} (read-only visit).
                    </p>
                  ) : (
                    <div className="a11y-inline-place-controls">
                      <label className="a11y-field-label" htmlFor="a11y-grid-place-select">
                        Place building at ({selectedCell.col}, {selectedCell.row})
                      </label>
                      <select
                        id="a11y-grid-place-select"
                        className="a11y-select"
                        value={activeBuildDefId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setLocalBuildDefId(nextId);
                          if (placingBuildingDefId) {
                            onSelectPlacingBuilding(nextId || null);
                          }
                        }}
                      >
                        {unlockedCatalog.map((group) => (
                          <optgroup key={group.category} label={group.label}>
                            {group.entries.map((entry) => (
                              <option key={entry.def.id} value={entry.def.id}>
                                {entry.def.name} ({entry.def.footprint.width}×
                                {entry.def.footprint.height}) — {entry.costSummary}
                                {!entry.canBuildNow ? ' [Unavailable]' : ''}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>

                      {activeBuildEntry && placementEval && (
                        <div className="a11y-place-status">
                          <div className="a11y-rotation-controls">
                            <span className="a11y-field-label" id="a11y-rotation-group-label">
                              Orientation ({placementEval.footprint.width}×
                              {placementEval.footprint.height})
                            </span>
                            <div
                              className="a11y-rotation-row"
                              role="group"
                              aria-labelledby="a11y-rotation-group-label"
                            >
                              {ALL_ROTATIONS.map((rot) => {
                                const isSelectedRot = placingRotation === rot;
                                return (
                                  <button
                                    key={rot}
                                    type="button"
                                    className={`btn a11y-btn-sm ${isSelectedRot ? 'btn-primary' : ''}`}
                                    aria-pressed={isSelectedRot}
                                    disabled={busy}
                                    onClick={() => handleRotateSelection(rot)}
                                  >
                                    {formatRotationLabel(rot)}
                                  </button>
                                );
                              })}
                              <button
                                type="button"
                                className="btn btn-secondary a11y-btn-sm"
                                disabled={busy}
                                onClick={() =>
                                  handleRotateSelection(getNextRotation(placingRotation))
                                }
                              >
                                Rotate 90°
                              </button>
                            </div>
                          </div>

                          {!activeBuildEntry.canBuildNow && (
                            <p className="a11y-disabled-note">
                              Cannot build: {activeBuildEntry.disabledReasons.join('; ')}.
                            </p>
                          )}
                          {activeBuildEntry.canBuildNow && !placementEval.canPlace && (
                            <p className="a11y-disabled-note">
                              {placementEval.placementReason}
                            </p>
                          )}
                          {activeBuildEntry.canBuildNow && placementEval.canPlace && (
                            <>
                              <p
                                className={
                                  placementEval.entranceConnected
                                    ? 'a11y-ready-note'
                                    : 'a11y-warning-note'
                                }
                                role="status"
                              >
                                {placementEval.entranceFeedback}
                              </p>
                              {placementEval.requiresRoad &&
                                !placementEval.entranceConnected &&
                                placementEval.connectedRotations.length > 0 && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary a11y-btn-sm"
                                    disabled={busy}
                                    onClick={() =>
                                      handleRotateSelection(placementEval.connectedRotations[0]!)
                                    }
                                  >
                                    Rotate to Connected (
                                    {formatRotationLabel(placementEval.connectedRotations[0]!)})
                                  </button>
                                )}
                            </>
                          )}
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={
                              busy || !activeBuildEntry.canBuildNow || !placementEval.canPlace
                            }
                            onClick={() => void handlePlaceAtSelected()}
                          >
                            Place {activeBuildEntry.def.name} ({formatRotationLabel(placingRotation)}
                            )
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="a11y-muted">Select any tile on the Town Grid to inspect it.</p>
          )}
        </aside>
      </div>
    </section>
  );
}
