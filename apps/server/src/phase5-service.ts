import { randomBytes } from 'node:crypto';
import type {
  AutoBattleForecast,
  AutoBattleReport,
  BattleAction,
  BattleState,
  CampaignSectorStatus,
  DomainEvent,
  GoodsId,
  Guild,
  GuildMessage,
  PlayerState,
  SemanticObservation,
  UnitType,
  WonderInstance,
} from '@tatara/contracts';
import { DEFAULT_GAME_DATA, type GameDataRegistry } from '@tatara/game-data';
import {
  addResources,
  applyLazyResearchRegen,
  autoResolveBattle,
  buildSemanticObservation,
  canAfford,
  createRng,
  deductCost,
  executeBattleAction,
  forecastAutoBattle,
  renderPersonaDialogue,
  resolveAlgorithmicAutoBattle,
  startBattle,
  type SeededRng,
} from '@tatara/sim-core';
import type { TataraDatabase } from './db.js';

// === GUILDS ===

export type GuildServiceResult =
  | { ok: true; guild: Guild }
  | { ok: false; status: number; error: string };

export function createGuildForPlayer(
  db: TataraDatabase,
  worldId: string,
  founderPlayerId: string,
  name: string,
  motto: string,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): GuildServiceResult {
  const founder = db.getPlayerRecord(founderPlayerId);
  if (!founder || founder.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Founder player not found in world.' };
  }
  const trimmedName = name.trim();
  if (trimmedName.length < 2 || trimmedName.length > 48) {
    return { ok: false, status: 400, error: 'Guild name must be between 2 and 48 characters.' };
  }

  const guildId = `guild_${randomBytes(4).toString('hex')}`;
  const guild = db.transaction(() => {
    db.createGuild(guildId, worldId, trimmedName, motto.trim(), founderPlayerId, nowMs);
    db.addGuildMember(guildId, worldId, founderPlayerId, 'founder', nowMs);
    const ev: DomainEvent = {
      id: `ev_guild_create_${guildId}_${nowMs}`,
      type: 'guild_joined',
      playerId: founderPlayerId,
      timestampMs: nowMs,
      summary: `${founder.name} founded the guild "${trimmedName}".`,
      payload: { guildId, guildName: trimmedName, role: 'founder' },
    };
    db.insertEvents(worldId, [ev]);
    return db.getGuild(guildId, registry)!;
  });

  return { ok: true, guild };
}

export function joinGuildForPlayer(
  db: TataraDatabase,
  worldId: string,
  guildId: string,
  playerId: string,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): GuildServiceResult {
  const player = db.getPlayerRecord(playerId);
  if (!player || player.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Player not found in world.' };
  }
  const existing = db.getGuild(guildId, registry);
  if (!existing || existing.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Guild not found.' };
  }
  if (existing.members.some((m) => m.playerId === playerId)) {
    return { ok: true, guild: existing };
  }

  const updated = db.transaction(() => {
    db.addGuildMember(guildId, worldId, playerId, 'member', nowMs);
    const ev: DomainEvent = {
      id: `ev_guild_join_${guildId}_${playerId}_${nowMs}`,
      type: 'guild_joined',
      playerId,
      timestampMs: nowMs,
      summary: `${player.name} joined the guild "${existing.name}" (+10% Neighbor Aid bonus).`,
      payload: { guildId, guildName: existing.name, role: 'member' },
    };
    db.insertEvents(worldId, [ev]);
    return db.getGuild(guildId, registry)!;
  });

  return { ok: true, guild: updated };
}

export function leaveGuildForPlayer(
  db: TataraDatabase,
  worldId: string,
  guildId: string,
  playerId: string,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): { ok: true; guildId: string; disbanded: boolean } | { ok: false; status: number; error: string } {
  const existing = db.getGuild(guildId, registry);
  if (!existing || existing.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Guild not found.' };
  }
  if (!existing.members.some((m) => m.playerId === playerId)) {
    return { ok: false, status: 400, error: 'Player is not a member of this guild.' };
  }

  db.removeGuildMember(guildId, playerId);
  const stillExists = Boolean(db.getGuild(guildId, registry));
  return { ok: true, guildId, disbanded: !stillExists };
}

