import { useMemo, useState } from 'react';
import type { TechTreeViewProps } from '../types';
import { formatDurationLong, groupTechsByEra, type TechCardModel } from './accessibleHelpers';
import './AccessibleCityView.css';

function getStatusBadgeClass(status: TechCardModel['status']): string {
  switch (status) {
    case 'unlocked':
      return 'badge-ready';
    case 'ready_to_unlock':
      return 'badge-warning';
    case 'researching':
    case 'available':
      return 'badge-info';
    case 'locked':
    default:
      return 'badge-neutral';
  }
}

function getStatusSymbol(status: TechCardModel['status']): string {
  switch (status) {
    case 'unlocked':
      return '✓';
    case 'ready_to_unlock':
      return '★';
    case 'researching':
    case 'available':
      return '▶';
    case 'locked':
    default:
      return '🔒';
  }
}

export function TechTreeView({
  state,
  observation,
  gameData,
  busy,
  onExecuteCommand,
  onAnnounce,
}: TechTreeViewProps) {
  const eraSections = useMemo(
    () => groupTechsByEra(state, observation, gameData),
    [state, observation, gameData],
  );

  // All eras expanded by default so screen readers and players see the full structured tree immediately
  const [expandedEras, setExpandedEras] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const era of gameData.eras) {
      initial[era.id] = true;
    }
    return initial;
  });

  const toggleEra = (eraId: string, eraName: string) => {
    setExpandedEras((prev) => {
      const nextOpen = !(prev[eraId] ?? true);
      onAnnounce(`${eraName} section ${nextOpen ? 'expanded' : 'collapsed'}.`);
      return { ...prev, [eraId]: nextOpen };
    });
  };

  const handleInvestRp = async (techId: string, techName: string, points: number) => {
    await onExecuteCommand({
      type: 'invest_research',
      techId,
      points,
    });
    onAnnounce(
      `Invested ${points} Research Point${points === 1 ? '' : 's'} into ${techName}.`,
    );
  };

  const handleUnlockTech = async (techId: string, techName: string, unlocksSummary: string) => {
    await onExecuteCommand({
      type: 'unlock_tech',
      techId,
    });
    onAnnounce(`Unlocked ${techName}! Newly available: ${unlocksSummary}.`);
  };

  const totalUnlocked = eraSections.reduce((sum, s) => sum + s.unlockedCount, 0);
  const totalTechs = eraSections.reduce((sum, s) => sum + s.totalCount, 0);
  const availableRp = observation.resources.researchPoints;
  const maxRegenRp = observation.resources.maxRegenPoints;
  const nextRpInSec = observation.resources.nextRpInSec;

  return (
    <div className="a11y-tech-root" aria-label="Era-by-Era Technology Tree">
      {/* Research Summary Header */}
      <section aria-labelledby="a11y-tech-heading" className="card a11y-hero">
        <div className="a11y-hero-top">
          <div>
            <h2 id="a11y-tech-heading" className="a11y-heading-2">
              Technology Tree — {observation.eraName}
            </h2>
            <p className="a11y-muted">
              Invest Research Points (RP) into technologies whose prerequisites are met, then spend
              resources to unlock new buildings, expansions, and higher Eras.
            </p>
          </div>
          <div className="a11y-rp-box" role="status">
            <div className="a11y-rp-value">
              <strong>
                {availableRp} / {maxRegenRp} RP
              </strong>
            </div>
            <div className="a11y-muted">
              {nextRpInSec !== null
                ? `Next +1 RP in ${formatDurationLong(nextRpInSec)}`
                : 'RP bar full — spend RP to resume hourly regeneration'}
            </div>
          </div>
        </div>

        <ul className="a11y-stat-strip" aria-label="Research progress summary">
          <li className="a11y-stat-pill">
            <span className="a11y-stat-label">Current Era</span>
            <strong className="a11y-stat-value">{observation.eraName}</strong>
          </li>
          <li className="a11y-stat-pill">
            <span className="a11y-stat-label">Technologies Unlocked</span>
            <strong className="a11y-stat-value">
              {totalUnlocked} / {totalTechs}
            </strong>
          </li>
          <li className="a11y-stat-pill">
            <span className="a11y-stat-label">Coins</span>
            <strong className="a11y-stat-value">{observation.resources.coins}</strong>
          </li>
          <li className="a11y-stat-pill">
            <span className="a11y-stat-label">Supplies</span>
            <strong className="a11y-stat-value">{observation.resources.supplies}</strong>
          </li>
        </ul>
      </section>

      {/* Era Accordions */}
      <div className="a11y-era-list">
        {eraSections.map((section) => {
          const isOpen = expandedEras[section.era.id] ?? true;
          const panelId = `era-panel-${section.era.id}`;

          return (
            <section
              key={section.era.id}
              aria-labelledby={`era-heading-${section.era.id}`}
              className={`card a11y-era-section ${section.isCurrentEra ? 'a11y-era-current' : ''}`}
            >
              <h3 id={`era-heading-${section.era.id}`} className="a11y-accordion-heading">
                <button
                  type="button"
                  className="a11y-accordion-trigger"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggleEra(section.era.id, section.era.name)}
                >
                  <span className="a11y-accordion-title-group">
                    <span className="a11y-accordion-chevron" aria-hidden="true">
                      {isOpen ? '▼' : '▶'}
                    </span>
                    <span className="a11y-era-name">{section.era.name}</span>
                    {section.isCurrentEra && <span className="badge badge-info">Current Era</span>}
                  </span>
                  <span className="badge badge-neutral">
                    {section.unlockedCount} of {section.totalCount} Unlocked
                  </span>
                </button>
              </h3>

              {isOpen && (
                <div id={panelId} className="a11y-era-body">
                  <p className="a11y-muted a11y-era-desc">
                    {section.era.description} (Town Hall daily yield:{' '}
                    {section.era.townHallDailyCoins} coins)
                  </p>

                  <div className="a11y-tech-grid">
                    {section.techs.map((card) => {
                      const investDisabledReason =
                        card.status === 'unlocked'
                          ? null
                          : !card.prereqsMet
                            ? 'Unlock prerequisite technologies first'
                            : card.remainingRp === 0
                              ? 'All Research Points invested'
                              : availableRp === 0
                                ? 'No Research Points available'
                                : null;

                      const unlockDisabledReason =
                        card.status === 'unlocked'
                          ? null
                          : !card.prereqsMet
                            ? 'Prerequisites not met'
                            : card.remainingRp > 0
                              ? `Invest ${card.remainingRp} more RP first`
                              : !card.canAffordUnlock
                                ? `Need ${card.unlockCostSummary}`
                                : null;

                      return (
                        <article
                          key={card.tech.id}
                          aria-labelledby={`tech-title-${card.tech.id}`}
                          className={`a11y-tech-card a11y-tech-${card.status}`}
                        >
                          <div className="a11y-card-top">
                            <h4 id={`tech-title-${card.tech.id}`} className="a11y-heading-4">
                              {card.tech.name}
                            </h4>
                            <span className={`badge ${getStatusBadgeClass(card.status)}`}>
                              <span aria-hidden="true">{getStatusSymbol(card.status)}</span>{' '}
                              {card.statusLabel}
                            </span>
                          </div>

                          <p className="a11y-card-summary">{card.tech.description}</p>

                          {/* Prerequisites by name */}
                          <div className="a11y-tech-row">
                            <strong>Prerequisites:</strong>{' '}
                            {card.prerequisites.length === 0 ? (
                              <span>None (starting technology)</span>
                            ) : (
                              <ul className="a11y-prereq-list">
                                {card.prerequisites.map((p) => (
                                  <li
                                    key={p.id}
                                    className={p.met ? 'a11y-prereq-met' : 'a11y-prereq-unmet'}
                                  >
                                    <span aria-hidden="true">{p.met ? '✓' : '○'}</span> {p.name} (
                                    {p.met ? 'Unlocked' : 'Required'})
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          {/* Research Points Progressbar */}
                          <div className="a11y-progress-block">
                            <div className="a11y-progress-header">
                              <span>Research Points</span>
                              <strong>
                                {card.invested} / {card.required} RP ({card.progressPercent}%)
                              </strong>
                            </div>
                            <div
                              className="a11y-progress-track"
                              role="progressbar"
                              aria-label={`${card.tech.name} research progress`}
                              aria-valuenow={card.invested}
                              aria-valuemin={0}
                              aria-valuemax={card.required}
                              aria-valuetext={`${card.invested} of ${card.required} Research Points invested`}
                            >
                              <div
                                className="a11y-progress-fill"
                                style={{ width: `${card.progressPercent}%` }}
                              />
                            </div>
                          </div>

                          {/* Unlocks & Unlock Cost */}
                          <dl className="a11y-meta-list a11y-meta-compact">
                            <div>
                              <dt>Unlocks</dt>
                              <dd>{card.unlocksSummary}</dd>
                            </div>
                            <div>
                              <dt>Unlock Cost</dt>
                              <dd>{card.unlockCostSummary}</dd>
                            </div>
                          </dl>

                          {/* Action Buttons */}
                          {card.status !== 'unlocked' ? (
                            <div className="a11y-tech-actions">
                              <div className="a11y-action-row">
                                <button
                                  type="button"
                                  className="btn"
                                  disabled={busy || !card.canInvestRp}
                                  title={investDisabledReason ?? undefined}
                                  onClick={() =>
                                    void handleInvestRp(card.tech.id, card.tech.name, 1)
                                  }
                                >
                                  +1 RP
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  disabled={busy || !card.canInvestRp}
                                  title={investDisabledReason ?? undefined}
                                  onClick={() =>
                                    void handleInvestRp(
                                      card.tech.id,
                                      card.tech.name,
                                      card.maxInvestableRp,
                                    )
                                  }
                                >
                                  Invest Max RP (
                                  {card.maxInvestableRp > 0 ? card.maxInvestableRp : 0})
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  disabled={busy || !card.canUnlockNow}
                                  title={unlockDisabledReason ?? undefined}
                                  onClick={() =>
                                    void handleUnlockTech(
                                      card.tech.id,
                                      card.tech.name,
                                      card.unlocksSummary,
                                    )
                                  }
                                >
                                  Unlock Tech ({card.unlockCostSummary})
                                </button>
                              </div>

                              {card.status === 'ready_to_unlock' && !card.canAffordUnlock && (
                                <p className="a11y-disabled-note">
                                  RP complete! Gather {card.unlockCostSummary} to unlock.
                                </p>
                              )}
                              {card.status === 'locked' && (
                                <p className="a11y-muted">
                                  Unlock all prerequisites above to begin researching{' '}
                                  {card.tech.name}.
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="a11y-ready-note">
                              Technology researched and active in {observation.cityName}.
                            </p>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
