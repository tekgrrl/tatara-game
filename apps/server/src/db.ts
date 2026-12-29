import { DatabaseSync } from 'node:sqlite';
import {
  BattleStateSchema,
  PlayerStateSchema,
  type BattleState,
  type ControllerType,
  type DomainEvent,
  type EraId,
  type GoodsId,
  type Guild,
  type GuildMember,
  type GuildMessage,
  type PlayerState,
  type WonderContributor,
  type WonderInstance,
} from '@tatara/contracts';
import type { GameDataRegistry } from '@tatara/game-data';

export interface WorldRecord {
  id: string;
  name: string;
  createdAtMs: number;
  simTimeOffsetMs: number;
  lastTickAtMs: number;
}

export interface PlayerRecord {
  id: string;
  worldId: string;
  name: string;
  controller: ControllerType;
  personaId: string | null;
  llmModel: string | null;
  llmEndpoint: string | null;
  era: EraId;
  score: number;
  apiToken: string | null;
  nextWakeAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
  state: PlayerState;
}

export interface FeedEventRecord {
  id: string;
  worldId: string;
  playerId: string;
  playerName: string;
  type: DomainEvent['type'];
  summary: string;
  dialogue: string | null;
  payload: Record<string, unknown>;
  timestampMs: number;
}

export interface AgentDecisionLogInput {
  worldId: string;
  playerId: string;
  controller: ControllerType;
  model: string | null;
  promptChars: number;
  responseChars: number;
  latencyMs: number;
  actionId: string | null;
  valid: boolean;
  fallbackUsed: boolean;
  error: string | null;
  reasoning: string | null;
  timestampMs: number;
}

export interface AgentDecisionLogRecord extends AgentDecisionLogInput {
  id: number;
}

export interface ModelTelemetrySummary {
  controller: string;
  model: string;
  totalDecisions: number;
  validDecisions: number;
  validityRate: number;
  fallbacks: number;
  avgLatencyMs: number;
  avgPromptChars: number;
}

export type AidType = 'motivate' | 'polish' | 'none';

export interface NeighborAidRecord {
  worldId: string;
  fromPlayerId: string;
  toPlayerId: string;
  lastAidedAtMs: number;
  aidType: AidType;
  targetBuildingName: string | null;
}

export type TradeOfferStatus = 'open' | 'accepted' | 'cancelled';

export interface TradeOfferRecord {
  id: string;
  worldId: string;
  creatorPlayerId: string;
  creatorName: string;
  creatorCityName: string;
  offerGood: GoodsId;
  offerAmount: number;
  requestGood: GoodsId;
  requestAmount: number;
  status: TradeOfferStatus;
  acceptedByPlayerId: string | null;
  acceptedByName: string | null;
  createdAtMs: number;
  resolvedAtMs: number | null;
}

export interface CreateTradeOfferInput {
  id: string;
  worldId: string;
  creatorPlayerId: string;
  offerGood: GoodsId;
  offerAmount: number;
  requestGood: GoodsId;
  requestAmount: number;
  createdAtMs: number;
}

export interface ActiveBattleRecord {
  id: string;
  worldId: string;
  playerId: string;
  sectorId: string;
  status: BattleState['status'];
  state: BattleState;
  createdAtMs: number;
  updatedAtMs: number;
}

export class TataraDatabase {
  private readonly db: DatabaseSync;

