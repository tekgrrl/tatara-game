import { useMemo, useState, type FormEvent } from 'react';
import type { ControllerType } from '@tatara/contracts';
import type { Guild } from '../types';

export interface GuildPanelProps {
  currentPlayerId: string | null;
  guilds: Guild[];
  busy: boolean;
  onCreateGuild: (name: string, motto?: string) => Promise<boolean>;
  onJoinGuild: (guildId: string) => Promise<void>;
  onLeaveGuild: (guildId: string) => Promise<void>;
  onPostMessage: (guildId: string, body: string) => Promise<boolean>;
  onDevTick: () => void;
  onRefresh: () => void;
  onAnnounce: (message: string) => void;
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

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function GuildPanel({
  currentPlayerId,
  guilds,
  busy,
  onCreateGuild,
  onJoinGuild,
  onLeaveGuild,
  onPostMessage,
  onDevTick,
  onRefresh,
  onAnnounce,
}: GuildPanelProps) {
  const [guildName, setGuildName] = useState('');
  const [guildMotto, setGuildMotto] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [chatBody, setChatBody] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);

  const myGuild = useMemo(
    () =>
      currentPlayerId
        ? guilds.find((g) => g.members.some((m) => m.playerId === currentPlayerId)) ?? null
        : null,
    [currentPlayerId, guilds],
  );

  const otherGuilds = useMemo(
    () => (myGuild ? guilds.filter((g) => g.id !== myGuild.id) : guilds),
    [guilds, myGuild],
  );

