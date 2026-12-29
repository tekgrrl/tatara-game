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
  formatRotationLabel,
  getBuildingCategoryLabel,
  getBuildingFacingDirection,
  getNextRotation,
  getSellEligibility,
  groupUnlockedBuildingsByCategory,
  moveGridCursor,
  type SpatialCell,
} from './accessibleHelpers';

type SpatialGridExplorerProps = CityViewProps & {
  readOnly?: boolean;
  visitingLabel?: string;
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
}: SpatialGridExplorerProps) {
  const grid = useMemo(
    () => buildSpatialGrid(state, observation, gameData),
    [state, observation, gameData],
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
    placingBuildingDefId ??
    (localBuildDefId || (allUnlockedEntries[0]?.def.id ?? ''));

  const activeBuildEntry = useMemo(
    () => allUnlockedEntries.find((e) => e.def.id === activeBuildDefId) ?? null,
    [allUnlockedEntries, activeBuildDefId],
  );

  // Reset rotation to 0° when the selected building definition changes
  useEffect(() => {
    setPlacingRotation(0);
  }, [activeBuildDefId]);

  const selectedCell: SpatialCell | null = useMemo(() => {
    const rIdx = selectedCoord.row - grid.bounds.minRow;
    const cIdx = selectedCoord.col - grid.bounds.minCol;
    return grid.rows[rIdx]?.[cIdx] ?? null;
  }, [grid, selectedCoord]);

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

  return (
    <section
      id="a11y-spatial-grid"
      aria-labelledby="a11y-spatial-grid-heading"
      className={`card a11y-section ${highContrast ? 'a11y-hc' : ''}`}
    >
      <div className="a11y-section-header">
        <div>
          <h3 id="a11y-spatial-grid-heading" className="a11y-heading-3">
            Spatial Grid Explorer ({grid.bounds.width}×{grid.bounds.height} Tiles)
          </h3>
          <p className="a11y-muted">
            {readOnly
              ? 'Use Arrow keys, Home, and End to explore this neighbor city. Press Enter or Space to inspect tile details below (read-only).'
              : 'Use Arrow keys, Home, and End to move across city tiles. Press Enter or Space to inspect a tile and perform actions below.'}
          </p>
        </div>
        {!readOnly && placingBuildingDefId && activeBuildEntry && (
          <div className="a11y-placing-banner" role="status">
            <span>
              Placement mode: <strong>{activeBuildEntry.def.name}</strong> (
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
              Cancel Placement
            </button>
          </div>
        )}
      </div>

      {/* Non-color-only Legend */}
      <ul className="a11y-grid-legend" aria-label="Grid symbol legend">
        <li>
          <span className="a11y-legend-chip a11y-cell-ready" aria-hidden="true">
            $
          </span>{' '}
          Ready to collect
        </li>
        <li>
          <span className="a11y-legend-chip a11y-cell-idle" aria-hidden="true">
            Z
          </span>{' '}
          Idle workshop
        </li>
        <li>
          <span className="a11y-legend-chip a11y-cell-producing" aria-hidden="true">
            P / C
          </span>{' '}
          Producing / Building
        </li>
        <li>
          <span className="a11y-legend-chip a11y-cell-disconnected" aria-hidden="true">
            !
          </span>{' '}
          Disconnected
        </li>
        <li>
          <span className="a11y-legend-chip a11y-cell-aided" aria-hidden="true">
            ★ / ✦
          </span>{' '}
          Motivated / Polished 2×
        </li>
        <li>
          <span className="a11y-legend-chip a11y-cell-road" aria-hidden="true">
            RD
          </span>{' '}
          Road
        </li>
        <li>
          <span className="a11y-legend-chip a11y-cell-empty" aria-hidden="true">
            ·
          </span>{' '}
          Empty land
        </li>
        <li>
          <span className="a11y-legend-chip a11y-cell-locked" aria-hidden="true">
            ×
          </span>{' '}
          Locked
        </li>
      </ul>

      {/* WCAG ARIA role="grid" with roving tabindex */}
      <div className="a11y-grid-scroll">
        <div
          role="grid"
          aria-label={`${observation.cityName} spatial city grid${readOnly ? ' (read-only visit)' : ''}, ${grid.bounds.width} columns by ${grid.bounds.height} rows`}
          aria-rowcount={grid.bounds.height + 1}
          aria-colcount={grid.bounds.width + 1}
          className="a11y-spatial-grid"
          style={{
            gridTemplateColumns: `2.4rem repeat(${grid.bounds.width}, minmax(2.75rem, 1fr))`,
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
              <div key={rowNumber} role="row" aria-rowindex={rIdx + 2} className="a11y-grid-row">
                <div role="rowheader" aria-colindex={1} className="a11y-grid-row-header">
                  {rowNumber}
                </div>
                {rowCells.map((cell, cIdx) => {
                  const isFocused =
                    focusedCoord.col === cell.col && focusedCoord.row === cell.row;
                  const isSelected =
                    selectedCoord.col === cell.col && selectedCoord.row === cell.row;
                  const cellKey = `${cell.col},${cell.row}`;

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
                      aria-selected={isSelected}
                      data-status={cell.statusTag}
                      className={[
                        'a11y-grid-cell',
                        `a11y-cell-${cell.statusTag}`,
                        cell.aid.gridMarker ? 'a11y-cell-aided' : '',
                        cell.isEntranceTile ? 'a11y-cell-entrance' : '',
                        cell.isOrigin ? 'a11y-cell-origin' : '',
                        isSelected ? 'a11y-cell-selected' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => {
                        focusCell(cell.col, cell.row);
                        onAnnounce(`Selected ${cell.ariaLabel}`);
                      }}
                      onKeyDown={(e) => handleCellKeyDown(e, cell)}
                    >
                      {cell.aid.gridMarker && (
                        <span className="a11y-cell-boost" aria-hidden="true">
                          {cell.aid.gridMarker}
                        </span>
                      )}
                      <span className="a11y-cell-abbr" aria-hidden="true">
                        {cell.abbreviation}
                      </span>
                      {cell.statusMarker && (
                        <span className="a11y-cell-marker" aria-hidden="true">
                          {cell.statusMarker}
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

      {/* Selected Cell Inspector */}
      {selectedCell && (
        <div
          className="a11y-inspector"
          role="region"
          aria-labelledby="a11y-inspector-heading"
        >
          <div className="a11y-inspector-header">
            <h4 id="a11y-inspector-heading" className="a11y-heading-4">
              Tile Inspector: Column {selectedCell.col}, Row {selectedCell.row}
            </h4>
            <div className="a11y-badge-row">
              {selectedCell.aid.badgeLabel && (
                <span className="badge a11y-badge-aid">{selectedCell.aid.badgeLabel}</span>
              )}
              <span className={`badge a11y-badge-${selectedCell.statusTag}`}>
                {selectedCell.unlocked
                  ? selectedCell.building
                    ? selectedCell.building.name
                    : 'Empty Unlocked Land'
                  : 'Locked Land'}
              </span>
            </div>
          </div>

          {!selectedCell.unlocked && (
            <p className="a11y-muted">
              {readOnly
                ? 'This coordinate lies outside this city’s unlocked plots.'
                : 'This coordinate lies outside your unlocked plots. Unlock adjacent plots in the City Expansions section of the Smart Placement Assistant.'}
            </p>
          )}

          {selectedCell.unlocked && selectedCell.building && (
            <div className="a11y-inspector-body">
              <p className="a11y-inspector-summary">
                {formatBuildingSummary(
                  selectedCell.building,
                  selectedCell.buildingDef,
                  selectedCell.placedBuilding,
                  observation.timestampMs,
                )}
              </p>
              <dl className="a11y-meta-list">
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
                    (origin at {selectedCell.building.col}, {selectedCell.building.row})
                  </dd>
                </div>
                {selectedCell.buildingDef?.requiresRoad && (
                  <div>
                    <dt>Entrance Facing</dt>
                    <dd>
                      {formatRotationLabel(
                        getBuildingFacingDirection(
                          selectedCell.building,
                          selectedCell.placedBuilding,
                        ).rotation,
                      )}
                      {selectedCell.entranceInfo
                        ? ` (door at ${selectedCell.entranceInfo.entranceTile.col}, ${selectedCell.entranceInfo.entranceTile.row})`
                        : ''}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Road Status</dt>
                  <dd>
                    {selectedCell.buildingDef?.requiresRoad
                      ? selectedCell.building.connected
                        ? 'Road-connected'
                        : 'Disconnected from Town Hall'
                      : 'No road required'}
                  </dd>
                </div>
                {selectedCell.building.readyInSec !== undefined &&
                  selectedCell.building.readyInSec > 0 && (
                    <div>
                      <dt>Time Remaining</dt>
                      <dd>{formatDurationLong(selectedCell.building.readyInSec)}</dd>
                    </div>
                  )}
                {selectedCell.aid.ariaPhrase && (
                  <div>
                    <dt>Neighbor Aid Boost</dt>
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
                        Collect from {selectedCell.building.name}
                      </button>
                    )}

                    {sellEligibility?.allowed &&
                      (confirmSellId === selectedCell.building.instanceId ? (
                        <div className="a11y-confirm-group" role="group" aria-label="Confirm sell">
                          <button
                            type="button"
                            className="btn a11y-btn-danger"
                            disabled={busy}
                            onClick={() =>
                              void handleSell(
                                selectedCell.building!.instanceId,
                                selectedCell.building!.name,
                              )
                            }
                          >
                            Confirm Sell (Refund: {sellEligibility.refundSummary})
                          </button>
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() => setConfirmSellId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn a11y-btn-danger-outline"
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

                  {/* Direct production options if this building is an idle workshop/goods building */}
                  {selectedCell.building.status === 'idle' &&
                    selectedCell.buildingDef?.productionOptions &&
                    selectedCell.buildingDef.productionOptions.length > 0 && (
                      <div className="a11y-prod-picker">
                        <h5 className="a11y-heading-5">Start Production Order</h5>
                        {!selectedCell.building.connected &&
                        selectedCell.buildingDef.requiresRoad ? (
                          <p className="a11y-disabled-note">
                            Connect this building to a road leading to the Town Hall before starting
                            production.
                          </p>
                        ) : (
                          <div className="a11y-prod-grid">
                            {selectedCell.buildingDef.productionOptions.map((opt) => {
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
                                    Yields: {outputText}
                                    {costText ? ` • Cost: ${costText}` : ''}
                                  </span>
                                  {!affordable && (
                                    <span className="a11y-prod-warn">Insufficient resources</span>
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
                <>
                  <p className="a11y-muted">
                    Empty buildable tile. Choose an unlocked building to place with its top-left
                    corner at Column {selectedCell.col}, Row {selectedCell.row}.
                  </p>
                  <div className="a11y-inline-place-controls">
                    <label className="a11y-field-label" htmlFor="a11y-grid-place-select">
                      Building to place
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
                        {/* Accessible Rotation Controls */}
                        <div className="a11y-rotation-controls">
                          <span className="a11y-field-label" id="a11y-rotation-group-label">
                            Building Orientation ({placementEval.footprint.width}×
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
                            Cannot place at ({selectedCell.col}, {selectedCell.row}):{' '}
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
                          ) at ({selectedCell.col}, {selectedCell.row})
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
