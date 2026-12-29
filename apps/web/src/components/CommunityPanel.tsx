import type { ControllerType, EraId } from '@tatara/contracts';
import type {
  FeedEvent,
  GameDataBundle,
  LeaderboardEntry,
  NeighborInfo,
  SweepReport,
  TelemetryResponse,
  WorldRecord,
} from '../types';

export interface CommunityPanelProps {
  world: WorldRecord | null;
  currentPlayerId: string | null;
  viewerEra: EraId;
  visitingPlayerId: string | null;
  gameData: GameDataBundle;
  leaderboard: LeaderboardEntry[];
  neighbors: NeighborInfo[];
  feed: FeedEvent[];
  telemetry: TelemetryResponse | null;
  lastTickReport: SweepReport | null;
  busy: boolean;
  onDevTick: () => void;
  onRefresh: () => void;
  onVisitNeighbor: (playerId: string) => void;
  onAidNeighbor: (playerId: string) => void;
  onReturnHome: () => void;
}

function controllerBadge(controller: ControllerType): { label: string; className: string } {
  switch (controller) {
    case 'human':
      return { label: 'Human', className: 'badge badge-info' };
    case 'utility_ai':
      return { label: 'Utility AI', className: 'badge badge-neutral' };
    case 'llm_local':
      return { label: 'Local LLM', className: 'badge badge-ready' };
    case 'external_harness':
      return { label: 'Harness', className: 'badge badge-warning' };
  }
}

function aidRewardForEra(era: EraId): number {
  switch (era) {
    case 'iron_age':
      return 80;
    case 'bronze_age':
      return 40;
    case 'stone_age':
    default:
      return 20;
  }
}