  constructor(dbPath: string = ':memory:') {
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
    `);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS worlds (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL,
        sim_time_offset_ms INTEGER NOT NULL DEFAULT 0,
        last_tick_at_ms INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        controller TEXT NOT NULL,
        persona_id TEXT,
        llm_model TEXT,
        llm_endpoint TEXT,
        era TEXT NOT NULL,
        score INTEGER NOT NULL DEFAULT 0,
        api_token TEXT UNIQUE,
        next_wake_at_ms INTEGER NOT NULL DEFAULT 0,
        state_json TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_players_world_score
        ON players (world_id, score DESC);
      CREATE INDEX IF NOT EXISTS idx_players_wake
        ON players (world_id, controller, next_wake_at_ms);

      CREATE TABLE IF NOT EXISTS domain_events (
        id TEXT PRIMARY KEY,
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        summary TEXT NOT NULL,
        dialogue TEXT,
        payload_json TEXT NOT NULL,
        timestamp_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_events_world_time
        ON domain_events (world_id, timestamp_ms DESC);

      CREATE TABLE IF NOT EXISTS agent_decision_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        controller TEXT NOT NULL,
        model TEXT,
        prompt_chars INTEGER NOT NULL DEFAULT 0,
        response_chars INTEGER NOT NULL DEFAULT 0,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        action_id TEXT,
        valid INTEGER NOT NULL DEFAULT 1,
        fallback_used INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        reasoning TEXT,
        timestamp_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_decisions_world_time
        ON agent_decision_logs (world_id, timestamp_ms DESC);

      CREATE TABLE IF NOT EXISTS neighbor_aids (
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        from_player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        to_player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        last_aided_at_ms INTEGER NOT NULL,
        aid_type TEXT NOT NULL,
        target_building_name TEXT,
        PRIMARY KEY (world_id, from_player_id, to_player_id)
      );

      CREATE INDEX IF NOT EXISTS idx_neighbor_aids_from
        ON neighbor_aids (world_id, from_player_id);

      CREATE TABLE IF NOT EXISTS trade_offers (
        id TEXT PRIMARY KEY,
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        creator_player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        offer_good TEXT NOT NULL,
        offer_amount INTEGER NOT NULL,
        request_good TEXT NOT NULL,
        request_amount INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        accepted_by_player_id TEXT REFERENCES players(id) ON DELETE SET NULL,
        created_at_ms INTEGER NOT NULL,
        resolved_at_ms INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_trade_offers_world_status
        ON trade_offers (world_id, status, created_at_ms DESC);

      CREATE TABLE IF NOT EXISTS guilds (
        id TEXT PRIMARY KEY,
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        motto TEXT NOT NULL DEFAULT '',
        founder_player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        created_at_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_guilds_world
        ON guilds (world_id, created_at_ms ASC);

      CREATE TABLE IF NOT EXISTS guild_members (
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'member',
        joined_at_ms INTEGER NOT NULL,
        PRIMARY KEY (guild_id, player_id),
        UNIQUE (world_id, player_id)
      );

      CREATE TABLE IF NOT EXISTS guild_messages (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        body TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_guild_messages_guild_time
        ON guild_messages (guild_id, created_at_ms DESC);

      CREATE TABLE IF NOT EXISTS wonders (
        id TEXT PRIMARY KEY,
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        owner_player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        def_id TEXT NOT NULL,
        level INTEGER NOT NULL DEFAULT 1,
        invested_rp INTEGER NOT NULL DEFAULT 0,
        required_rp INTEGER NOT NULL,
        created_at_ms INTEGER NOT NULL,
        UNIQUE (world_id, owner_player_id, def_id)
      );

      CREATE INDEX IF NOT EXISTS idx_wonders_world
        ON wonders (world_id, created_at_ms ASC);

      CREATE TABLE IF NOT EXISTS wonder_contributions (
        wonder_id TEXT NOT NULL REFERENCES wonders(id) ON DELETE CASCADE,
        contributor_player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        rp_contributed INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (wonder_id, contributor_player_id)
      );

      CREATE TABLE IF NOT EXISTS campaign_progress (
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        sector_id TEXT NOT NULL,
        conquered_at_ms INTEGER NOT NULL,
        last_rewarded_at_ms INTEGER,
        PRIMARY KEY (world_id, player_id, sector_id)
      );

      CREATE TABLE IF NOT EXISTS active_battles (
        id TEXT PRIMARY KEY,
        world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        sector_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        state_json TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_active_battles_player
        ON active_battles (world_id, player_id, status);
    `);

