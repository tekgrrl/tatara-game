import type {
  BuildingCategory,
  BuildingDef,
  BuildingRotation,
  BuildingStatusSummary,
  CityState,
  EntranceFacing,
  EraDef,
  Footprint,
  PlacedBuilding,
  PlayerState,
  PlotCoord,
  ProductionOptionDef,
  SemanticObservation,
  TechDef,
} from '@tatara/contracts';
import {
  ALL_ROTATIONS,
  canAfford,
  decodePlot,
  encodeTile,
  formatFacingDirection,
  formatResourceBundle,
  getEntranceInfo,
  getGridDimensions,
  getRotatedFootprint,
  isTileUnlocked,
  type EntranceInfo,
} from '@tatara/sim-core';
import type { GameDataBundle } from '../types';

export interface BuildingAidFields {
  motivated?: boolean;
  motivatedBy?: string | null;
  polishedUntilMs?: number | null;
}

export type BuildingStatusWithAid = BuildingStatusSummary & BuildingAidFields;
export type PlacedBuildingWithAid = PlacedBuilding & BuildingAidFields;

export interface BuildingAidInfo {
  isMotivated: boolean;
  motivatedBy: string | null;
  isPolished: boolean;
  polishRemainingSec: number | null;
  badgeLabel: string | null;
  ariaPhrase: string | null;
  gridMarker: string;
}

export interface CityAidCounts {
  motivatedCount: number;
  polishedCount: number;
  totalAided: number;
}

export interface WorkshopStaffingInfo {
  isUnderstaffed: boolean;
  staffingMultiplier: number;
  staffingPct: number;
  draftedCount: number;
  calloutText: string | null;
}

export function getWorkshopStaffingInfo(
  observation: SemanticObservation,
  category: BuildingCategory | undefined,
): WorkshopStaffingInfo {
  const staffingMultiplier = observation.population.staffingMultiplier ?? 1;
  const isUnderstaffed = category === 'production' && staffingMultiplier < 1;
  const staffingPct = Math.round(staffingMultiplier * 100);
  const draftedCount = Math.max(0, -observation.population.available);

  return {
    isUnderstaffed,
    staffingMultiplier,
    staffingPct,
    draftedCount,
    calloutText: isUnderstaffed
      ? `⚠ Understaffed: ${staffingPct}% supply output (${draftedCount} workers levied)`
      : null,
  };
}

export function formatProductionOptionYield(
  opt: ProductionOptionDef,
  def: Pick<BuildingDef, 'category'>,
  observation: SemanticObservation,
  isMotivated = false,
): string {
  if (def.category === 'production' && opt.outputs.supplies !== undefined) {
    const base = opt.outputs.supplies;
    const happinessMult = observation.happiness.productivityMultiplier;
    const staffingMult = observation.population.staffingMultiplier ?? 1;
    const effective = Math.round(base * happinessMult * staffingMult * (isMotivated ? 2 : 1));
    if (effective !== base) {
      return `+${effective} supplies (base +${base})`;
    }
  }
  return `+${formatResourceBundle(opt.outputs)}`;
}

export interface ActiveProductionYieldInfo {
  optionName: string;
  yieldText: string;
}

export function getActiveProductionYieldInfo(
  placed: PlacedBuilding | null | undefined,
  def: BuildingDef | null | undefined,
  observation: SemanticObservation,
  isMotivated = false,
): ActiveProductionYieldInfo | null {
  if (!placed?.activeProduction || !def?.productionOptions) return null;
  const opt = def.productionOptions.find((o) => o.id === placed.activeProduction!.optionId);
  if (!opt) return null;
  return {
    optionName: opt.name,
    yieldText: formatProductionOptionYield(opt, def, observation, isMotivated),
  };
}

export const ROTATION_FACING_MAP: Record<BuildingRotation, EntranceFacing> = {
  0: 'S',
  90: 'W',
  180: 'N',
  270: 'E',
};

export const FACING_ARROW_MAP: Record<EntranceFacing, string> = {
  S: '▼',
  W: '◀',
  N: '▲',
  E: '▶',
};

export function getNextRotation(rotation: BuildingRotation): BuildingRotation {
  switch (rotation) {
    case 0:
      return 90;
    case 90:
      return 180;
    case 180:
      return 270;
    case 270:
      return 0;
  }
}

export function formatRotationLabel(rotation: BuildingRotation): string {
  const facing = ROTATION_FACING_MAP[rotation];
  return `${rotation}° ${formatFacingDirection(facing)}`;
}

export function getBuildingFacingDirection(
  building: Pick<BuildingStatusSummary, 'rotation' | 'entranceFacing'>,
  placedBuilding?: Pick<PlacedBuilding, 'rotation'> | null,
): { rotation: BuildingRotation; facing: EntranceFacing; label: string } {
  const rotation: BuildingRotation = building.rotation ?? placedBuilding?.rotation ?? 0;
  const facing: EntranceFacing = building.entranceFacing ?? ROTATION_FACING_MAP[rotation];
  return {
    rotation,
    facing,
    label: formatFacingDirection(facing),
  };
}

export const CATEGORY_LABELS: Record<BuildingCategory, string> = {
  town_hall: 'Town Hall',
  residential: 'Residential',
  production: 'Production',
  goods: 'Goods',
  cultural: 'Cultural',
  decoration: 'Decoration',
  road: 'Roads',
};

export const CATEGORY_ORDER: readonly BuildingCategory[] = [
  'town_hall',
  'residential',
  'production',
  'goods',
  'cultural',
  'decoration',
  'road',
];