function formatCooldown(sec: number): string {
  if (sec <= 0) return 'ready';
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${sec}s`;
}

function formatEventType(type: string): string {
  return type.replaceAll('_', ' ');
}

function eventBadgeClass(type: string): string {
  if (type === 'neighbor_aided' || type === 'era_advanced' || type === 'tech_unlocked') {
    return 'badge badge-ready';
  }
  if (type === 'trade_accepted') return 'badge badge-info';
  if (type === 'trade_posted') return 'badge badge-warning';
  return 'badge badge-neutral';
}

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function CommunityPanel({
  world,
  currentPlayerId,
  viewerEra,
  visitingPlayerId,
  gameData,
  leaderboard,
  neighbors,
  feed,
  telemetry,
  lastTickReport,
  busy,
  onDevTick,
  onRefresh,
  onVisitNeighbor,
  onAidNeighbor,
  onReturnHome,
}: CommunityPanelProps) {
  const personaById = new Map(gameData.personas.map((p) => [p.id, p]));
  const neighborById = new Map(neighbors.map((n) => [n.playerId, n]));
  const telemetrySummary = telemetry?.summary ?? [];
  const recentDecisions = telemetry?.recentDecisions ?? [];
  const rewardCoins = aidRewardForEra(viewerEra);

  return (
    <section className="community-layout" aria-label="Neighborhood community and telemetry">
      <div className="card community-full-row">
        <div className="panel-header-row">
          <div>
            <h2 className="card-title" style={{ marginBottom: '0.2rem' }}>
              {world?.name ?? 'Tatara Valley'} — Living Neighborhood
            </h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              Visit neighbor cities in read-only Visual or Town Overview mode, Motivate/Polish their
              buildings for +{rewardCoins} coins every 24h, and watch persona dialogue unfold.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={onDevTick}
            >
              {busy ? 'Simulating…' : 'Dev Tick (+1h)'}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={onRefresh}>
              Refresh
            </button>
          </div>
        </div>

        {lastTickReport && (
          <p
            role="status"
            style={{
              margin: '0.75rem 0 0',
              padding: '0.5rem 0.75rem',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-subtle)',
              fontSize: '0.85rem',
            }}
          >
            Last sweep: <strong>{lastTickReport.playersProcessed}</strong> neighbors processed,{' '}
            <strong>{lastTickReport.actionsExecuted}</strong> actions executed,{' '}
            <strong>{lastTickReport.eventsEmitted}</strong> feed events emitted
            {lastTickReport.llmCalls > 0
              ? ` (${lastTickReport.llmValidCalls}/${lastTickReport.llmCalls} valid LLM calls, ${lastTickReport.fallbacks} fallbacks)`
              : ''}
            .
          </p>
        )}
      </div>

      {/* Neighborhood Leaderboard (Full Width for Clean Techs / Buildings / Plots Columns) */}
      <article className="card community-full-row" aria-labelledby="leaderboard-heading">
        <div className="panel-header-row" style={{ marginBottom: '0.65rem' }}>
          <h3 id="leaderboard-heading" className="card-title" style={{ margin: 0 }}>
            Neighborhood Leaderboard ({leaderboard.length})
          </h3>
        </div>

        <aside className="score-legend" aria-label="How score works">
          <span className="score-legend-title">How Score Works:</span>
          <ul className="score-legend-list">
            <li>
              <strong>Buildings:</strong> 12+ pts paid (cost-scaled; roads 0; selling deducts)
            </li>
            <li>
              <strong>Research &amp; Eras:</strong> +4/RP, +35/tech, +150/Era
            </li>
            <li>
              <strong>Expansions:</strong> +25/plot
            </li>
            <li>
              <strong>Collections:</strong> coins, supplies &amp; goods
            </li>
            <li>
              <strong>Social:</strong> +5 Aid, +10 Trade
            </li>
            <li>
              <strong>Campaign:</strong> +60–250/sector victory
            </li>
          </ul>
        </aside>

        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Player &amp; City</th>
                <th scope="col">Controller</th>
                <th scope="col">Era</th>
                <th scope="col">Techs</th>
                <th scope="col">Buildings</th>
                <th scope="col">Plots</th>
                <th scope="col">Score</th>
                <th scope="col">Social Actions</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.map((entry) => {
                const badge = controllerBadge(entry.controller);
                const persona = entry.personaId ? personaById.get(entry.personaId) : undefined;
                const neighborInfo = neighborById.get(entry.playerId);
                const isSelf = entry.playerId === currentPlayerId;
                const isVisiting = entry.playerId === visitingPlayerId;
                const canAid = neighborInfo ? neighborInfo.canAid : true;

                return (
                  <tr key={entry.playerId} className={isSelf ? 'row-highlight' : undefined}>
                    <td>{entry.rank}</td>
                    <td>
                      <strong>{entry.name}</strong>
                      {isSelf && (
                        <>
                          {' '}
                          <span className="badge badge-info">You</span>
                        </>
                      )}
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        {entry.cityName}
                        {persona ? ` · ${persona.archetype}` : ''}
                      </div>
                    </td>
                    <td>
                      <span className={badge.className}>{badge.label}</span>
                      {entry.llmModel && (
                        <div
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--text-muted)',
                            marginTop: '0.2rem',
                          }}
                        >
                          {entry.llmModel}
                        </div>
                      )}
                    </td>
                    <td>{entry.eraName}</td>
                    <td className="num-cell">{entry.unlockedTechsCount}</td>
                    <td className="num-cell">{entry.buildingsCount}</td>
                    <td className="num-cell">
                      {entry.unlockedPlotsCount !== undefined ? entry.unlockedPlotsCount : '—'}
                    </td>
                    <td className="num-cell">
                      <strong>{entry.score.toLocaleString()}</strong>
                    </td>
                    <td>
                      {isSelf ? (
                        visitingPlayerId ? (
                          <button type="button" className="btn btn-sm" onClick={onReturnHome}>
                            Return Home
                          </button>
                        ) : (
                          <span className="badge badge-neutral">Your City</span>
                        )
                      ) : (
                        <div className="neighbor-actions">
                          <button
                            type="button"
                            className={`btn btn-sm ${isVisiting ? 'btn-secondary' : ''}`}
                            disabled={busy}
                            aria-label={`Visit ${entry.name}'s city, ${entry.cityName}`}
                            onClick={() => onVisitNeighbor(entry.playerId)}
                          >
                            {isVisiting ? 'Viewing' : 'Visit City'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy || !canAid}
                            aria-label={
                              canAid
                                ? `Aid ${entry.name} for +${rewardCoins} coins`
                                : `Already aided ${entry.name}. Next aid in ${formatCooldown(neighborInfo?.nextAidInSec ?? 0)}`
                            }
                            onClick={() => onAidNeighbor(entry.playerId)}
                          >
                            {canAid
                              ? `Aid (+${rewardCoins}c)`
                              : `Aided (${formatCooldown(neighborInfo?.nextAidInSec ?? 0)})`}
                          </button>
                          {!canAid && neighborInfo?.lastAidedBuilding && (
                            <span className="neighbor-aid-note">
                              {neighborInfo.lastAidType === 'polish' ? 'Polished' : 'Motivated'}{' '}
                              {neighborInfo.lastAidedBuilding}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {leaderboard.length === 0 && (
                <tr>
                  <td colSpan={9}>No players found in this world yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>

      {/* Community Activity Feed */}
      <article className="card" aria-labelledby="feed-heading">
        <h3 id="feed-heading" className="card-title">
          Community Activity Feed ({feed.length})
        </h3>
        {feed.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            No neighborhood events yet. Aid a neighbor, accept a trade, or click{' '}
            <strong>Dev Tick (+1h)</strong> to watch your persona neighbors act and speak.
          </p>
        ) : (
          <ol className="feed-list">
            {feed.map((ev) => (
              <li key={ev.id} className="feed-item">
                <div className="feed-item-header">
                  <span>
                    <strong>{ev.playerName}</strong> &middot;{' '}
                    <span className={eventBadgeClass(ev.type)}>{formatEventType(ev.type)}</span>
                  </span>
                  <time dateTime={new Date(ev.timestampMs).toISOString()}>
                    {formatTime(ev.timestampMs)}
                  </time>
                </div>
                <p className="feed-item-summary">{ev.summary}</p>
                {ev.dialogue && (
                  <blockquote className="feed-item-dialogue">“{ev.dialogue}”</blockquote>
                )}
              </li>
            ))}
          </ol>
        )}
      </article>

      {/* Local LLM Benchmark Telemetry */}
      <article className="card" aria-labelledby="telemetry-heading">
        <h3 id="telemetry-heading" className="card-title">
          Local LLM &amp; Agent Benchmark Telemetry
        </h3>
        {telemetrySummary.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            No agent decision logs recorded yet. Run <strong>Dev Tick (+1h)</strong> or connect a
            local LLM player via <code>@tatara/agent-cli</code> to compare validity rates, fallback
            counts, prompt size, and decision latency.
          </p>
        ) : (
          <>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Controller</th>
                    <th scope="col">Model</th>
                    <th scope="col">Decisions</th>
                    <th scope="col">Valid</th>
                    <th scope="col">Rate</th>
                    <th scope="col">Fallbacks</th>
                    <th scope="col">Avg Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {telemetrySummary.map((row) => (
                    <tr key={`${row.controller}:${row.model}`}>
                      <td>{row.controller}</td>
                      <td>
                        <code>{row.model}</code>
                      </td>
                      <td>{row.totalDecisions}</td>
                      <td>{row.validDecisions}</td>
                      <td>{Math.round(row.validityRate * 100)}%</td>
                      <td>{row.fallbacks}</td>
                      <td>{row.avgLatencyMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {recentDecisions.length > 0 && (
              <details style={{ marginTop: '0.85rem' }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                  Recent Agent Decisions ({recentDecisions.length})
                </summary>
                <div className="data-table-wrap" style={{ marginTop: '0.5rem' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Model</th>
                        <th scope="col">Action</th>
                        <th scope="col">Status</th>
                        <th scope="col">Latency</th>
                        <th scope="col">Reasoning / Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentDecisions.slice(0, 15).map((dec) => (
                        <tr key={dec.id}>
                          <td>
                            <code>{dec.model ?? dec.controller}</code>
                          </td>
                          <td>
                            <code>{dec.actionId ?? '—'}</code>
                          </td>
                          <td>
                            <span
                              className={
                                dec.valid
                                  ? dec.fallbackUsed
                                    ? 'badge badge-warning'
                                    : 'badge badge-ready'
                                  : 'badge badge-danger'
                              }
                            >
                              {dec.valid ? (dec.fallbackUsed ? 'Fallback' : 'Valid') : 'Invalid'}
                            </span>
                          </td>
                          <td>{dec.latencyMs} ms</td>
                          <td>{dec.error ?? dec.reasoning ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </>
        )}
      </article>
    </section>
  );
}
