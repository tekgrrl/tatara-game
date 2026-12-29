import { randomBytes } from 'node:crypto';
import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  BattleActionSchema,
  ControllerTypeSchema,
  GameCommandSchema,
  GoodsIdSchema,
  LLMActionChoiceSchema,
  UnitTypeSchema,
} from '@tatara/contracts';
import {
  BUILDINGS,
  CAMPAIGN_SECTORS,
  DEFAULT_GAME_DATA,
  ERAS,
  PERSONAS,
  TECHNOLOGIES,
  UNITS,
  WONDERS,
  type GameDataRegistry,
} from '@tatara/game-data';
import {
  AID_COOLDOWN_MS,
  applyLazyResearchRegen,
  buildSemanticObservation,
  createStarterPlayer,
  executeCommand,
  findPlacementCandidates,
  formatObservationForLLM,
  resolveLLMActionChoice,
} from '@tatara/sim-core';
import { TataraDatabase, type TradeOfferStatus } from './db.js';
import {
  generateApiToken,
  runCommunitySweep,
  seedWorld,
  type CommunitySweepOptions,
} from './orchestrator.js';
import {
  acceptTradeOfferForPlayer,
  cancelTradeOfferForPlayer,
  createTradeOfferForPlayer,
  performNeighborAid,
} from './social-service.js';
import {
  buildWonderForPlayer,
  contributeToWonder,
  createGuildForPlayer,
  forecastBattleForPlayer,
  getCampaignForPlayer,
  joinGuildForPlayer,
  leaveGuildForPlayer,
  performBattleAction,
  performBattleAutoResolve,
  performBattleRetreat,
  postGuildMessageForPlayer,
  runAutoBattleForPlayer,
  startBattleForPlayer,
} from './phase5-service.js';

export interface BuildServerOptions {
  dbPath?: string;
  registry?: GameDataRegistry;
  logger?: boolean;
  /** Optional wall-clock override for deterministic tests. */
  nowFn?: () => number;
  /** Injectable fetch for local LLM calls. */
  fetchImpl?: typeof fetch;
  /** Enables periodic background community sweeps (disabled in tests by default). */
  schedulerIntervalMs?: number;
  /** Auto-seeds a default world if the database is empty. Default: true. */
  autoSeedDefaultWorld?: boolean;
}

const CreateWorldBodySchema = z.object({
  id: z.string().min(1).max(64).optional(),
  name: z.string().min(1).max(100).default('Tatara Valley'),
  humanPlayerName: z.string().min(1).max(64).optional(),
  humanCityName: z.string().min(1).max(80).optional(),
  includeDefaultNeighbors: z.boolean().default(true),
});

const CreatePlayerBodySchema = z.object({
  id: z.string().min(1).max(64).optional(),
  name: z.string().min(1).max(64),
  cityName: z.string().min(1).max(80).optional(),
  controller: ControllerTypeSchema.default('human'),
  personaId: z.string().min(1).optional(),
  llmConfig: z
    .object({
      model: z.string().min(1),
      endpoint: z.string().min(1).optional(),
    })
    .optional(),
});

const TickWorldBodySchema = z.object({
  advanceMinutes: z.number().min(0).max(10_080).default(0),
  forceAll: z.boolean().default(false),
  maxActionsPerTurn: z.number().int().min(1).max(15).default(4),
  fallbackToUtilityAI: z.boolean().default(true),
});

const AidNeighborBodySchema = z.object({
  fromPlayerId: z.string().min(1),
  toPlayerId: z.string().min(1),
});

const CreateTradeBodySchema = z.object({
  creatorPlayerId: z.string().min(1),
  offerGood: GoodsIdSchema,
  offerAmount: z.number().int().min(1).max(10_000),
  requestGood: GoodsIdSchema,
  requestAmount: z.number().int().min(1).max(10_000),
});

const AcceptTradeBodySchema = z.object({
  buyerPlayerId: z.string().min(1),
});

const CancelTradeBodySchema = z.object({
  playerId: z.string().min(1),
});

const CreateGuildBodySchema = z.object({
  founderPlayerId: z.string().min(1),
  name: z.string().min(2).max(48),
  motto: z.string().max(160).default(''),
});

const GuildPlayerBodySchema = z.object({
  playerId: z.string().min(1),
});

const GuildMessageBodySchema = z.object({
  playerId: z.string().min(1),
  body: z.string().min(1).max(500),
});

const BuildWonderBodySchema = z.object({
  ownerPlayerId: z.string().min(1),
  defId: z.string().min(1),
});

const ContributeWonderBodySchema = z.object({
  contributorPlayerId: z.string().min(1),
  points: z.number().int().min(1).max(100),
});