export function postGuildMessageForPlayer(
  db: TataraDatabase,
  worldId: string,
  guildId: string,
  playerId: string,
  body: string,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
):
  | { ok: true; message: GuildMessage; guild: Guild }
  | { ok: false; status: number; error: string } {
  const guild = db.getGuild(guildId, registry);
  if (!guild || guild.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Guild not found.' };
  }
  if (!guild.members.some((m) => m.playerId === playerId)) {
    return { ok: false, status: 403, error: 'Join this guild before posting messages.' };
  }
  const trimmed = body.trim();
  if (!trimmed || trimmed.length > 500) {
    return { ok: false, status: 400, error: 'Message body must be 1 to 500 characters.' };
  }

  const msgId = `gmsg_${randomBytes(4).toString('hex')}`;
  const message = db.insertGuildMessage(msgId, guildId, worldId, playerId, trimmed, nowMs);
  const updatedGuild = db.getGuild(guildId, registry)!;
  return { ok: true, message, guild: updatedGuild };
}

// === WONDERS (GREAT BUILDINGS) ===

export type BuildWonderResult =
  | { ok: true; wonder: WonderInstance; observation: SemanticObservation }
  | { ok: false; status: number; error: string };

export function buildWonderForPlayer(
  db: TataraDatabase,
  worldId: string,
  ownerPlayerId: string,
  defId: string,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): BuildWonderResult {
  const owner = db.getPlayerRecord(ownerPlayerId);
  if (!owner || owner.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Player not found in world.' };
  }
  const def = registry.getWonder(defId);
  if (!def) {
    return { ok: false, status: 404, error: `Unknown Wonder definition: ${defId}` };
  }
  if (db.getPlayerWonderByDef(worldId, ownerPlayerId, defId, registry)) {
    return { ok: false, status: 400, error: `You have already constructed ${def.name}.` };
  }
  if (!canAfford(owner.state.inventory, def.buildCost)) {
    return { ok: false, status: 400, error: `Insufficient resources to build ${def.name}.` };
  }

  const { research } = applyLazyResearchRegen(owner.state.research, nowMs);
  const updatedOwner = {
    ...owner.state,
    score: owner.state.score + 50,
    lastActiveAtMs: Math.max(owner.state.lastActiveAtMs, nowMs),
    research,
    inventory: deductCost(owner.state.inventory, def.buildCost),
  };

  const wonderId = `wnd_${randomBytes(4).toString('hex')}`;
  const wonder = db.transaction(() => {
    db.upsertPlayer(worldId, updatedOwner, { nowMs });
    const created = db.createWonder(
      wonderId,
      worldId,
      ownerPlayerId,
      def.id,
      def.baseRequiredRp,
      nowMs,
      registry,
    );
    const ev: DomainEvent = {
      id: `ev_wonder_built_${wonderId}_${nowMs}`,
      type: 'wonder_built',
      playerId: ownerPlayerId,
      timestampMs: nowMs,
      summary: `${owner.name} constructed ${def.name} (Level 1) in ${owner.state.city.name}!`,
      payload: { wonderId, defId: def.id, wonderName: def.name, level: 1 },
    };
    db.insertEvents(worldId, [ev]);
    return created;
  });

  const observation = buildSemanticObservation(updatedOwner, nowMs, registry, {
    compactActions: true,
  });
  return { ok: true, wonder, observation };
}

export interface WonderRewardAward {
  rank: number;
  playerId: string;
  playerName: string;
  coins: number;
  supplies: number;
  score: number;
  good: GoodsId;
  goodAmount: number;
}

export type ContributeWonderResult =
  | {
      ok: true;
      wonder: WonderInstance;
      spentPoints: number;
      leveledUp: boolean;
      newLevel: number;
      rewardsAwarded: WonderRewardAward[];
      dialogue: string | null;
      observation: SemanticObservation;
    }
  | { ok: false; status: number; error: string };

