import type { ResourceBundle } from '@tatara/contracts';
import type { WonderDef, WonderInstance } from '../types';

export interface WondersPanelProps {
  currentPlayerId: string | null;
  availableRp: number;
  coins: number;
  supplies: number;
  goodsInventory: Record<string, number>;
  wonders: WonderInstance[];
  wonderDefs: WonderDef[];
  busy: boolean;
  onBuildWonder: (defId: string) => Promise<boolean>;
  onContributeWonder: (wonderId: string, points: number) => Promise<void>;
  onDevTick: () => void;
  onRefresh: () => void;
}

function formatEraName(era: string): string {
  switch (era) {
    case 'stone_age':
      return 'Stone Age';
    case 'bronze_age':
      return 'Bronze Age';
    case 'iron_age':
      return 'Iron Age';
    default:
      return era.replaceAll('_', ' ');
  }
}

function formatCostParts(cost: ResourceBundle): string {
  const parts: string[] = [];
  if (cost.coins) parts.push(`${cost.coins.toLocaleString()} coins`);
  if (cost.supplies) parts.push(`${cost.supplies.toLocaleString()} supplies`);
  if (cost.goods) {
    for (const [good, amt] of Object.entries(cost.goods)) {
      if (amt && amt > 0) {
        parts.push(`${amt} ${good.replaceAll('_', ' ')}`);
      }
    }
  }
  return parts.length > 0 ? parts.join(', ') : 'Free';
}

function getMissingCostReason(
  cost: ResourceBundle,
  coins: number,
  supplies: number,
  goods: Record<string, number>,
): string | null {
  const missing: string[] = [];
  if (cost.coins && coins < cost.coins) {
    missing.push(`${cost.coins - coins} more coins`);
  }
  if (cost.supplies && supplies < cost.supplies) {
    missing.push(`${cost.supplies - supplies} more supplies`);
  }
  if (cost.goods) {
    for (const [good, amt] of Object.entries(cost.goods)) {
      if (amt && (goods[good] ?? 0) < amt) {
        missing.push(`${amt - (goods[good] ?? 0)} more ${good.replaceAll('_', ' ')}`);
      }
    }
  }
  return missing.length > 0 ? `Need ${missing.join(', ')}` : null;
}

