import { randomBytes } from 'node:crypto';
import type { DomainEvent, GoodsId, SemanticObservation } from '@tatara/contracts';
import { DEFAULT_GAME_DATA, type GameDataRegistry } from '@tatara/game-data';
import {
  AID_COOLDOWN_MS,
  AID_SCORE_REWARD,
  applyAidToCity,
  buildSemanticObservation,
  createRng,
  getAidRewardCoins,
  renderPersonaDialogue,
  type SeededRng,
} from '@tatara/sim-core';
import type { AidType, TataraDatabase, TradeOfferRecord } from './db.js';

function formatGoodLabel(good: string, amount: number): string {
  return `${amount} ${good.replace(/_/g, ' ')}`;
}

export type AidServiceResult =
  | {
      ok: true;
      aidType: AidType;
      targetBuildingName: string | null;
      rewardCoins: number;
      dialogue: string | null;
      observation: SemanticObservation;
    }
  | {
      ok: false;
      status: number;
      error: string;
      nextAidInSec?: number;
    };

export function performNeighborAid(
  db: TataraDatabase,
  worldId: string,
  fromPlayerId: string,
  toPlayerId: string,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
  rng: SeededRng = createRng((nowMs & 0xffffffff) ^ 0x51a7),
): AidServiceResult {
  if (fromPlayerId === toPlayerId) {
    return { ok: false, status: 400, error: 'Cannot aid your own city.' };
  }

  const aider = db.getPlayerRecord(fromPlayerId);
  const target = db.getPlayerRecord(toPlayerId);
  if (!aider || aider.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Aiding player not found in world.' };
  }
  if (!target || target.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Target neighbor not found in world.' };
  }

  const existingAid = db.getNeighborAid(worldId, fromPlayerId, toPlayerId);
  if (existingAid) {
    const elapsedMs = nowMs - existingAid.lastAidedAtMs;
    if (elapsedMs < AID_COOLDOWN_MS) {
      const nextAidInSec = Math.max(1, Math.ceil((AID_COOLDOWN_MS - elapsedMs) / 1000));
      return {
        ok: false,
        status: 400,
        error: `Already aided ${target.name} recently. Try again in ${Math.ceil(nextAidInSec / 3600)}h.`,
        nextAidInSec,
      };
    }
  }

  const aidResult = applyAidToCity(target.state, aider.name, nowMs, registry);
  const baseRewardCoins = getAidRewardCoins(aider.state.era);
  const inGuild = Boolean(db.getPlayerGuildId(worldId, fromPlayerId));
  const rewardCoins = inGuild ? Math.round(baseRewardCoins * 1.1) : baseRewardCoins;
  const updatedAiderState = {
    ...aider.state,
    score: aider.state.score + AID_SCORE_REWARD,
    lastActiveAtMs: Math.max(aider.state.lastActiveAtMs, nowMs),
    inventory: {
      ...aider.state.inventory,
      coins: aider.state.inventory.coins + rewardCoins,
    },
  };

  // Render pre-generated CAPEX persona dialogue:
  // If target has a persona (e.g., human or NPC aids persona), target thanks aider.
  // Otherwise, if aider has a persona (e.g., persona aids human), aider comments on helping.
  let dialogue: string | null = null;
  let dialogueSpeaker: string | null = null;
  const buildingLabel = aidResult.aidedBuildingName ?? target.state.city.name;
  const targetPersona = target.personaId ? registry.getPersona(target.personaId) : undefined;
  const aiderPersona = aider.personaId ? registry.getPersona(aider.personaId) : undefined;

  if (targetPersona) {
    dialogue = renderPersonaDialogue(
      targetPersona,
      'neighbor_aided',
      {
        city: target.state.city.name,
        partner: aider.name,
        building: buildingLabel,
      },
      rng,
    );
    dialogueSpeaker = targetPersona.name;
  } else if (aiderPersona) {
    dialogue =
      renderPersonaDialogue(
        aiderPersona,
        'aid_given',
        {
          city: target.state.city.name,
          partner: target.name,
          building: buildingLabel,
        },
        rng,
      ) ??
      renderPersonaDialogue(
        aiderPersona,
        'neighbor_aided',
        {
          city: target.state.city.name,
          partner: target.name,
          building: buildingLabel,
        },
        rng,
      );
    dialogueSpeaker = aiderPersona.name;
  }

  const actionVerb =
    aidResult.aidType === 'motivate'
      ? `motivated ${aidResult.aidedBuildingName}`
      : aidResult.aidType === 'polish'
        ? `polished ${aidResult.aidedBuildingName}`
        : 'visited and encouraged';

  const eventId = `ev_aid_${fromPlayerId}_${toPlayerId}_${nowMs}_${randomBytes(3).toString('hex')}`;
  const domainEvent: DomainEvent = {
    id: eventId,
    type: 'neighbor_aided',
    playerId: fromPlayerId,
    timestampMs: nowMs,
    summary: `${aider.name} ${actionVerb} in ${target.state.city.name} (+${rewardCoins} coins).`,
    payload: {
      fromPlayerId,
      fromPlayerName: aider.name,
      toPlayerId,
      toPlayerName: target.name,
      toCityName: target.state.city.name,
      aidType: aidResult.aidType,
      targetBuildingId: aidResult.aidedBuildingId,
      targetBuildingName: aidResult.aidedBuildingName,
      rewardCoins,
      dialogueSpeaker,
    },
  };

  db.transaction(() => {
    db.upsertPlayer(worldId, updatedAiderState, { nowMs });
    db.upsertPlayer(worldId, aidResult.state, { nowMs });
    db.upsertNeighborAid({
      worldId,
      fromPlayerId,
      toPlayerId,
      lastAidedAtMs: nowMs,
      aidType: aidResult.aidType,
      targetBuildingName: aidResult.aidedBuildingName,
    });
    const dialogueMap = new Map<string, string>();
    if (dialogue) dialogueMap.set(eventId, dialogue);
    db.insertEvents(worldId, [domainEvent], dialogueMap);
  });

  const observation = buildSemanticObservation(updatedAiderState, nowMs, registry, {
    compactActions: true,
  });

  return {
    ok: true,
    aidType: aidResult.aidType,
    targetBuildingName: aidResult.aidedBuildingName,
    rewardCoins,
    dialogue,
    observation,
  };
}