const StartBattleBodySchema = z.object({
  playerId: z.string().min(1),
  sectorId: z.string().min(1),
  squad: z.array(UnitTypeSchema).max(8).optional(),
});

const ForecastBattleBodySchema = z.object({
  playerId: z.string().min(1),
  sectorId: z.string().min(1),
  squad: z.array(UnitTypeSchema).max(8).optional(),
});

const RunAutoBattleBodySchema = z.object({
  playerId: z.string().min(1),
  sectorId: z.string().min(1),
  seed: z.number().int().optional(),
});

const BattleActionBodySchema = z.object({
  action: BattleActionSchema,
});

export interface TataraServerInstance {
  app: FastifyInstance;
  db: TataraDatabase;
}

export async function buildServer(
  options: BuildServerOptions = {},
): Promise<TataraServerInstance> {
  const registry = options.registry ?? DEFAULT_GAME_DATA;
  const nowFn = options.nowFn ?? (() => Date.now());
  const db = new TataraDatabase(options.dbPath ?? ':memory:');

  if ((options.autoSeedDefaultWorld ?? true) && db.listWorlds().length === 0) {
    seedWorld(
      db,
      {
        worldId: 'default',
        worldName: 'Tatara Valley',
        humanPlayerName: 'Founder',
        humanCityName: 'Hearthstone',
        includeDefaultNeighbors: true,
        nowMs: nowFn(),
      },
      registry,
    );
  }

  const app = Fastify({ logger: options.logger ?? false });
  await app.register(cors, { origin: true });

  // === HEALTH & STATIC GAME DATA ===

  app.get('/api/health', async () => {
    const worlds = db.listWorlds();
    return {
      ok: true,
      game: 'Tatara: Ages of Making',
      worldsCount: worlds.length,
    };
  });

  app.get('/api/game-data', async () => ({
    eras: ERAS,
    buildings: BUILDINGS,
    technologies: TECHNOLOGIES,
    personas: PERSONAS,
    wonders: WONDERS,
    units: UNITS,
    campaignSectors: CAMPAIGN_SECTORS,
  }));

  // === WORLDS ===

  app.get('/api/worlds', async () => ({
    worlds: db.listWorlds(),
  }));

  app.post('/api/worlds', async (req, reply) => {
    const parsed = CreateWorldBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
    }
    const nowMs = nowFn();
    const seeded = seedWorld(db, { ...parsed.data, nowMs }, registry);
    const world = db.getWorld(seeded.worldId);
    const players = db.listPlayersInWorld(seeded.worldId).map((p) => ({
      id: p.id,
      name: p.name,
      cityName: p.state.city.name,
      controller: p.controller,
      era: p.era,
      score: p.score,
      apiToken: p.controller === 'human' || p.controller === 'external_harness' ? p.apiToken : undefined,
    }));
    return reply.status(201).send({ ok: true, world, players });
  });

  app.get<{ Params: { worldId: string } }>(
    '/api/worlds/:worldId/leaderboard',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const players = db.listPlayersInWorld(world.id);
      return {
        world,
        leaderboard: players.map((p, idx) => ({
          rank: idx + 1,
          playerId: p.id,
          name: p.name,
          cityName: p.state.city.name,
          controller: p.controller,
          personaId: p.personaId,
          llmModel: p.llmModel,
          era: p.era,
          eraName: registry.getEra(p.era).name,
          score: p.score,
          unlockedTechsCount: p.state.research.unlockedTechs.length,
          buildingsCount: p.state.city.buildings.length,
          unlockedPlotsCount: p.state.city.unlockedPlots.length,
        })),
      };
    },
  );

  app.get<{ Params: { worldId: string }; Querystring: { limit?: string } }>(
    '/api/worlds/:worldId/feed',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));
      return { worldId: world.id, events: db.listFeedEvents(world.id, limit) };
    },
  );

  app.get<{ Params: { worldId: string }; Querystring: { limit?: string } }>(
    '/api/worlds/:worldId/telemetry',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));
      return {
        worldId: world.id,
        summary: db.getTelemetrySummary(world.id),
        recentDecisions: db.listRecentDecisionLogs(world.id, limit),
      };
    },
  );

  app.post<{ Params: { worldId: string } }>('/api/worlds/:worldId/players', async (req, reply) => {
    const world = db.getWorld(req.params.worldId);
    if (!world) {
      return reply.status(404).send({ ok: false, error: 'World not found.' });
    }
    const parsed = CreatePlayerBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
    }
    const body = parsed.data;
    if (body.controller === 'llm_local' && !body.llmConfig?.model) {
      return reply
        .status(400)
        .send({ ok: false, error: 'llmConfig.model is required for llm_local players.' });
    }
    const nowMs = db.getWorldNowMs(world.id, nowFn());
    const playerId = body.id ?? `p_${randomBytes(4).toString('hex')}`;
    const starter = createStarterPlayer(
      {
        id: playerId,
        name: body.name,
        cityName: body.cityName,
        controller: body.controller,
        personaId: body.personaId,
        llmConfig: body.llmConfig,
        nowMs,
      },
      registry,
    );
    const apiToken =
      body.controller === 'human' || body.controller === 'external_harness'
        ? generateApiToken()
        : null;
    db.upsertPlayer(world.id, starter, { apiToken, nextWakeAtMs: nowMs, nowMs });

    return reply.status(201).send({
      ok: true,
      playerId: starter.id,
      apiToken,
      player: starter,
    });
  });

  app.post<{ Params: { worldId: string } }>('/api/worlds/:worldId/tick', async (req, reply) => {
    const world = db.getWorld(req.params.worldId);
    if (!world) {
      return reply.status(404).send({ ok: false, error: 'World not found.' });
    }
    const parsed = TickWorldBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
    }
    const body = parsed.data;
    if (body.advanceMinutes > 0) {
      db.advanceWorldSimTime(world.id, Math.round(body.advanceMinutes * 60_000));
    }
    const nowMs = db.getWorldNowMs(world.id, nowFn());
    const sweepOpts: CommunitySweepOptions = {
      forceAll: body.forceAll,
      maxActionsPerTurn: body.maxActionsPerTurn,
      fallbackToUtilityAI: body.fallbackToUtilityAI,
      fetchImpl: options.fetchImpl,
    };
    const report = await runCommunitySweep(db, world.id, nowMs, sweepOpts, registry);
    return { ok: true, report };
  });

  // === PLAYER STATE, SEMANTIC OBSERVATIONS & COMMANDS ===

  function checkPlayerWriteAuth(
    record: ReturnType<TataraDatabase['getPlayerRecord']>,
    authHeader: string | undefined,
  ): boolean {
    if (!record) return false;
    // External harnesses must supply their Bearer token when one is assigned
    if (record.controller === 'external_harness' && record.apiToken) {
      const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      return token === record.apiToken;
    }
    return true;
  }

  app.get<{ Params: { playerId: string } }>('/api/players/:playerId/state', async (req, reply) => {
    const record = db.getPlayerRecord(req.params.playerId);
    if (!record) {
      return reply.status(404).send({ ok: false, error: 'Player not found.' });
    }
    const nowMs = db.getWorldNowMs(record.worldId, nowFn());
    const { research, nextRpInSec } = applyLazyResearchRegen(record.state.research, nowMs);
    return {
      worldId: record.worldId,
      nowMs,
      nextRpInSec,
      state: { ...record.state, research },
    };
  });

  app.get<{ Params: { playerId: string } }>('/api/players/:playerId/visit', async (req, reply) => {
    const record = db.getPlayerRecord(req.params.playerId);
    if (!record) {
      return reply.status(404).send({ ok: false, error: 'Player not found.' });
    }
    const nowMs = db.getWorldNowMs(record.worldId, nowFn());
    const { research } = applyLazyResearchRegen(record.state.research, nowMs);
    const hydratedState = { ...record.state, research };
    const observation = buildSemanticObservation(hydratedState, nowMs, registry, {
      compactActions: true,
    });
    return {
      worldId: record.worldId,
      nowMs,
      player: {
        id: record.id,
        name: record.name,
        cityName: hydratedState.city.name,
        controller: record.controller,
        personaId: record.personaId,
        era: hydratedState.era,
        eraName: registry.getEra(hydratedState.era).name,
        score: hydratedState.score,
      },
      state: hydratedState,
      observation,
    };
  });

  // === SOCIAL ECONOMY: NEIGHBOR AID & GOODS TRADE MARKET ===

  app.get<{ Params: { worldId: string; viewerId: string } }>(
    '/api/worlds/:worldId/neighbors/:viewerId',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const viewer = db.getPlayerRecord(req.params.viewerId);
      if (!viewer || viewer.worldId !== world.id) {
        return reply.status(404).send({ ok: false, error: 'Viewer player not found in world.' });
      }
      const nowMs = db.getWorldNowMs(world.id, nowFn());
      const players = db.listPlayersInWorld(world.id);
      const aidByTarget = new Map(
        db.listNeighborAidsFrom(world.id, viewer.id).map((a) => [a.toPlayerId, a]),
      );

      const neighbors = players
        .filter((p) => p.id !== viewer.id)
        .map((p) => {
          const aid = aidByTarget.get(p.id);
          const elapsedMs = aid ? nowMs - aid.lastAidedAtMs : Number.POSITIVE_INFINITY;
          const canAid = !aid || elapsedMs >= AID_COOLDOWN_MS;
          const nextAidInSec = canAid
            ? 0
            : Math.max(1, Math.ceil((AID_COOLDOWN_MS - elapsedMs) / 1000));
          return {
            playerId: p.id,
            name: p.name,
            cityName: p.state.city.name,
            controller: p.controller,
            personaId: p.personaId,
            llmModel: p.llmModel,
            era: p.era,
            eraName: registry.getEra(p.era).name,
            score: p.score,
            canAid,
            nextAidInSec,
            lastAidType: aid ? aid.aidType : null,
            lastAidedBuilding: aid ? aid.targetBuildingName : null,
          };
        });

      return { worldId: world.id, neighbors };
    },
  );

  app.post<{ Params: { worldId: string } }>('/api/worlds/:worldId/aid', async (req, reply) => {
    const world = db.getWorld(req.params.worldId);
    if (!world) {
      return reply.status(404).send({ ok: false, error: 'World not found.' });
    }
    const parsed = AidNeighborBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
    }
    const aider = db.getPlayerRecord(parsed.data.fromPlayerId);
    if (!aider || aider.worldId !== world.id) {
      return reply.status(404).send({ ok: false, error: 'Aiding player not found in world.' });
    }
    if (!checkPlayerWriteAuth(aider, req.headers.authorization)) {
      return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
    }

    const nowMs = db.getWorldNowMs(world.id, nowFn());
    const result = performNeighborAid(
      db,
      world.id,
      parsed.data.fromPlayerId,
      parsed.data.toPlayerId,
      nowMs,
      registry,
    );
    if (!result.ok) {
      return reply.status(result.status).send({
        ok: false,
        error: result.error,
        nextAidInSec: result.nextAidInSec,
      });
    }
    return result;
  });

  app.get<{ Params: { worldId: string }; Querystring: { status?: string } }>(
    '/api/worlds/:worldId/trades',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const statusParam = req.query.status;
      const statusFilter: TradeOfferStatus | undefined =
        statusParam === 'open' || statusParam === 'accepted' || statusParam === 'cancelled'
          ? statusParam
          : undefined;
      return {
        worldId: world.id,
        offers: db.listTradeOffers(world.id, statusFilter),
      };
    },
  );

  app.post<{ Params: { worldId: string } }>('/api/worlds/:worldId/trades', async (req, reply) => {
    const world = db.getWorld(req.params.worldId);
    if (!world) {
      return reply.status(404).send({ ok: false, error: 'World not found.' });
    }
    const parsed = CreateTradeBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
    }
    const creator = db.getPlayerRecord(parsed.data.creatorPlayerId);
    if (!creator || creator.worldId !== world.id) {
      return reply.status(404).send({ ok: false, error: 'Creator player not found in world.' });
    }
    if (!checkPlayerWriteAuth(creator, req.headers.authorization)) {
      return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
    }

    const nowMs = db.getWorldNowMs(world.id, nowFn());
    const result = createTradeOfferForPlayer(
      db,
      world.id,
      parsed.data.creatorPlayerId,
      parsed.data.offerGood,
      parsed.data.offerAmount,
      parsed.data.requestGood,
      parsed.data.requestAmount,
      nowMs,
      registry,
    );
    if (!result.ok) {
      return reply.status(result.status).send({ ok: false, error: result.error });
    }
    return reply.status(201).send(result);
  });

  app.post<{ Params: { worldId: string; tradeId: string } }>(
    '/api/worlds/:worldId/trades/:tradeId/accept',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const parsed = AcceptTradeBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
      }
      const buyer = db.getPlayerRecord(parsed.data.buyerPlayerId);
      if (!buyer || buyer.worldId !== world.id) {
        return reply.status(404).send({ ok: false, error: 'Buyer player not found in world.' });
      }
      if (!checkPlayerWriteAuth(buyer, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const nowMs = db.getWorldNowMs(world.id, nowFn());
      const result = acceptTradeOfferForPlayer(
        db,
        world.id,
        req.params.tradeId,
        parsed.data.buyerPlayerId,
        nowMs,
        registry,
      );
      if (!result.ok) {
        return reply.status(result.status).send({ ok: false, error: result.error });
      }
      return result;
    },
  );

  app.delete<{ Params: { worldId: string; tradeId: string }; Querystring: { playerId?: string } }>(
    '/api/worlds/:worldId/trades/:tradeId',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const rawPlayerId =
        req.query.playerId ??
        (req.body && typeof req.body === 'object'
          ? (req.body as { playerId?: unknown }).playerId
          : undefined);
      const parsed = CancelTradeBodySchema.safeParse({ playerId: rawPlayerId });
      if (!parsed.success) {
        return reply.status(400).send({ ok: false, error: 'playerId is required.' });
      }
      const player = db.getPlayerRecord(parsed.data.playerId);
      if (!player || player.worldId !== world.id) {
        return reply.status(404).send({ ok: false, error: 'Player not found in world.' });
      }
      if (!checkPlayerWriteAuth(player, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const nowMs = db.getWorldNowMs(world.id, nowFn());
      const result = cancelTradeOfferForPlayer(
        db,
        world.id,
        req.params.tradeId,
        parsed.data.playerId,
        nowMs,
        registry,
      );
      if (!result.ok) {
        return reply.status(result.status).send({ ok: false, error: result.error });
      }
      return result;
    },
  );

  // === PHASE 5: GUILDS ===

  app.get<{ Params: { worldId: string } }>('/api/worlds/:worldId/guilds', async (req, reply) => {
    const world = db.getWorld(req.params.worldId);
    if (!world) {
      return reply.status(404).send({ ok: false, error: 'World not found.' });
    }
    return { worldId: world.id, guilds: db.listGuilds(world.id, registry) };
  });

  app.post<{ Params: { worldId: string } }>('/api/worlds/:worldId/guilds', async (req, reply) => {
    const world = db.getWorld(req.params.worldId);
    if (!world) {
      return reply.status(404).send({ ok: false, error: 'World not found.' });
    }
    const parsed = CreateGuildBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
    }
    const founder = db.getPlayerRecord(parsed.data.founderPlayerId);
    if (!founder || founder.worldId !== world.id) {
      return reply.status(404).send({ ok: false, error: 'Founder player not found in world.' });
    }
    if (!checkPlayerWriteAuth(founder, req.headers.authorization)) {
      return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
    }

    const nowMs = db.getWorldNowMs(world.id, nowFn());
    const res = createGuildForPlayer(
      db,
      world.id,
      parsed.data.founderPlayerId,
      parsed.data.name,
      parsed.data.motto,
      nowMs,
      registry,
    );
    if (!res.ok) {
      return reply.status(res.status).send({ ok: false, error: res.error });
    }
    return reply.status(201).send(res);
  });

  app.post<{ Params: { worldId: string; guildId: string } }>(
    '/api/worlds/:worldId/guilds/:guildId/join',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const parsed = GuildPlayerBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
      }
      const player = db.getPlayerRecord(parsed.data.playerId);
      if (!player || player.worldId !== world.id) {
        return reply.status(404).send({ ok: false, error: 'Player not found in world.' });
      }
      if (!checkPlayerWriteAuth(player, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const nowMs = db.getWorldNowMs(world.id, nowFn());
      const res = joinGuildForPlayer(
        db,
        world.id,
        req.params.guildId,
        parsed.data.playerId,
        nowMs,
        registry,
      );
      if (!res.ok) {
        return reply.status(res.status).send({ ok: false, error: res.error });
      }
      return res;
    },
  );

  app.post<{ Params: { worldId: string; guildId: string } }>(
    '/api/worlds/:worldId/guilds/:guildId/leave',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const parsed = GuildPlayerBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
      }
      const player = db.getPlayerRecord(parsed.data.playerId);
      if (!player || player.worldId !== world.id) {
        return reply.status(404).send({ ok: false, error: 'Player not found in world.' });
      }
      if (!checkPlayerWriteAuth(player, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const res = leaveGuildForPlayer(
        db,
        world.id,
        req.params.guildId,
        parsed.data.playerId,
        registry,
      );
      if (!res.ok) {
        return reply.status(res.status).send({ ok: false, error: res.error });
      }
      return res;
    },
  );

  app.post<{ Params: { worldId: string; guildId: string } }>(
    '/api/worlds/:worldId/guilds/:guildId/messages',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const parsed = GuildMessageBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
      }
      const player = db.getPlayerRecord(parsed.data.playerId);
      if (!player || player.worldId !== world.id) {
        return reply.status(404).send({ ok: false, error: 'Player not found in world.' });
      }
      if (!checkPlayerWriteAuth(player, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const nowMs = db.getWorldNowMs(world.id, nowFn());
      const res = postGuildMessageForPlayer(
        db,
        world.id,
        req.params.guildId,
        parsed.data.playerId,
        parsed.data.body,
        nowMs,
        registry,
      );
      if (!res.ok) {
        return reply.status(res.status).send({ ok: false, error: res.error });
      }
      return reply.status(201).send(res);
    },
  );

  // === PHASE 5: COOPERATIVE WONDERS (GREAT BUILDINGS) ===

  app.get<{ Params: { worldId: string } }>('/api/worlds/:worldId/wonders', async (req, reply) => {
    const world = db.getWorld(req.params.worldId);
    if (!world) {
      return reply.status(404).send({ ok: false, error: 'World not found.' });
    }
    return {
      worldId: world.id,
      wonders: db.listWonders(world.id, registry),
      wonderDefs: registry.wondersOrdered,
    };
  });

  app.post<{ Params: { worldId: string } }>('/api/worlds/:worldId/wonders', async (req, reply) => {
    const world = db.getWorld(req.params.worldId);
    if (!world) {
      return reply.status(404).send({ ok: false, error: 'World not found.' });
    }
    const parsed = BuildWonderBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
    }
    const owner = db.getPlayerRecord(parsed.data.ownerPlayerId);
    if (!owner || owner.worldId !== world.id) {
      return reply.status(404).send({ ok: false, error: 'Owner player not found in world.' });
    }
    if (!checkPlayerWriteAuth(owner, req.headers.authorization)) {
      return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
    }

    const nowMs = db.getWorldNowMs(world.id, nowFn());
    const res = buildWonderForPlayer(
      db,
      world.id,
      parsed.data.ownerPlayerId,
      parsed.data.defId,
      nowMs,
      registry,
    );
    if (!res.ok) {
      return reply.status(res.status).send({ ok: false, error: res.error });
    }
    return reply.status(201).send(res);
  });

  app.post<{ Params: { worldId: string; wonderId: string } }>(
    '/api/worlds/:worldId/wonders/:wonderId/contribute',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const parsed = ContributeWonderBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
      }
      const contributor = db.getPlayerRecord(parsed.data.contributorPlayerId);
      if (!contributor || contributor.worldId !== world.id) {
        return reply.status(404).send({ ok: false, error: 'Contributor player not found in world.' });
      }
      if (!checkPlayerWriteAuth(contributor, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const nowMs = db.getWorldNowMs(world.id, nowFn());
      const res = contributeToWonder(
        db,
        world.id,
        req.params.wonderId,
        parsed.data.contributorPlayerId,
        parsed.data.points,
        nowMs,
        registry,
      );
      if (!res.ok) {
        return reply.status(res.status).send({ ok: false, error: res.error });
      }
      return res;
    },
  );

  // === PHASE 5: CAMPAIGN MAP & ACCESSIBLE TACTICAL COMBAT ===

  app.get<{ Params: { worldId: string; playerId: string } }>(
    '/api/worlds/:worldId/campaign/:playerId',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const player = db.getPlayerRecord(req.params.playerId);
      if (!player || player.worldId !== world.id) {
        return reply.status(404).send({ ok: false, error: 'Player not found in world.' });
      }
      const campaign = getCampaignForPlayer(db, world.id, player.id, registry);
      return { worldId: world.id, ...campaign };
    },
  );

  app.post<{ Params: { worldId: string } }>(
    '/api/worlds/:worldId/battles/forecast',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const parsed = ForecastBattleBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
      }
      const res = forecastBattleForPlayer(
        db,
        world.id,
        parsed.data.playerId,
        parsed.data.sectorId,
        parsed.data.squad,
        registry,
      );
      if (!res.ok) {
        return reply.status(res.status).send({ ok: false, error: res.error });
      }
      return res;
    },
  );

  app.post<{ Params: { worldId: string } }>(
    '/api/worlds/:worldId/battles/auto-battle',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const parsed = RunAutoBattleBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
      }
      const player = db.getPlayerRecord(parsed.data.playerId);
      if (!player || player.worldId !== world.id) {
        return reply.status(404).send({ ok: false, error: 'Player not found in world.' });
      }
      if (!checkPlayerWriteAuth(player, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const nowMs = db.getWorldNowMs(world.id, nowFn());
      const res = runAutoBattleForPlayer(
        db,
        world.id,
        parsed.data.playerId,
        parsed.data.sectorId,
        nowMs,
        parsed.data.seed,
        registry,
      );
      if (!res.ok) {
        return reply.status(res.status).send({ ok: false, error: res.error });
      }
      return res;
    },
  );

  app.post<{ Params: { worldId: string } }>(
    '/api/worlds/:worldId/battles/start',
    async (req, reply) => {
      const world = db.getWorld(req.params.worldId);
      if (!world) {
        return reply.status(404).send({ ok: false, error: 'World not found.' });
      }
      const parsed = StartBattleBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
      }
      const player = db.getPlayerRecord(parsed.data.playerId);
      if (!player || player.worldId !== world.id) {
        return reply.status(404).send({ ok: false, error: 'Player not found in world.' });
      }
      if (!checkPlayerWriteAuth(player, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const nowMs = db.getWorldNowMs(world.id, nowFn());
      const res = startBattleForPlayer(
        db,
        world.id,
        parsed.data.playerId,
        parsed.data.sectorId,
        nowMs,
        parsed.data.squad,
        registry,
      );
      if (!res.ok) {
        return reply.status(res.status).send({ ok: false, error: res.error });
      }
      return reply.status(201).send(res);
    },
  );

  app.post<{ Params: { battleId: string } }>(
    '/api/battles/:battleId/action',
    async (req, reply) => {
      const rec = db.getBattle(req.params.battleId);
      if (!rec) {
        return reply.status(404).send({ ok: false, error: 'Battle not found.' });
      }
      const player = db.getPlayerRecord(rec.playerId);
      if (!checkPlayerWriteAuth(player, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }
      const parsed = BattleActionBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
      }

      const nowMs = db.getWorldNowMs(rec.worldId, nowFn());
      const res = performBattleAction(db, rec.id, parsed.data.action, nowMs, registry);
      if (!res.ok) {
        return reply.status(res.status).send({ ok: false, error: res.error });
      }
      return res;
    },
  );

  app.post<{ Params: { battleId: string } }>(
    '/api/battles/:battleId/auto-resolve',
    async (req, reply) => {
      const rec = db.getBattle(req.params.battleId);
      if (!rec) {
        return reply.status(404).send({ ok: false, error: 'Battle not found.' });
      }
      const player = db.getPlayerRecord(rec.playerId);
      if (!checkPlayerWriteAuth(player, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const nowMs = db.getWorldNowMs(rec.worldId, nowFn());
      const res = performBattleAutoResolve(db, rec.id, nowMs, registry);
      if (!res.ok) {
        return reply.status(res.status).send({ ok: false, error: res.error });
      }
      return res;
    },
  );

  app.post<{ Params: { battleId: string } }>(
    '/api/battles/:battleId/retreat',
    async (req, reply) => {
      const rec = db.getBattle(req.params.battleId);
      if (!rec) {
        return reply.status(404).send({ ok: false, error: 'Battle not found.' });
      }
      const player = db.getPlayerRecord(rec.playerId);
      if (!checkPlayerWriteAuth(player, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const nowMs = db.getWorldNowMs(rec.worldId, nowFn());
      const res = performBattleRetreat(db, rec.id, nowMs, registry);
      if (!res.ok) {
        return reply.status(res.status).send({ ok: false, error: res.error });
      }
      return res;
    },
  );

  app.get<{
    Params: { playerId: string };
    Querystring: { format?: string; compact?: string; maxSlots?: string };
  }>('/api/players/:playerId/observation', async (req, reply) => {
    const record = db.getPlayerRecord(req.params.playerId);
    if (!record) {
      return reply.status(404).send({ ok: false, error: 'Player not found.' });
    }
    const nowMs = db.getWorldNowMs(record.worldId, nowFn());
    const compactActions = req.query.compact !== 'false';
    const maxSlotsPerBuilding = Math.min(5, Math.max(1, Number(req.query.maxSlots ?? 1)));
    const obs = buildSemanticObservation(record.state, nowMs, registry, {
      compactActions,
      maxSlotsPerBuilding,
    });

    if (req.query.format === 'llm') {
      return reply.type('text/markdown; charset=utf-8').send(formatObservationForLLM(obs));
    }
    return { ok: true, observation: obs };
  });

  app.get<{
    Params: { playerId: string; defId: string };
    Querystring: { limit?: string };
  }>('/api/players/:playerId/placement-candidates/:defId', async (req, reply) => {
    const record = db.getPlayerRecord(req.params.playerId);
    if (!record) {
      return reply.status(404).send({ ok: false, error: 'Player not found.' });
    }
    const def = registry.buildings.get(req.params.defId);
    if (!def) {
      return reply.status(404).send({ ok: false, error: `Unknown building: ${req.params.defId}` });
    }
    const limit = Math.min(12, Math.max(1, Number(req.query.limit ?? 5)));
    const candidates = findPlacementCandidates(record.state.city, registry, def, limit);
    return { ok: true, defId: def.id, buildingName: def.name, candidates };
  });

  app.post<{ Params: { playerId: string } }>(
    '/api/players/:playerId/commands',
    async (req, reply) => {
      const record = db.getPlayerRecord(req.params.playerId);
      if (!record) {
        return reply.status(404).send({ ok: false, error: 'Player not found.' });
      }
      if (!checkPlayerWriteAuth(record, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const parsed = GameCommandSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ ok: false, error: parsed.error.flatten() });
      }
      const nowMs = db.getWorldNowMs(record.worldId, nowFn());
      const result = executeCommand(record.state, parsed.data, nowMs, registry);
      if (!result.ok) {
        return reply.status(400).send(result);
      }

      db.upsertPlayer(record.worldId, result.state, { nowMs });
      if (result.events.length > 0) {
        db.insertEvents(record.worldId, result.events);
      }

      const observation = buildSemanticObservation(result.state, nowMs, registry, {
        compactActions: true,
      });

      return {
        ok: true,
        state: result.state,
        events: result.events,
        observation,
      };
    },
  );

  /**
   * High-level endpoint for external local LLM harnesses: submit { actionId, reasoning, notes }
   * instead of constructing raw coordinate commands.
   */
  app.post<{ Params: { playerId: string } }>(
    '/api/players/:playerId/llm-decision',
    async (req, reply) => {
      const record = db.getPlayerRecord(req.params.playerId);
      if (!record) {
        return reply.status(404).send({ ok: false, error: 'Player not found.' });
      }
      if (!checkPlayerWriteAuth(record, req.headers.authorization)) {
        return reply.status(401).send({ ok: false, error: 'Invalid or missing Bearer token.' });
      }

      const parsedChoice = LLMActionChoiceSchema.safeParse(req.body);
      if (!parsedChoice.success) {
        return reply.status(400).send({ ok: false, error: parsedChoice.error.flatten() });
      }

      const nowMs = db.getWorldNowMs(record.worldId, nowFn());
      const obs = buildSemanticObservation(record.state, nowMs, registry, { compactActions: true });
      const resolved = resolveLLMActionChoice(obs, parsedChoice.data);
      if (!resolved.ok) {
        db.insertDecisionLog({
          worldId: record.worldId,
          playerId: record.id,
          controller: record.controller,
          model: record.llmModel ?? 'external_harness',
          promptChars: 0,
          responseChars: JSON.stringify(req.body ?? '').length,
          latencyMs: 0,
          actionId: parsedChoice.data.actionId,
          valid: false,
          fallbackUsed: false,
          error: resolved.error,
          reasoning: parsedChoice.data.reasoning ?? null,
          timestampMs: nowMs,
        });
        return reply.status(400).send({ ok: false, error: resolved.error });
      }

      let current = record.state;
      const allEvents = [];

      if (resolved.notesCommand) {
        const notesRes = executeCommand(current, resolved.notesCommand, nowMs, registry);
        if (notesRes.ok) {
          current = notesRes.state;
          allEvents.push(...notesRes.events);
        }
      }

      if (!resolved.wait) {
        const exec = executeCommand(current, resolved.action.command, nowMs, registry);
        if (!exec.ok) {
          return reply.status(400).send(exec);
        }
        current = exec.state;
        allEvents.push(...exec.events);
      }

      db.upsertPlayer(record.worldId, current, { nowMs });
      if (allEvents.length > 0) {
        db.insertEvents(record.worldId, allEvents);
      }
      db.insertDecisionLog({
        worldId: record.worldId,
        playerId: record.id,
        controller: record.controller,
        model: record.llmModel ?? 'external_harness',
        promptChars: 0,
        responseChars: JSON.stringify(req.body ?? '').length,
        latencyMs: 0,
        actionId: resolved.wait ? 'wait' : resolved.action.actionId,
        valid: true,
        fallbackUsed: false,
        error: null,
        reasoning: parsedChoice.data.reasoning ?? null,
        timestampMs: nowMs,
      });

      const nextObs = buildSemanticObservation(current, nowMs, registry, { compactActions: true });
      return {
        ok: true,
        waited: resolved.wait,
        events: allEvents,
        observation: nextObs,
      };
    },
  );

  // Optional background scheduler (low-OPEX periodic micro-sweep)
  let schedulerTimer: NodeJS.Timeout | null = null;
  if (options.schedulerIntervalMs && options.schedulerIntervalMs > 0) {
    schedulerTimer = setInterval(async () => {
      for (const world of db.listWorlds()) {
        const nowMs = db.getWorldNowMs(world.id, nowFn());
        await runCommunitySweep(db, world.id, nowMs, { fetchImpl: options.fetchImpl }, registry);
      }
    }, options.schedulerIntervalMs);
    schedulerTimer.unref();
  }

  app.addHook('onClose', async () => {
    if (schedulerTimer) clearInterval(schedulerTimer);
    db.close();
  });

  return { app, db };
}
