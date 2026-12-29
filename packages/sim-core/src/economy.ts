import type {
  BuildingDef,
  HappinessTier,
  InventoryState,
  PlacedBuilding,
  PlayerState,
  ResearchState,
  ResourceBundle,
} from '@tatara/contracts';
import type { GameDataRegistry } from '@tatara/game-data';
import { computeRoadConnectivity, type RoadConnectivity } from './grid.js';

export const RP_REGEN_INTERVAL_MS = 3600 * 1000;

export interface RegenResult {
  research: ResearchState;
  gained: number;
  nextRpInSec: number | null;
}

export function applyLazyResearchRegen(research: ResearchState, nowMs: number): RegenResult {
  if (nowMs <= research.lastRegenAtMs) {
    const nextRpInSec =
      research.points >= research.maxRegenPoints
        ? null
        : Math.ceil(RP_REGEN_INTERVAL_MS / 1000);
    return { research, gained: 0, nextRpInSec };
  }

  if (research.points >= research.maxRegenPoints) {
    return {
      research: { ...research, lastRegenAtMs: nowMs },
      gained: 0,
      nextRpInSec: null,
    };
  }

  const elapsedMs = nowMs - research.lastRegenAtMs;
  const possibleTicks = Math.floor(elapsedMs / RP_REGEN_INTERVAL_MS);
  const space = research.maxRegenPoints - research.points;
  const gained = Math.min(possibleTicks, space);
  const newPoints = research.points + gained;

  const newLastRegenAtMs =
    newPoints >= research.maxRegenPoints
      ? nowMs
      : research.lastRegenAtMs + gained * RP_REGEN_INTERVAL_MS;

  const nextRpInSec =
    newPoints >= research.maxRegenPoints
      ? null
      : Math.max(1, Math.ceil((newLastRegenAtMs + RP_REGEN_INTERVAL_MS - nowMs) / 1000));

  return {
    research: {
      ...research,
      points: newPoints,
      lastRegenAtMs: newLastRegenAtMs,
    },
    gained,
    nextRpInSec,
  };
}

export function isBuildingConstructed(building: PlacedBuilding, nowMs: number): boolean {
  return nowMs >= building.constructionCompletesAtMs;
}

export interface CityMetrics {
  connectivity: RoadConnectivity;
  populationTotal: number;
  populationUsed: number;
  populationLevy: number;
  populationAvailable: number;
  staffingMultiplier: number;
  happinessProvided: number;
  happinessRequired: number;
  happinessTier: HappinessTier;
  productivityMultiplier: number;
  deltaToEnthusiastic: number;
}

export function computeCityMetrics(
  player: PlayerState,
  registry: GameDataRegistry,
  nowMs: number,
): CityMetrics {
  const connectivity = computeRoadConnectivity(player.city, registry);
  let populationTotal = 0;
  let populationUsed = 0;
  let happinessProvided = 0;

  for (const b of player.city.buildings) {
    const def = registry.getBuilding(b.defId);
    const constructed = isBuildingConstructed(b, nowMs);
    const connected = connectivity.connectedBuildingIds.has(b.instanceId);

    // Population required is reserved immediately upon placement so players can't over-commit workers
    populationUsed += def.populationRequired;

    if (constructed) {
      populationTotal += def.populationProvided;
      if (connected) {
        const isPolished = Boolean(b.polishedUntilMs && nowMs < b.polishedUntilMs);
        happinessProvided += isPolished ? def.happinessProvided * 2 : def.happinessProvided;
      }
    }
  }

  let populationLevy = 0;
  for (const unitType of player.army?.squad ?? []) {
    const unitDef = registry.units.get(unitType);
    if (unitDef) {
      populationLevy += unitDef.populationCost;
    }
  }

  const populationAvailable = populationTotal - populationUsed - populationLevy;
  const staffingMultiplier =
    populationAvailable >= 0
      ? 1.0
      : Math.max(
          0.5,
          Number(((populationUsed + populationAvailable) / Math.max(1, populationUsed)).toFixed(2)),
        );
  const happinessRequired = Math.max(0, populationTotal);
  const enthusiasticTarget = Math.ceil(happinessRequired * 1.4);

  let happinessTier: HappinessTier;
  let productivityMultiplier: number;
  if (happinessRequired === 0 || happinessProvided >= enthusiasticTarget) {
    happinessTier = 'enthusiastic';
    productivityMultiplier = 1.2;
  } else if (happinessProvided >= happinessRequired) {
    happinessTier = 'content';
    productivityMultiplier = 1.0;
  } else {
    happinessTier = 'unhappy';
    productivityMultiplier = 0.5;
  }

  const deltaToEnthusiastic = Math.max(0, enthusiasticTarget - happinessProvided);

  return {
    connectivity,
    populationTotal,
    populationUsed,
    populationLevy,
    populationAvailable,
    staffingMultiplier,
    happinessProvided,
    happinessRequired,
    happinessTier,
    productivityMultiplier,
    deltaToEnthusiastic,
  };
}