const WONDER_REWARD_GOODS: readonly GoodsId[] = ['lumber', 'stone', 'copper', 'dye', 'clay'];

export function contributeToWonder(
  db: TataraDatabase,
  worldId: string,
  wonderId: string,
  contributorPlayerId: string,
  requestedPoints: number,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
  rng: SeededRng = createRng((nowMs & 0xffffffff) ^ 0x90d3),
): ContributeWonderResult {
  if (!Number.isInteger(requestedPoints) || requestedPoints < 1) {
    return { ok: false, status: 400, error: 'Contribution points must be at least 1.' };
  }

  const wonder = db.getWonder(wonderId, registry);
  if (!wonder || wonder.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Wonder not found.' };
  }
  const contributor = db.getPlayerRecord(contributorPlayerId);
  if (!contributor || contributor.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Contributor not found in world.' };
  }

  const { research } = applyLazyResearchRegen(contributor.state.research, nowMs);
  if (research.points < 1) {
    return { ok: false, status: 400, error: 'No Research Points available to contribute.' };
  }

  const remainingToLevel = Math.max(1, wonder.requiredRp - wonder.investedRp);
  const spentPoints = Math.min(requestedPoints, remainingToLevel, research.points);

  const updatedContributor = {
    ...contributor.state,
    score: contributor.state.score + spentPoints * 5,
    lastActiveAtMs: Math.max(contributor.state.lastActiveAtMs, nowMs),
    research: {
      ...research,
      points: research.points - spentPoints,
    },
  };

  let leveledUp = false;
  let newLevel = wonder.level;
  const rewardsAwarded: WonderRewardAward[] = [];
  let dialogue: string | null = null;

  const updatedWonder = db.transaction(() => {
    db.upsertPlayer(worldId, updatedContributor, { nowMs });
    db.addWonderContribution(wonderId, contributorPlayerId, spentPoints);

    const postContrib = db.getWonder(wonderId, registry)!;
    if (postContrib.investedRp >= postContrib.requiredRp) {
      leveledUp = true;
      newLevel = postContrib.level + 1;
      const def = registry.getWonder(postContrib.defId);
      const nextRequiredRp = def
        ? def.baseRequiredRp + (newLevel - 1) * def.rpStepPerLevel
        : postContrib.requiredRp + 10;

      // Award 1st, 2nd, 3rd contributors
      const tiers = [
        { coins: 120 * newLevel, supplies: 80 * newLevel, score: 40, goodAmount: 5 },
        { coins: 70 * newLevel, supplies: 50 * newLevel, score: 25, goodAmount: 3 },
        { coins: 40 * newLevel, supplies: 25 * newLevel, score: 15, goodAmount: 2 },
      ];

      const top3 = postContrib.contributors.slice(0, 3);
      top3.forEach((c, idx) => {
        const tier = tiers[idx]!;
        const rec = db.getPlayerRecord(c.playerId);
        if (!rec) return;
        const good = WONDER_REWARD_GOODS[(newLevel + idx) % WONDER_REWARD_GOODS.length]!;
        const added = addResources(rec.state.inventory, {
          coins: tier.coins,
          supplies: tier.supplies,
          goods: { [good]: tier.goodAmount },
        });
        const rewardedState = {
          ...rec.state,
          score: rec.state.score + tier.score,
          inventory: added.inventory,
        };
        db.upsertPlayer(worldId, rewardedState, { nowMs });
        rewardsAwarded.push({
          rank: idx + 1,
          playerId: c.playerId,
          playerName: c.playerName,
          coins: tier.coins,
          supplies: tier.supplies,
          score: tier.score,
          good,
          goodAmount: tier.goodAmount,
        });
      });

      // Bonus score for wonder owner
      const ownerRec = db.getPlayerRecord(postContrib.ownerPlayerId);
      if (ownerRec) {
        db.upsertPlayer(
          worldId,
          { ...ownerRec.state, score: ownerRec.state.score + 60 },
          { nowMs },
        );
        const ownerPersona = ownerRec.personaId ? registry.getPersona(ownerRec.personaId) : undefined;
        if (ownerPersona) {
          dialogue = renderPersonaDialogue(
            ownerPersona,
            'wonder_leveled',
            {
              wonder: postContrib.name,
              city: ownerRec.state.city.name,
              level: String(newLevel),
            },
            rng,
          );
        }
      }

      db.levelUpWonder(wonderId, newLevel, nextRequiredRp);

      const evId = `ev_wonder_lvl_${wonderId}_${newLevel}_${nowMs}`;
      const ev: DomainEvent = {
        id: evId,
        type: 'wonder_leveled',
        playerId: postContrib.ownerPlayerId,
        timestampMs: nowMs,
        summary: `${postContrib.name} in ${postContrib.ownerCityName} reached Level ${newLevel}!`,
        payload: {
          wonderId,
          wonderName: postContrib.name,
          level: newLevel,
          rewardsAwarded,
        },
      };
      const dialogueMap = new Map<string, string>();
      if (dialogue) dialogueMap.set(evId, dialogue);
      db.insertEvents(worldId, [ev], dialogueMap);
    }

    return db.getWonder(wonderId, registry)!;
  });

  const freshContributor = db.getPlayerRecord(contributorPlayerId)!;
  const observation = buildSemanticObservation(freshContributor.state, nowMs, registry, {
    compactActions: true,
  });

  return {
    ok: true,
    wonder: updatedWonder,
    spentPoints,
    leveledUp,
    newLevel,
    rewardsAwarded,
    dialogue,
    observation,
  };
}

