import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { BattleAction, BattleState, LegalBattleAttack, LegalBattleMove } from '@tatara/contracts';
import { getTerrainAt } from '@tatara/sim-core';
import {
  buildBattleCellAriaLabel,
  computeMoveAndAttackOrders,
  computeRecommendedMoves,
  formatAttackPreview,
  formatBattleOutcomeSummary,
  formatDamageRange,
  formatEraName,
  getActiveBattleUnit,
  getBattleCounts,
  getTerrainMeta,
  getUnitAt,
  getUnitMeta,
  moveBattleGridCursor,
} from './combatHelpers';

export interface TacticalBattleViewProps {
  battle: BattleState;
  busy: boolean;
  highContrast: boolean;
  reducedMotion: boolean;
  onBattleAction: (battleId: string, action: BattleAction) => Promise<void>;
  onAutoResolve: (battleId: string) => Promise<void>;
  onRetreat: (battleId: string) => Promise<void>;
  onCloseBattle: () => void;
  onAnnounce: (message: string) => void;
}

export function TacticalBattleView({
  battle,
  busy,
  highContrast,
  reducedMotion,
  onBattleAction,
  onAutoResolve,
  onRetreat,
  onCloseBattle,
  onAnnounce,
}: TacticalBattleViewProps) {
  const activeUnit = useMemo(() => getActiveBattleUnit(battle), [battle]);
  const counts = useMemo(() => getBattleCounts(battle), [battle]);
  const outcome = useMemo(() => formatBattleOutcomeSummary(battle), [battle]);

  const [focusedCoord, setFocusedCoord] = useState<{ col: number; row: number }>(() =>
    activeUnit ? { col: activeUnit.col, row: activeUnit.row } : { col: 0, row: 0 },
  );
  const [selectedCoord, setSelectedCoord] = useState<{ col: number; row: number }>(() =>
    activeUnit ? { col: activeUnit.col, row: activeUnit.row } : { col: 0, row: 0 },
  );
  const [selectedMoveKey, setSelectedMoveKey] = useState<string>('');

  const cellRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevLogLenRef = useRef<number>(battle.log.length);

  // Sync grid focus/selection smoothly when active unit changes
  useEffect(() => {
    if (activeUnit) {
      setFocusedCoord({ col: activeUnit.col, row: activeUnit.row });
      setSelectedCoord({ col: activeUnit.col, row: activeUnit.row });
    }
  }, [battle.id, activeUnit?.id, activeUnit?.col, activeUnit?.row]);

  // Keep manual move dropdown synced to the first available legal move
  useEffect(() => {
    const first = battle.legalMoves[0];
    setSelectedMoveKey(first ? `${first.col},${first.row}` : '');
  }, [battle.id, battle.activeUnitId, battle.legalMoves]);

  // Announce newest battle log entries to screen readers
  useEffect(() => {
    if (battle.log.length > prevLogLenRef.current) {
      const latestEntries = battle.log.slice(prevLogLenRef.current);
      const summary = latestEntries.slice(-2).join(' ');
      if (summary) {
        onAnnounce(summary);
      }
    }
    prevLogLenRef.current = battle.log.length;
  }, [battle.log, onAnnounce]);

  const legalMoveMap = useMemo(() => {
    const map = new Map<string, LegalBattleMove>();
    for (const move of battle.legalMoves) {
      map.set(`${move.col},${move.row}`, move);
    }
    return map;
  }, [battle.legalMoves]);

  const legalAttackByCoord = useMemo(() => {
    const map = new Map<string, LegalBattleAttack>();
    for (const atk of battle.legalAttacks) {
      map.set(`${atk.targetCol},${atk.targetRow}`, atk);
    }
    return map;
  }, [battle.legalAttacks]);

  const moveAndAttackOrders = useMemo(
    () => computeMoveAndAttackOrders(battle, 3),
    [battle],
  );

  const recommendedMoves = useMemo(
    () => computeRecommendedMoves(battle, 4),
    [battle],
  );

  const colHeaders = useMemo(
    () => Array.from({ length: battle.gridWidth }, (_, idx) => idx),
    [battle.gridWidth],
  );

  const rowIndices = useMemo(
    () => Array.from({ length: battle.gridHeight }, (_, idx) => idx),
    [battle.gridHeight],
  );

  const focusCell = (col: number, row: number) => {
    setFocusedCoord({ col, row });
    setSelectedCoord({ col, row });
    const el = cellRefs.current.get(`${col},${row}`);
    if (el) {
      el.focus();
    }
  };

  const dispatchAction = async (action: BattleAction, announceMsg: string) => {
    if (busy || battle.status !== 'active') return;
    onAnnounce(announceMsg);
    await onBattleAction(battle.id, action);
  };

  const handleCellActivate = async (col: number, row: number) => {
    setSelectedCoord({ col, row });
    const key = `${col},${row}`;
    const legalAttack = legalAttackByCoord.get(key) ?? null;
    const legalMove = legalMoveMap.get(key) ?? null;

    if (battle.status === 'active' && !busy) {
      if (legalAttack) {
        await dispatchAction(
          { type: 'attack', targetUnitId: legalAttack.targetUnitId },
          `Ordering ${activeUnit?.name ?? 'active unit'} to attack ${legalAttack.targetName}.`,
        );
        return;
      }
      if (legalMove) {
        await dispatchAction(
          { type: 'move', col, row },
          `Moving ${activeUnit?.name ?? 'active unit'} to Column ${col}, Row ${row}.`,
        );
        return;
      }
    }

    const unit = getUnitAt(battle, col, row);
    const label = buildBattleCellAriaLabel({
      battle,
      col,
      row,
      unit,
      activeUnit,
      legalMove,
      legalAttack,
    });
    onAnnounce(`Inspected ${label}`);
  };

  const handleCellKeyDown = (e: KeyboardEvent<HTMLDivElement>, col: number, row: number) => {
    const next = moveBattleGridCursor(
      { col, row },
      e.key,
      battle.gridWidth,
      battle.gridHeight,
      e.ctrlKey,
    );
    if (next) {
      e.preventDefault();
      focusCell(next.col, next.row);
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      void handleCellActivate(col, row);
    }
  };

  const selectedUnit = getUnitAt(battle, selectedCoord.col, selectedCoord.row);
  const selectedTerrain = getTerrainMeta(getTerrainAt(battle, selectedCoord.col, selectedCoord.row));
  const selectedLegalMove = legalMoveMap.get(`${selectedCoord.col},${selectedCoord.row}`) ?? null;
  const selectedLegalAttack =
    legalAttackByCoord.get(`${selectedCoord.col},${selectedCoord.row}`) ?? null;

  const activeTerrain = activeUnit
    ? getTerrainMeta(getTerrainAt(battle, activeUnit.col, activeUnit.row))
    : null;
  const activeUnitMeta = activeUnit ? getUnitMeta(activeUnit.unitType) : null;

  const isBattleActive = battle.status === 'active';
  const reversedLog = useMemo(() => [...battle.log].reverse(), [battle.log]);

  const handleManualMoveSubmit = async () => {
    if (!selectedMoveKey) return;
    const [colStr, rowStr] = selectedMoveKey.split(',');
    const col = Number(colStr);
    const row = Number(rowStr);
    if (!Number.isInteger(col) || !Number.isInteger(row)) return;
    await dispatchAction(
      { type: 'move', col, row },
      `Moving ${activeUnit?.name ?? 'active unit'} to Column ${col}, Row ${row}.`,
    );
  };

  return (
    <div
      className={`combat-root ${highContrast ? 'combat-hc' : ''} ${reducedMotion ? 'combat-reduced-motion' : ''}`}
    >
      {/* Top Battle Header */}
      <section className="card combat-battle-header" aria-labelledby="combat-battle-title">
        <div>
          <h2 id="combat-battle-title" className="combat-heading-2">
            Tactical Battle: {battle.sectorName} ({formatEraName(battle.era)})
          </h2>
          <div className="combat-battle-stats">
            <span className="badge badge-info">Round {battle.round}</span>
            <span className="badge badge-ready">
              ★ Allies: {counts.playerAlive}/{counts.playerTotal}
            </span>
            <span className="badge badge-danger">
              ◆ Enemies: {counts.enemyAlive}/{counts.enemyTotal}
            </span>
            {isBattleActive && activeUnit && (
              <span className="badge badge-warning">
                Active Turn: {activeUnit.name} ({activeUnit.col},{activeUnit.row})
              </span>
            )}
          </div>
        </div>

        <div className="combat-battle-controls">
          {isBattleActive ? (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => {
                  onAnnounce(`Auto-resolving battle for ${battle.sectorName}.`);
                  void onAutoResolve(battle.id);
                }}
              >
                Auto-Resolve Battle
              </button>
              <button
                type="button"
                className="btn combat-btn-danger"
                disabled={busy}
                onClick={() => {
                  onAnnounce(`Retreating from ${battle.sectorName}.`);
                  void onRetreat(battle.id);
                }}
              >
                Retreat
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => {
                onAnnounce('Returned to Campaign Map.');
                onCloseBattle();
              }}
            >
              Return to Campaign Map
            </button>
          )}
        </div>
      </section>

      {/* Victory / Defeat / Retreat Outcome Banner */}
      {!isBattleActive && (
        <section
          role="status"
          aria-live="polite"
          className={`combat-outcome-banner combat-outcome-${outcome.tone}`}
        >
          <div>
            <h3 className="combat-heading-3">{outcome.title}</h3>
            <p className="combat-muted">{outcome.message}</p>
            {outcome.rewardsText && (
              <p className="combat-outcome-rewards">
                Earned Rewards: {outcome.rewardsText}
              </p>
            )}
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => {
              onAnnounce('Returned to Campaign Map.');
              onCloseBattle();
            }}
          >
            Back to Campaign Map
          </button>
        </section>
      )}

      {/* Main Tactical Workspace: 8x6 Grid + Plain-Language Tactical Orders */}
      <div className="combat-battle-workspace">
        {/* Left: Dual-Mode Visual + ARIA role="grid" Battlefield */}
        <section
          className="card combat-grid-card"
          aria-labelledby="combat-grid-heading"
        >
          <div>
            <h3 id="combat-grid-heading" className="combat-heading-3">
              Battlefield Grid ({battle.gridWidth}×{battle.gridHeight})
            </h3>
            <p className="combat-muted">
              Click or use Arrow keys, Home, and End to move across tiles. Press{' '}
              <kbd className="kbd">Enter</kbd> on a dashed move tile (➔) to move, or on a marked
              enemy tile (✦ ATK) to attack.
            </p>
          </div>

          {/* Non-Color-Only Terrain & Marker Legend */}
          <ul className="combat-legend" aria-label="Battlefield terrain and unit legend">
            <li>
              <span className="combat-legend-chip combat-terrain-plains" aria-hidden="true">
                · PL
              </span>{' '}
              Plains (1m)
            </li>
            <li>
              <span className="combat-legend-chip combat-terrain-forest" aria-hidden="true">
                ♣ FR
              </span>{' '}
              Forest (+2 DEF)
            </li>
            <li>
              <span className="combat-legend-chip combat-terrain-hills" aria-hidden="true">
                ▲ HL
              </span>{' '}
              Hills (+2 RNG ATK)
            </li>
            <li>
              <span className="combat-legend-chip combat-terrain-swamp" aria-hidden="true">
                ≈ SW
              </span>{' '}
              Swamp (Slow 2m)
            </li>
            <li>
              <span className="combat-legend-chip combat-cell-move" aria-hidden="true">
                ➔
              </span>{' '}
              Reachable Move
            </li>
            <li>
              <span className="combat-legend-chip combat-cell-attack" aria-hidden="true">
                ✦
              </span>{' '}
              Attackable Enemy
            </li>
            <li>
              <span className="combat-legend-chip combat-unit-player" aria-hidden="true">
                ★
              </span>{' '}
              Your Unit
            </li>
            <li>
              <span className="combat-legend-chip combat-unit-enemy" aria-hidden="true">
                ◆
              </span>{' '}
              Enemy Unit
            </li>
          </ul>

          {/* ARIA role="grid" with roving tabindex */}
          <div className="combat-grid-scroll">
            <div
              role="grid"
              aria-label={`Tactical battlefield grid for ${battle.sectorName}, ${battle.gridWidth} columns by ${battle.gridHeight} rows`}
              aria-rowcount={battle.gridHeight + 1}
              aria-colcount={battle.gridWidth + 1}
              className="combat-tactical-grid"
              style={{
                gridTemplateColumns: `2.1rem repeat(${battle.gridWidth}, minmax(4.25rem, 1fr))`,
              }}
            >
              {/* Column Headers */}
              <div role="row" aria-rowindex={1} className="combat-grid-row">
                <div role="columnheader" aria-colindex={1} className="combat-grid-corner">
                  R\C
                </div>
                {colHeaders.map((col) => (
                  <div
                    key={col}
                    role="columnheader"
                    aria-colindex={col + 2}
                    className="combat-grid-col-header"
                  >
                    {col}
                  </div>
                ))}
              </div>

              {/* Grid Rows */}
              {rowIndices.map((row) => (
                <div key={row} role="row" aria-rowindex={row + 2} className="combat-grid-row">
                  <div role="rowheader" aria-colindex={1} className="combat-grid-row-header">
                    {row}
                  </div>
                  {colHeaders.map((col) => {
                    const key = `${col},${row}`;
                    const terrain = getTerrainAt(battle, col, row);
                    const terrainMeta = getTerrainMeta(terrain);
                    const unit = getUnitAt(battle, col, row);
                    const unitMeta = unit ? getUnitMeta(unit.unitType) : null;
                    const legalMove = legalMoveMap.get(key) ?? null;
                    const legalAttack = legalAttackByCoord.get(key) ?? null;
                    const isActiveUnitCell = Boolean(activeUnit && unit && activeUnit.id === unit.id);
                    const isFocused = focusedCoord.col === col && focusedCoord.row === row;
                    const isSelected = selectedCoord.col === col && selectedCoord.row === row;
                    const ariaLabel = buildBattleCellAriaLabel({
                      battle,
                      col,
                      row,
                      unit,
                      activeUnit,
                      legalMove,
                      legalAttack,
                    });
                    const hpPct = unit ? Math.max(0, Math.min(100, (unit.hp / unit.maxHp) * 100)) : 0;

                    return (
                      <div
                        key={key}
                        ref={(node) => {
                          if (node) {
                            cellRefs.current.set(key, node);
                          } else {
                            cellRefs.current.delete(key);
                          }
                        }}
                        role="gridcell"
                        aria-colindex={col + 2}
                        tabIndex={isFocused ? 0 : -1}
                        aria-label={ariaLabel}
                        aria-selected={isSelected}
                        data-col={col}
                        data-row={row}
                        data-terrain={terrain}
                        className={[
                          'combat-cell',
                          `combat-terrain-${terrain}`,
                          legalMove ? 'combat-cell-move' : '',
                          legalAttack ? 'combat-cell-attack' : '',
                          isActiveUnitCell ? 'combat-cell-active-unit' : '',
                          isSelected ? 'combat-cell-selected' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onClick={() => {
                          focusCell(col, row);
                          void handleCellActivate(col, row);
                        }}
                        onKeyDown={(e) => handleCellKeyDown(e, col, row)}
                      >
                        <div className="combat-cell-top" aria-hidden="true">
                          <span className="combat-terrain-tag">
                            {terrainMeta.symbol} {terrainMeta.shortCode}
                          </span>
                          {legalAttack && (
                            <span className="combat-attack-marker">
                              ✦ {legalAttack.estimatedMinDamage}–{legalAttack.estimatedMaxDamage}
                            </span>
                          )}
                          {!legalAttack && legalMove && (
                            <span className="combat-move-marker">➔ {legalMove.moveCost}m</span>
                          )}
                        </div>

                        {unit && unitMeta ? (
                          <div
                            className={[
                              'combat-unit-badge',
                              unit.owner === 'player' ? 'combat-unit-player' : 'combat-unit-enemy',
                              unit.hasActedThisRound ? 'combat-unit-acted' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                            aria-hidden="true"
                          >
                            {isActiveUnitCell && (
                              <span className="combat-active-pill">Active</span>
                            )}
                            <div className="combat-unit-row">
                              <span className="combat-unit-owner-tag">
                                {unit.owner === 'player' ? '★' : '◆'} {unitMeta.symbol}{' '}
                                {unitMeta.shortCode}
                              </span>
                              {unit.hasActedThisRound && <span>Done</span>}
                            </div>
                            <div className="combat-hp-wrap">
                              <div className="combat-hp-bar-track">
                                <div
                                  className="combat-hp-bar-fill"
                                  style={{ width: `${hpPct}%` }}
                                />
                              </div>
                              <span className="combat-hp-text">
                                {unit.hp}/{unit.maxHp}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <span className="combat-cell-empty-hint" aria-hidden="true">
                            {terrain === 'plains' ? '' : terrainMeta.bonusShort}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Focused / Selected Tile Inspector */}
          <div className="combat-inspector" role="region" aria-label="Selected battlefield tile details">
            <div className="combat-inspector-top">
              <h4 className="combat-heading-4">
                Tile ({selectedCoord.col}, {selectedCoord.row}) — {selectedTerrain.symbol}{' '}
                {selectedTerrain.label}
              </h4>
              <span className="badge badge-neutral">{selectedTerrain.bonusLong}</span>
            </div>
            {selectedUnit ? (
              <p className="combat-muted">
                <strong>
                  {selectedUnit.owner === 'player' ? '★ Your' : '◆ Enemy'} {selectedUnit.name}
                </strong>{' '}
                ({getUnitMeta(selectedUnit.unitType).roleLabel}) • HP {selectedUnit.hp}/
                {selectedUnit.maxHp} • ATK {selectedUnit.attack} • DEF {selectedUnit.defense} • Move{' '}
                {selectedUnit.moveRange} • Range {selectedUnit.attackRange} •{' '}
                {getUnitMeta(selectedUnit.unitType).bonusSummary}
                {selectedLegalAttack
                  ? ` — Attackable now for ${formatDamageRange(selectedLegalAttack.estimatedMinDamage, selectedLegalAttack.estimatedMaxDamage)} (${selectedLegalAttack.terrainNote}).`
                  : ''}
              </p>
            ) : (
              <p className="combat-muted">
                Unoccupied {selectedTerrain.label.toLowerCase()} tile.
                {selectedLegalMove
                  ? ` Reachable by ${activeUnit?.name ?? 'active unit'} for ${selectedLegalMove.moveCost} movement.`
                  : ''}
              </p>
            )}
          </div>
        </section>

        {/* Right: Plain-Language Tactical Orders Panel (First-Class Accessible Controls) */}
        <aside
          className="card combat-orders-card"
          aria-labelledby="combat-orders-heading"
        >
          <div>
            <h3 id="combat-orders-heading" className="combat-heading-3">
              Plain-Language Tactical Orders
            </h3>
            <p className="combat-muted">
              Command your active unit directly with full damage estimates—no grid hunting required.
            </p>
          </div>

          {isBattleActive && activeUnit && activeUnitMeta && activeTerrain ? (
            <>
              {/* Active Unit Summary */}
              <div className="combat-active-unit-box" role="region" aria-label="Active unit status">
                <div className="combat-inspector-top">
                  <h4 className="combat-heading-4">
                    ★ {activeUnitMeta.symbol} {activeUnit.name} at ({activeUnit.col},{' '}
                    {activeUnit.row})
                  </h4>
                  <span className="badge badge-info">{activeUnitMeta.roleLabel}</span>
                </div>
                <div className="combat-unit-stats-grid">
                  <span className="combat-stat-chip">
                    HP {activeUnit.hp}/{activeUnit.maxHp}
                  </span>
                  <span className="combat-stat-chip">ATK {activeUnit.attack}</span>
                  <span className="combat-stat-chip">DEF {activeUnit.defense}</span>
                  <span className="combat-stat-chip">Move {activeUnit.moveRange}</span>
                  <span className="combat-stat-chip">Range {activeUnit.attackRange}</span>
                </div>
                <p className="combat-muted">
                  Standing on <strong>{activeTerrain.label}</strong> ({activeTerrain.bonusShort}).{' '}
                  {activeUnitMeta.bonusSummary}.
                  {battle.hasMovedThisTurn
                    ? ' Already moved this turn—attack a target or hold position.'
                    : ''}
                </p>
              </div>

              {/* 1. Direct Attack Targets */}
              <div className="combat-orders-group">
                <h4 className="combat-heading-4">
                  Targets in Range ({battle.legalAttacks.length})
                </h4>
                {battle.legalAttacks.length === 0 ? (
                  <p className="combat-muted">
                    No enemy units are currently within range {activeUnit.attackRange}.
                  </p>
                ) : (
                  <ul className="combat-order-list">
                    {battle.legalAttacks.map((atk) => {
                      const targetUnit =
                        battle.units.find((u) => u.id === atk.targetUnitId) ?? null;
                      const preview = formatAttackPreview(atk, targetUnit);
                      return (
                        <li
                          key={atk.targetUnitId}
                          className="combat-order-item combat-order-item-attack"
                        >
                          <div className="combat-order-headline">{preview.headline}</div>
                          {preview.detail && (
                            <div className="combat-order-detail">{preview.detail}</div>
                          )}
                          <div>
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={busy}
                              onClick={() =>
                                void dispatchAction(
                                  { type: 'attack', targetUnitId: atk.targetUnitId },
                                  `Attacking ${atk.targetName} with ${activeUnit.name}.`,
                                )
                              }
                            >
                              ✦ Attack {atk.targetName} ({preview.damageText})
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* 2. Move & Strike Orders (1-click advance + attack) */}
              {!battle.hasMovedThisTurn && moveAndAttackOrders.length > 0 && (
                <div className="combat-orders-group">
                  <h4 className="combat-heading-4">
                    Advance &amp; Strike ({moveAndAttackOrders.length})
                  </h4>
                  <ul className="combat-order-list">
                    {moveAndAttackOrders.map((order) => {
                      const dmgText = formatDamageRange(
                        order.estimatedMinDamage,
                        order.estimatedMaxDamage,
                      );
                      const moveTerrainMeta = getTerrainMeta(order.moveTerrain);
                      return (
                        <li
                          key={`${order.targetUnitId}_${order.moveToCol}_${order.moveToRow}`}
                          className="combat-order-item combat-order-item-attack"
                        >
                          <div className="combat-order-headline">
                            Move to ({order.moveToCol}, {order.moveToRow}) [{moveTerrainMeta.label}]
                            &amp; Attack {order.targetName} ({order.targetHp}/{order.targetMaxHp}{' '}
                            HP) for {dmgText}
                            {order.isLethalGuaranteed ? ' — Defeats target!' : ''}
                          </div>
                          <div className="combat-order-detail">
                            {[order.bonusNote, order.terrainNote].filter(Boolean).join(' • ')}
                          </div>
                          <div>
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={busy}
                              onClick={() =>
                                void dispatchAction(
                                  {
                                    type: 'attack',
                                    targetUnitId: order.targetUnitId,
                                    moveToCol: order.moveToCol,
                                    moveToRow: order.moveToRow,
                                  },
                                  `Advancing ${activeUnit.name} to (${order.moveToCol}, ${order.moveToRow}) to attack ${order.targetName}.`,
                                )
                              }
                            >
                              ➔✦ Move ({order.moveToCol},{order.moveToRow}) &amp; Attack{' '}
                              {order.targetName} ({dmgText})
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* 3. Recommended Tactical Moves */}
              {!battle.hasMovedThisTurn && battle.legalMoves.length > 0 && (
                <div className="combat-orders-group">
                  <h4 className="combat-heading-4">
                    Recommended Moves ({recommendedMoves.length} of {battle.legalMoves.length}{' '}
                    reachable)
                  </h4>
                  <ul className="combat-order-list">
                    {recommendedMoves.map((move) => {
                      const tMeta = getTerrainMeta(move.terrain);
                      return (
                        <li
                          key={`${move.col},${move.row}`}
                          className="combat-order-item combat-order-item-move"
                        >
                          <div className="combat-order-headline">
                            Move to ({move.col}, {move.row}) — {tMeta.symbol} {tMeta.label} (Cost{' '}
                            {move.moveCost})
                          </div>
                          <div className="combat-order-detail">{move.reason}</div>
                          <div>
                            <button
                              type="button"
                              className="btn"
                              disabled={busy}
                              onClick={() =>
                                void dispatchAction(
                                  { type: 'move', col: move.col, row: move.row },
                                  `Moving ${activeUnit.name} to Column ${move.col}, Row ${move.row}.`,
                                )
                              }
                            >
                              ➔ Move to ({move.col}, {move.row})
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {/* Accessible selector for any reachable tile */}
                  {battle.legalMoves.length > recommendedMoves.length && (
                    <div className="combat-manual-move-row">
                      <label htmlFor="combat-all-moves-select" className="sr-only">
                        All reachable move tiles
                      </label>
                      <select
                        id="combat-all-moves-select"
                        className="combat-select"
                        value={selectedMoveKey}
                        onChange={(e) => setSelectedMoveKey(e.target.value)}
                      >
                        {battle.legalMoves.map((m) => {
                          const tMeta = getTerrainMeta(m.terrain);
                          return (
                            <option key={`${m.col},${m.row}`} value={`${m.col},${m.row}`}>
                              ({m.col}, {m.row}) — {tMeta.label} ({tMeta.bonusShort}, cost{' '}
                              {m.moveCost})
                            </option>
                          );
                        })}
                      </select>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy || !selectedMoveKey}
                        onClick={() => void handleManualMoveSubmit()}
                      >
                        Move Here
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 4. Turn & Resolution Controls */}
              <div className="combat-orders-group">
                <h4 className="combat-heading-4">Turn Actions</h4>
                <div className="combat-battle-controls">
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      void dispatchAction(
                        { type: 'wait' },
                        `${activeUnit.name} holds position.`,
                      )
                    }
                  >
                    Hold Position (Wait)
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy}
                    onClick={() => {
                      onAnnounce(`Auto-resolving battle for ${battle.sectorName}.`);
                      void onAutoResolve(battle.id);
                    }}
                  >
                    Auto-Resolve
                  </button>
                </div>
              </div>
            </>
          ) : (
            <p className="combat-muted">
              {isBattleActive
                ? 'Waiting for next active unit...'
                : 'Battle complete. Review the battle log below or return to the Campaign Map.'}
            </p>
          )}
        </aside>
      </div>

      {/* Live Battle Log */}
      <section className="card combat-log-card" aria-labelledby="combat-log-heading">
        <div className="combat-inspector-top">
          <h3 id="combat-log-heading" className="combat-heading-3">
            Battle Log ({battle.log.length} entries)
          </h3>
          <span className="combat-muted">Newest entries first</span>
        </div>
        <ol
          className="combat-log-list"
          aria-live="polite"
          aria-relevant="additions text"
        >
          {reversedLog.map((entry, idx) => (
            <li
              key={`${battle.log.length - idx}-${entry}`}
              className={`combat-log-entry ${idx === 0 ? 'combat-log-entry-latest' : ''}`}
            >
              {entry}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
