import { useEffect, useMemo, useState } from 'react';
import type { AutoBattleForecast, UnitDef, UnitType } from '@tatara/contracts';
import { UNITS } from '@tatara/game-data';
import type { CombatCampaignPanelProps } from '../types';
import { AutoBattleReportView } from './AutoBattleReportView';
import {
  MAX_SQUAD_SIZE,
  evaluateUnitLevyEligibility,
  extractRewardTokens,
  extractSectorTerrainBadges,
  formatEraName,
  formatRefightStatus,
  formatVisibilityLabel,
  getOutcomeBadgeClass,
  getUnitMeta,
  groupArmySlotTokens,
  groupSquadTokens,
} from './combatHelpers';
import { TacticalBattleView } from './TacticalBattleView';
import './CombatPanel.css';

const SQUAD_SLOTS = Array.from({ length: MAX_SQUAD_SIZE }, (_, idx) => idx);

export function CombatCampaignPanel({
  state,
  observation,
  units,
  campaignSectors,
  activeBattle,
  lastAutoBattleReport,
  busy,
  highContrast,
  reducedMotion,
  onLevyUnit,
  onDismissUnit,
  onFetchForecast,
  onRunAutoBattle,
  onClearAutoBattleReport,
  onStartBattle,
  onBattleAction,
  onAutoResolve,
  onRetreat,
  onCloseBattle,
  onAnnounce,
}: CombatCampaignPanelProps) {
  const unitCatalog: readonly UnitDef[] = units.length > 0 ? units : UNITS;
  const unitDefMap = useMemo(() => {
    const map = new Map<UnitType, UnitDef>();
    for (const u of unitCatalog) {
      map.set(u.id, u);
    }
    return map;
  }, [unitCatalog]);

  const squad: readonly UnitType[] = state.army?.squad ?? [];
  const squadKey = squad.join(',');

  const orderedSectors = useMemo(
    () => [...campaignSectors].sort((a, b) => a.order - b.order),
    [campaignSectors],
  );

  const conqueredTotal = useMemo(
    () => campaignSectors.filter((s) => s.conquered).length,
    [campaignSectors],
  );

  const defaultSectorId = useMemo(() => {
    const firstUnconquered = orderedSectors.find((s) => !s.conquered);
    return firstUnconquered?.id ?? orderedSectors[0]?.id ?? '';
  }, [orderedSectors]);

  const [selectedSectorId, setSelectedSectorId] = useState<string>(defaultSectorId);
  const [forecast, setForecast] = useState<AutoBattleForecast | null>(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastError, setForecastError] = useState<string | null>(null);

  // Keep selected sector valid if sectors load asynchronously
  useEffect(() => {
    if (!selectedSectorId && defaultSectorId) {
      setSelectedSectorId(defaultSectorId);
      return;
    }
    if (
      selectedSectorId &&
      orderedSectors.length > 0 &&
      !orderedSectors.some((s) => s.id === selectedSectorId)
    ) {
      setSelectedSectorId(defaultSectorId);
    }
  }, [orderedSectors, defaultSectorId, selectedSectorId]);

  const selectedSector = useMemo(
    () =>
      orderedSectors.find((s) => s.id === selectedSectorId) ??
      orderedSectors[0] ??
      null,
    [orderedSectors, selectedSectorId],
  );

  const playerSquadTokens = useMemo(() => groupSquadTokens(squad), [squad]);

  const selectedEnemyTokens = useMemo(
    () => (selectedSector ? groupArmySlotTokens(selectedSector.enemyArmy) : []),
    [selectedSector],
  );

  const selectedTerrainBadges = useMemo(
    () => (selectedSector ? extractSectorTerrainBadges(selectedSector.terrainRows) : []),
    [selectedSector],
  );

  // Live Pre-Battle Forecast: re-fetch whenever selected sector or squad changes
  useEffect(() => {
    if (!selectedSector || activeBattle || lastAutoBattleReport) return;
    let cancelled = false;
    setForecastLoading(true);
    setForecastError(null);

    void onFetchForecast(selectedSector.id)
      .then((result) => {
        if (!cancelled) {
          setForecast(result);
          setForecastLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setForecastError(
            err instanceof Error ? err.message : 'Unable to compute battle forecast.',
          );
          setForecastLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    selectedSector?.id,
    squadKey,
    activeBattle,
    lastAutoBattleReport,
    onFetchForecast,
  ]);

  if (activeBattle) {
    return (
      <TacticalBattleView
        battle={activeBattle}
        busy={busy}
        highContrast={highContrast}
        reducedMotion={reducedMotion}
        onBattleAction={onBattleAction}
        onAutoResolve={onAutoResolve}
        onRetreat={onRetreat}
        onCloseBattle={onCloseBattle}
        onAnnounce={onAnnounce}
      />
    );
  }

  if (lastAutoBattleReport) {
    return (
      <AutoBattleReportView
        report={lastAutoBattleReport}
        busy={busy}
        highContrast={highContrast}
        reducedMotion={reducedMotion}
        onClose={onClearAutoBattleReport}
        onAnnounce={onAnnounce}
      />
    );
  }

  const leviedPop = observation.population.levied ?? 0;
  const staffingMultiplier = observation.population.staffingMultiplier ?? 1;
  const staffingPct = Math.round(staffingMultiplier * 100);
  const isWorkshopDraftActive = staffingMultiplier < 1;
  const draftedFromWorkshops =
    observation.population.available < 0 ? Math.abs(observation.population.available) : 0;
  const lockReason = selectedSector?.lockReason ?? null;
  const refightStatus = selectedSector
    ? formatRefightStatus(selectedSector, observation.timestampMs)
    : null;
  const canLaunchSelectedBattle =
    squad.length > 0 && !busy && selectedSector !== null && lockReason === null;

  return (
    <div
      className={`combat-root ${highContrast ? 'combat-hc' : ''} ${reducedMotion ? 'combat-reduced-motion' : ''}`}
    >
      {/* Guided 3-Step Visual Flow Stepper */}
      <nav
        className="card combat-stepper-bar"
        aria-label="Campaign battle 3-step workflow"
      >
        <ol className="combat-stepper-list">
          <li className="combat-stepper-item">
            <a href="#combat-step-1" className="combat-stepper-link combat-stepper-done">
              <span className="combat-step-badge" aria-hidden="true">
                1
              </span>
              <span className="combat-stepper-copy">
                <span className="combat-stepper-title">Choose Sector</span>
                <span className="combat-stepper-sub">
                  {selectedSector ? selectedSector.name : 'Select map target'}
                </span>
              </span>
            </a>
          </li>

          <li className="combat-stepper-arrow" aria-hidden="true">
            →
          </li>

          <li className="combat-stepper-item">
            <a
              href="#combat-step-2"
              className={`combat-stepper-link ${
                squad.length > 0 ? 'combat-stepper-done' : 'combat-stepper-active'
              }`}
            >
              <span className="combat-step-badge" aria-hidden="true">
                2
              </span>
              <span className="combat-stepper-copy">
                <span className="combat-stepper-title">Assemble Squad</span>
                <span className="combat-stepper-sub">
                  {squad.length}/{MAX_SQUAD_SIZE} units
                </span>
              </span>
            </a>
          </li>

          <li className="combat-stepper-arrow" aria-hidden="true">
            →
          </li>

          <li className="combat-stepper-item">
            <a
              href="#combat-step-3"
              className={`combat-stepper-link ${
                squad.length > 0 ? 'combat-stepper-active' : ''
              }`}
            >
              <span className="combat-step-badge" aria-hidden="true">
                3
              </span>
              <span className="combat-stepper-copy">
                <span className="combat-stepper-title">Review Odds &amp; Attack</span>
                <span className="combat-stepper-sub">
                  {squad.length > 0 && forecast
                    ? `${forecast.winProbability}% · ${forecast.outcomeLabel}`
                    : 'Auto-Battle or Grid'}
                </span>
              </span>
            </a>
          </li>
        </ol>

        <div className="combat-progress-strip" role="status" aria-live="polite">
          <span className="badge badge-info">
            Conquered: {conqueredTotal}/{campaignSectors.length}
          </span>
          {conqueredTotal === campaignSectors.length && campaignSectors.length > 0 && (
            <span className="badge badge-ready">✓ Valley Mastered</span>
          )}
        </div>
      </nav>

      {/* =================================================================
          STEP 1: CHOOSE SECTOR (Compact Visual Map-Tile Strip)
          ================================================================= */}
      <section
        id="combat-step-1"
        className="card combat-step-section"
        aria-labelledby="combat-step-1-heading"
      >
        <div className="combat-step-header">
          <div className="combat-step-title-group">
            <span className="combat-step-badge" aria-hidden="true">
              1
            </span>
            <div>
              <h2 id="combat-step-1-heading" className="combat-heading-2">
                Step 1: Choose Sector
              </h2>
              <p className="combat-muted">
                Pick a valley sector to inspect its enemy garrison, terrain bonuses, and rewards.
              </p>
            </div>
          </div>
          <span className="badge badge-neutral">
            Stone Age → Bronze Age → Iron Age
          </span>
        </div>

        {orderedSectors.length === 0 ? (
          <p className="combat-muted">No campaign sectors loaded yet.</p>
        ) : (
          <div className="combat-map-strip" role="list" aria-label="Campaign sectors">
            {orderedSectors.map((sector) => {
              const isSelected = selectedSector?.id === sector.id;
              const enemyTokens = groupArmySlotTokens(sector.enemyArmy);
              const terrainBadges = extractSectorTerrainBadges(sector.terrainRows);
              const rewardTokens = extractRewardTokens(sector.rewards, sector.scoreReward);

              return (
                <article
                  key={sector.id}
                  role="listitem"
                  className={[
                    'combat-map-tile',
                    sector.conquered ? 'combat-map-tile-conquered' : '',
                    isSelected ? 'combat-map-tile-selected' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-labelledby={`sector-title-${sector.id}`}
                >
                  <div className="combat-map-tile-top">
                    <div className="combat-map-tile-heading">
                      <span className="combat-sector-order">#{sector.order}</span>
                      <h3 id={`sector-title-${sector.id}`} className="combat-sector-title">
                        {sector.name}
                      </h3>
                    </div>
                    <div className="combat-map-tile-badges">
                      <span className="badge badge-neutral">
                        {formatEraName(sector.era)}
                      </span>
                      {sector.conquered ? (
                        <span className="badge badge-ready">✓ Conquered</span>
                      ) : sector.locked ? (
                        <span className="badge badge-neutral">🔒 Locked</span>
                      ) : isSelected ? (
                        <span className="badge badge-info">★ Target</span>
                      ) : (
                        <span className="badge badge-warning">Open</span>
                      )}
                    </div>
                  </div>

                  {/* Visual Terrain Icon Badges */}
                  <div className="combat-tile-row" aria-label="Sector terrain bonuses">
                    <span className="combat-tile-row-label">Terrain</span>
                    <div className="combat-token-row">
                      {terrainBadges.map((tb) => (
                        <span
                          key={tb.type}
                          className={`combat-terrain-chip combat-terrain-chip-${tb.type}`}
                        >
                          <span aria-hidden="true">{tb.symbol}</span> {tb.label} {tb.bonusShort}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Enemy Garrison Unit Tokens */}
                  <div className="combat-tile-row" aria-label="Visible enemy garrison">
                    <span className="combat-tile-row-label">Garrison</span>
                    <div className="combat-token-row">
                      {enemyTokens.map((tok) => (
                        <span
                          key={tok.unitType}
                          className="combat-unit-token combat-unit-token-enemy"
                          title={`${tok.count}× ${tok.name}`}
                          aria-label={`${tok.count} ${tok.name}`}
                        >
                          <span aria-hidden="true">{tok.symbol}</span> {tok.shortCode}{' '}
                          <strong>×{tok.count}</strong>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Compact Reward Chips */}
                  <div className="combat-tile-row" aria-label="Conquest rewards">
                    <span className="combat-tile-row-label">
                      {sector.conquered ? 'Claimed' : 'Rewards'}
                    </span>
                    <div className="combat-token-row">
                      {rewardTokens.map((rt, idx) => (
                        <span
                          key={`${rt.kind}-${idx}`}
                          className="combat-reward-chip"
                          aria-label={rt.ariaLabel}
                        >
                          <span aria-hidden="true">{rt.symbol}</span> {rt.shortText}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="combat-map-tile-footer">
                    <button
                      type="button"
                      className={`btn combat-tile-select-btn ${
                        isSelected ? 'btn-primary' : ''
                      }`}
                      aria-pressed={isSelected}
                      onClick={() => {
                        setSelectedSectorId(sector.id);
                        onAnnounce(`Selected ${sector.name} as battle target.`);
                      }}
                    >
                      {isSelected ? '✓ Selected Target' : `Select ${sector.name}`}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* =================================================================
          STEP 2: ASSEMBLE STRIKE SQUAD (8-Slot Formation Tray + Citizen Levies)
          ================================================================= */}
      <section
        id="combat-step-2"
        className="card combat-step-section"
        aria-labelledby="combat-step-2-heading"
      >
        <div className="combat-step-header">
          <div className="combat-step-title-group">
            <span className="combat-step-badge" aria-hidden="true">
              2
            </span>
            <div>
              <h2 id="combat-step-2-heading" className="combat-heading-2">
                Step 2: Assemble Strike Squad ({squad.length} / {MAX_SQUAD_SIZE})
              </h2>
              <p className="combat-muted">
                Click a unit below to levy citizens into your 8-slot formation, or click × on any
                slot to return them to your city.
              </p>
            </div>
          </div>

          <div className="combat-battle-stats" role="status" aria-live="polite">
            <span className="combat-stat-chip">
              Levied: {leviedPop} pop ({squad.length} {squad.length === 1 ? 'unit' : 'units'})
            </span>
            <span className="combat-stat-chip">
              Supplies: {state.inventory.supplies.toLocaleString()}
            </span>
            <span
              className={`badge ${isWorkshopDraftActive ? 'badge-warning' : 'badge-ready'}`}
            >
              Workshops: {staffingPct}%
            </span>
          </div>
        </div>

        {/* FoE-Style 8-Slot Army Formation Tray */}
        <div
          className="combat-formation-tray"
          role="region"
          aria-label={`Strike Squad 8-slot formation, ${squad.length} of ${MAX_SQUAD_SIZE} filled`}
        >
          <ol className="combat-formation-grid">
            {SQUAD_SLOTS.map((slotIdx) => {
              const unitType = squad[slotIdx];
              if (!unitType) {
                return (
                  <li key={`empty-${slotIdx}`} className="combat-shield-slot combat-shield-empty">
                    <span className="combat-shield-empty-icon" aria-hidden="true">
                      ⬡
                    </span>
                    <span className="combat-shield-empty-label">Slot {slotIdx + 1}</span>
                  </li>
                );
              }

              const meta = getUnitMeta(unitType);
              const def = unitDefMap.get(unitType);
              const popCost = def?.populationCost ?? 5;

              return (
                <li
                  key={`${unitType}-${slotIdx}`}
                  className="combat-shield-slot combat-shield-filled"
                >
                  <button
                    type="button"
                    className="combat-shield-dismiss"
                    disabled={busy}
                    title={`Dismiss ${meta.name} (+${popCost} pop)`}
                    aria-label={`Dismiss ${meta.name} in slot ${slotIdx + 1} and return ${popCost} citizens`}
                    onClick={() => {
                      onAnnounce(
                        `Dismissing ${meta.name} from slot ${slotIdx + 1} and returning ${popCost} citizens to the workforce.`,
                      );
                      void onDismissUnit(slotIdx);
                    }}
                  >
                    ×
                  </button>
                  <span className="combat-shield-emblem" aria-hidden="true">
                    {meta.symbol}
                  </span>
                  <span className="combat-shield-name">{meta.name}</span>
                  <span className="combat-shield-meta">
                    {meta.shortCode} · {popCost} pop
                  </span>
                </li>
              );
            })}
          </ol>

          {/* Compact Workshop Staffing Meter */}
          <div
            className={`combat-staffing-strip ${
              isWorkshopDraftActive ? 'combat-staffing-warning' : ''
            }`}
          >
            <div
              className="combat-meter-track combat-meter-compact"
              role="progressbar"
              aria-label="Workshop staffing supply output percentage"
              aria-valuemin={50}
              aria-valuemax={100}
              aria-valuenow={staffingPct}
            >
              <div
                className={`combat-meter-fill ${
                  isWorkshopDraftActive ? 'combat-meter-warning' : 'combat-meter-ready'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, staffingPct))}%` }}
              />
            </div>
            <span className="combat-staffing-caption">
              {isWorkshopDraftActive
                ? `⚠ Workshop draft: ${draftedFromWorkshops} workers drafted → ${staffingPct}% supply output (build housing or dismiss units to restore 100%)`
                : `Workshops fully staffed (100%) · Free citizens: ${observation.population.available}`}
            </span>
          </div>
        </div>

        {/* Compact Citizen Levy Recruit Cards */}
        <div className="combat-recruit-strip" role="list" aria-label="Recruit citizen levy units">
          {unitCatalog.map((unit) => {
            const meta = getUnitMeta(unit.id);
            const eligibility = evaluateUnitLevyEligibility(unit, state, observation);
            const isEraLocked = eligibility.reason?.startsWith('Requires') ?? false;

            return (
              <article
                key={unit.id}
                role="listitem"
                className={`combat-recruit-card ${
                  !eligibility.canLevy ? 'combat-recruit-card-disabled' : ''
                }`}
                aria-labelledby={`levy-unit-${unit.id}`}
              >
                <div className="combat-recruit-top">
                  <span className="combat-recruit-emblem" aria-hidden="true">
                    {meta.symbol}
                  </span>
                  <div className="combat-recruit-head">
                    <h3 id={`levy-unit-${unit.id}`} className="combat-recruit-name">
                      {unit.name}
                    </h3>
                    <span className="combat-recruit-counter">{meta.counterTag}</span>
                  </div>
                  <span className={`badge ${isEraLocked ? 'badge-neutral' : 'badge-info'}`}>
                    {formatEraName(unit.era).replace(' Age', '')}
                  </span>
                </div>

                <div className="combat-recruit-stats" aria-label="Unit combat stats">
                  <span className="combat-mini-stat">HP {unit.maxHp}</span>
                  <span className="combat-mini-stat">ATK {unit.attack}</span>
                  <span className="combat-mini-stat">DEF {unit.defense}</span>
                  <span className="combat-mini-stat">RNG {unit.attackRange}</span>
                </div>

                <div className="combat-recruit-bottom">
                  <div className="combat-recruit-costs">
                    <span className="combat-cost-pill">
                      {unit.populationCost} pop · {unit.equipSuppliesCost} sup
                    </span>
                    {eligibility.canLevy && eligibility.willDraftWorkshops && (
                      <span className="combat-draft-pill">
                        → {eligibility.projectedStaffingPct}% shops
                      </span>
                    )}
                    {!eligibility.canLevy && eligibility.reason && (
                      <span className="combat-lock-pill">{eligibility.reason}</span>
                    )}
                  </div>

                  <button
                    type="button"
                    className={`btn combat-levy-btn ${eligibility.canLevy ? 'btn-primary' : ''}`}
                    disabled={busy || !eligibility.canLevy}
                    onClick={() => {
                      onAnnounce(`Levying ${unit.name} into your Strike Squad.`);
                      void onLevyUnit(unit.id);
                    }}
                  >
                    + Levy {unit.name}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* =================================================================
          STEP 3: REVIEW ODDS & ATTACK (VS Face-Off Stage + Win Gauge + CTAs)
          ================================================================= */}
      {selectedSector && (
        <section
          id="combat-step-3"
          className="card combat-step-section combat-stage-card"
          aria-labelledby="combat-step-3-heading"
        >
          <div className="combat-step-header">
            <div className="combat-step-title-group">
              <span className="combat-step-badge" aria-hidden="true">
                3
              </span>
              <div>
                <h2 id="combat-step-3-heading" className="combat-heading-2">
                  Step 3: Review Odds &amp; Attack — {selectedSector.name}
                </h2>
                <p className="combat-muted">
                  {formatVisibilityLabel(selectedSector.visibility ?? 'full')}
                </p>
              </div>
            </div>

            <div className="combat-battle-stats">
              <span className="badge badge-neutral">
                {formatEraName(selectedSector.era)}
              </span>
              {selectedSector.conquered ? (
                <span className="badge badge-ready">✓ Conquered</span>
              ) : selectedSector.locked ? (
                <span className="badge badge-neutral">🔒 Locked</span>
              ) : (
                <span className="badge badge-warning">Unconquered</span>
              )}
            </div>
          </div>

          {/* Dramatic VS Face-Off Banner */}
          <div
            className="combat-vs-stage"
            role="region"
            aria-label="Live pre-battle matchup and win probability"
            aria-live="polite"
          >
            {/* Left Wing: Player Strike Squad */}
            <div className="combat-vs-wing combat-vs-ally">
              <div className="combat-vs-wing-label">
                ★ Your Strike Squad ({squad.length}/{MAX_SQUAD_SIZE})
              </div>
              {playerSquadTokens.length > 0 ? (
                <div className="combat-token-row">
                  {playerSquadTokens.map((tok) => (
                    <span
                      key={tok.unitType}
                      className="combat-unit-token combat-unit-token-ally"
                      aria-label={`${tok.count} ${tok.name}`}
                    >
                      <span aria-hidden="true">{tok.symbol}</span> {tok.name}{' '}
                      <strong>×{tok.count}</strong>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="combat-vs-empty">
                  Empty — levy units in Step 2 ↑
                </p>
              )}
            </div>

            {/* Center Crest: VS + Live Win Odds Gauge */}
            <div className="combat-vs-center">
              <div className="combat-vs-crest" aria-hidden="true">
                VS
              </div>

              {forecastError && (
                <p className="combat-disabled-reason">{forecastError}</p>
              )}

              {forecast && (
                <div className="combat-odds-core">
                  <div className="combat-odds-headline">
                    <strong className="combat-prob-value">
                      {forecast.winProbability}%
                    </strong>
                    <span
                      className={`badge ${getOutcomeBadgeClass(forecast.outcomeLabel)}`}
                    >
                      {forecastLoading ? 'Updating…' : forecast.outcomeLabel}
                    </span>
                  </div>

                  <div
                    className="combat-meter-track combat-odds-bar"
                    role="progressbar"
                    aria-label={`Win probability for ${selectedSector.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={forecast.winProbability}
                  >
                    <div
                      className={`combat-meter-fill ${
                        forecast.winProbability >= 60
                          ? 'combat-meter-ready'
                          : forecast.winProbability >= 40
                            ? 'combat-meter-warning'
                            : 'combat-meter-danger'
                      }`}
                      style={{ width: `${forecast.winProbability}%` }}
                    />
                  </div>

                  <div className="combat-odds-chips">
                    <span className="combat-stat-chip">
                      Casualties: {forecast.projectedCasualtiesMin}–
                      {forecast.projectedCasualtiesMax}
                    </span>
                    <span className="combat-stat-chip">
                      Power: {Math.round(forecast.playerEffectivePower)} vs{' '}
                      {Math.round(forecast.enemyEffectivePower)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Right Wing: Enemy Garrison + Sector Terrain */}
            <div className="combat-vs-wing combat-vs-enemy">
              <div className="combat-vs-wing-label">
                ◆ Enemy Garrison ({selectedSector.name})
              </div>
              <div className="combat-token-row">
                {selectedEnemyTokens.map((tok) => (
                  <span
                    key={tok.unitType}
                    className="combat-unit-token combat-unit-token-enemy"
                    aria-label={`${tok.count} enemy ${tok.name}`}
                  >
                    <span aria-hidden="true">{tok.symbol}</span> {tok.name}{' '}
                    <strong>×{tok.count}</strong>
                  </span>
                ))}
              </div>
              <div className="combat-token-row">
                {selectedTerrainBadges.map((tb) => (
                  <span
                    key={tb.type}
                    className={`combat-terrain-chip combat-terrain-chip-${tb.type}`}
                  >
                    <span aria-hidden="true">{tb.symbol}</span> {tb.label} {tb.bonusShort}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Compact Tactical Factor Chips + 1-Line Tip */}
          {forecast && (
            <div className="combat-factors-strip">
              {(forecast.matchupNotes.length > 0 || forecast.terrainNotes.length > 0) && (
                <div className="combat-token-row" aria-label="Tactical matchup and terrain factors">
                  {forecast.matchupNotes.map((note, idx) => (
                    <span key={`m-${idx}`} className="combat-factor-chip combat-factor-matchup">
                      ⚔ {note}
                    </span>
                  ))}
                  {forecast.terrainNotes.map((note, idx) => (
                    <span key={`t-${idx}`} className="combat-factor-chip combat-factor-terrain">
                      ▲ {note}
                    </span>
                  ))}
                </div>
              )}

              <div className="combat-tip-box">
                <strong>Tip:</strong> {forecast.tacticalTip}
              </div>
            </div>
          )}

          {/* Big Primary Battle Action Bar */}
          <div className="combat-cta-bar">
            {lockReason ? (
              <p className="combat-staffing-alert" role="status">
                {lockReason}
              </p>
            ) : squad.length === 0 ? (
              <p className="combat-staffing-alert" role="status">
                Levy at least 1 unit in Step 2 above to unlock battle commands.
              </p>
            ) : (
              <span className="combat-muted">
                Ready to assault <strong>{selectedSector.name}</strong> with {squad.length}{' '}
                {squad.length === 1 ? 'unit' : 'units'}.
              </span>
            )}
            {refightStatus && <p className="combat-muted">{refightStatus}</p>}

            <div className="combat-launch-actions">
              <button
                type="button"
                className="btn btn-primary combat-btn-xl"
                disabled={!canLaunchSelectedBattle}
                title={
                  lockReason ??
                  (squad.length === 0
                    ? 'Levy at least 1 unit in Step 2 first'
                    : `Run instant algorithmic Auto-Battle against ${selectedSector.name}`)
                }
                onClick={() => {
                  onAnnounce(`Executing instant Auto-Battle against ${selectedSector.name}.`);
                  void onRunAutoBattle(selectedSector.id);
                }}
              >
                ⚔ Auto-Battle (Instant)
              </button>

              <button
                type="button"
                className="btn btn-secondary combat-btn-xl"
                disabled={!canLaunchSelectedBattle}
                title={
                  lockReason ??
                  (squad.length === 0
                    ? 'Levy at least 1 unit in Step 2 first'
                    : `Command your ${squad.length}-unit squad manually on the 8×6 tactical grid`)
                }
                onClick={() => {
                  onAnnounce(
                    `Launching manual 8 by 6 tactical battle against ${selectedSector.name}.`,
                  );
                  void onStartBattle(selectedSector.id);
                }}
              >
                🗺 Command Manually (8×6 Grid)
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