// === CAMPAIGN & ACCESSIBLE TACTICAL COMBAT ===

/** World time between reward payouts for refighting a conquered sector. */
export const SECTOR_REFIGHT_COOLDOWN_MS = 24 * 3600_000;

function listSectorStatuses(
  db: TataraDatabase,
  worldId: string,
  player: PlayerState,
  registry: GameDataRegistry,
): CampaignSectorStatus[] {
  const progress = db.listCampaignProgress(worldId, player.id);
  return registry.campaignSectorsOrdered.map((sector, idx, all) => {
    const record = progress.get(sector.id);
    const previous = all[idx - 1];
    let lockReason: string | null = null;
    if (!record) {
      if (previous && !progress.has(previous.id)) {
        lockReason = `Conquer ${previous.name} first to unlock ${sector.name}.`;
      } else if (registry.getEraOrder(sector.era) > registry.getEraOrder(player.era)) {
        lockReason = `Reach the ${registry.getEra(sector.era).name} to unlock ${sector.name}.`;
      }
    }
    return {
      ...sector,
      conquered: record !== undefined,
      conqueredAtMs: record?.conqueredAtMs ?? null,
      locked: lockReason !== null,
      lockReason,
      nextRewardAtMs: record ? record.lastRewardedAtMs + SECTOR_REFIGHT_COOLDOWN_MS : null,
    };
  });
}

function isRewardOnCooldown(status: CampaignSectorStatus, nowMs: number): boolean {
  return status.nextRewardAtMs !== null && nowMs < status.nextRewardAtMs;
}

export function getCampaignForPlayer(
  db: TataraDatabase,
  worldId: string,
  playerId: string,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): { sectors: CampaignSectorStatus[]; activeBattle: BattleState | null } {
  const player = db.getPlayerRecord(playerId);
  const sectors = player ? listSectorStatuses(db, worldId, player.state, registry) : [];
  const activeRec = db.getActiveBattleForPlayer(worldId, playerId);
  return {
    sectors,
    activeBattle: activeRec?.state ?? null,
  };
}

export function forecastBattleForPlayer(
  db: TataraDatabase,
  worldId: string,
  playerId: string,
  sectorId: string,
  overrideSquad?: readonly UnitType[],
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): { ok: true; forecast: AutoBattleForecast } | { ok: false; status: number; error: string } {
  const player = db.getPlayerRecord(playerId);
  if (!player || player.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Player not found in world.' };
  }
  const sector = registry.getCampaignSector(sectorId);
  if (!sector) {
    return { ok: false, status: 404, error: `Unknown campaign sector: ${sectorId}` };
  }

  const squad = overrideSquad ?? player.state.army?.squad ?? [];
  const forecast = forecastAutoBattle(sector, squad, registry);
  return { ok: true, forecast };
}

