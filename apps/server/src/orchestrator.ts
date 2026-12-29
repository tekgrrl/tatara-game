import { randomBytes } from 'node:crypto';
import type { DomainEvent, GoodsId, PlayerState } from '@tatara/contracts';
import { DEFAULT_GAME_DATA, PERSONAS, type GameDataRegistry } from '@tatara/game-data';
import {
  AID_COOLDOWN_MS,
  buildSemanticObservation,
  createRng,
  createStarterPlayer,
  executeCommand,
  renderPersonaDialogue,
  runUtilityAgentTurn,
  type SeededRng,
} from '@tatara/sim-core';
import type { PlayerRecord, TataraDatabase } from './db.js';
import { requestLocalLLMDecision, type LocalLLMConfig } from './llm-adapter.js';
import {
  acceptTradeOfferForPlayer,
  createTradeOfferForPlayer,
  performNeighborAid,
} from './social-service.js';
import {
  contributeToWonder,
  postGuildMessageForPlayer,
} from './phase5-service.js';

const CORE_MARKET_GOODS: readonly GoodsId[] = ['lumber', 'stone', 'dye', 'copper', 'clay'];

export interface SeedWorldOptions {
  worldId?: string;
  worldName?: string;
  humanPlayerName?: string;
  humanCityName?: string;
  includeDefaultNeighbors?: boolean;
  nowMs?: number;
}

export function generateApiToken(): string {
  return `tat_${randomBytes(18).toString('hex')}`;
}

export function seedWorld(
  db: TataraDatabase,
  options: SeedWorldOptions = {},
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): { worldId: string; humanPlayerId: string | null; neighborIds: string[] } {
  const nowMs = options.nowMs ?? Date.now();
  const worldId = options.worldId ?? `world_${randomBytes(4).toString('hex')}`;
  const worldName = options.worldName ?? 'Tatara Valley';

  if (!db.getWorld(worldId)) {
    db.createWorld(worldId, worldName, nowMs);
  }

  let humanPlayerId: string | null = null;
  if (options.humanPlayerName) {
    humanPlayerId = `player_human_${randomBytes(4).toString('hex')}`;
    const human = createStarterPlayer(
      {
        id: humanPlayerId,
        name: options.humanPlayerName,
        cityName: options.humanCityName ?? `${options.humanPlayerName}'s Hearth`,
        controller: 'human',
        nowMs,
      },
      registry,
    );
    db.upsertPlayer(worldId, human, { apiToken: generateApiToken(), nowMs });
  }

  const neighborIds: string[] = [];
  if (options.includeDefaultNeighbors ?? true) {
    PERSONAS.forEach((persona, idx) => {
      const npcId = `npc_${worldId}_${persona.id}`;
      const npc = createStarterPlayer(
        {
          id: npcId,
          name: persona.name,
          cityName: `${persona.name}'s Valley`,
          controller: 'utility_ai',
          personaId: persona.id,
          nowMs,
        },
        registry,
      );
      // Stagger initial wake times across 15..35 minutes so humans have a fair orientation grace window
      db.upsertPlayer(worldId, npc, {
        nextWakeAtMs: nowMs + (15 + idx * 5) * 60_000,
        nowMs,
      });
      neighborIds.push(npcId);
    });

    // Seed 3 fair open neighbor trade offers so the market is immediately alive
    const seedRng = createRng((nowMs & 0xffffffff) ^ 0x5eed);
    const seedOffers: Array<{
      personaId: string;
      offerGood: GoodsId;
      offerAmount: number;
      requestGood: GoodsId;
      requestAmount: number;
    }> = [
      {
        personaId: 'maren_artisan',
        offerGood: 'copper',
        offerAmount: 5,
        requestGood: 'lumber',
        requestAmount: 5,
      },
      {
        personaId: 'elena_scholar',
        offerGood: 'dye',
        offerAmount: 5,
        requestGood: 'stone',
        requestAmount: 5,
      },
      {
        personaId: 'tomas_casual',
        offerGood: 'clay',
        offerAmount: 5,
        requestGood: 'lumber',
        requestAmount: 5,
      },
    ];

    for (const s of seedOffers) {
      const creatorId = `npc_${worldId}_${s.personaId}`;
      createTradeOfferForPlayer(
        db,
        worldId,
        creatorId,
        s.offerGood,
        s.offerAmount,
        s.requestGood,
        s.requestAmount,
        nowMs,
        registry,
        seedRng,
      );
    }

    // Seed 2 living Guilds: The Iron Hearth (Maren & Kenji) and Chronicle Keepers (Elena & Soren)
    const marenId = `npc_${worldId}_maren_artisan`;
    const kenjiId = `npc_${worldId}_kenji_builder`;
    const elenaId = `npc_${worldId}_elena_scholar`;
    const sorenId = `npc_${worldId}_soren_harmonizer`;

    const ironHearthId = `guild_${worldId}_iron_hearth`;
    db.createGuild(
      ironHearthId,
      worldId,
      'The Iron Hearth',
      'Forged in unity, strengthened by craft.',
      marenId,
      nowMs,
    );
    db.addGuildMember(ironHearthId, worldId, marenId, 'founder', nowMs);
    db.addGuildMember(ironHearthId, worldId, kenjiId, 'member', nowMs);
    db.insertGuildMessage(
      `gmsg_seed_${worldId}_1`,
      ironHearthId,
      worldId,
      marenId,
      'Welcome to The Iron Hearth! Pitch in on our Grand Tatara Monument whenever you have spare RP.',
      nowMs,
    );

    const keepersId = `guild_${worldId}_chronicle_keepers`;
    db.createGuild(
      keepersId,
      worldId,
      'Chronicle Keepers',
      'Knowledge shared lifts every hearth.',
      elenaId,
      nowMs,
    );
    db.addGuildMember(keepersId, worldId, elenaId, 'founder', nowMs);
    db.addGuildMember(keepersId, worldId, sorenId, 'member', nowMs);
    db.insertGuildMessage(
      `gmsg_seed_${worldId}_2`,
      keepersId,
      worldId,
      elenaId,
      'The Chronicle Keepers welcome scholars and harmonious builders alike!',
      nowMs,
    );

    // Seed 1 active Level 1 Grand Tatara Monument in Maren's city (4/15 RP invested)
    const grandTataraDef = registry.getWonder('grand_tatara');
    if (grandTataraDef) {
      const wonderId = `wnd_${worldId}_maren_grand_tatara`;
      db.createWonder(
        wonderId,
        worldId,
        marenId,
        grandTataraDef.id,
        grandTataraDef.baseRequiredRp,
        nowMs,
        registry,
      );
      db.addWonderContribution(wonderId, marenId, 4);
    }
  }

  return { worldId, humanPlayerId, neighborIds };
}