export type BuildingRuntimeStatus =
  | 'constructing'
  | 'ready'
  | 'producing'
  | 'idle'
  | 'passive';

export interface BuildingStatusInfo {
  status: BuildingRuntimeStatus;
  readyInSec?: number;
}

export function getBuildingStatus(
  building: PlacedBuilding,
  def: BuildingDef,
  connected: boolean,
  nowMs: number,
): BuildingStatusInfo {
  if (nowMs < building.constructionCompletesAtMs) {
    return {
      status: 'constructing',
      readyInSec: Math.ceil((building.constructionCompletesAtMs - nowMs) / 1000),
    };
  }

  if (def.coinCycle) {
    if (!connected && def.requiresRoad) {
      return { status: 'idle' };
    }
    const baseMs = Math.max(building.lastCollectedAtMs, building.constructionCompletesAtMs);
    const readyAtMs = baseMs + def.coinCycle.durationSec * 1000;
    if (nowMs >= readyAtMs) {
      return { status: 'ready', readyInSec: 0 };
    }
    return {
      status: 'producing',
      readyInSec: Math.ceil((readyAtMs - nowMs) / 1000),
    };
  }

  if (def.productionOptions && def.productionOptions.length > 0) {
    if (!building.activeProduction) {
      return { status: 'idle' };
    }
    if (nowMs >= building.activeProduction.completesAtMs) {
      return { status: 'ready', readyInSec: 0 };
    }
    return {
      status: 'producing',
      readyInSec: Math.ceil((building.activeProduction.completesAtMs - nowMs) / 1000),
    };
  }

  return { status: 'passive' };
}

export function canAfford(inventory: InventoryState, cost: ResourceBundle): boolean {
  if (cost.coins && inventory.coins < cost.coins) return false;
  if (cost.supplies && inventory.supplies < cost.supplies) return false;
  if (cost.goods) {
    for (const [good, amt] of Object.entries(cost.goods)) {
      if (amt && (inventory.goods[good] ?? 0) < amt) return false;
    }
  }
  return true;
}

export function deductCost(inventory: InventoryState, cost: ResourceBundle): InventoryState {
  const nextGoods = { ...inventory.goods };
  if (cost.goods) {
    for (const [good, amt] of Object.entries(cost.goods)) {
      if (amt) {
        nextGoods[good] = (nextGoods[good] ?? 0) - amt;
      }
    }
  }
  return {
    coins: inventory.coins - (cost.coins ?? 0),
    supplies: inventory.supplies - (cost.supplies ?? 0),
    goods: nextGoods,
  };
}

export function addResources(
  inventory: InventoryState,
  rewards: ResourceBundle,
  productivityMultiplier = 1,
): { inventory: InventoryState; actualCoins: number; actualSupplies: number; actualGoods: Record<string, number> } {
  const actualCoins = rewards.coins ? Math.round(rewards.coins * productivityMultiplier) : 0;
  const actualSupplies = rewards.supplies
    ? Math.round(rewards.supplies * productivityMultiplier)
    : 0;
  const nextGoods = { ...inventory.goods };
  const actualGoods: Record<string, number> = {};

  if (rewards.goods) {
    for (const [good, amt] of Object.entries(rewards.goods)) {
      if (amt) {
        nextGoods[good] = (nextGoods[good] ?? 0) + amt;
        actualGoods[good] = amt;
      }
    }
  }

  return {
    inventory: {
      coins: inventory.coins + actualCoins,
      supplies: inventory.supplies + actualSupplies,
      goods: nextGoods,
    },
    actualCoins,
    actualSupplies,
    actualGoods,
  };
}

export function formatResourceBundle(bundle: ResourceBundle): string {
  const parts: string[] = [];
  if (bundle.coins) parts.push(`${bundle.coins} coins`);
  if (bundle.supplies) parts.push(`${bundle.supplies} supplies`);
  if (bundle.goods) {
    for (const [g, amt] of Object.entries(bundle.goods)) {
      if (amt) parts.push(`${amt} ${g.replace(/_/g, ' ')}`);
    }
  }
  return parts.length > 0 ? parts.join(', ') : 'free';
}