export type RunAutoBattleResult =
  | {
      ok: true;
      report: AutoBattleReport;
      state: PlayerState;
      observation: SemanticObservation;
      sectors: CampaignSectorStatus[];
    }
  | { ok: false; status: number; error: string };

export function runAutoBattleForPlayer(
  db: TataraDatabase,
  worldId: string,
  playerId: string,
  sectorId: string,
  nowMs: number,
  explicitSeed?: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): RunAutoBattleResult {
  const player = db.getPlayerRecord(playerId);
  if (!player || player.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Player not found in world.' };
  }
  const sector = registry.getCampaignSector(sectorId);
  if (!sector) {
    return { ok: false, status: 404, error: `Unknown campaign sector: ${sectorId}` };
  }

  const squad = player.state.army?.squad ?? [];
  if (squad.length < 1) {
    return {
      ok: false,
      status: 400,
      error: 'Levy at least 1 citizen unit into your Strike Squad before running Auto-Battle.',
    };
  }

  const status = listSectorStatuses(db, worldId, player.state, registry).find(
    (s) => s.id === sector.id,
  )!;
  if (status.lockReason) {
    return { ok: false, status: 409, error: status.lockReason };
  }
  const alreadyConquered = status.conquered;
  const seed =
    explicitSeed !== undefined
      ? explicitSeed
      : ((nowMs ^ (sector.order * 7919) ^ (squad.length * 1013)) & 0x7fffffff) || 1337;

  const report = resolveAlgorithmicAutoBattle(sector, squad, seed, registry, {
    alreadyConquered,
    rewardsOnCooldown: isRewardOnCooldown(status, nowMs),
  });

  const { research } = applyLazyResearchRegen(player.state.research, nowMs);
  let nextInventory = player.state.inventory;
  let nextScore = player.state.score;

  if (report.outcome === 'victory' && report.rewards) {
    const added = addResources(nextInventory, report.rewards);
    nextInventory = added.inventory;
    nextScore += report.scoreReward;
  }

  const updatedState: PlayerState = {
    ...player.state,
    score: nextScore,
    lastActiveAtMs: Math.max(player.state.lastActiveAtMs, nowMs),
    research,
    inventory: nextInventory,
    army: { squad: report.playerSurvivors },
  };

  const events: DomainEvent[] = [
    {
      id: `ev_autobattle_${sector.id}_${playerId}_${nowMs}_${randomBytes(2).toString('hex')}`,
      type: 'battle_resolved',
      playerId,
      timestampMs: nowMs,
      summary:
        report.outcome === 'victory'
          ? `${player.name} won Auto-Battle at ${sector.name} (${report.playerSurvivors.length}/${report.playerInitialCount} survived, +${report.scoreReward} score).`
          : `${player.name} was repelled at ${sector.name} (${report.enemyEliminatedCount}/${report.enemyTotalCount} defenders defeated).`,
      payload: {
        sectorId: sector.id,
        sectorName: sector.name,
        outcome: report.outcome,
        seed: report.seed,
        survivors: report.playerSurvivors.length,
        casualties: report.playerCasualties.length,
      },
    },
  ];

  if (report.outcome === 'victory' && !alreadyConquered) {
    events.push({
      id: `ev_sector_${sector.id}_${playerId}_${nowMs}`,
      type: 'sector_conquered',
      playerId,
      timestampMs: nowMs,
      summary: `${player.name} conquered ${sector.name} (+${sector.scoreReward} score)!`,
      payload: {
        sectorId: sector.id,
        sectorName: sector.name,
        rewards: sector.rewards,
        scoreReward: sector.scoreReward,
      },
    });
  }

  db.transaction(() => {
    db.upsertPlayer(worldId, updatedState, { nowMs });
    if (report.outcome === 'victory' && !alreadyConquered) {
      db.markSectorConquered(worldId, playerId, sector.id, nowMs);
    } else if (report.rewardsGranted) {
      db.markSectorRewarded(worldId, playerId, sector.id, nowMs);
    }
    db.insertEvents(worldId, events);
  });

  const observation = buildSemanticObservation(updatedState, nowMs, registry, {
    compactActions: true,
  });
  const campaign = getCampaignForPlayer(db, worldId, playerId, registry);

  return {
    ok: true,
    report,
    state: updatedState,
    observation,
    sectors: campaign.sectors,
  };
}