export interface CommunitySweepOptions {
  /** Process all emulated players regardless of nextWakeAtMs (great for dev ticks & benchmarks). */
  forceAll?: boolean;
  /** Maximum actions an agent may execute in one sweep turn. Default: 4. */
  maxActionsPerTurn?: number;
  /** If a local LLM endpoint is unreachable or outputs invalid JSON, fall back to utility-AI. Default: true. */
  fallbackToUtilityAI?: boolean;
  /** Default OpenAI-compatible endpoint if a player's llmConfig omits it. */
  defaultLLMEndpoint?: string;
  /** Injectable fetch for testing local LLM integration deterministically. */
  fetchImpl?: typeof fetch;
  /** Deterministic RNG seed. */
  seed?: number;
}

export interface SweepReport {
  worldId: string;
  nowMs: number;
  playersProcessed: number;
  actionsExecuted: number;
  llmCalls: number;
  llmValidCalls: number;
  fallbacks: number;
  eventsEmitted: number;
  aidsPerformed: number;
  tradesAccepted: number;
  tradesPosted: number;
}

function buildDialogueMap(
  player: PlayerState,
  events: readonly DomainEvent[],
  registry: GameDataRegistry,
  rng: SeededRng,
): Map<string, string> {
  const map = new Map<string, string>();
  const persona = player.personaId ? registry.getPersona(player.personaId) : undefined;
  if (!persona) return map;

  for (const ev of events) {
    if (ev.type === 'era_advanced' || ev.type === 'tech_unlocked') {
      const line = renderPersonaDialogue(
        persona,
        ev.type,
        {
          city: player.city.name,
          era: registry.getEra(player.era).name,
          tech:
            typeof ev.payload.techId === 'string'
              ? registry.getTech(ev.payload.techId).name
              : '',
        },
        rng,
      );
      if (line) map.set(ev.id, line);
    }
  }
  return map;
}