export const BUILDABLE_CATEGORY_ORDER: readonly BuildingCategory[] = [
  'residential',
  'production',
  'goods',
  'cultural',
  'decoration',
  'road',
];

export type GridHighlightFilter =
  | 'all'
  | 'ready'
  | 'idle'
  | 'disconnected'
  | 'residential'
  | 'production'
  | 'goods'
  | 'cultural_deco'
  | 'road';

export interface GridFilterOption {
  id: GridHighlightFilter;
  label: string;
  symbol: string;
  swatchClass: string;
}

export const GRID_FILTER_OPTIONS: readonly GridFilterOption[] = [
  { id: 'all', label: 'All', symbol: '⊞', swatchClass: 'town-swatch-all' },
  { id: 'ready', label: 'Ready!', symbol: '!', swatchClass: 'town-swatch-ready' },
  { id: 'idle', label: 'Idle', symbol: 'Z', swatchClass: 'town-swatch-idle' },
  { id: 'disconnected', label: 'Disconnected', symbol: '⚠', swatchClass: 'town-swatch-disconnected' },
  { id: 'residential', label: 'Residential', symbol: '⌂', swatchClass: 'town-swatch-residential' },
  { id: 'production', label: 'Production', symbol: '⚒', swatchClass: 'town-swatch-production' },
  { id: 'goods', label: 'Goods', symbol: '◈', swatchClass: 'town-swatch-goods' },
  { id: 'cultural_deco', label: 'Cultural / Deco', symbol: '✿', swatchClass: 'town-swatch-cultural' },
  { id: 'road', label: 'Roads', symbol: '═', swatchClass: 'town-swatch-road' },
];

const BUILDING_ABBREVIATIONS: Record<string, string> = {
  town_hall: 'TH',
  dirt_trail: 'RD',
  cobbled_path: 'CR',
  gravel_road: 'GR',
  hut: 'HUT',
  stilt_house: 'ST',
  thatched_house: 'TC',
  chalet: 'CH',
  cottage: 'CT',
  hunter: 'HC',
  pottery: 'PK',
  blacksmith: 'BS',
  butcher: 'PH',
  lumbermill: 'LM',
  copper_foundry: 'CF',
  tatara_furnace: 'TF',
  stone_obelisk: 'OB',
  memorial: 'MM',
  stone_circle: 'SC',
  public_bath: 'PB',
};

export function getBuildingCategoryLabel(category: BuildingCategory): string {
  return CATEGORY_LABELS[category];
}

export function getBuildingAbbreviation(def: Pick<BuildingDef, 'id' | 'name' | 'category'>): string {
  const mapped = BUILDING_ABBREVIATIONS[def.id];
  if (mapped) return mapped;
  if (def.category === 'road') return 'RD';
  const words = def.name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length >= 2) {
    return `${words[0]![0] ?? ''}${words[1]![0] ?? ''}`.toUpperCase();
  }
  return def.name.slice(0, 3).toUpperCase();
}