export function startBattleForPlayer(
  db: TataraDatabase,
  worldId: string,
  playerId: string,
  sectorId: string,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): { ok: true; battle: BattleState } | { ok: false; status: number; error: string } {
  const player = db.getPlayerRecord(playerId);
  if (!player || player.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Player not found in world.' };
  }
  const sector = registry.getCampaignSector(sectorId);
  if (!sector) {
    return { ok: false, status: 404, error: `Unknown campaign sector: ${sectorId}` };
  }

  const { lockReason } = listSectorStatuses(db, worldId, player.state, registry).find(
    (s) => s.id === sector.id,
  )!;
  if (lockReason) {
    return { ok: false, status: 409, error: lockReason };
  }

  const squad = player.state.army?.squad ?? [];
  if (squad.length < 1) {
    return {
      ok: false,
      status: 400,
      error: 'Levy at least 1 citizen unit into your Strike Squad before launching a battle.',
    };
  }

  // If player already had an abandoned active battle, mark it retreated cleanly before starting a new one
  const existing = db.getActiveBattleForPlayer(worldId, playerId);
  if (existing) {
    const retreated: BattleState = {
      ...existing.state,
      status: 'retreated',
      activeUnitId: null,
      legalMoves: [],
      legalAttacks: [],
    };
    db.upsertBattle(worldId, playerId, retreated, nowMs);
  }

  const battleId = `bat_${randomBytes(4).toString('hex')}`;
  const seed = (nowMs ^ (sector.order * 7919)) & 0x7fffffff;
  const battle = startBattle(sector, squad, seed, battleId, registry);
  db.upsertBattle(worldId, playerId, battle, nowMs);

  return { ok: true, battle };
}

function finalizeBattleRewardsIfVictory(
  db: TataraDatabase,
  worldId: string,
  playerId: string,
  battle: BattleState,
  nowMs: number,
  registry: GameDataRegistry,
): { rewardsGranted: boolean; observation: SemanticObservation } {
  const player = db.getPlayerRecord(playerId)!;
  let updatedState = player.state;
  let rewardsGranted = false;

  if (battle.status === 'victory' || battle.status === 'defeat') {
    const survivingSquad = battle.units
      .filter((u) => u.owner === 'player' && u.hp > 0)
      .map((u) => u.unitType);
    updatedState = {
      ...updatedState,
      army: { squad: survivingSquad },
    };
  }

  if (battle.status === 'victory') {
    const status = listSectorStatuses(db, worldId, player.state, registry).find(
      (s) => s.id === battle.sectorId,
    );
    const sector = registry.getCampaignSector(battle.sectorId);

    if (!sector || !status || isRewardOnCooldown(status, nowMs)) {
      db.upsertPlayer(worldId, updatedState, { nowMs });
    } else if (!status.conquered) {
      const added = addResources(updatedState.inventory, sector.rewards);
      updatedState = {
        ...updatedState,
        score: updatedState.score + sector.scoreReward,
        lastActiveAtMs: Math.max(updatedState.lastActiveAtMs, nowMs),
        inventory: added.inventory,
      };
      rewardsGranted = true;
      db.transaction(() => {
        db.upsertPlayer(worldId, updatedState, { nowMs });
        db.markSectorConquered(worldId, playerId, sector.id, nowMs);
        const ev: DomainEvent = {
          id: `ev_sector_${sector.id}_${playerId}_${nowMs}`,
          type: 'sector_conquered',
          playerId,
          timestampMs: nowMs,
          summary: `${player.name} conquered ${sector.name} (+${sector.scoreReward} score)!`,
          payload: {
            sectorId: sector.id,
            sectorName: sector.name,
            rewards: sector.rewards,
            scoreReward: sector.scoreReward,
          },
        };
        db.insertEvents(worldId, [ev]);
      });
    } else {
      // Skirmish replay reward (25% coins/supplies + 10 score)
      const added = addResources(updatedState.inventory, {
        coins: Math.round((sector.rewards.coins ?? 0) * 0.25),
        supplies: Math.round((sector.rewards.supplies ?? 0) * 0.25),
      });
      updatedState = {
        ...updatedState,
        score: updatedState.score + 10,
        lastActiveAtMs: Math.max(updatedState.lastActiveAtMs, nowMs),
        inventory: added.inventory,
      };
      rewardsGranted = true;
      db.transaction(() => {
        db.upsertPlayer(worldId, updatedState, { nowMs });
        db.markSectorRewarded(worldId, playerId, sector.id, nowMs);
      });
    }
  } else if (battle.status === 'defeat') {
    db.upsertPlayer(worldId, updatedState, { nowMs });
  }

  const observation = buildSemanticObservation(updatedState, nowMs, registry, {
    compactActions: true,
  });
  return { rewardsGranted, observation };
}

