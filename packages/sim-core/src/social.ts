import type { EraId, PlacedBuilding, PlayerState } from '@tatara/contracts';
import { DEFAULT_GAME_DATA, type GameDataRegistry } from '@tatara/game-data';
import { computeCityMetrics, isBuildingConstructed } from './economy.js';

export const POLISH_DURATION_MS = 12 * 3600_000;
export const AID_COOLDOWN_MS = 24 * 3600_000;
export const AID_SCORE_REWARD = 5;

const AID_REWARD_BY_ERA: Record<EraId, number> = {
  stone_age: 20,
  bronze_age: 40,
  iron_age: 80,
};

export function getAidRewardCoins(era: EraId): number {
  return AID_REWARD_BY_ERA[era];
}

export interface ApplyAidResult {
  state: PlayerState;
  aidedBuildingId: string | null;
  aidedBuildingName: string | null;
  aidType: 'motivate' | 'polish' | 'none';
}

interface AidCandidate {
  building: PlacedBuilding;
  name: string;
  priority: number;
}

/**
 * Deterministically applies a neighbor Aid (Motivate or Polish) to a target city:
 * - Picks an eligible constructed un-motivated residential/production building (sets motivatedBy)
 *   OR an eligible constructed un-polished cultural/decoration building (sets polishedUntilMs = nowMs + 12h).
 * - If the target city is not yet Enthusiastic and has an un-polished happiness building, prioritizes Polish;
 *   otherwise prioritizes Motivate on residential/production buildings, falling back to Polish.
 */
export function applyAidToCity(
  targetState: PlayerState,
  aiderName: string,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): ApplyAidResult {
  const metrics = computeCityMetrics(targetState, registry, nowMs);

  const motivateCandidates: AidCandidate[] = [];
  const polishCandidates: AidCandidate[] = [];

  for (const b of targetState.city.buildings) {
    if (!isBuildingConstructed(b, nowMs)) continue;
    const def = registry.getBuilding(b.defId);
    const eraOrder = registry.getEraOrder(def.era);

    if (
      (def.category === 'residential' || def.category === 'production') &&
      !b.motivatedBy
    ) {
      const valueHint =
        def.category === 'production'
          ? (b.activeProduction ? 50 : 25) + eraOrder * 20
          : (def.coinCycle?.coins ?? 10) + eraOrder * 20;
      motivateCandidates.push({
        building: b,
        name: def.name,
        priority: valueHint,
      });
    } else if (
      (def.category === 'cultural' || def.category === 'decoration') &&
      def.happinessProvided > 0 &&
      !(b.polishedUntilMs && nowMs < b.polishedUntilMs)
    ) {
      polishCandidates.push({
        building: b,
        name: def.name,
        priority: def.happinessProvided + eraOrder * 20,
      });
    }
  }

  motivateCandidates.sort(
    (a, b) => b.priority - a.priority || a.building.instanceId.localeCompare(b.building.instanceId),
  );
  polishCandidates.sort(
    (a, b) => b.priority - a.priority || a.building.instanceId.localeCompare(b.building.instanceId),
  );

  const preferPolishFirst =
    metrics.happinessTier !== 'enthusiastic' && polishCandidates.length > 0;

  let chosen: AidCandidate | undefined;
  let aidType: 'motivate' | 'polish' | 'none' = 'none';

  if (preferPolishFirst) {
    chosen = polishCandidates[0];
    aidType = 'polish';
  } else if (motivateCandidates.length > 0) {
    chosen = motivateCandidates[0];
    aidType = 'motivate';
  } else if (polishCandidates.length > 0) {
    chosen = polishCandidates[0];
    aidType = 'polish';
  }

  if (!chosen || aidType === 'none') {
    return {
      state: targetState,
      aidedBuildingId: null,
      aidedBuildingName: null,
      aidType: 'none',
    };
  }

  const nextBuildings = targetState.city.buildings.map((b) => {
    if (b.instanceId !== chosen.building.instanceId) return b;
    if (aidType === 'motivate') {
      return { ...b, motivatedBy: aiderName };
    }
    return { ...b, polishedUntilMs: nowMs + POLISH_DURATION_MS };
  });

  return {
    state: {
      ...targetState,
      city: {
        ...targetState.city,
        buildings: nextBuildings,
      },
    },
    aidedBuildingId: chosen.building.instanceId,
    aidedBuildingName: chosen.name,
    aidType,
  };
}