  async function handleCreateSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreateError(null);
    const trimmed = guildName.trim();
    if (trimmed.length < 2) {
      const msg = 'Guild name must be at least 2 characters.';
      setCreateError(msg);
      onAnnounce(`Guild form error: ${msg}`);
      return;
    }
    const ok = await onCreateGuild(trimmed, guildMotto.trim());
    if (ok) {
      setGuildName('');
      setGuildMotto('');
    }
  }

  async function handleChatSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!myGuild) return;
    setChatError(null);
    const trimmed = chatBody.trim();
    if (trimmed.length === 0) {
      const msg = 'Please enter a message before posting.';
      setChatError(msg);
      onAnnounce(msg);
      return;
    }
    const ok = await onPostMessage(myGuild.id, trimmed);
    if (ok) {
      setChatBody('');
    }
  }

  return (
    <section className="guild-layout" aria-label="Guild Hall">
      {/* Header Card */}
      <article className="card guild-full-row">
        <div className="panel-header-row">
          <div>
            <h2 className="card-title" style={{ marginBottom: '0.2rem' }}>
              Valley Guild Hall
            </h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              Join a fellowship of artisans and scholars or found your own. Guild members earn{' '}
              <strong>+10% bonus coins</strong> on Neighbor Aid and coordinate on Great Building
              Wonders.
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
      </article>

      {myGuild ? (
        <>
          {/* Current Guild Summary + Member Roster */}
          <article className="card" aria-labelledby="my-guild-heading">
            <div className="panel-header-row" style={{ marginBottom: '0.75rem' }}>
              <div>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
                  <h3 id="my-guild-heading" className="card-title" style={{ margin: 0 }}>
                    {myGuild.name}
                  </h3>
                  <span className="badge badge-ready">
                    +{myGuild.aidBonusPct}% Aid Coins Perk
                  </span>
                </div>
                {myGuild.motto && (
                  <p style={{ margin: '0.25rem 0 0', fontStyle: 'italic', color: 'var(--text-secondary)' }}>
                    “{myGuild.motto}”
                  </p>
                )}
              </div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => void onLeaveGuild(myGuild.id)}
              >
                Leave Guild
              </button>
            </div>

            <h4 className="section-subheading">
              Guild Roster ({myGuild.members.length} {myGuild.members.length === 1 ? 'member' : 'members'})
            </h4>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th scope="col">Role</th>
                    <th scope="col">Controller</th>
                    <th scope="col">Era</th>
                    <th scope="col">Score</th>
                  </tr>
                </thead>
                <tbody>
                  {myGuild.members.map((member) => {
                    const badge = controllerBadge(member.controller);
                    const isSelf = member.playerId === currentPlayerId;
                    return (
                      <tr key={member.playerId} className={isSelf ? 'row-highlight' : undefined}>
                        <td>
                          <strong>{member.name}</strong>
                          {isSelf && (
                            <>
                              {' '}
                              <span className="badge badge-info">You</span>
                            </>
                          )}
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                            {member.cityName}
                          </div>
                        </td>
                        <td>
                          <span className="badge badge-neutral">
                            {member.role === 'founder' ? 'Founder' : 'Member'}
                          </span>
                        </td>
                        <td>
                          <span className={badge.className}>{badge.label}</span>
                        </td>
                        <td>{member.eraName}</td>
                        <td>
                          <strong>{member.score.toLocaleString()}</strong>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </article>

          {/* Guild Chat */}
          <article className="card" aria-labelledby="guild-chat-heading">
            <h3 id="guild-chat-heading" className="card-title">
              Guild Chat ({myGuild.messages.length})
            </h3>
            {myGuild.messages.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)' }}>
                No guild messages yet. Say hello to your guildmates or advance time to hear their
                updates!
              </p>
            ) : (
              <ol className="feed-list guild-chat-list" aria-label="Guild chat messages">
                {myGuild.messages.map((msg) => (
                  <li key={msg.id} className="feed-item">
                    <div className="feed-item-header">
                      <strong>{msg.playerName}</strong>
                      <time dateTime={new Date(msg.createdAtMs).toISOString()}>
                        {formatTime(msg.createdAtMs)}
                      </time>
                    </div>
                    <p className="feed-item-summary">{msg.body}</p>
                  </li>
                ))}
              </ol>
            )}

            <form
              className="guild-chat-form"
              onSubmit={(e) => void handleChatSubmit(e)}
              noValidate
            >
              <label htmlFor="guild-chat-input" className="form-label">
                Message {myGuild.name}
              </label>
              <div className="guild-chat-row">
                <input
                  id="guild-chat-input"
                  type="text"
                  maxLength={500}
                  className="form-control"
                  style={{ flex: 1 }}
                  placeholder="Coordinate trades, Wonder RP, or campaign battles…"
                  value={chatBody}
                  onChange={(e) => {
                    setChatBody(e.target.value);
                    setChatError(null);
                  }}
                />
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  Post Message
                </button>
              </div>
              {chatError && (
                <div className="banner banner-error" role="alert">
                  <span>{chatError}</span>
                </div>
              )}
            </form>
          </article>
        </>
      ) : (
        <>
          {/* Browse & Join Existing Guilds */}
          <article className="card" aria-labelledby="browse-guilds-heading">
            <h3 id="browse-guilds-heading" className="card-title">
              Join a Valley Guild ({guilds.length})
            </h3>
            {guilds.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)' }}>
                No guilds exist yet. Found the first guild in the valley!
              </p>
            ) : (
              <div className="guild-directory">
                {guilds.map((guild) => (
                  <div key={guild.id} className="guild-card">
                    <div className="panel-header-row">
                      <div>
                        <h4 style={{ margin: 0, fontSize: '1rem' }}>{guild.name}</h4>
                        {guild.motto && (
                          <p
                            style={{
                              margin: '0.2rem 0 0',
                              fontStyle: 'italic',
                              fontSize: '0.85rem',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            “{guild.motto}”
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => void onJoinGuild(guild.id)}
                      >
                        Join Guild
                      </button>
                    </div>
                    <div className="guild-card-meta">
                      <span className="badge badge-ready">+{guild.aidBonusPct}% Aid Coins</span>
                      <span className="badge badge-neutral">
                        {guild.memberCount} {guild.memberCount === 1 ? 'member' : 'members'}
                      </span>
                      <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                        Members: {guild.members.map((m) => m.name).join(', ')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </article>

          {/* Found a New Guild Form */}
          <article className="card" aria-labelledby="found-guild-heading">
            <h3 id="found-guild-heading" className="card-title">
              Found a New Guild
            </h3>
            <p style={{ marginTop: 0, color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
              Start your own fellowship with a custom name and motto. You will immediately receive
              the +10% Neighbor Aid coin perk.
            </p>
            <form className="trade-form" onSubmit={(e) => void handleCreateSubmit(e)} noValidate>
              <div className="form-field">
                <label htmlFor="new-guild-name" className="form-label">
                  Guild Name
                </label>
                <input
                  id="new-guild-name"
                  type="text"
                  maxLength={60}
                  className="form-control"
                  placeholder="e.g., Hearthstone Artisans"
                  value={guildName}
                  onChange={(e) => {
                    setGuildName(e.target.value);
                    setCreateError(null);
                  }}
                />
              </div>
              <div className="form-field">
                <label htmlFor="new-guild-motto" className="form-label">
                  Motto (optional)
                </label>
                <input
                  id="new-guild-motto"
                  type="text"
                  maxLength={140}
                  className="form-control"
                  placeholder="e.g., Forged in fellowship, built to endure."
                  value={guildMotto}
                  onChange={(e) => setGuildMotto(e.target.value)}
                />
              </div>
              {createError && (
                <div className="banner banner-error" role="alert">
                  <span>{createError}</span>
                </div>
              )}
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Creating…' : 'Create Guild'}
              </button>
            </form>
          </article>
        </>
      )}

      {myGuild && otherGuilds.length > 0 && (
        <article className="card guild-full-row" aria-labelledby="other-guilds-heading">
          <h3 id="other-guilds-heading" className="card-title">
            Other Valley Guilds ({otherGuilds.length})
          </h3>
          <div className="guild-directory">
            {otherGuilds.map((guild) => (
              <div key={guild.id} className="guild-card">
                <div className="panel-header-row">
                  <div>
                    <h4 style={{ margin: 0, fontSize: '1rem' }}>{guild.name}</h4>
                    {guild.motto && (
                      <p
                        style={{
                          margin: '0.2rem 0 0',
                          fontStyle: 'italic',
                          fontSize: '0.85rem',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        “{guild.motto}”
                      </p>
                    )}
                  </div>
                  <span className="badge badge-neutral">
                    {guild.memberCount} {guild.memberCount === 1 ? 'member' : 'members'}
                  </span>
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  Members: {guild.members.map((m) => `${m.name} (${m.eraName})`).join(', ')}
                </div>
              </div>
            ))}
          </div>
        </article>
      )}
    </section>
  );
}
