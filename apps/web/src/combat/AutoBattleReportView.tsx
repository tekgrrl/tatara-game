import { useEffect, useMemo, useState } from 'react';
import type { AutoBattleReport } from '@tatara/contracts';
import {
  extractRewardTokens,
  formatClashMathFormula,
  formatRngDeltaBadge,
  getUnitMeta,
  groupSquadTokens,
} from './combatHelpers';

export interface AutoBattleReportViewProps {
  report: AutoBattleReport;
  busy: boolean;
  highContrast: boolean;
  reducedMotion: boolean;
  onClose: () => void;
  onAnnounce: (message: string) => void;
}

export function AutoBattleReportView({
  report,
  busy,
  highContrast,
  reducedMotion,
  onClose,
  onAnnounce,
}: AutoBattleReportViewProps) {
  const [showMath, setShowMath] = useState(false);

  const isVictory = report.outcome === 'victory';
  const rewardTokens = useMemo(
    () =>
      isVictory && report.rewardsGranted
        ? extractRewardTokens(report.rewards, report.scoreReward)
        : [],
    [isVictory, report.rewards, report.rewardsGranted, report.scoreReward],
  );
  const survivorTokens = useMemo(
    () => groupSquadTokens(report.playerSurvivors),
    [report.playerSurvivors],
  );
  const casualtyTokens = useMemo(
    () => groupSquadTokens(report.playerCasualties),
    [report.playerCasualties],
  );

  useEffect(() => {
    const outcomeWord = isVictory ? 'Victory' : 'Defeat';
    onAnnounce(
      `Auto-Battle complete: ${outcomeWord} at ${report.sectorName}. ${report.playerSurvivors.length} of ${report.playerInitialCount} allied units survived. Seed ${report.seed}.`,
    );
  }, [
    isVictory,
    onAnnounce,
    report.playerInitialCount,
    report.playerSurvivors.length,
    report.sectorName,
    report.seed,
  ]);

  return (
    <div
      className={`combat-root ${highContrast ? 'combat-hc' : ''} ${reducedMotion ? 'combat-reduced-motion' : ''}`}
      aria-labelledby="autobattle-report-heading"
    >
      {/* Outcome Banner */}
      <section
        role="status"
        aria-live="polite"
        className={`combat-outcome-banner ${
          isVictory ? 'combat-outcome-victory' : 'combat-outcome-defeat'
        }`}
      >
        <div className="combat-report-banner-body">
          <div className="combat-battle-stats">
            <span className={`badge ${isVictory ? 'badge-ready' : 'badge-danger'}`}>
              {isVictory ? '✓ Victory' : '✕ Defeat'}
            </span>
            <span className="badge badge-info">
              Forecast: {report.forecastWinProbability}% Win
            </span>
            <span className="badge badge-neutral">Seed #{report.seed}</span>
            <span className="combat-stat-chip">
              Allies: {report.playerSurvivors.length}/{report.playerInitialCount}
            </span>
            <span className="combat-stat-chip">
              Enemies Defeated: {report.enemyEliminatedCount}/{report.enemyTotalCount}
            </span>
          </div>

          <h2 id="autobattle-report-heading" className="combat-heading-2">
            {isVictory ? `Victory at ${report.sectorName}!` : `Defeat at ${report.sectorName}`}
          </h2>

          {rewardTokens.length > 0 && (
            <div className="combat-token-row" aria-label="Earned conquest rewards">
              <span className="combat-outcome-rewards-label">Earned Rewards:</span>
              {rewardTokens.map((tok, i) => (
                <span
                  key={`${tok.kind}-${i}`}
                  className="combat-reward-chip"
                  aria-label={tok.ariaLabel}
                >
                  <span aria-hidden="true">{tok.symbol}</span> {tok.shortText}
                </span>
              ))}
            </div>
          )}

          {isVictory && !report.rewardsGranted && (
            <p className="combat-muted">
              No rewards this time: this sector already paid out in the last 24 hours.
            </p>
          )}
        </div>

        <button
          type="button"
          className="btn btn-primary combat-btn-lg"
          disabled={busy}
          onClick={() => {
            onAnnounce('Returned to Campaign Map.');
            onClose();
          }}
        >
          ← Return to Campaign Map
        </button>
      </section>

      {/* Survivors vs Casualties Token Summary */}
      <section className="card combat-report-roster-grid" aria-label="Squad after-action status">
        <div className="combat-report-roster-box combat-report-survivors">
          <h3 className="combat-heading-4">
            ★ Surviving Squad ({report.playerSurvivors.length}/{report.playerInitialCount})
          </h3>
          {survivorTokens.length > 0 ? (
            <div className="combat-token-row">
              {survivorTokens.map((tok) => (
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
            <p className="combat-muted">No surviving units.</p>
          )}
        </div>

        <div className="combat-report-roster-box combat-report-casualties">
          <h3 className="combat-heading-4">
            ✕ Fallen ({report.playerCasualties.length} · citizen pop freed)
          </h3>
          {casualtyTokens.length > 0 ? (
            <div className="combat-token-row">
              {casualtyTokens.map((tok) => (
                <span
                  key={tok.unitType}
                  className="combat-unit-token combat-unit-token-enemy"
                  aria-label={`${tok.count} fallen ${tok.name}`}
                >
                  <span aria-hidden="true">{tok.symbol}</span> {tok.name}{' '}
                  <strong>×{tok.count}</strong>
                </span>
              ))}
            </div>
          ) : (
            <p className="combat-muted">Zero casualties sustained!</p>
          )}
        </div>
      </section>

      {/* Phase-by-Phase Rationalizable Breakdown */}
      <section className="card combat-phases-card" aria-labelledby="autobattle-phases-heading">
        <div className="combat-battle-header">
          <div>
            <h3 id="autobattle-phases-heading" className="combat-heading-3">
              Phase-by-Phase Engagement Breakdown ({report.phases.length} Phases)
            </h3>
            <p className="combat-muted">
              Seeded ±15% bell-curved variance with named battlefield causes.
            </p>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            aria-pressed={showMath}
            onClick={() => {
              const next = !showMath;
              setShowMath(next);
              onAnnounce(
                next
                  ? 'Showing exact damage math breakdown for all clashes.'
                  : 'Hiding exact damage math breakdown.',
              );
            }}
          >
            {showMath ? 'Hide Exact Math Breakdown' : 'Show Exact Math Breakdown'}
          </button>
        </div>

        <div className="combat-phase-list">
          {report.phases.map((phase) => (
            <article
              key={phase.phaseNumber}
              className="combat-phase-card"
              aria-labelledby={`phase-title-${phase.phaseNumber}`}
            >
              <div className="combat-phase-header">
                <h4 id={`phase-title-${phase.phaseNumber}`} className="combat-heading-4">
                  <span className="combat-step-badge combat-step-badge-sm" aria-hidden="true">
                    {phase.phaseNumber}
                  </span>{' '}
                  {phase.title}
                </h4>
                <span className="badge badge-neutral">
                  {phase.clashes.length} {phase.clashes.length === 1 ? 'clash' : 'clashes'}
                </span>
              </div>
              <p className="combat-muted">{phase.summary}</p>

              <ol className="combat-clash-list">
                {phase.clashes.map((clash, idx) => {
                  const rngBadge = formatRngDeltaBadge(clash.rngDeltaPct, clash.rngReason);
                  const attackerMeta = getUnitMeta(clash.attackerType);
                  const defenderMeta = getUnitMeta(clash.defenderType);
                  const isPlayerAttacker = clash.attackerSide === 'player';

                  return (
                    <li
                      key={`${phase.phaseNumber}-${idx}-${clash.attackerName}-${clash.defenderName}`}
                      className={`combat-clash-item ${
                        isPlayerAttacker ? 'combat-clash-player' : 'combat-clash-enemy'
                      }`}
                    >
                      <div className="combat-clash-top">
                        <span className="combat-clash-actors">
                          <span aria-hidden="true">
                            {isPlayerAttacker ? '★' : '◆'} {attackerMeta.symbol}
                          </span>{' '}
                          <strong>
                            {isPlayerAttacker ? 'Your' : 'Enemy'} {clash.attackerName}
                          </strong>{' '}
                          → <span aria-hidden="true">{defenderMeta.symbol}</span>{' '}
                          {clash.defenderName}
                        </span>

                        <div className="combat-battle-stats">
                          <span className="combat-stat-chip">
                            -{clash.finalDamage} HP ({clash.defenderHpBefore}→
                            {clash.defenderHpAfter})
                          </span>
                          {clash.eliminated && (
                            <span className="badge badge-danger">✕ Eliminated</span>
                          )}
                        </div>
                      </div>

                      <p className="combat-clash-narrative">{clash.narrative}</p>

                      <div className="combat-clash-meta-row">
                        <span className={`combat-rng-pill combat-rng-${rngBadge.tone}`}>
                          <span aria-hidden="true">{rngBadge.symbol}</span> {rngBadge.label}
                        </span>
                      </div>

                      {showMath && (
                        <div className="combat-math-strip" role="note" aria-label="Exact damage math">
                          <code>{formatClashMathFormula(clash)}</code>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