export type BattleStepResult =
  | {
      ok: true;
      battle: BattleState;
      rewardsGranted: boolean;
      observation: SemanticObservation;
    }
  | { ok: false; status: number; error: string };

export function performBattleAction(
  db: TataraDatabase,
  battleId: string,
  action: BattleAction,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): BattleStepResult {
  const rec = db.getBattle(battleId);
  if (!rec) {
    return { ok: false, status: 404, error: 'Battle not found.' };
  }
  const res = executeBattleAction(rec.state, action);
  if (!res.ok) {
    return { ok: false, status: 400, error: res.error };
  }

  db.upsertBattle(rec.worldId, rec.playerId, res.battle, nowMs);
  const { rewardsGranted, observation } = finalizeBattleRewardsIfVictory(
    db,
    rec.worldId,
    rec.playerId,
    res.battle,
    nowMs,
    registry,
  );
  return { ok: true, battle: res.battle, rewardsGranted, observation };
}

export function performBattleAutoResolve(
  db: TataraDatabase,
  battleId: string,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): BattleStepResult {
  const rec = db.getBattle(battleId);
  if (!rec) {
    return { ok: false, status: 404, error: 'Battle not found.' };
  }
  if (rec.state.status !== 'active') {
    return {
      ok: false,
      status: 400,
      error: `Battle has already ended (${rec.state.status}).`,
    };
  }
  const resolved = autoResolveBattle(rec.state);
  db.upsertBattle(rec.worldId, rec.playerId, resolved, nowMs);
  const { rewardsGranted, observation } = finalizeBattleRewardsIfVictory(
    db,
    rec.worldId,
    rec.playerId,
    resolved,
    nowMs,
    registry,
  );
  return { ok: true, battle: resolved, rewardsGranted, observation };
}

export function performBattleRetreat(
  db: TataraDatabase,
  battleId: string,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): BattleStepResult {
  const rec = db.getBattle(battleId);
  if (!rec) {
    return { ok: false, status: 404, error: 'Battle not found.' };
  }
  if (rec.state.status !== 'active') {
    return {
      ok: false,
      status: 400,
      error: `Battle has already ended (${rec.state.status}).`,
    };
  }
  const retreated: BattleState = {
    ...rec.state,
    status: 'retreated',
    activeUnitId: null,
    hasMovedThisTurn: false,
    legalMoves: [],
    legalAttacks: [],
    log: [...rec.state.log, 'Your forces executed an orderly retreat from the field.'],
  };
  db.upsertBattle(rec.worldId, rec.playerId, retreated, nowMs);
  const player = db.getPlayerRecord(rec.playerId)!;
  const observation = buildSemanticObservation(player.state, nowMs, registry, {
    compactActions: true,
  });
  return { ok: true, battle: retreated, rewardsGranted: false, observation };
}