export function formatDurationLong(seconds: number): string {
  const clamped = Math.max(0, Math.round(seconds));
  if (clamped === 0) return 'Ready now';
  if (clamped < 60) {
    return `${clamped} ${clamped === 1 ? 'second' : 'seconds'}`;
  }
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours} ${hours === 1 ? 'hour' : 'hours'}`);
  if (mins > 0) parts.push(`${mins} ${mins === 1 ? 'minute' : 'minutes'}`);
  if (hours === 0 && secs > 0 && mins < 5) {
    parts.push(`${secs} ${secs === 1 ? 'second' : 'seconds'}`);
  }
  return parts.join(' ');
}

export function formatDurationCompact(seconds: number): string {
  const clamped = Math.max(0, Math.round(seconds));
  if (clamped === 0) return 'Now';
  if (clamped < 60) return `${clamped}s`;
  if (clamped < 3600) {
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    return secs > 0 && mins < 5 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

export function getBuildingAidInfo(
  building: BuildingStatusWithAid | null | undefined,
  placedBuilding?: PlacedBuildingWithAid | null,
  nowMs = Date.now(),
): BuildingAidInfo {
  const motivatedBy = placedBuilding?.motivatedBy ?? building?.motivatedBy ?? null;
  const isMotivated = Boolean(building?.motivated || motivatedBy);
  const polishedUntilMs = building?.polishedUntilMs ?? placedBuilding?.polishedUntilMs ?? null;
  const isPolished = typeof polishedUntilMs === 'number' && polishedUntilMs > nowMs;
  const polishRemainingSec =
    isPolished && polishedUntilMs !== null
      ? Math.max(1, Math.ceil((polishedUntilMs - nowMs) / 1000))
      : null;

  const ariaParts: string[] = [];
  if (isMotivated) {
    ariaParts.push(motivatedBy ? `Motivated 2x output by ${motivatedBy}` : 'Motivated 2x output');
  }
  if (isPolished && polishRemainingSec !== null) {
    ariaParts.push(`Polished 2x happiness, ${formatDurationLong(polishRemainingSec)} left`);
  }

  let badgeLabel: string | null = null;
  if (isMotivated) {
    badgeLabel = '★ Motivated 2x';
  } else if (isPolished && polishRemainingSec !== null) {
    badgeLabel = `✦ Polished 2x (${formatDurationCompact(polishRemainingSec)} left)`;
  }

  const gridMarker = isMotivated ? '★' : isPolished ? '✦' : '';

  return {
    isMotivated,
    motivatedBy,
    isPolished,
    polishRemainingSec,
    badgeLabel,
    ariaPhrase: ariaParts.length > 0 ? ariaParts.join(', ') : null,
    gridMarker,
  };
}

export function countAidedBuildings(
  state: PlayerState,
  observation: SemanticObservation,
): CityAidCounts {
  const placedMap = new Map<string, PlacedBuildingWithAid>();
  for (const pb of state.city.buildings) {
    placedMap.set(pb.instanceId, pb as PlacedBuildingWithAid);
  }

  let motivatedCount = 0;
  let polishedCount = 0;
  for (const b of observation.buildings) {
    const aid = getBuildingAidInfo(
      b as BuildingStatusWithAid,
      placedMap.get(b.instanceId),
      observation.timestampMs,
    );
    if (aid.isMotivated) motivatedCount++;
    if (aid.isPolished) polishedCount++;
  }

  return {
    motivatedCount,
    polishedCount,
    totalAided: motivatedCount + polishedCount,
  };
}

export function formatBuildingSummary(
  building: BuildingStatusWithAid,
  def?: BuildingDef | null,
  placedBuilding?: PlacedBuildingWithAid | null,
  nowMs?: number,
): string {
  const { rotation, label: facingLabel } = getBuildingFacingDirection(building, placedBuilding);
  const rotatedSize = def
    ? getRotatedFootprint(def.footprint, rotation)
    : { width: building.width, height: building.height };

  let statusText: string;
  if (def?.requiresRoad && !building.connected) {
    statusText = `Disconnected from road (entrance facing ${facingLabel})`;
  } else if (building.status === 'constructing') {
    statusText = `Constructing (${formatDurationCompact(building.readyInSec ?? 0)} left)`;
  } else if (building.status === 'ready') {
    statusText = 'Ready to collect';
  } else if (building.status === 'producing') {
    statusText = `Producing (${formatDurationCompact(building.readyInSec ?? 0)} left)`;
  } else if (building.status === 'idle') {
    statusText = 'Idle (needs production order)';
  } else {
    statusText = 'Active';
  }

  const facingSuffix = def?.requiresRoad ? `, entrance facing ${facingLabel}` : '';
  const aid = getBuildingAidInfo(building, placedBuilding, nowMs);
  const aidSuffix = aid.ariaPhrase ? ` [${aid.ariaPhrase}]` : '';
  return `${building.name} at (${building.col},${building.row}) [${rotatedSize.width}x${rotatedSize.height}${facingSuffix}] — ${statusText}${aidSuffix}`;
}

export type AlertSeverity = 'warning' | 'action' | 'info';

export function classifyAlertSeverity(alert: string): AlertSeverity {
  const lower = alert.toLowerCase();
  if (
    lower.includes('unhappy') ||
    lower.includes('disconnected') ||
    lower.includes('low available population') ||
    lower.includes('bar is full')
  ) {
    return 'warning';
  }
  if (
    lower.includes('ready to collect') ||
    lower.includes('idle') ||
    lower.includes('expansion')
  ) {
    return 'action';
  }
  return 'info';
}

export interface BuildingGroups {
  ready: BuildingStatusSummary[];
  idleProduction: BuildingStatusSummary[];
  inProgress: BuildingStatusSummary[];
  disconnected: BuildingStatusSummary[];
  passive: BuildingStatusSummary[];
}

export function indexBuildingDefs(buildings: readonly BuildingDef[]): Map<string, BuildingDef> {
  const map = new Map<string, BuildingDef>();
  for (const b of buildings) {
    map.set(b.id, b);
  }
  return map;
}

export function indexPlacedBuildings(
  buildings: readonly PlacedBuilding[],
): Map<string, PlacedBuildingWithAid> {
  const map = new Map<string, PlacedBuildingWithAid>();
  for (const b of buildings) {
    map.set(b.instanceId, b as PlacedBuildingWithAid);
  }
  return map;
}

export function indexTechDefs(technologies: readonly TechDef[]): Map<string, TechDef> {
  const map = new Map<string, TechDef>();
  for (const t of technologies) {
    map.set(t.id, t);
  }
  return map;
}

export function groupBuildingsByStatus(
  buildings: readonly BuildingStatusSummary[],
  buildingDefMap: ReadonlyMap<string, BuildingDef>,
): BuildingGroups {
  const ready: BuildingStatusSummary[] = [];
  const idleProduction: BuildingStatusSummary[] = [];
  const inProgress: BuildingStatusSummary[] = [];
  const disconnected: BuildingStatusSummary[] = [];
  const passive: BuildingStatusSummary[] = [];

  for (const b of buildings) {
    const def = buildingDefMap.get(b.defId);
    const hasProduction = Boolean(def?.productionOptions && def.productionOptions.length > 0);
    const isDisconnected = Boolean(def?.requiresRoad && !b.connected);

    if (isDisconnected) {
      disconnected.push(b);
    }

    if (b.status === 'ready') {
      ready.push(b);
    } else if (b.status === 'idle' && hasProduction) {
      idleProduction.push(b);
    } else if (b.status === 'constructing' || b.status === 'producing') {
      inProgress.push(b);
    } else {
      passive.push(b);
    }
  }

  inProgress.sort((a, b) => (a.readyInSec ?? 0) - (b.readyInSec ?? 0) || a.name.localeCompare(b.name));
  ready.sort((a, b) => a.name.localeCompare(b.name) || a.col - b.col || a.row - b.row);
  idleProduction.sort(
    (a, b) => Number(b.connected) - Number(a.connected) || a.name.localeCompare(b.name),
  );

  return { ready, idleProduction, inProgress, disconnected, passive };
}

export function getGridFilterCounts(
  buildings: readonly BuildingStatusSummary[],
  buildingDefMap: ReadonlyMap<string, BuildingDef>,
): Record<GridHighlightFilter, number> {
  const counts: Record<GridHighlightFilter, number> = {
    all: buildings.length,
    ready: 0,
    idle: 0,
    disconnected: 0,
    residential: 0,
    production: 0,
    goods: 0,
    cultural_deco: 0,
    road: 0,
  };

  for (const b of buildings) {
    const def = buildingDefMap.get(b.defId);
    const hasProduction = Boolean(def?.productionOptions && def.productionOptions.length > 0);
    const isDisconnected = Boolean((def?.requiresRoad || def?.category === 'road') && !b.connected);

    if (b.status === 'ready') counts.ready++;
    if (b.status === 'idle' && hasProduction) counts.idle++;
    if (isDisconnected) counts.disconnected++;

    if (b.category === 'residential') counts.residential++;
    else if (b.category === 'production') counts.production++;
    else if (b.category === 'goods') counts.goods++;
    else if (b.category === 'cultural' || b.category === 'decoration') counts.cultural_deco++;
    else if (b.category === 'road') counts.road++;
  }

  return counts;
}

export function matchesGridHighlightFilter(
  cell: SpatialCell,
  filter: GridHighlightFilter,
): boolean {
  if (filter === 'all') return true;
  if (!cell.building) return false;

  switch (filter) {
    case 'ready':
      return cell.statusTag === 'ready';
    case 'idle':
      return (
        cell.statusTag === 'idle' &&
        Boolean(cell.buildingDef?.productionOptions && cell.buildingDef.productionOptions.length > 0)
      );
    case 'disconnected':
      return cell.statusTag === 'disconnected';
    case 'residential':
      return cell.building.category === 'residential';
    case 'production':
      return cell.building.category === 'production';
    case 'goods':
      return cell.building.category === 'goods';
    case 'cultural_deco':
      return (
        cell.building.category === 'cultural' || cell.building.category === 'decoration'
      );
    case 'road':
      return cell.building.category === 'road';
  }
}

export interface BuildableCatalogEntry {
  def: BuildingDef;
  unlocked: boolean;
  alreadyBuiltUnique: boolean;
  canAffordCost: boolean;
  hasEnoughPopulation: boolean;
  canBuildNow: boolean;
  disabledReasons: string[];
  costSummary: string;
}

export interface BuildableCategoryGroup {
  category: BuildingCategory;
  label: string;
  entries: BuildableCatalogEntry[];
}

export function groupUnlockedBuildingsByCategory(
  state: PlayerState,
  observation: SemanticObservation,
  gameData: GameDataBundle,
): BuildableCategoryGroup[] {
  const unlockedTechSet = new Set(state.research.unlockedTechs);
  const builtDefIds = new Set(state.city.buildings.map((b) => b.defId));
  const eraOrder = new Map<string, number>(gameData.eras.map((e) => [e.id, e.order]));
  const byCategory = new Map<BuildingCategory, BuildableCatalogEntry[]>();

  for (const cat of BUILDABLE_CATEGORY_ORDER) {
    byCategory.set(cat, []);
  }

  for (const def of gameData.buildings) {
    if (def.category === 'town_hall') continue;
    const unlocked = !def.unlockedByTech || unlockedTechSet.has(def.unlockedByTech);
    if (!unlocked) continue;

    const alreadyBuiltUnique = def.isUnique && builtDefIds.has(def.id);
    const canAffordCost = canAfford(state.inventory, def.buildCost);
    const hasEnoughPopulation =
      def.populationRequired === 0 || observation.population.available >= def.populationRequired;
    const costSummary = formatResourceBundle(def.buildCost);

    const disabledReasons: string[] = [];
    if (alreadyBuiltUnique) {
      disabledReasons.push('Already built in your city (unique)');
    }
    if (!canAffordCost) {
      disabledReasons.push(`Need ${costSummary}`);
    }
    if (!hasEnoughPopulation) {
      disabledReasons.push(
        `Need ${def.populationRequired} available population (have ${observation.population.available})`,
      );
    }

    const bucket = byCategory.get(def.category);
    if (bucket) {
      bucket.push({
        def,
        unlocked,
        alreadyBuiltUnique,
        canAffordCost,
        hasEnoughPopulation,
        canBuildNow: disabledReasons.length === 0,
        disabledReasons,
        costSummary,
      });
    }
  }

  const groups: BuildableCategoryGroup[] = [];
  for (const cat of BUILDABLE_CATEGORY_ORDER) {
    const entries = byCategory.get(cat) ?? [];
    if (entries.length === 0) continue;
    entries.sort(
      (a, b) =>
        (eraOrder.get(a.def.era) ?? 0) - (eraOrder.get(b.def.era) ?? 0) ||
        a.def.name.localeCompare(b.def.name),
    );
    groups.push({
      category: cat,
      label: getBuildingCategoryLabel(cat),
      entries,
    });
  }

  return groups;
}

export interface SellEligibility {
  allowed: boolean;
  reason?: string;
  refundSummary: string;
}

export function getSellEligibility(
  building: BuildingStatusSummary,
  def: BuildingDef | undefined,
  observation: SemanticObservation,
): SellEligibility {
  if (!def || !def.canSell) {
    return {
      allowed: false,
      reason: `${building.name} cannot be sold.`,
      refundSummary: 'none',
    };
  }
  const refundCoins = Math.floor((def.buildCost.coins ?? 0) * 0.25);
  const refundSupplies = Math.floor((def.buildCost.supplies ?? 0) * 0.25);
  const refundSummary = formatResourceBundle({
    coins: refundCoins || undefined,
    supplies: refundSupplies || undefined,
  });

  if (
    def.populationProvided > 0 &&
    building.status !== 'constructing' &&
    observation.population.available - def.populationProvided < 0
  ) {
    return {
      allowed: false,
      reason: `Cannot sell: ${def.populationProvided} population is currently employed.`,
      refundSummary,
    };
  }

  return { allowed: true, refundSummary };
}

export interface SpatialGridBounds {
  minCol: number;
  maxCol: number;
  minRow: number;
  maxRow: number;
  width: number;
  height: number;
}

export function getUnlockedGridBounds(city: CityState): SpatialGridBounds {
  const { width: maxGridW, height: maxGridH } = getGridDimensions(city);
  if (city.unlockedPlots.length === 0) {
    const fallbackMaxCol = Math.max(0, Math.min(city.plotSize - 1, maxGridW - 1));
    const fallbackMaxRow = Math.max(0, Math.min(city.plotSize - 1, maxGridH - 1));
    return {
      minCol: 0,
      maxCol: fallbackMaxCol,
      minRow: 0,
      maxRow: fallbackMaxRow,
      width: fallbackMaxCol + 1,
      height: fallbackMaxRow + 1,
    };
  }

  let minPlotX = Number.POSITIVE_INFINITY;
  let maxPlotX = Number.NEGATIVE_INFINITY;
  let minPlotY = Number.POSITIVE_INFINITY;
  let maxPlotY = Number.NEGATIVE_INFINITY;

  for (const key of city.unlockedPlots) {
    const { px, py } = decodePlot(key);
    if (px < minPlotX) minPlotX = px;
    if (px > maxPlotX) maxPlotX = px;
    if (py < minPlotY) minPlotY = py;
    if (py > maxPlotY) maxPlotY = py;
  }

  const minCol = Math.max(0, minPlotX * city.plotSize);
  const maxCol = Math.min(maxGridW - 1, (maxPlotX + 1) * city.plotSize - 1);
  const minRow = Math.max(0, minPlotY * city.plotSize);
  const maxRow = Math.min(maxGridH - 1, (maxPlotY + 1) * city.plotSize - 1);

  return {
    minCol,
    maxCol,
    minRow,
    maxRow,
    width: Math.max(1, maxCol - minCol + 1),
    height: Math.max(1, maxRow - minRow + 1),
  };
}

export type SpatialCellStatusTag =
  | 'ready'
  | 'idle'
  | 'constructing'
  | 'producing'
  | 'disconnected'
  | 'road'
  | 'passive'
  | 'empty'
  | 'locked';

export type SpatialCellCategoryGroup = BuildingCategory | 'empty' | 'locked';

export interface SpatialCellEdges {
  top: boolean;
  right: boolean;
  bottom: boolean;
  left: boolean;
}

export interface SpatialCell {
  col: number;
  row: number;
  unlocked: boolean;
  building: BuildingStatusWithAid | null;
  placedBuilding: PlacedBuildingWithAid | null;
  buildingDef: BuildingDef | null;
  categoryGroup: SpatialCellCategoryGroup;
  aid: BuildingAidInfo;
  rotation: BuildingRotation;
  entranceFacing: EntranceFacing | null;
  entranceInfo: EntranceInfo | null;
  isEntranceTile: boolean;
  entranceArrow: string;
  isOrigin: boolean;
  isLabelTile: boolean;
  edges: SpatialCellEdges;
  abbreviation: string;
  statusTag: SpatialCellStatusTag;
  statusMarker: string;
  ariaLabel: string;
}

export interface SpatialGridModel {
  bounds: SpatialGridBounds;
  rows: SpatialCell[][];
}

const EMPTY_AID_INFO: BuildingAidInfo = {
  isMotivated: false,
  motivatedBy: null,
  isPolished: false,
  polishRemainingSec: null,
  badgeLabel: null,
  ariaPhrase: null,
  gridMarker: '',
};

const ALL_EDGES: SpatialCellEdges = { top: true, right: true, bottom: true, left: true };

function describeBuildingCellStatus(
  building: BuildingStatusSummary,
  def: BuildingDef | null,
): { statusTag: SpatialCellStatusTag; statusMarker: string; text: string } {
  if (def?.category === 'road') {
    if (!building.connected) {
      return { statusTag: 'disconnected', statusMarker: '!', text: 'disconnected road' };
    }
    return { statusTag: 'road', statusMarker: '', text: 'connected road' };
  }
  if (def?.requiresRoad && !building.connected) {
    return { statusTag: 'disconnected', statusMarker: '!', text: 'disconnected from road' };
  }
  switch (building.status) {
    case 'ready':
      return { statusTag: 'ready', statusMarker: '!', text: 'Ready to collect' };
    case 'idle':
      return { statusTag: 'idle', statusMarker: 'Z', text: 'Idle' };
    case 'constructing':
      return {
        statusTag: 'constructing',
        statusMarker: 'C',
        text: `Constructing, ${formatDurationLong(building.readyInSec ?? 0)} remaining`,
      };
    case 'producing':
      return {
        statusTag: 'producing',
        statusMarker: 'P',
        text: `Producing, ${formatDurationLong(building.readyInSec ?? 0)} remaining`,
      };
    case 'passive':
    default:
      return { statusTag: 'passive', statusMarker: '', text: 'Active' };
  }
}

export function buildSpatialGrid(
  state: PlayerState,
  observation: SemanticObservation,
  gameData: GameDataBundle,
): SpatialGridModel {
  const bounds = getUnlockedGridBounds(state.city);
  const defMap = indexBuildingDefs(gameData.buildings);
  const placedMap = indexPlacedBuildings(state.city.buildings);

  const occupancy = new Map<
    string,
    {
      building: BuildingStatusWithAid;
      placedBuilding: PlacedBuildingWithAid | null;
      buildingDef: BuildingDef | null;
      footprint: Footprint;
      rotation: BuildingRotation;
      entranceInfo: EntranceInfo | null;
    }
  >();

  for (const b of observation.buildings) {
    const placedBuilding = placedMap.get(b.instanceId) ?? null;
    const buildingDef = defMap.get(b.defId) ?? null;
    const { rotation } = getBuildingFacingDirection(b, placedBuilding);
    const footprint = buildingDef
      ? getRotatedFootprint(buildingDef.footprint, rotation)
      : { width: b.width, height: b.height };
    const entranceInfo = buildingDef
      ? getEntranceInfo(b.col, b.row, buildingDef, rotation)
      : null;

    for (let dc = 0; dc < footprint.width; dc++) {
      for (let dr = 0; dr < footprint.height; dr++) {
        occupancy.set(encodeTile(b.col + dc, b.row + dr), {
          building: b as BuildingStatusWithAid,
          placedBuilding,
          buildingDef,
          footprint,
          rotation,
          entranceInfo,
        });
      }
    }
  }

  const sameBuilding = (col: number, row: number, instanceId: string): boolean => {
    const neighbor = occupancy.get(encodeTile(col, row));
    return neighbor?.building.instanceId === instanceId;
  };

  const rows: SpatialCell[][] = [];
  for (let row = bounds.minRow; row <= bounds.maxRow; row++) {
    const rowCells: SpatialCell[] = [];
    for (let col = bounds.minCol; col <= bounds.maxCol; col++) {
      const unlocked = isTileUnlocked(state.city, col, row);
      const entry = occupancy.get(encodeTile(col, row)) ?? null;

      if (!unlocked) {
        rowCells.push({
          col,
          row,
          unlocked: false,
          building: null,
          placedBuilding: null,
          buildingDef: null,
          categoryGroup: 'locked',
          aid: EMPTY_AID_INFO,
          rotation: 0,
          entranceFacing: null,
          entranceInfo: null,
          isEntranceTile: false,
          entranceArrow: '',
          isOrigin: false,
          isLabelTile: false,
          edges: ALL_EDGES,
          abbreviation: '×',
          statusTag: 'locked',
          statusMarker: '',
          ariaLabel: `Column ${col}, Row ${row}: Locked land, expand city to unlock`,
        });
        continue;
      }

      if (!entry) {
        rowCells.push({
          col,
          row,
          unlocked: true,
          building: null,
          placedBuilding: null,
          buildingDef: null,
          categoryGroup: 'empty',
          aid: EMPTY_AID_INFO,
          rotation: 0,
          entranceFacing: null,
          entranceInfo: null,
          isEntranceTile: false,
          entranceArrow: '',
          isOrigin: false,
          isLabelTile: false,
          edges: ALL_EDGES,
          abbreviation: '·',
          statusTag: 'empty',
          statusMarker: '',
          ariaLabel: `Column ${col}, Row ${row}: Empty unlocked land`,
        });
        continue;
      }

      const { building, placedBuilding, buildingDef, footprint, rotation, entranceInfo } = entry;
      const isOrigin = building.col === col && building.row === row;
      const labelCol = building.col + Math.floor((footprint.width - 1) / 2);
      const labelRow = building.row + Math.floor((footprint.height - 1) / 2);
      const isLabelTile = col === labelCol && row === labelRow;

      const isEntranceTile = Boolean(
        buildingDef?.requiresRoad &&
          entranceInfo &&
          entranceInfo.entranceTile.col === col &&
          entranceInfo.entranceTile.row === row,
      );
      const abbreviation = buildingDef
        ? getBuildingAbbreviation(buildingDef)
        : building.name.slice(0, 2).toUpperCase();
      const statusInfo = describeBuildingCellStatus(building, buildingDef);
      const aid = getBuildingAidInfo(building, placedBuilding, observation.timestampMs);
      const facing = entranceInfo?.facing ?? building.entranceFacing ?? ROTATION_FACING_MAP[rotation];
      const facingLabel = formatFacingDirection(facing);

      const edges: SpatialCellEdges = {
        top: !sameBuilding(col, row - 1, building.instanceId),
        right: !sameBuilding(col + 1, row, building.instanceId),
        bottom: !sameBuilding(col, row + 1, building.instanceId),
        left: !sameBuilding(col - 1, row, building.instanceId),
      };

      const roadPhrase =
        buildingDef?.category === 'road'
          ? ''
          : buildingDef?.requiresRoad
            ? building.connected
              ? ', road-connected'
              : ', disconnected from road'
            : ', no road required';
      const entrancePhrase = buildingDef?.requiresRoad
        ? isEntranceTile
          ? `, entrance tile facing ${facingLabel}`
          : `, entrance facing ${facingLabel}`
        : '';
      const sizePhrase = `${footprint.width} by ${footprint.height}`;
      const originPhrase = isOrigin
        ? `${building.name}, ${sizePhrase}`
        : `${building.name} (part of ${sizePhrase} at Column ${building.col}, Row ${building.row})`;
      const aidPhrase = aid.ariaPhrase ? `, ${aid.ariaPhrase}` : '';

      const ariaLabel = `Column ${col}, Row ${row}: ${originPhrase}${entrancePhrase}${roadPhrase}, ${statusInfo.text}${aidPhrase}`;

      rowCells.push({
        col,
        row,
        unlocked: true,
        building,
        placedBuilding,
        buildingDef,
        categoryGroup: building.category,
        aid,
        rotation,
        entranceFacing: buildingDef?.requiresRoad ? facing : null,
        entranceInfo,
        isEntranceTile,
        entranceArrow: isEntranceTile ? FACING_ARROW_MAP[facing] : '',
        isOrigin,
        isLabelTile,
        edges,
        abbreviation,
        statusTag: statusInfo.statusTag,
        statusMarker: statusInfo.statusMarker,
        ariaLabel,
      });
    }
    rows.push(rowCells);
  }

  return { bounds, rows };
}

export function moveGridCursor(
  current: { col: number; row: number },
  key: string,
  bounds: SpatialGridBounds,
  ctrlKey = false,
): { col: number; row: number } | null {
  switch (key) {
    case 'ArrowUp':
      return { col: current.col, row: Math.max(bounds.minRow, current.row - 1) };
    case 'ArrowDown':
      return { col: current.col, row: Math.min(bounds.maxRow, current.row + 1) };
    case 'ArrowLeft':
      return { col: Math.max(bounds.minCol, current.col - 1), row: current.row };
    case 'ArrowRight':
      return { col: Math.min(bounds.maxCol, current.col + 1), row: current.row };
    case 'Home':
      return ctrlKey
        ? { col: bounds.minCol, row: bounds.minRow }
        : { col: bounds.minCol, row: current.row };
    case 'End':
      return ctrlKey
        ? { col: bounds.maxCol, row: bounds.maxRow }
        : { col: bounds.maxCol, row: current.row };
    case 'PageUp':
      return { col: current.col, row: bounds.minRow };
    case 'PageDown':
      return { col: current.col, row: bounds.maxRow };
    default:
      return null;
  }
}

export function canPlaceAtCoordinate(
  city: CityState,
  buildings: readonly BuildingStatusSummary[],
  def: BuildingDef,
  col: number,
  row: number,
  rotation: BuildingRotation = 0,
): { ok: true } | { ok: false; reason: string } {
  const occupied = new Map<string, string>();
  for (const b of buildings) {
    for (let dc = 0; dc < b.width; dc++) {
      for (let dr = 0; dr < b.height; dr++) {
        occupied.set(encodeTile(b.col + dc, b.row + dr), b.name);
      }
    }
  }

  const rotated = getRotatedFootprint(def.footprint, rotation);
  for (let dc = 0; dc < rotated.width; dc++) {
    for (let dr = 0; dr < rotated.height; dr++) {
      const tc = col + dc;
      const tr = row + dr;
      if (!isTileUnlocked(city, tc, tr)) {
        return {
          ok: false,
          reason: `Tile (${tc}, ${tr}) is outside unlocked land.`,
        };
      }
      const occupant = occupied.get(encodeTile(tc, tr));
      if (occupant) {
        return {
          ok: false,
          reason: `Tile (${tc}, ${tr}) is occupied by ${occupant}.`,
        };
      }
    }
  }

  return { ok: true };
}

export interface PlacementRotationEvaluation {
  rotation: BuildingRotation;
  footprint: Footprint;
  canPlace: boolean;
  placementReason: string | null;
  requiresRoad: boolean;
  entranceInfo: EntranceInfo;
  facingLabel: string;
  entranceConnected: boolean;
  entranceFeedback: string;
  connectedRotations: BuildingRotation[];
}

export function evaluatePlacementWithRotation(
  city: CityState,
  buildings: readonly BuildingStatusSummary[],
  def: BuildingDef,
  col: number,
  row: number,
  rotation: BuildingRotation = 0,
): PlacementRotationEvaluation {
  const footprint = getRotatedFootprint(def.footprint, rotation);
  const placeCheck = canPlaceAtCoordinate(city, buildings, def, col, row, rotation);
  const entranceInfo = getEntranceInfo(col, row, def, rotation);
  const facingLabel = formatFacingDirection(entranceInfo.facing);

  const connectedRoadTiles = new Set<string>();
  for (const b of buildings) {
    if (b.category === 'road' && b.connected) {
      connectedRoadTiles.add(encodeTile(b.col, b.row));
    }
  }

  const isRoadConnectedFor = (rot: BuildingRotation): boolean => {
    if (!def.requiresRoad) return true;
    const info = getEntranceInfo(col, row, def, rot);
    return connectedRoadTiles.has(encodeTile(info.roadCheckTile.col, info.roadCheckTile.row));
  };

  const entranceConnected = isRoadConnectedFor(rotation);
  const connectedRotations = def.requiresRoad
    ? ALL_ROTATIONS.filter(
        (rot) =>
          canPlaceAtCoordinate(city, buildings, def, col, row, rot).ok && isRoadConnectedFor(rot),
      )
    : [...ALL_ROTATIONS];

  let entranceFeedback: string;
  if (!def.requiresRoad) {
    entranceFeedback = `No road connection required (facing ${facingLabel}).`;
  } else if (entranceConnected) {
    entranceFeedback = `Entrance at (${entranceInfo.entranceTile.col}, ${entranceInfo.entranceTile.row}) faces ${facingLabel} onto connected road — Active!`;
  } else {
    const suggestion =
      connectedRotations.length > 0
        ? ` Try rotating to ${connectedRotations.map((r) => formatRotationLabel(r)).join(' or ')} to connect.`
        : ' Place or extend a road to the entrance tile so it becomes active.';
    entranceFeedback = `Entrance at (${entranceInfo.entranceTile.col}, ${entranceInfo.entranceTile.row}) faces ${facingLabel} (no connected road at (${entranceInfo.roadCheckTile.col}, ${entranceInfo.roadCheckTile.row})) — rotate to connect.${suggestion}`;
  }

  return {
    rotation,
    footprint,
    canPlace: placeCheck.ok,
    placementReason: placeCheck.ok ? null : placeCheck.reason,
    requiresRoad: def.requiresRoad,
    entranceInfo,
    facingLabel,
    entranceConnected,
    entranceFeedback,
    connectedRotations,
  };
}

export interface ExpansionPlotDescription {
  px: number;
  py: number;
  key: string;
  label: string;
  tileRange: string;
}

export function describeExpansionPlot(plot: PlotCoord, plotSize: number): ExpansionPlotDescription {
  const startCol = plot.px * plotSize;
  const endCol = startCol + plotSize - 1;
  const startRow = plot.py * plotSize;
  const endRow = startRow + plotSize - 1;
  const tileRange = `Columns ${startCol}–${endCol}, Rows ${startRow}–${endRow}`;
  return {
    px: plot.px,
    py: plot.py,
    key: `${plot.px},${plot.py}`,
    label: `Plot (${plot.px}, ${plot.py})`,
    tileRange,
  };
}

export type TechCardStatus =
  | 'unlocked'
  | 'ready_to_unlock'
  | 'researching'
  | 'available'
  | 'locked';

export interface TechPrerequisiteInfo {
  id: string;
  name: string;
  met: boolean;
}

export interface TechCardModel {
  tech: TechDef;
  status: TechCardStatus;
  statusLabel: string;
  invested: number;
  required: number;
  remainingRp: number;
  progressPercent: number;
  prerequisites: TechPrerequisiteInfo[];
  prereqsMet: boolean;
  canInvestRp: boolean;
  maxInvestableRp: number;
  canAffordUnlock: boolean;
  canUnlockNow: boolean;
  unlockCostSummary: string;
  unlockBuildingNames: string[];
  unlocksSummary: string;
}

export interface EraTechSection {
  era: EraDef;
  isCurrentEra: boolean;
  unlockedCount: number;
  totalCount: number;
  techs: TechCardModel[];
}

export function groupTechsByEra(
  state: PlayerState,
  observation: SemanticObservation,
  gameData: GameDataBundle,
): EraTechSection[] {
  const unlockedSet = new Set(state.research.unlockedTechs);
  const techMap = indexTechDefs(gameData.technologies);
  const buildingMap = indexBuildingDefs(gameData.buildings);
  const availableRp = observation.resources.researchPoints;
  const sortedEras = [...gameData.eras].sort((a, b) => a.order - b.order);

  return sortedEras.map((era) => {
    const eraTechs = gameData.technologies.filter((t) => t.era === era.id);
    const models: TechCardModel[] = eraTechs.map((tech) => {
      const isUnlocked = unlockedSet.has(tech.id);
      const prerequisites: TechPrerequisiteInfo[] = tech.prerequisites.map((prereqId) => ({
        id: prereqId,
        name: techMap.get(prereqId)?.name ?? prereqId,
        met: unlockedSet.has(prereqId),
      }));
      const prereqsMet = prerequisites.every((p) => p.met);

      const invested = isUnlocked
        ? tech.researchPointsCost
        : Math.min(tech.researchPointsCost, state.research.investedByTech[tech.id] ?? 0);
      const required = tech.researchPointsCost;
      const remainingRp = Math.max(0, required - invested);
      const progressPercent = Math.min(100, Math.round((invested / required) * 100));

      const canAffordUnlock = canAfford(state.inventory, tech.unlockCost);
      const canInvestRp = !isUnlocked && prereqsMet && remainingRp > 0 && availableRp > 0;
      const maxInvestableRp = canInvestRp ? Math.min(availableRp, remainingRp) : 0;
      const canUnlockNow = !isUnlocked && prereqsMet && remainingRp === 0 && canAffordUnlock;

      let status: TechCardStatus;
      let statusLabel: string;
      if (isUnlocked) {
        status = 'unlocked';
        statusLabel = 'Unlocked';
      } else if (!prereqsMet) {
        status = 'locked';
        statusLabel = 'Locked';
      } else if (remainingRp === 0) {
        status = 'ready_to_unlock';
        statusLabel = 'Ready to Unlock';
      } else if (invested > 0) {
        status = 'researching';
        statusLabel = 'Researching';
      } else {
        status = 'available';
        statusLabel = 'Researching';
      }

      const unlockBuildingNames = tech.unlocksBuildings.map(
        (bId) => buildingMap.get(bId)?.name ?? bId,
      );
      const unlockParts = [...unlockBuildingNames];
      if (tech.grantsExpansions > 0) {
        unlockParts.push(
          `+${tech.grantsExpansions} City Expansion${tech.grantsExpansions === 1 ? '' : 's'}`,
        );
      }

      return {
        tech,
        status,
        statusLabel,
        invested,
        required,
        remainingRp,
        progressPercent,
        prerequisites,
        prereqsMet,
        canInvestRp,
        maxInvestableRp,
        canAffordUnlock,
        canUnlockNow,
        unlockCostSummary: formatResourceBundle(tech.unlockCost),
        unlockBuildingNames,
        unlocksSummary: unlockParts.length > 0 ? unlockParts.join(', ') : 'Era advancement',
      };
    });

    return {
      era,
      isCurrentEra: state.era === era.id,
      unlockedCount: models.filter((m) => m.status === 'unlocked').length,
      totalCount: models.length,
      techs: models,
    };
  });
}