export function WondersPanel({
  currentPlayerId,
  availableRp,
  coins,
  supplies,
  goodsInventory,
  wonders,
  wonderDefs,
  busy,
  onBuildWonder,
  onContributeWonder,
  onDevTick,
  onRefresh,
}: WondersPanelProps) {
  const ownedDefIds = new Set(
    wonders.filter((w) => w.ownerPlayerId === currentPlayerId).map((w) => w.defId),
  );

  return (
    <section className="wonders-layout" aria-label="Great Buildings and Cooperative Wonders">
      {/* Header Summary */}
      <article className="card">
        <div className="panel-header-row">
          <div>
            <h2 className="card-title" style={{ marginBottom: '0.2rem' }}>
              Great Buildings &amp; Cooperative Wonders
            </h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              Construct monumental Wonders and contribute Research Points to neighbors&apos;
              Wonders to level them up together and earn top-contributor rewards.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
            <span className="badge badge-info">Available: {availableRp} RP</span>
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
      </article>

      {/* Active World Wonders */}
      <article className="card" aria-labelledby="active-wonders-heading">
        <h3 id="active-wonders-heading" className="card-title">
          Active World Wonders ({wonders.length})
        </h3>
        {wonders.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            No Wonders have been constructed yet. Start one below!
          </p>
        ) : (
          <div className="wonder-grid">
            {wonders.map((wonder) => {
              const isOwn = wonder.ownerPlayerId === currentPlayerId;
              const pct = Math.min(100, Math.round((wonder.investedRp / wonder.requiredRp) * 100));
              const remainingRp = Math.max(0, wonder.requiredRp - wonder.investedRp);
              const plusFiveAmount = Math.min(5, availableRp, Math.max(1, remainingRp));

              return (
                <section
                  key={wonder.id}
                  className="wonder-card"
                  aria-label={`${wonder.ownerName}'s ${wonder.name}, Level ${wonder.level}`}
                >
                  <div className="panel-header-row">
                    <div>
                      <h4 style={{ margin: 0, fontSize: '1.05rem' }}>{wonder.name}</h4>
                      <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                        Owned by <strong>{wonder.ownerName}</strong> ({wonder.ownerCityName})
                        {isOwn && (
                          <>
                            {' '}
                            <span className="badge badge-info">Yours</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      <span className="badge badge-ready">Level {wonder.level}</span>
                      <span className="badge badge-neutral">{formatEraName(wonder.era)}</span>
                    </div>
                  </div>

                  <p className="wonder-passive">{wonder.passiveSummary}</p>

                  {/* Accessible RP Progress Bar */}
                  <div className="wonder-progress-wrap">
                    <div className="wonder-progress-labels">
                      <span>
                        <strong>
                          {wonder.investedRp} / {wonder.requiredRp} RP
                        </strong>{' '}
                        ({pct}%)
                      </span>
                      <span>{remainingRp} RP to Level {wonder.level + 1}</span>
                    </div>
                    <div
                      className="wonder-progress-track"
                      role="progressbar"
                      aria-label={`${wonder.ownerName}'s ${wonder.name} level progress`}
                      aria-valuemin={0}
                      aria-valuemax={wonder.requiredRp}
                      aria-valuenow={wonder.investedRp}
                    >
                      <div className="wonder-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  {/* Contribute Actions */}
                  <div className="wonder-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy || availableRp < 1}
                      aria-label={`Contribute 1 Research Point to ${wonder.ownerName}'s ${wonder.name}`}
                      onClick={() => void onContributeWonder(wonder.id, 1)}
                    >
                      +1 RP
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy || availableRp < 1}
                      aria-label={`Contribute ${plusFiveAmount} Research Points to ${wonder.ownerName}'s ${wonder.name}`}
                      onClick={() => void onContributeWonder(wonder.id, Math.max(1, plusFiveAmount))}
                    >
                      +{availableRp >= 5 ? 5 : Math.max(1, plusFiveAmount)} RP
                    </button>
                    {availableRp < 1 && (
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        Wait for RP regen or Dev Tick (+1h)
                      </span>
                    )}
                  </div>

                  {/* Contributor Ranking */}
                  <div className="wonder-contributors">
                    <h5 className="section-subheading" style={{ marginBottom: '0.35rem' }}>
                      Contributors ({wonder.contributors.length})
                    </h5>
                    {wonder.contributors.length === 0 ? (
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                        No contributors on this level yet. Be #1 for the top reward!
                      </p>
                    ) : (
                      <ol className="contributor-list">
                        {wonder.contributors.map((c) => (
                          <li key={c.playerId} className="contributor-item">
                            <span>
                              <strong>#{c.rank}</strong> {c.playerName}
                              {c.playerId === currentPlayerId ? ' (You)' : ''}
                            </span>
                            <span className="badge badge-neutral">{c.rpContributed} RP</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </article>

      {/* Construct New Wonder Blueprints */}
      <article className="card" aria-labelledby="construct-wonders-heading">
        <h3 id="construct-wonders-heading" className="card-title">
          Construct a New Wonder ({wonderDefs.length} Blueprints)
        </h3>
        <div className="wonder-grid">
          {wonderDefs.map((def) => {
            const alreadyOwned = ownedDefIds.has(def.id);
            const missingReason = alreadyOwned
              ? 'Already constructed in your city'
              : getMissingCostReason(def.buildCost, coins, supplies, goodsInventory);
            const canBuild = !alreadyOwned && missingReason === null;

            return (
              <div key={def.id} className="wonder-card">
                <div className="panel-header-row">
                  <h4 style={{ margin: 0, fontSize: '1.02rem' }}>{def.name}</h4>
                  <span className="badge badge-neutral">{formatEraName(def.era)}</span>
                </div>
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                  {def.description}
                </p>
                <p className="wonder-passive">
                  <strong>Passive:</strong> {def.passiveSummary}
                </p>
                <p style={{ margin: 0, fontSize: '0.84rem' }}>
                  <strong>Build Cost:</strong> {formatCostParts(def.buildCost)} &middot;{' '}
                  <strong>Level 1 Goal:</strong> {def.baseRequiredRp} RP
                </p>
                <div className="wonder-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy || !canBuild}
                    onClick={() => void onBuildWonder(def.id)}
                  >
                    {alreadyOwned ? 'Constructed' : `Construct ${def.name}`}
                  </button>
                  {missingReason && (
                    <span className="trade-reason" style={{ color: alreadyOwned ? 'var(--status-ready)' : undefined }}>
                      {missingReason}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </article>
    </section>
  );
}