export type TradeServiceResult =
  | {
      ok: true;
      offer: TradeOfferRecord;
      observation: SemanticObservation;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export function createTradeOfferForPlayer(
  db: TataraDatabase,
  worldId: string,
  creatorPlayerId: string,
  offerGood: GoodsId,
  offerAmount: number,
  requestGood: GoodsId,
  requestAmount: number,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
  rng: SeededRng = createRng((nowMs & 0xffffffff) ^ 0x7ade),
): TradeServiceResult {
  if (offerGood === requestGood) {
    return { ok: false, status: 400, error: 'Offer good and request good must be different.' };
  }
  if (!Number.isInteger(offerAmount) || offerAmount < 1 || !Number.isInteger(requestAmount) || requestAmount < 1) {
    return { ok: false, status: 400, error: 'Trade amounts must be whole numbers of at least 1.' };
  }

  const creator = db.getPlayerRecord(creatorPlayerId);
  if (!creator || creator.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Creator player not found in world.' };
  }

  const owned = creator.state.inventory.goods[offerGood] ?? 0;
  if (owned < offerAmount) {
    return {
      ok: false,
      status: 400,
      error: `Insufficient ${offerGood.replace(/_/g, ' ')}: have ${owned}, need ${offerAmount}.`,
    };
  }

  const updatedCreatorState = {
    ...creator.state,
    lastActiveAtMs: Math.max(creator.state.lastActiveAtMs, nowMs),
    inventory: {
      ...creator.state.inventory,
      goods: {
        ...creator.state.inventory.goods,
        [offerGood]: owned - offerAmount,
      },
    },
  };

  const tradeId = `tr_${randomBytes(5).toString('hex')}`;
  const offerLabel = formatGoodLabel(offerGood, offerAmount);
  const requestLabel = formatGoodLabel(requestGood, requestAmount);
  const creatorPersona = creator.personaId ? registry.getPersona(creator.personaId) : undefined;
  const dialogue = creatorPersona
    ? renderPersonaDialogue(
        creatorPersona,
        'trade_posted',
        {
          city: creator.state.city.name,
          partner: '',
          building: '',
          offer: offerLabel,
          request: requestLabel,
        },
        rng,
      )
    : null;

  const eventId = `ev_trade_post_${tradeId}_${nowMs}`;
  const domainEvent: DomainEvent = {
    id: eventId,
    type: 'trade_posted',
    playerId: creatorPlayerId,
    timestampMs: nowMs,
    summary: `${creator.name} posted a trade offer: ${offerLabel} for ${requestLabel}.`,
    payload: {
      tradeId,
      offerGood,
      offerAmount,
      requestGood,
      requestAmount,
      dialogueSpeaker: creatorPersona?.name ?? null,
    },
  };

  const offer = db.transaction(() => {
    db.upsertPlayer(worldId, updatedCreatorState, { nowMs });
    const created = db.createTradeOffer({
      id: tradeId,
      worldId,
      creatorPlayerId,
      offerGood,
      offerAmount,
      requestGood,
      requestAmount,
      createdAtMs: nowMs,
    });
    const dialogueMap = new Map<string, string>();
    if (dialogue) dialogueMap.set(eventId, dialogue);
    db.insertEvents(worldId, [domainEvent], dialogueMap);
    return created;
  });

  const observation = buildSemanticObservation(updatedCreatorState, nowMs, registry, {
    compactActions: true,
  });

  return { ok: true, offer, observation };
}

export function acceptTradeOfferForPlayer(
  db: TataraDatabase,
  worldId: string,
  tradeId: string,
  buyerPlayerId: string,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
  rng: SeededRng = createRng((nowMs & 0xffffffff) ^ 0xacce),
): TradeServiceResult {
  const existing = db.getTradeOffer(tradeId);
  if (!existing || existing.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Trade offer not found.' };
  }
  if (existing.status !== 'open') {
    return { ok: false, status: 400, error: `Trade offer is already ${existing.status}.` };
  }
  if (existing.creatorPlayerId === buyerPlayerId) {
    return { ok: false, status: 400, error: 'Cannot accept your own trade offer.' };
  }

  const buyer = db.getPlayerRecord(buyerPlayerId);
  const creator = db.getPlayerRecord(existing.creatorPlayerId);
  if (!buyer || buyer.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Buyer player not found in world.' };
  }
  if (!creator || creator.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Trade creator not found in world.' };
  }

  const buyerOwnedRequest = buyer.state.inventory.goods[existing.requestGood] ?? 0;
  if (buyerOwnedRequest < existing.requestAmount) {
    return {
      ok: false,
      status: 400,
      error: `Insufficient ${existing.requestGood.replace(/_/g, ' ')}: have ${buyerOwnedRequest}, need ${existing.requestAmount}.`,
    };
  }

  const TRADE_ACCEPT_SCORE = 10;

  const updatedBuyerState = {
    ...buyer.state,
    score: buyer.state.score + TRADE_ACCEPT_SCORE,
    lastActiveAtMs: Math.max(buyer.state.lastActiveAtMs, nowMs),
    inventory: {
      ...buyer.state.inventory,
      goods: {
        ...buyer.state.inventory.goods,
        [existing.requestGood]: buyerOwnedRequest - existing.requestAmount,
        [existing.offerGood]:
          (buyer.state.inventory.goods[existing.offerGood] ?? 0) + existing.offerAmount,
      },
    },
  };

  const updatedCreatorState = {
    ...creator.state,
    score: creator.state.score + TRADE_ACCEPT_SCORE,
    inventory: {
      ...creator.state.inventory,
      goods: {
        ...creator.state.inventory.goods,
        [existing.requestGood]:
          (creator.state.inventory.goods[existing.requestGood] ?? 0) + existing.requestAmount,
      },
    },
  };

  const offerLabel = formatGoodLabel(existing.offerGood, existing.offerAmount);
  const requestLabel = formatGoodLabel(existing.requestGood, existing.requestAmount);
  const creatorPersona = creator.personaId ? registry.getPersona(creator.personaId) : undefined;
  const buyerPersona = buyer.personaId ? registry.getPersona(buyer.personaId) : undefined;

  let dialogue: string | null = null;
  let dialogueSpeaker: string | null = null;
  if (creatorPersona) {
    dialogue = renderPersonaDialogue(
      creatorPersona,
      'trade_accepted',
      {
        city: creator.state.city.name,
        partner: buyer.name,
        building: '',
        offer: offerLabel,
        request: requestLabel,
      },
      rng,
    );
    dialogueSpeaker = creatorPersona.name;
  } else if (buyerPersona) {
    dialogue = renderPersonaDialogue(
      buyerPersona,
      'trade_accepted',
      {
        city: buyer.state.city.name,
        partner: creator.name,
        building: '',
        offer: requestLabel,
        request: offerLabel,
      },
      rng,
    );
    dialogueSpeaker = buyerPersona.name;
  }

  const eventId = `ev_trade_acc_${tradeId}_${nowMs}`;
  const domainEvent: DomainEvent = {
    id: eventId,
    type: 'trade_accepted',
    playerId: buyerPlayerId,
    timestampMs: nowMs,
    summary: `${buyer.name} traded ${requestLabel} for ${creator.name}'s ${offerLabel}.`,
    payload: {
      tradeId,
      creatorPlayerId: creator.id,
      creatorName: creator.name,
      buyerPlayerId: buyer.id,
      buyerName: buyer.name,
      offerGood: existing.offerGood,
      offerAmount: existing.offerAmount,
      requestGood: existing.requestGood,
      requestAmount: existing.requestAmount,
      dialogueSpeaker,
    },
  };

  const resolvedOffer = db.transaction(() => {
    db.upsertPlayer(worldId, updatedBuyerState, { nowMs });
    db.upsertPlayer(worldId, updatedCreatorState, { nowMs });
    const updated = db.resolveTradeOffer(tradeId, 'accepted', nowMs, buyerPlayerId);
    if (!updated) throw new Error(`Failed to resolve trade ${tradeId}`);
    const dialogueMap = new Map<string, string>();
    if (dialogue) dialogueMap.set(eventId, dialogue);
    db.insertEvents(worldId, [domainEvent], dialogueMap);
    return updated;
  });

  const observation = buildSemanticObservation(updatedBuyerState, nowMs, registry, {
    compactActions: true,
  });

  return { ok: true, offer: resolvedOffer, observation };
}

export function cancelTradeOfferForPlayer(
  db: TataraDatabase,
  worldId: string,
  tradeId: string,
  playerId: string,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): TradeServiceResult {
  const existing = db.getTradeOffer(tradeId);
  if (!existing || existing.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Trade offer not found.' };
  }
  if (existing.status !== 'open') {
    return { ok: false, status: 400, error: `Trade offer is already ${existing.status}.` };
  }
  if (existing.creatorPlayerId !== playerId) {
    return { ok: false, status: 403, error: 'Only the trade creator can cancel this offer.' };
  }

  const creator = db.getPlayerRecord(playerId);
  if (!creator || creator.worldId !== worldId) {
    return { ok: false, status: 404, error: 'Creator player not found in world.' };
  }

  const updatedCreatorState = {
    ...creator.state,
    lastActiveAtMs: Math.max(creator.state.lastActiveAtMs, nowMs),
    inventory: {
      ...creator.state.inventory,
      goods: {
        ...creator.state.inventory.goods,
        [existing.offerGood]:
          (creator.state.inventory.goods[existing.offerGood] ?? 0) + existing.offerAmount,
      },
    },
  };

  const cancelledOffer = db.transaction(() => {
    db.upsertPlayer(worldId, updatedCreatorState, { nowMs });
    const updated = db.resolveTradeOffer(tradeId, 'cancelled', nowMs, null);
    if (!updated) throw new Error(`Failed to cancel trade ${tradeId}`);
    return updated;
  });

  const observation = buildSemanticObservation(updatedCreatorState, nowMs, registry, {
    compactActions: true,
  });

  return { ok: true, offer: cancelledOffer, observation };
}