function computeNextWakeMs(
  record: PlayerRecord,
  nowMs: number,
  registry: GameDataRegistry,
  rng: SeededRng,
): number {
  const persona = record.personaId ? registry.getPersona(record.personaId) : undefined;
  const baseMinutes = persona
    ? Math.max(15, Math.min(180, Math.round(persona.preferredProductionSec / 60)))
    : 45;
  // Add +-25% organic jitter
  const jitterFactor = 0.75 + rng.next() * 0.5;
  return nowMs + Math.round(baseMinutes * jitterFactor) * 60_000;
}

/**
 * Runs a single low-OPEX community sweep over due emulated players (utility_ai and llm_local).
 */
export async function runCommunitySweep(
  db: TataraDatabase,
  worldId: string,
  nowMs: number,
  options: CommunitySweepOptions = {},
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): Promise<SweepReport> {
  const maxActions = options.maxActionsPerTurn ?? 4;
  const fallbackToUtilityAI = options.fallbackToUtilityAI ?? true;
  const defaultEndpoint =
    options.defaultLLMEndpoint ?? process.env.TATARA_LLM_ENDPOINT ?? 'http://localhost:11434/v1';
  const rng = createRng(options.seed ?? (nowMs & 0xffffffff));

  const targets = options.forceAll
    ? db.listEmulatedPlayersInWorld(worldId)
    : db.listEmulatedPlayersInWorld(worldId, nowMs);

  let actionsExecuted = 0;
  let llmCalls = 0;
  let llmValidCalls = 0;
  let fallbacks = 0;
  let eventsEmitted = 0;
  let aidsPerformed = 0;
  let tradesAccepted = 0;
  let tradesPosted = 0;
  const guildChatteredThisSweep = new Set<string>();

  for (const record of targets) {
    let current = record.state;
    const playerEvents: DomainEvent[] = [];

    if (record.controller === 'utility_ai') {
      const start = Date.now();
      const turn = runUtilityAgentTurn(current, nowMs, registry, rng, maxActions);
      current = turn.state;
      playerEvents.push(...turn.events);
      actionsExecuted += turn.actionsTaken.length;

      for (const act of turn.actionsTaken) {
        db.insertDecisionLog({
          worldId,
          playerId: current.id,
          controller: 'utility_ai',
          model: record.personaId ?? 'utility_ai',
          promptChars: 0,
          responseChars: 0,
          latencyMs: Date.now() - start,
          actionId: act.actionId,
          valid: true,
          fallbackUsed: false,
          error: null,
          reasoning: act.label,
          timestampMs: nowMs,
        });
      }
    } else if (record.controller === 'llm_local') {
      const persona = record.personaId ? registry.getPersona(record.personaId) : undefined;
      const llmConfig: LocalLLMConfig = {
        endpoint: record.llmEndpoint ?? current.llmConfig?.endpoint ?? defaultEndpoint,
        model: record.llmModel ?? current.llmConfig?.model ?? 'qwen2.5:3b',
        personaBio: persona?.bio,
        fetchImpl: options.fetchImpl,
      };

      for (let step = 0; step < maxActions; step++) {
        const obs = buildSemanticObservation(current, nowMs, registry, { compactActions: true });
        if (obs.legalActions.length === 0) break;

        llmCalls++;
        const attempt = await requestLocalLLMDecision(obs, llmConfig);

        if (attempt.ok && attempt.decision) {
          llmValidCalls++;
          // Apply optional agent notes update first
          if (attempt.decision.notesCommand) {
            const notesRes = executeCommand(current, attempt.decision.notesCommand, nowMs, registry);
            if (notesRes.ok) {
              current = notesRes.state;
              playerEvents.push(...notesRes.events);
            }
          }

          if (attempt.decision.wait) {
            db.insertDecisionLog({
              worldId,
              playerId: current.id,
              controller: 'llm_local',
              model: llmConfig.model,
              promptChars: attempt.promptChars,
              responseChars: attempt.responseChars,
              latencyMs: attempt.latencyMs,
              actionId: 'wait',
              valid: true,
              fallbackUsed: false,
              error: null,
              reasoning: attempt.reasoning,
              timestampMs: nowMs,
            });
            break;
          }

          const exec = executeCommand(current, attempt.decision.action.command, nowMs, registry);
          db.insertDecisionLog({
            worldId,
            playerId: current.id,
            controller: 'llm_local',
            model: llmConfig.model,
            promptChars: attempt.promptChars,
            responseChars: attempt.responseChars,
            latencyMs: attempt.latencyMs,
            actionId: attempt.actionId,
            valid: exec.ok,
            fallbackUsed: false,
            error: exec.ok ? null : exec.error,
            reasoning: attempt.reasoning,
            timestampMs: nowMs,
          });

          if (exec.ok) {
            current = exec.state;
            playerEvents.push(...exec.events);
            actionsExecuted++;
          } else {
            break;
          }
        } else {
          // Local LLM offline, timed out, or failed validation — log and optionally fall back
          let fallbackUsed = false;
          let fallbackActionId: string | null = null;
          if (fallbackToUtilityAI) {
            const fb = runUtilityAgentTurn(current, nowMs, registry, rng, 1);
            if (fb.actionsTaken.length > 0) {
              current = fb.state;
              playerEvents.push(...fb.events);
              actionsExecuted += fb.actionsTaken.length;
              fallbackUsed = true;
              fallbackActionId = fb.actionsTaken[0]!.actionId;
              fallbacks++;
            }
          }

          db.insertDecisionLog({
            worldId,
            playerId: current.id,
            controller: 'llm_local',
            model: llmConfig.model,
            promptChars: attempt.promptChars,
            responseChars: attempt.responseChars,
            latencyMs: attempt.latencyMs,
            actionId: fallbackActionId,
            valid: false,
            fallbackUsed,
            error: attempt.error,
            reasoning: null,
            timestampMs: nowMs,
          });
          // Stop further LLM calls for this player in this sweep if the model failed
          break;
        }
      }
    }

    const nextWakeAtMs = computeNextWakeMs(record, nowMs, registry, rng);
    db.upsertPlayer(worldId, current, { nextWakeAtMs, nowMs });

    if (playerEvents.length > 0) {
      const dialogueMap = buildDialogueMap(current, playerEvents, registry, rng);
      db.insertEvents(worldId, playerEvents, dialogueMap);
      eventsEmitted += playerEvents.length;
    }

    // === PHASE 4 SOCIAL ECONOMY BEHAVIORS ===

    // (a) Aid up to 1 eligible neighbor (including the human player!) when off 24h cooldown
    const allPlayers = db.listPlayersInWorld(worldId);
    const recentAids = new Map(
      db.listNeighborAidsFrom(worldId, current.id).map((a) => [a.toPlayerId, a]),
    );
    const eligibleAidTargets = allPlayers.filter((p) => {
      if (p.id === current.id) return false;
      const prev = recentAids.get(p.id);
      return !prev || nowMs - prev.lastAidedAtMs >= AID_COOLDOWN_MS;
    });

    if (eligibleAidTargets.length > 0) {
      const humanTarget = eligibleAidTargets.find((p) => p.controller === 'human');
      const aidTarget =
        humanTarget && rng.next() < 0.55 ? humanTarget : rng.pick(eligibleAidTargets);
      const aidRes = performNeighborAid(db, worldId, current.id, aidTarget.id, nowMs, registry, rng);
      if (aidRes.ok) {
        aidsPerformed++;
        eventsEmitted++;
      }
    }

    // (b) Accept 1 fair open trade offer (ratio <= 1.5, not their own) if affordable & desired
    const freshAfterAid = db.getPlayerRecord(current.id);
    if (freshAfterAid) {
      const myGoods = freshAfterAid.state.inventory.goods;
      const openOffers = db.listTradeOffers(worldId, 'open');
      const acceptable = openOffers.filter((offer) => {
        if (offer.creatorPlayerId === current.id) return false;
        const ratio = offer.requestAmount / offer.offerAmount;
        if (ratio > 1.5) return false;
        const ownedRequest = myGoods[offer.requestGood] ?? 0;
        if (ownedRequest < offer.requestAmount) return false;
        const ownedOffer = myGoods[offer.offerGood] ?? 0;
        return ownedOffer < ownedRequest || ownedOffer < 10;
      });
      if (acceptable.length > 0) {
        const chosenOffer = rng.pick(acceptable);
        const accRes = acceptTradeOfferForPlayer(
          db,
          worldId,
          chosenOffer.id,
          current.id,
          nowMs,
          registry,
          rng,
        );
        if (accRes.ok) {
          tradesAccepted++;
          eventsEmitted++;
        }
      }
    }

    // (c) Post 1 fair surplus trade offer if holding >= 10 of a good and < 2 open offers
    const freshForPost = db.getPlayerRecord(current.id);
    if (freshForPost) {
      const ownOpenCount = db
        .listTradeOffers(worldId, 'open')
        .filter((o) => o.creatorPlayerId === current.id).length;

      if (ownOpenCount < 2) {
        const surplusGoods = (Object.entries(freshForPost.state.inventory.goods) as Array<
          [GoodsId, number]
        >)
          .filter(([, amt]) => amt >= 10)
          .sort((a, b) => b[1] - a[1]);

        if (surplusGoods.length > 0) {
          const [offerGood] = surplusGoods[0]!;
          const wantedCandidates = CORE_MARKET_GOODS.filter((g) => g !== offerGood).sort(
            (a, b) =>
              (freshForPost.state.inventory.goods[a] ?? 0) -
              (freshForPost.state.inventory.goods[b] ?? 0),
          );
          const lowestStock = freshForPost.state.inventory.goods[wantedCandidates[0]!] ?? 0;
          const topWanted = wantedCandidates.filter(
            (g) => (freshForPost.state.inventory.goods[g] ?? 0) === lowestStock,
          );
          const requestGood = rng.pick(topWanted);

          const postRes = createTradeOfferForPlayer(
            db,
            worldId,
            current.id,
            offerGood,
            5,
            requestGood,
            5,
            nowMs,
            registry,
            rng,
          );
          if (postRes.ok) {
            tradesPosted++;
            eventsEmitted++;
          }
        }
      }
    }

    // (d) Phase 5: Emulated guild chatter (up to 1 message per guild per sweep)
    const myGuildId = db.getPlayerGuildId(worldId, current.id);
    if (myGuildId && !guildChatteredThisSweep.has(myGuildId) && rng.next() < 0.5) {
      const persona = record.personaId ? registry.getPersona(record.personaId) : undefined;
      const guild = db.getGuild(myGuildId, registry);
      if (persona && guild) {
        const line = renderPersonaDialogue(
          persona,
          'guild_chatter',
          { city: current.city.name, guild: guild.name },
          rng,
        );
        if (line) {
          postGuildMessageForPlayer(db, worldId, myGuildId, current.id, line, nowMs, registry);
          guildChatteredThisSweep.add(myGuildId);
        }
      }
    }

    // (e) Phase 5: Occasionally contribute 1–2 RP to an open neighbor/guildmate Wonder (incl. human's!)
    const freshForWonder = db.getPlayerRecord(current.id);
    if (freshForWonder && freshForWonder.state.research.points >= 3 && rng.next() < 0.5) {
      const worldWonders = db
        .listWonders(worldId, registry)
        .filter((w) => w.ownerPlayerId !== current.id && w.investedRp < w.requiredRp);
      if (worldWonders.length > 0) {
        const humanWonder = worldWonders.find((w) => {
          const ownerRec = db.getPlayerRecord(w.ownerPlayerId);
          return ownerRec?.controller === 'human';
        });
        const targetWonder = humanWonder ?? rng.pick(worldWonders);
        const contribPts = freshForWonder.state.research.points >= 5 ? 2 : 1;
        const cRes = contributeToWonder(
          db,
          worldId,
          targetWonder.id,
          current.id,
          contribPts,
          nowMs,
          registry,
          rng,
        );
        if (cRes.ok && cRes.leveledUp) {
          eventsEmitted++;
        }
      }
    }
  }

  db.updateWorldLastTick(worldId, nowMs);

  return {
    worldId,
    nowMs,
    playersProcessed: targets.length,
    actionsExecuted,
    llmCalls,
    llmValidCalls,
    fallbacks,
    eventsEmitted,
    aidsPerformed,
    tradesAccepted,
    tradesPosted,
  };
}