    // Databases created before refight cooldowns lack this column
    const progressColumns = this.db.prepare('PRAGMA table_info(campaign_progress)').all() as Array<
      Record<string, unknown>
    >;
    if (!progressColumns.some((c) => c.name === 'last_rewarded_at_ms')) {
      this.db.exec('ALTER TABLE campaign_progress ADD COLUMN last_rewarded_at_ms INTEGER');
    }
  }

  close(): void {
    this.db.close();
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // === WORLDS ===

  createWorld(id: string, name: string, nowMs: number = Date.now()): WorldRecord {
    const stmt = this.db.prepare(`
      INSERT INTO worlds (id, name, created_at_ms, sim_time_offset_ms, last_tick_at_ms)
      VALUES (?, ?, ?, 0, ?)
    `);
    stmt.run(id, name, nowMs, nowMs);
    return { id, name, createdAtMs: nowMs, simTimeOffsetMs: 0, lastTickAtMs: nowMs };
  }

  getWorld(id: string): WorldRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, name, created_at_ms, sim_time_offset_ms, last_tick_at_ms FROM worlds WHERE id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      createdAtMs: Number(row.created_at_ms),
      simTimeOffsetMs: Number(row.sim_time_offset_ms),
      lastTickAtMs: Number(row.last_tick_at_ms),
    };
  }

  listWorlds(): WorldRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, created_at_ms, sim_time_offset_ms, last_tick_at_ms FROM worlds ORDER BY created_at_ms DESC`,
      )
      .all() as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      createdAtMs: Number(row.created_at_ms),
      simTimeOffsetMs: Number(row.sim_time_offset_ms),
      lastTickAtMs: Number(row.last_tick_at_ms),
    }));
  }

  advanceWorldSimTime(worldId: string, deltaMs: number): WorldRecord | null {
    this.db
      .prepare(`UPDATE worlds SET sim_time_offset_ms = sim_time_offset_ms + ? WHERE id = ?`)
      .run(deltaMs, worldId);
    return this.getWorld(worldId);
  }

  updateWorldLastTick(worldId: string, nowMs: number): void {
    this.db.prepare(`UPDATE worlds SET last_tick_at_ms = ? WHERE id = ?`).run(nowMs, worldId);
  }

  getWorldNowMs(worldId: string, wallNowMs: number = Date.now()): number {
    const world = this.getWorld(worldId);
    if (!world) throw new Error(`Unknown world: ${worldId}`);
    return wallNowMs + world.simTimeOffsetMs;
  }

  // === PLAYERS ===

  private rowToPlayerRecord(row: Record<string, unknown>): PlayerRecord {
    const state = PlayerStateSchema.parse(JSON.parse(String(row.state_json)));
    return {
      id: String(row.id),
      worldId: String(row.world_id),
      name: String(row.name),
      controller: String(row.controller) as ControllerType,
      personaId: row.persona_id ? String(row.persona_id) : null,
      llmModel: row.llm_model ? String(row.llm_model) : null,
      llmEndpoint: row.llm_endpoint ? String(row.llm_endpoint) : null,
      era: String(row.era) as EraId,
      score: Number(row.score),
      apiToken: row.api_token ? String(row.api_token) : null,
      nextWakeAtMs: Number(row.next_wake_at_ms),
      createdAtMs: Number(row.created_at_ms),
      updatedAtMs: Number(row.updated_at_ms),
      state,
    };
  }

  upsertPlayer(
    worldId: string,
    player: PlayerState,
    options: { apiToken?: string | null; nextWakeAtMs?: number; nowMs?: number } = {},
  ): void {
    const nowMs = options.nowMs ?? player.lastActiveAtMs;
    const existing = this.getPlayerRecord(player.id);
    const apiToken = options.apiToken !== undefined ? options.apiToken : (existing?.apiToken ?? null);
    const nextWakeAtMs =
      options.nextWakeAtMs !== undefined ? options.nextWakeAtMs : (existing?.nextWakeAtMs ?? nowMs);

    this.db
      .prepare(
        `INSERT INTO players (
          id, world_id, name, controller, persona_id, llm_model, llm_endpoint,
          era, score, api_token, next_wake_at_ms, state_json, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          controller = excluded.controller,
          persona_id = excluded.persona_id,
          llm_model = excluded.llm_model,
          llm_endpoint = excluded.llm_endpoint,
          era = excluded.era,
          score = excluded.score,
          api_token = excluded.api_token,
          next_wake_at_ms = excluded.next_wake_at_ms,
          state_json = excluded.state_json,
          updated_at_ms = excluded.updated_at_ms`,
      )
      .run(
        player.id,
        worldId,
        player.name,
        player.controller,
        player.personaId ?? null,
        player.llmConfig?.model ?? null,
        player.llmConfig?.endpoint ?? null,
        player.era,
        player.score,
        apiToken,
        nextWakeAtMs,
        JSON.stringify(player),
        existing?.createdAtMs ?? player.createdAtMs,
        nowMs,
      );
  }

  getPlayerRecord(playerId: string): PlayerRecord | null {
    const row = this.db
      .prepare(`SELECT * FROM players WHERE id = ?`)
      .get(playerId) as Record<string, unknown> | undefined;
    return row ? this.rowToPlayerRecord(row) : null;
  }

  getPlayerByToken(apiToken: string): PlayerRecord | null {
    const row = this.db
      .prepare(`SELECT * FROM players WHERE api_token = ?`)
      .get(apiToken) as Record<string, unknown> | undefined;
    return row ? this.rowToPlayerRecord(row) : null;
  }

  listPlayersInWorld(worldId: string): PlayerRecord[] {
    const rows = this.db
      .prepare(`SELECT * FROM players WHERE world_id = ? ORDER BY score DESC, name ASC`)
      .all(worldId) as Record<string, unknown>[];
    return rows.map((r) => this.rowToPlayerRecord(r));
  }

  listEmulatedPlayersInWorld(worldId: string, dueBeforeMs?: number): PlayerRecord[] {
    if (dueBeforeMs !== undefined) {
      const rows = this.db
        .prepare(
          `SELECT * FROM players
           WHERE world_id = ?
             AND controller IN ('utility_ai', 'llm_local')
             AND next_wake_at_ms <= ?
           ORDER BY next_wake_at_ms ASC`,
        )
        .all(worldId, dueBeforeMs) as Record<string, unknown>[];
      return rows.map((r) => this.rowToPlayerRecord(r));
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM players
         WHERE world_id = ? AND controller IN ('utility_ai', 'llm_local')
         ORDER BY name ASC`,
      )
      .all(worldId) as Record<string, unknown>[];
    return rows.map((r) => this.rowToPlayerRecord(r));
  }

  // === EVENTS ===

  insertEvents(
    worldId: string,
    events: readonly DomainEvent[],
    dialogueByEventId: ReadonlyMap<string, string> = new Map(),
  ): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO domain_events
        (id, world_id, player_id, type, summary, dialogue, payload_json, timestamp_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const ev of events) {
      stmt.run(
        ev.id,
        worldId,
        ev.playerId,
        ev.type,
        ev.summary,
        dialogueByEventId.get(ev.id) ?? null,
        JSON.stringify(ev.payload),
        ev.timestampMs,
      );
    }
  }

  listFeedEvents(worldId: string, limit = 50): FeedEventRecord[] {
    const rows = this.db
      .prepare(
        `SELECT e.id, e.world_id, e.player_id, p.name AS player_name, e.type,
                e.summary, e.dialogue, e.payload_json, e.timestamp_ms
         FROM domain_events e
         JOIN players p ON p.id = e.player_id
         WHERE e.world_id = ?
         ORDER BY e.timestamp_ms DESC, e.rowid DESC
         LIMIT ?`,
      )
      .all(worldId, limit) as Record<string, unknown>[];

    return rows.map((r) => ({
      id: String(r.id),
      worldId: String(r.world_id),
      playerId: String(r.player_id),
      playerName: String(r.player_name),
      type: String(r.type) as DomainEvent['type'],
      summary: String(r.summary),
      dialogue: r.dialogue ? String(r.dialogue) : null,
      payload: JSON.parse(String(r.payload_json)) as Record<string, unknown>,
      timestampMs: Number(r.timestamp_ms),
    }));
  }

  // === TELEMETRY / BENCHMARK LOGS ===

  insertDecisionLog(entry: AgentDecisionLogInput): void {
    this.db
      .prepare(
        `INSERT INTO agent_decision_logs (
          world_id, player_id, controller, model, prompt_chars, response_chars,
          latency_ms, action_id, valid, fallback_used, error, reasoning, timestamp_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.worldId,
        entry.playerId,
        entry.controller,
        entry.model,
        entry.promptChars,
        entry.responseChars,
        entry.latencyMs,
        entry.actionId,
        entry.valid ? 1 : 0,
        entry.fallbackUsed ? 1 : 0,
        entry.error,
        entry.reasoning,
        entry.timestampMs,
      );
  }

  getTelemetrySummary(worldId: string): ModelTelemetrySummary[] {
    const rows = this.db
      .prepare(
        `SELECT
          controller,
          COALESCE(model, controller) AS model_label,
          COUNT(*) AS total_decisions,
          SUM(valid) AS valid_decisions,
          SUM(fallback_used) AS fallbacks,
          AVG(latency_ms) AS avg_latency_ms,
          AVG(prompt_chars) AS avg_prompt_chars
        FROM agent_decision_logs
        WHERE world_id = ?
        GROUP BY controller, model_label
        ORDER BY total_decisions DESC`,
      )
      .all(worldId) as Record<string, unknown>[];

    return rows.map((r) => {
      const total = Number(r.total_decisions);
      const valid = Number(r.valid_decisions);
      return {
        controller: String(r.controller),
        model: String(r.model_label),
        totalDecisions: total,
        validDecisions: valid,
        validityRate: total > 0 ? Number((valid / total).toFixed(3)) : 0,
        fallbacks: Number(r.fallbacks),
        avgLatencyMs: Math.round(Number(r.avg_latency_ms ?? 0)),
        avgPromptChars: Math.round(Number(r.avg_prompt_chars ?? 0)),
      };
    });
  }

  listRecentDecisionLogs(worldId: string, limit = 50): AgentDecisionLogRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM agent_decision_logs
         WHERE world_id = ?
         ORDER BY id DESC
         LIMIT ?`,
      )
      .all(worldId, limit) as Record<string, unknown>[];

    return rows.map((r) => ({
      id: Number(r.id),
      worldId: String(r.world_id),
      playerId: String(r.player_id),
      controller: String(r.controller) as ControllerType,
      model: r.model ? String(r.model) : null,
      promptChars: Number(r.prompt_chars),
      responseChars: Number(r.response_chars),
      latencyMs: Number(r.latency_ms),
      actionId: r.action_id ? String(r.action_id) : null,
      valid: Number(r.valid) === 1,
      fallbackUsed: Number(r.fallback_used) === 1,
      error: r.error ? String(r.error) : null,
      reasoning: r.reasoning ? String(r.reasoning) : null,
      timestampMs: Number(r.timestamp_ms),
    }));
  }

  // === NEIGHBOR AIDS ===

  getNeighborAid(
    worldId: string,
    fromPlayerId: string,
    toPlayerId: string,
  ): NeighborAidRecord | null {
    const row = this.db
      .prepare(
        `SELECT world_id, from_player_id, to_player_id, last_aided_at_ms, aid_type, target_building_name
         FROM neighbor_aids
         WHERE world_id = ? AND from_player_id = ? AND to_player_id = ?`,
      )
      .get(worldId, fromPlayerId, toPlayerId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      worldId: String(row.world_id),
      fromPlayerId: String(row.from_player_id),
      toPlayerId: String(row.to_player_id),
      lastAidedAtMs: Number(row.last_aided_at_ms),
      aidType: String(row.aid_type) as AidType,
      targetBuildingName: row.target_building_name ? String(row.target_building_name) : null,
    };
  }

  listNeighborAidsFrom(worldId: string, fromPlayerId: string): NeighborAidRecord[] {
    const rows = this.db
      .prepare(
        `SELECT world_id, from_player_id, to_player_id, last_aided_at_ms, aid_type, target_building_name
         FROM neighbor_aids
         WHERE world_id = ? AND from_player_id = ?`,
      )
      .all(worldId, fromPlayerId) as Record<string, unknown>[];
    return rows.map((row) => ({
      worldId: String(row.world_id),
      fromPlayerId: String(row.from_player_id),
      toPlayerId: String(row.to_player_id),
      lastAidedAtMs: Number(row.last_aided_at_ms),
      aidType: String(row.aid_type) as AidType,
      targetBuildingName: row.target_building_name ? String(row.target_building_name) : null,
    }));
  }

  upsertNeighborAid(record: NeighborAidRecord): void {
    this.db
      .prepare(
        `INSERT INTO neighbor_aids (
          world_id, from_player_id, to_player_id, last_aided_at_ms, aid_type, target_building_name
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(world_id, from_player_id, to_player_id) DO UPDATE SET
          last_aided_at_ms = excluded.last_aided_at_ms,
          aid_type = excluded.aid_type,
          target_building_name = excluded.target_building_name`,
      )
      .run(
        record.worldId,
        record.fromPlayerId,
        record.toPlayerId,
        record.lastAidedAtMs,
        record.aidType,
        record.targetBuildingName,
      );
  }

  // === TRADE OFFERS ===

  private rowToTradeOfferRecord(row: Record<string, unknown>): TradeOfferRecord {
    let creatorCityName = `${String(row.creator_name)}'s City`;
    try {
      const parsed = JSON.parse(String(row.creator_state_json)) as { city?: { name?: string } };
      if (parsed.city?.name) creatorCityName = parsed.city.name;
    } catch {
      // ignore fallback
    }
    return {
      id: String(row.id),
      worldId: String(row.world_id),
      creatorPlayerId: String(row.creator_player_id),
      creatorName: String(row.creator_name),
      creatorCityName,
      offerGood: String(row.offer_good) as GoodsId,
      offerAmount: Number(row.offer_amount),
      requestGood: String(row.request_good) as GoodsId,
      requestAmount: Number(row.request_amount),
      status: String(row.status) as TradeOfferStatus,
      acceptedByPlayerId: row.accepted_by_player_id ? String(row.accepted_by_player_id) : null,
      acceptedByName: row.accepted_by_name ? String(row.accepted_by_name) : null,
      createdAtMs: Number(row.created_at_ms),
      resolvedAtMs: row.resolved_at_ms !== null && row.resolved_at_ms !== undefined ? Number(row.resolved_at_ms) : null,
    };
  }

  createTradeOffer(input: CreateTradeOfferInput): TradeOfferRecord {
    this.db
      .prepare(
        `INSERT INTO trade_offers (
          id, world_id, creator_player_id, offer_good, offer_amount,
          request_good, request_amount, status, accepted_by_player_id, created_at_ms, resolved_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', NULL, ?, NULL)`,
      )
      .run(
        input.id,
        input.worldId,
        input.creatorPlayerId,
        input.offerGood,
        input.offerAmount,
        input.requestGood,
        input.requestAmount,
        input.createdAtMs,
      );
    const created = this.getTradeOffer(input.id);
    if (!created) throw new Error(`Failed to load created trade offer ${input.id}`);
    return created;
  }

  getTradeOffer(tradeId: string): TradeOfferRecord | null {
    const row = this.db
      .prepare(
        `SELECT t.*,
                c.name AS creator_name,
                c.state_json AS creator_state_json,
                b.name AS accepted_by_name
         FROM trade_offers t
         JOIN players c ON c.id = t.creator_player_id
         LEFT JOIN players b ON b.id = t.accepted_by_player_id
         WHERE t.id = ?`,
      )
      .get(tradeId) as Record<string, unknown> | undefined;
    return row ? this.rowToTradeOfferRecord(row) : null;
  }

  listTradeOffers(worldId: string, status?: TradeOfferStatus): TradeOfferRecord[] {
    const baseQuery = `
      SELECT t.*,
             c.name AS creator_name,
             c.state_json AS creator_state_json,
             b.name AS accepted_by_name
      FROM trade_offers t
      JOIN players c ON c.id = t.creator_player_id
      LEFT JOIN players b ON b.id = t.accepted_by_player_id
    `;
    const rows = status
      ? (this.db
          .prepare(`${baseQuery} WHERE t.world_id = ? AND t.status = ? ORDER BY t.created_at_ms DESC, t.rowid DESC`)
          .all(worldId, status) as Record<string, unknown>[])
      : (this.db
          .prepare(
            `${baseQuery}
             WHERE t.world_id = ?
             ORDER BY CASE WHEN t.status = 'open' THEN 0 ELSE 1 END ASC, t.created_at_ms DESC, t.rowid DESC`,
          )
          .all(worldId) as Record<string, unknown>[]);
    return rows.map((r) => this.rowToTradeOfferRecord(r));
  }

  resolveTradeOffer(
    tradeId: string,
    status: 'accepted' | 'cancelled',
    resolvedAtMs: number,
    acceptedByPlayerId: string | null = null,
  ): TradeOfferRecord | null {
    this.db
      .prepare(
        `UPDATE trade_offers
         SET status = ?, accepted_by_player_id = ?, resolved_at_ms = ?
         WHERE id = ?`,
      )
      .run(status, acceptedByPlayerId, resolvedAtMs, tradeId);
    return this.getTradeOffer(tradeId);
  }

  // === GUILDS ===

  getPlayerGuildId(worldId: string, playerId: string): string | null {
    const row = this.db
      .prepare(`SELECT guild_id FROM guild_members WHERE world_id = ? AND player_id = ?`)
      .get(worldId, playerId) as Record<string, unknown> | undefined;
    return row ? String(row.guild_id) : null;
  }

  createGuild(
    id: string,
    worldId: string,
    name: string,
    motto: string,
    founderPlayerId: string,
    nowMs: number,
  ): void {
    this.db
      .prepare(
        `INSERT INTO guilds (id, world_id, name, motto, founder_player_id, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, worldId, name, motto, founderPlayerId, nowMs);
  }

  addGuildMember(
    guildId: string,
    worldId: string,
    playerId: string,
    role: 'founder' | 'member',
    joinedAtMs: number,
  ): void {
    this.db
      .prepare(`DELETE FROM guild_members WHERE world_id = ? AND player_id = ?`)
      .run(worldId, playerId);
    this.db
      .prepare(
        `INSERT INTO guild_members (guild_id, world_id, player_id, role, joined_at_ms)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(guildId, worldId, playerId, role, joinedAtMs);
  }

  removeGuildMember(guildId: string, playerId: string): boolean {
    const res = this.db
      .prepare(`DELETE FROM guild_members WHERE guild_id = ? AND player_id = ?`)
      .run(guildId, playerId);
    const remaining = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM guild_members WHERE guild_id = ?`)
      .get(guildId) as Record<string, unknown>;
    if (Number(remaining.cnt) === 0) {
      this.db.prepare(`DELETE FROM guilds WHERE id = ?`).run(guildId);
      return true;
    }
    return Number(res.changes) > 0;
  }

  insertGuildMessage(
    id: string,
    guildId: string,
    worldId: string,
    playerId: string,
    body: string,
    createdAtMs: number,
  ): GuildMessage {
    this.db
      .prepare(
        `INSERT INTO guild_messages (id, guild_id, world_id, player_id, body, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, guildId, worldId, playerId, body, createdAtMs);
    const player = this.getPlayerRecord(playerId);
    return {
      id,
      guildId,
      playerId,
      playerName: player?.name ?? 'Unknown',
      body,
      createdAtMs,
    };
  }

  private hydrateGuild(row: Record<string, unknown>, registry: GameDataRegistry): Guild {
    const guildId = String(row.id);
    const memberRows = this.db
      .prepare(
        `SELECT gm.player_id, gm.role, gm.joined_at_ms,
                p.name, p.controller, p.persona_id, p.era, p.score, p.state_json
         FROM guild_members gm
         JOIN players p ON p.id = gm.player_id
         WHERE gm.guild_id = ?
         ORDER BY CASE WHEN gm.role = 'founder' THEN 0 ELSE 1 END ASC, p.score DESC, p.name ASC`,
      )
      .all(guildId) as Record<string, unknown>[];

    const members: GuildMember[] = memberRows.map((m) => {
      let cityName = `${String(m.name)}'s City`;
      try {
        const parsed = JSON.parse(String(m.state_json)) as { city?: { name?: string } };
        if (parsed.city?.name) cityName = parsed.city.name;
      } catch {
        // ignore
      }
      const era = String(m.era) as EraId;
      return {
        playerId: String(m.player_id),
        name: String(m.name),
        cityName,
        controller: String(m.controller) as ControllerType,
        personaId: m.persona_id ? String(m.persona_id) : null,
        era,
        eraName: registry.getEra(era).name,
        score: Number(m.score),
        role: String(m.role) as 'founder' | 'member',
        joinedAtMs: Number(m.joined_at_ms),
      };
    });

    const msgRows = this.db
      .prepare(
        `SELECT m.id, m.guild_id, m.player_id, p.name AS player_name, m.body, m.created_at_ms
         FROM guild_messages m
         JOIN players p ON p.id = m.player_id
         WHERE m.guild_id = ?
         ORDER BY m.created_at_ms DESC, m.rowid DESC
         LIMIT 25`,
      )
      .all(guildId) as Record<string, unknown>[];

    const messages: GuildMessage[] = msgRows.reverse().map((m) => ({
      id: String(m.id),
      guildId: String(m.guild_id),
      playerId: String(m.player_id),
      playerName: String(m.player_name),
      body: String(m.body),
      createdAtMs: Number(m.created_at_ms),
    }));

    return {
      id: guildId,
      worldId: String(row.world_id),
      name: String(row.name),
      motto: String(row.motto ?? ''),
      founderPlayerId: String(row.founder_player_id),
      createdAtMs: Number(row.created_at_ms),
      memberCount: members.length,
      aidBonusPct: 10,
      members,
      messages,
    };
  }

  getGuild(guildId: string, registry: GameDataRegistry): Guild | null {
    const row = this.db
      .prepare(`SELECT * FROM guilds WHERE id = ?`)
      .get(guildId) as Record<string, unknown> | undefined;
    return row ? this.hydrateGuild(row, registry) : null;
  }

  listGuilds(worldId: string, registry: GameDataRegistry): Guild[] {
    const rows = this.db
      .prepare(`SELECT * FROM guilds WHERE world_id = ? ORDER BY created_at_ms ASC`)
      .all(worldId) as Record<string, unknown>[];
    return rows.map((r) => this.hydrateGuild(r, registry));
  }

  // === WONDERS (GREAT BUILDINGS) ===

  private hydrateWonder(row: Record<string, unknown>, registry: GameDataRegistry): WonderInstance {
    const wonderId = String(row.id);
    const defId = String(row.def_id);
    const def = registry.getWonder(defId);
    let ownerCityName = `${String(row.owner_name)}'s City`;
    try {
      const parsed = JSON.parse(String(row.owner_state_json)) as { city?: { name?: string } };
      if (parsed.city?.name) ownerCityName = parsed.city.name;
    } catch {
      // ignore
    }

    const contribRows = this.db
      .prepare(
        `SELECT wc.contributor_player_id, wc.rp_contributed, p.name AS player_name
         FROM wonder_contributions wc
         JOIN players p ON p.id = wc.contributor_player_id
         WHERE wc.wonder_id = ? AND wc.rp_contributed > 0
         ORDER BY wc.rp_contributed DESC, p.name ASC`,
      )
      .all(wonderId) as Record<string, unknown>[];

    const contributors: WonderContributor[] = contribRows.map((c, idx) => ({
      rank: idx + 1,
      playerId: String(c.contributor_player_id),
      playerName: String(c.player_name),
      rpContributed: Number(c.rp_contributed),
    }));

    return {
      id: wonderId,
      worldId: String(row.world_id),
      ownerPlayerId: String(row.owner_player_id),
      ownerName: String(row.owner_name),
      ownerCityName,
      defId,
      name: def?.name ?? defId,
      era: def?.era ?? 'stone_age',
      passiveSummary: def?.passiveSummary ?? '',
      level: Number(row.level),
      investedRp: Number(row.invested_rp),
      requiredRp: Number(row.required_rp),
      createdAtMs: Number(row.created_at_ms),
      contributors,
    };
  }

  createWonder(
    id: string,
    worldId: string,
    ownerPlayerId: string,
    defId: string,
    requiredRp: number,
    createdAtMs: number,
    registry: GameDataRegistry,
  ): WonderInstance {
    this.db
      .prepare(
        `INSERT INTO wonders (id, world_id, owner_player_id, def_id, level, invested_rp, required_rp, created_at_ms)
         VALUES (?, ?, ?, ?, 1, 0, ?, ?)`,
      )
      .run(id, worldId, ownerPlayerId, defId, requiredRp, createdAtMs);
    const created = this.getWonder(id, registry);
    if (!created) throw new Error(`Failed to load created wonder ${id}`);
    return created;
  }

  getWonder(wonderId: string, registry: GameDataRegistry): WonderInstance | null {
    const row = this.db
      .prepare(
        `SELECT w.*, p.name AS owner_name, p.state_json AS owner_state_json
         FROM wonders w
         JOIN players p ON p.id = w.owner_player_id
         WHERE w.id = ?`,
      )
      .get(wonderId) as Record<string, unknown> | undefined;
    return row ? this.hydrateWonder(row, registry) : null;
  }

  getPlayerWonderByDef(
    worldId: string,
    ownerPlayerId: string,
    defId: string,
    registry: GameDataRegistry,
  ): WonderInstance | null {
    const row = this.db
      .prepare(
        `SELECT w.*, p.name AS owner_name, p.state_json AS owner_state_json
         FROM wonders w
         JOIN players p ON p.id = w.owner_player_id
         WHERE w.world_id = ? AND w.owner_player_id = ? AND w.def_id = ?`,
      )
      .get(worldId, ownerPlayerId, defId) as Record<string, unknown> | undefined;
    return row ? this.hydrateWonder(row, registry) : null;
  }

  listWonders(worldId: string, registry: GameDataRegistry): WonderInstance[] {
    const rows = this.db
      .prepare(
        `SELECT w.*, p.name AS owner_name, p.state_json AS owner_state_json
         FROM wonders w
         JOIN players p ON p.id = w.owner_player_id
         WHERE w.world_id = ?
         ORDER BY w.level DESC, w.invested_rp DESC, w.created_at_ms ASC`,
      )
      .all(worldId) as Record<string, unknown>[];
    return rows.map((r) => this.hydrateWonder(r, registry));
  }

  addWonderContribution(wonderId: string, contributorPlayerId: string, points: number): void {
    this.db
      .prepare(
        `INSERT INTO wonder_contributions (wonder_id, contributor_player_id, rp_contributed)
         VALUES (?, ?, ?)
         ON CONFLICT(wonder_id, contributor_player_id) DO UPDATE SET
           rp_contributed = rp_contributed + excluded.rp_contributed`,
      )
      .run(wonderId, contributorPlayerId, points);
    this.db
      .prepare(`UPDATE wonders SET invested_rp = invested_rp + ? WHERE id = ?`)
      .run(points, wonderId);
  }

  levelUpWonder(wonderId: string, newLevel: number, nextRequiredRp: number): void {
    this.db
      .prepare(`UPDATE wonders SET level = ?, invested_rp = 0, required_rp = ? WHERE id = ?`)
      .run(newLevel, nextRequiredRp, wonderId);
    this.db.prepare(`DELETE FROM wonder_contributions WHERE wonder_id = ?`).run(wonderId);
  }

  // === CAMPAIGN PROGRESS & ACTIVE BATTLES ===

  listCampaignProgress(
    worldId: string,
    playerId: string,
  ): Map<string, { conqueredAtMs: number; lastRewardedAtMs: number }> {
    const rows = this.db
      .prepare(
        `SELECT sector_id, conquered_at_ms, last_rewarded_at_ms FROM campaign_progress WHERE world_id = ? AND player_id = ?`,
      )
      .all(worldId, playerId) as Record<string, unknown>[];
    const map = new Map<string, { conqueredAtMs: number; lastRewardedAtMs: number }>();
    for (const r of rows) {
      const conqueredAtMs = Number(r.conquered_at_ms);
      map.set(String(r.sector_id), {
        conqueredAtMs,
        lastRewardedAtMs: Number(r.last_rewarded_at_ms ?? conqueredAtMs),
      });
    }
    return map;
  }

  markSectorConquered(
    worldId: string,
    playerId: string,
    sectorId: string,
    conqueredAtMs: number,
  ): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO campaign_progress (world_id, player_id, sector_id, conquered_at_ms)
         VALUES (?, ?, ?, ?)`,
      )
      .run(worldId, playerId, sectorId, conqueredAtMs);
  }

  markSectorRewarded(
    worldId: string,
    playerId: string,
    sectorId: string,
    rewardedAtMs: number,
  ): void {
    this.db
      .prepare(
        `UPDATE campaign_progress SET last_rewarded_at_ms = ?
         WHERE world_id = ? AND player_id = ? AND sector_id = ?`,
      )
      .run(rewardedAtMs, worldId, playerId, sectorId);
  }

  private rowToActiveBattle(row: Record<string, unknown>): ActiveBattleRecord {
    return {
      id: String(row.id),
      worldId: String(row.world_id),
      playerId: String(row.player_id),
      sectorId: String(row.sector_id),
      status: String(row.status) as BattleState['status'],
      state: BattleStateSchema.parse(JSON.parse(String(row.state_json))),
      createdAtMs: Number(row.created_at_ms),
      updatedAtMs: Number(row.updated_at_ms),
    };
  }

  upsertBattle(
    worldId: string,
    playerId: string,
    battle: BattleState,
    nowMs: number,
  ): ActiveBattleRecord {
    this.db
      .prepare(
        `INSERT INTO active_battles (id, world_id, player_id, sector_id, status, state_json, created_at_ms, updated_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           state_json = excluded.state_json,
           updated_at_ms = excluded.updated_at_ms`,
      )
      .run(
        battle.id,
        worldId,
        playerId,
        battle.sectorId,
        battle.status,
        JSON.stringify(battle),
        nowMs,
        nowMs,
      );
    const saved = this.getBattle(battle.id);
    if (!saved) throw new Error(`Failed to save battle ${battle.id}`);
    return saved;
  }

  getBattle(battleId: string): ActiveBattleRecord | null {
    const row = this.db
      .prepare(`SELECT * FROM active_battles WHERE id = ?`)
      .get(battleId) as Record<string, unknown> | undefined;
    return row ? this.rowToActiveBattle(row) : null;
  }

  getActiveBattleForPlayer(worldId: string, playerId: string): ActiveBattleRecord | null {
    const row = this.db
      .prepare(
        `SELECT * FROM active_battles
         WHERE world_id = ? AND player_id = ? AND status = 'active'
         ORDER BY updated_at_ms DESC
         LIMIT 1`,
      )
      .get(worldId, playerId) as Record<string, unknown> | undefined;
    return row ? this.rowToActiveBattle(row) : null;
  }
}
