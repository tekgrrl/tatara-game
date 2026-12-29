import { useMemo } from 'react';
import type { CombatCampaignPanelProps } from '../types';
import {
  formatArmySummary,
  formatEraName,
  formatRewardsSummary,
  groupSectorsByEra,
} from './combatHelpers';
import { TacticalBattleView } from './TacticalBattleView';
import './CombatPanel.css';

export function CombatCampaignPanel({
  campaignSectors,
  activeBattle,
  busy,
  highContrast,
  reducedMotion,
  onStartBattle,
  onBattleAction,
  onAutoResolve,
  onRetreat,
  onCloseBattle,
  onAnnounce,
}: CombatCampaignPanelProps) {
  const eraGroups = useMemo(
    () => groupSectorsByEra(campaignSectors),
    [campaignSectors],
  );

  const conqueredTotal = useMemo(
    () => campaignSectors.filter((s) => s.conquered).length,
    [campaignSectors],
  );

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

  return (
    <div
      className={`combat-root ${highContrast ? 'combat-hc' : ''} ${reducedMotion ? 'combat-reduced-motion' : ''}`}
    >
      {/* Campaign Header */}
      <section className="card combat-header-card" aria-labelledby="combat-campaign-heading">
        <div>
          <h2 id="combat-campaign-heading" className="combat-heading-2">
            Campaign Map &amp; Tactical Battles
          </h2>
          <p className="combat-muted">
            Advance from the Stone Age to the Iron Age by conquering valley sectors in turn-based
            tactical battles. Play via the visual 8×6 grid, keyboard Arrow/Enter controls,
            Plain-Language Tactical Orders, or Auto-Resolve.
          </p>
        </div>

        <div className="combat-progress-strip" role="status" aria-live="polite">
          <span className="badge badge-info">
            Sectors Conquered: {conqueredTotal} / {campaignSectors.length}
          </span>
          {conqueredTotal === campaignSectors.length && campaignSectors.length > 0 && (
            <span className="badge badge-ready">✓ Valley Mastered</span>
          )}
        </div>
      </section>

      {eraGroups.length === 0 ? (
        <section className="card">
          <p className="combat-muted">No campaign sectors are loaded for this world yet.</p>
        </section>
      ) : (
        eraGroups.map((group) => (
          <section
            key={group.era}
            className="card combat-era-section"
            aria-labelledby={`combat-era-${group.era}`}
          >
            <div className="combat-era-header">
              <h3 id={`combat-era-${group.era}`} className="combat-heading-3">
                {group.eraLabel} Sectors
              </h3>
              <span
                className={`badge ${
                  group.conqueredCount === group.sectors.length
                    ? 'badge-ready'
                    : 'badge-neutral'
                }`}
              >
                {group.conqueredCount} / {group.sectors.length} Conquered
              </span>
            </div>

            <div className="combat-sector-grid">
              {group.sectors.map((sector) => {
                const enemySummary = formatArmySummary(sector.enemyArmy);
                const playerSummary = formatArmySummary(sector.playerArmy);
                const rewardsSummary = formatRewardsSummary(sector.rewards, sector.scoreReward);

                return (
                  <article
                    key={sector.id}
                    className={`combat-sector-card ${
                      sector.conquered ? 'combat-sector-card-conquered' : ''
                    }`}
                    aria-labelledby={`sector-title-${sector.id}`}
                  >
                    <div className="combat-sector-top">
                      <div>
                        <h4 id={`sector-title-${sector.id}`} className="combat-sector-title">
                          <span className="combat-sector-order">#{sector.order}</span>
                          {sector.name}
                        </h4>
                      </div>
                      <div className="combat-progress-strip">
                        <span className="badge badge-neutral">
                          {formatEraName(sector.era)}
                        </span>
                        {sector.conquered ? (
                          <span className="badge badge-ready">✓ Conquered</span>
                        ) : (
                          <span className="badge badge-warning">Unconquered</span>
                        )}
                      </div>
                    </div>

                    <p className="combat-sector-desc">{sector.description}</p>

                    <dl className="combat-meta-dl">
                      <div className="combat-meta-row">
                        <dt>Terrain Notes</dt>
                        <dd>{sector.terrainNote}</dd>
                      </div>
                      <div className="combat-meta-row">
                        <dt>Enemy Garrison</dt>
                        <dd>{enemySummary}</dd>
                      </div>
                      <div className="combat-meta-row">
                        <dt>Your Strike Force</dt>
                        <dd>{playerSummary}</dd>
                      </div>
                      <div className="combat-meta-row">
                        <dt>First-Conquest Rewards</dt>
                        <dd>
                          {rewardsSummary}
                          {sector.conquered ? ' (Claimed)' : ''}
                        </dd>
                      </div>
                    </dl>

                    <div className="combat-sector-actions">
                      <span className="combat-muted">
                        Grid: {sector.gridWidth}×{sector.gridHeight}
                      </span>
                      <button
                        type="button"
                        className={`btn ${sector.conquered ? '' : 'btn-primary'}`}
                        disabled={busy}
                        onClick={() => {
                          onAnnounce(`Launching battle for ${sector.name}.`);
                          void onStartBattle(sector.id);
                        }}
                      >
                        {sector.conquered
                          ? `Replay Skirmish (${sector.name})`
                          : `Launch Battle: ${sector.name}`}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
