import type {
  ArmySlot,
  AutoBattleClash,
  AutoBattleOutcomeLabel,
  BattleState,
  BattleUnit,
  CampaignSectorStatus,
  EraId,
  LegalBattleAttack,
  LegalBattleMove,
  PlayerState,
  ResourceBundle,
  SectorVisibility,
  SemanticObservation,
  TerrainType,
  UnitDef,
  UnitType,
} from '@tatara/contracts';
import { estimateBattleDamage, getTerrainAt, manhattanDistance } from '@tatara/sim-core';

export const MAX_SQUAD_SIZE = 8;

export interface TerrainMeta {
  type: TerrainType;
  label: string;
  shortCode: string;
  symbol: string;
  bonusShort: string;
  bonusLong: string;
  moveCost: number;
}

export interface UnitDisplayMeta {
  unitType: UnitType;
  name: string;
  shortCode: string;
  symbol: string;
  roleLabel: string;
  counterTag: string;
  bonusSummary: string;
}

export interface SectorTerrainBadge {
  type: TerrainType;
  symbol: string;
  label: string;
  bonusShort: string;
  count: number;
}

export interface SquadTokenGroup {
  unitType: UnitType;
  name: string;
  shortCode: string;
  symbol: string;
  count: number;
}

export interface RewardToken {
  kind: 'coins' | 'supplies' | 'good' | 'score';
  symbol: string;
  shortText: string;
  ariaLabel: string;
}

export interface CampaignEraGroup {
  era: EraId;
  eraLabel: string;
  sectors: CampaignSectorStatus[];
  conqueredCount: number;
}

export interface BattleCounts {
  playerAlive: number;
  playerTotal: number;
  enemyAlive: number;
  enemyTotal: number;
}

export interface AttackPreviewSummary {
  damageText: string;
  headline: string;
  detail: string;
  isLethalGuaranteed: boolean;
  isLethalPossible: boolean;
}

export interface RecommendedMoveOrder {
  col: number;
  row: number;
  terrain: TerrainType;
  moveCost: number;
  reason: string;
  priority: number;
}

export interface MoveAndAttackOrder {
  targetUnitId: string;
  targetName: string;
  targetCol: number;
  targetRow: number;
  targetHp: number;
  targetMaxHp: number;
  moveToCol: number;
  moveToRow: number;
  moveTerrain: TerrainType;
  estimatedMinDamage: number;
  estimatedMaxDamage: number;
  terrainNote: string;
  bonusNote: string | null;
  isLethalGuaranteed: boolean;
  isLethalPossible: boolean;
}

export interface BattleOutcomeSummary {
  title: string;
  tone: 'victory' | 'defeat' | 'retreated' | 'active';
  message: string;
  rewardsText: string | null;
}

export interface LevyEligibility {
  canLevy: boolean;
  reason: string | null;
  willDraftWorkshops: boolean;
  projectedStaffingPct: number;
}

export interface RngBadgeDisplay {
  label: string;
  symbol: string;
  tone: 'positive' | 'neutral' | 'negative';
}

const ERA_ORDER: readonly EraId[] = ['stone_age', 'bronze_age', 'iron_age'];

const ERA_RANK: Record<EraId, number> = {
  stone_age: 0,
  bronze_age: 1,
  iron_age: 2,
};

const ERA_LABELS: Record<EraId, string> = {
  stone_age: 'Stone Age',
  bronze_age: 'Bronze Age',
  iron_age: 'Iron Age',
};

const TERRAIN_META: Record<TerrainType, TerrainMeta> = {
  plains: {
    type: 'plains',
    label: 'Plains',
    shortCode: 'PL',
    symbol: '·',
    bonusShort: 'Open',
    bonusLong: 'Open ground (1 move cost, no combat modifier)',
    moveCost: 1,
  },
  forest: {
    type: 'forest',
    label: 'Forest',
    shortCode: 'FR',
    symbol: '♣',
    bonusShort: '+2 DEF',
    bonusLong: 'Forest cover (+2 Defense for units standing here, 1 move cost)',
    moveCost: 1,
  },
  hills: {
    type: 'hills',
    label: 'Hills',
    shortCode: 'HL',
    symbol: '▲',
    bonusShort: '+2 RNG',
    bonusLong: 'High ground (+2 Ranged Attack for ranged units standing here, 1 move cost)',
    moveCost: 1,
  },
  swamp: {
    type: 'swamp',
    label: 'Swamp',
    shortCode: 'SW',
    symbol: '≈',
    bonusShort: 'Slow 2m',
    bonusLong: 'Marshy swamp (costs 2 movement points to enter)',
    moveCost: 2,
  },
};

const UNIT_META: Record<UnitType, UnitDisplayMeta> = {
  spearfighter: {
    unitType: 'spearfighter',
    name: 'Spearfighter',
    shortCode: 'SP',
    symbol: '⚔',
    roleLabel: 'Light Melee',
    counterTag: '+vs Cavalry · Forest +2 DEF',
    bonusSummary: '+3 Attack vs Outrider Horseman; Forest +2 DEF',
  },
  slinger: {
    unitType: 'slinger',
    name: 'Slinger',
    shortCode: 'SL',
    symbol: '◎',
    roleLabel: 'Ranged (Range 3)',
    counterTag: '+vs Heavy · Hills +2 ATK',
    bonusSummary: '+2 Attack vs Bronze Warrior; +2 Attack from Hills',
  },
  archer: {
    unitType: 'archer',
    name: 'Archer',
    shortCode: 'AR',
    symbol: '➶',
    roleLabel: 'Long Ranged (Range 4)',
    counterTag: '+25% vs Heavy · Hills +20%',
    bonusSummary: '+25% vs Heavy Infantry; +20% Volley on Hills',
  },
  warrior: {
    unitType: 'warrior',
    name: 'Bronze Warrior',
    shortCode: 'WR',
    symbol: '⛨',
    roleLabel: 'Heavy Melee',
    counterTag: '+vs Spearfighter · Armor',
    bonusSummary: '+3 Attack vs Spearfighter; High Armor',
  },
  horseman: {
    unitType: 'horseman',
    name: 'Outrider Horseman',
    shortCode: 'HR',
    symbol: '♞',
    roleLabel: 'Fast Cavalry',
    counterTag: '+vs Ranged · Move 4',
    bonusSummary: '+3 Attack vs Ranged; Slowed in Swamp',
  },
};

const GOODS_LABELS: Record<string, string> = {
  stone: 'Stone',
  lumber: 'Lumber',
  clay: 'Clay',
  copper: 'Copper',
  dye: 'Dye',
  wine: 'Wine',
  iron_sand: 'Iron Sand',
  charcoal: 'Charcoal',
  cloth: 'Cloth',
};

export function getEraRank(era: EraId): number {
  return ERA_RANK[era] ?? 0;
}

export function formatEraName(era: EraId): string {
  return ERA_LABELS[era] ?? era;
}

export function getTerrainMeta(terrain: TerrainType): TerrainMeta {
  return TERRAIN_META[terrain];
}

export function getUnitMeta(unitType: UnitType): UnitDisplayMeta {
  return UNIT_META[unitType];
}

export function formatGoodName(goodId: string): string {
  return (
    GOODS_LABELS[goodId] ??
    goodId
      .split('_')
      .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : ''))
      .join(' ')
  );
}

export function formatArmySummary(slots: readonly ArmySlot[]): string {
  if (slots.length === 0) return 'None';
  return slots
    .map((slot) => `${slot.count}× ${getUnitMeta(slot.unitType).name}`)
    .join(', ');
}

export function formatSquadList(squad: readonly UnitType[]): string {
  if (squad.length === 0) return 'None';
  const counts = new Map<UnitType, number>();
  for (const unitType of squad) {
    counts.set(unitType, (counts.get(unitType) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([unitType, count]) => `${count}× ${getUnitMeta(unitType).name}`)
    .join(', ');
}

export function groupSquadTokens(squad: readonly UnitType[]): SquadTokenGroup[] {
  const counts = new Map<UnitType, number>();
  for (const unitType of squad) {
    counts.set(unitType, (counts.get(unitType) ?? 0) + 1);
  }
  return Array.from(counts.entries()).map(([unitType, count]) => {
    const meta = getUnitMeta(unitType);
    return {
      unitType,
      name: meta.name,
      shortCode: meta.shortCode,
      symbol: meta.symbol,
      count,
    };
  });
}

export function groupArmySlotTokens(slots: readonly ArmySlot[]): SquadTokenGroup[] {
  return slots.map((slot) => {
    const meta = getUnitMeta(slot.unitType);
    return {
      unitType: slot.unitType,
      name: meta.name,
      shortCode: meta.shortCode,
      symbol: meta.symbol,
      count: slot.count,
    };
  });
}

export function extractSectorTerrainBadges(
  terrainRows: readonly (readonly TerrainType[])[],
): SectorTerrainBadge[] {
  const counts = new Map<TerrainType, number>();
  for (const row of terrainRows) {
    for (const tile of row) {
      counts.set(tile, (counts.get(tile) ?? 0) + 1);
    }
  }

  const tacticalTypes: TerrainType[] = ['forest', 'hills', 'swamp'];
  const badges: SectorTerrainBadge[] = [];
  for (const type of tacticalTypes) {
    const count = counts.get(type) ?? 0;
    if (count > 0) {
      const meta = getTerrainMeta(type);
      badges.push({
        type,
        symbol: meta.symbol,
        label: meta.label,
        bonusShort: meta.bonusShort,
        count,
      });
    }
  }

  if (badges.length === 0) {
    const meta = getTerrainMeta('plains');
    badges.push({
      type: 'plains',
      symbol: meta.symbol,
      label: meta.label,
      bonusShort: meta.bonusShort,
      count: counts.get('plains') ?? 0,
    });
  }

  badges.sort((a, b) => b.count - a.count);
  return badges;
}

export function extractRewardTokens(
  rewards?: ResourceBundle,
  scoreReward?: number,
): RewardToken[] {
  const tokens: RewardToken[] = [];
  if (rewards?.coins) {
    tokens.push({
      kind: 'coins',
      symbol: '◉',
      shortText: `${rewards.coins.toLocaleString()} Coins`,
      ariaLabel: `${rewards.coins.toLocaleString()} Coins`,
    });
  }
  if (rewards?.supplies) {
    tokens.push({
      kind: 'supplies',
      symbol: '⚒',
      shortText: `${rewards.supplies.toLocaleString()} Sup`,
      ariaLabel: `${rewards.supplies.toLocaleString()} Supplies`,
    });
  }
  if (rewards?.goods) {
    for (const [goodId, amount] of Object.entries(rewards.goods)) {
      if (amount && amount > 0) {
        const name = formatGoodName(goodId);
        tokens.push({
          kind: 'good',
          symbol: '◆',
          shortText: `${amount} ${name}`,
          ariaLabel: `${amount} ${name}`,
        });
      }
    }
  }
  if (scoreReward && scoreReward > 0) {
    tokens.push({
      kind: 'score',
      symbol: '★',
      shortText: `+${scoreReward} Score`,
      ariaLabel: `+${scoreReward} Score`,
    });
  }
  return tokens;
}

export function formatRewardsSummary(
  rewards?: ResourceBundle,
  scoreReward?: number,
): string {
  const parts: string[] = [];
  if (rewards?.coins) {
    parts.push(`${rewards.coins.toLocaleString()} Coins`);
  }
  if (rewards?.supplies) {
    parts.push(`${rewards.supplies.toLocaleString()} Supplies`);
  }
  if (rewards?.goods) {
    for (const [goodId, amount] of Object.entries(rewards.goods)) {
      if (amount && amount > 0) {
        parts.push(`${amount} ${formatGoodName(goodId)}`);
      }
    }
  }
  if (scoreReward && scoreReward > 0) {
    parts.push(`+${scoreReward} Score`);
  }
  return parts.length > 0 ? parts.join(' • ') : 'No rewards';
}

export function evaluateUnitLevyEligibility(
  unit: UnitDef,
  state: PlayerState,
  observation: SemanticObservation,
): LevyEligibility {
  const currentSquad = state.army?.squad ?? [];
  const used = observation.population.used;
  const available = observation.population.available;
  const nextAvailable = available - unit.populationCost;
  const maxTemporaryDraft = Math.floor(used * 0.8);
  const willDraftWorkshops = nextAvailable < 0;
  const projectedMult = willDraftWorkshops
    ? Math.max(0.5, (used + nextAvailable) / Math.max(1, used))
    : 1;
  const projectedStaffingPct = Math.round(projectedMult * 100);

  if (currentSquad.length >= MAX_SQUAD_SIZE) {
    return {
      canLevy: false,
      reason: `Squad full (${MAX_SQUAD_SIZE}/${MAX_SQUAD_SIZE})`,
      willDraftWorkshops,
      projectedStaffingPct,
    };
  }

  if (getEraRank(unit.era) > getEraRank(state.era)) {
    return {
      canLevy: false,
      reason: `Requires ${formatEraName(unit.era)}`,
      willDraftWorkshops,
      projectedStaffingPct,
    };
  }

  if (state.inventory.supplies < unit.equipSuppliesCost) {
    return {
      canLevy: false,
      reason: `Need ${unit.equipSuppliesCost} sup`,
      willDraftWorkshops,
      projectedStaffingPct,
    };
  }

  if (nextAvailable < -maxTemporaryDraft) {
    return {
      canLevy: false,
      reason: `Need ${unit.populationCost} pop (build housing)`,
      willDraftWorkshops: true,
      projectedStaffingPct,
    };
  }

  return {
    canLevy: true,
    reason: null,
    willDraftWorkshops,
    projectedStaffingPct,
  };
}

export function getOutcomeBadgeClass(label: AutoBattleOutcomeLabel): string {
  switch (label) {
    case 'Decisive Victory':
    case 'Favorable':
      return 'badge-ready';
    case 'Close Fight':
    case 'Risky':
      return 'badge-warning';
    case 'Unfavorable':
      return 'badge-danger';
  }
}

export function formatVisibilityLabel(visibility: SectorVisibility): string {
  switch (visibility) {
    case 'full':
      return '👁 Full Intel — All enemy units visible';
    case 'partial':
      return '◐ Partial Intel — Some enemy units hidden';
    case 'hidden':
      return '◌ Fog of War — Scout required';
  }
}

export function formatRngDeltaBadge(rngDeltaPct: number, rngReason: string): RngBadgeDisplay {
  const sign = rngDeltaPct > 0 ? '+' : '';
  const label = `${sign}${rngDeltaPct}% · ${rngReason}`;
  if (rngDeltaPct >= 3) {
    return { label, symbol: '▲', tone: 'positive' };
  }
  if (rngDeltaPct <= -3) {
    return { label, symbol: '▼', tone: 'negative' };
  }
  return { label, symbol: '•', tone: 'neutral' };
}

export function formatClashMathFormula(clash: AutoBattleClash): string {
  const sign = clash.rngDeltaPct > 0 ? '+' : '';
  const elim = clash.eliminated ? ' · Eliminated!' : '';
  return `Base ${clash.baseDamage.toFixed(1)} × Counter ${clash.counterMultiplier.toFixed(2)}× × Terrain ${clash.terrainMultiplier.toFixed(2)}× × Roll ${clash.rngMultiplier.toFixed(2)}× (${sign}${clash.rngDeltaPct}%) = ${clash.finalDamage} dmg · HP ${clash.defenderHpBefore} → ${clash.defenderHpAfter}${elim}`;
}

export function groupSectorsByEra(
  sectors: readonly CampaignSectorStatus[],
): CampaignEraGroup[] {
  const sorted = [...sectors].sort((a, b) => a.order - b.order);
  const groups: CampaignEraGroup[] = [];

  for (const era of ERA_ORDER) {
    const eraSectors = sorted.filter((s) => s.era === era);
    if (eraSectors.length === 0) continue;
    groups.push({
      era,
      eraLabel: formatEraName(era),
      sectors: eraSectors,
      conqueredCount: eraSectors.filter((s) => s.conquered).length,
    });
  }

  return groups;
}

export function getActiveBattleUnit(battle: BattleState): BattleUnit | null {
  if (!battle.activeUnitId) return null;
  return battle.units.find((u) => u.id === battle.activeUnitId && u.hp > 0) ?? null;
}

export function getUnitAt(
  battle: BattleState,
  col: number,
  row: number,
): BattleUnit | null {
  return battle.units.find((u) => u.hp > 0 && u.col === col && u.row === row) ?? null;
}

export function getBattleCounts(battle: BattleState): BattleCounts {
  let playerAlive = 0;
  let playerTotal = 0;
  let enemyAlive = 0;
  let enemyTotal = 0;

  for (const u of battle.units) {
    if (u.owner === 'player') {
      playerTotal += 1;
      if (u.hp > 0) playerAlive += 1;
    } else {
      enemyTotal += 1;
      if (u.hp > 0) enemyAlive += 1;
    }
  }

  return { playerAlive, playerTotal, enemyAlive, enemyTotal };
}

export function formatDamageRange(min: number, max: number): string {
  return min === max ? `${min} dmg` : `${min}–${max} dmg`;
}

export function formatAttackPreview(
  attack: LegalBattleAttack,
  targetUnit?: BattleUnit | null,
): AttackPreviewSummary {
  const damageText = formatDamageRange(attack.estimatedMinDamage, attack.estimatedMaxDamage);
  const targetHp = targetUnit?.hp ?? null;
  const isLethalGuaranteed = targetHp !== null && attack.estimatedMinDamage >= targetHp;
  const isLethalPossible = targetHp !== null && attack.estimatedMaxDamage >= targetHp;

  const hpText =
    targetUnit !== null && targetUnit !== undefined
      ? `${targetUnit.hp}/${targetUnit.maxHp} HP`
      : '';
  const lethalTag = isLethalGuaranteed
    ? ' — Defeats target!'
    : isLethalPossible
      ? ' — Potential defeat'
      : '';

  const headline = `Attack ${attack.targetName} at (${attack.targetCol}, ${attack.targetRow})${hpText ? ` [${hpText}]` : ''} for ${damageText}${lethalTag}`;

  const notes: string[] = [];
  if (attack.bonusNote) notes.push(attack.bonusNote);
  if (attack.terrainNote) notes.push(attack.terrainNote);

  return {
    damageText,
    headline,
    detail: notes.join(' • '),
    isLethalGuaranteed,
    isLethalPossible,
  };
}

export function computeMoveAndAttackOrders(
  battle: BattleState,
  maxCount = 3,
): MoveAndAttackOrder[] {
  if (battle.status !== 'active' || battle.hasMovedThisTurn) return [];
  const active = getActiveBattleUnit(battle);
  if (!active || active.owner !== 'player') return [];
  if (battle.legalMoves.length === 0) return [];

  const alreadyDirectTargetIds = new Set(battle.legalAttacks.map((a) => a.targetUnitId));
  const livingEnemies = battle.units.filter((u) => u.owner === 'enemy' && u.hp > 0);
  if (livingEnemies.length === 0) return [];

  const bestPerTarget: MoveAndAttackOrder[] = [];

  for (const enemy of livingEnemies) {
    if (alreadyDirectTargetIds.has(enemy.id)) continue;

    let bestChoice: { order: MoveAndAttackOrder; score: number } | null = null;

    for (const move of battle.legalMoves) {
      const dist = manhattanDistance(move.col, move.row, enemy.col, enemy.row);
      if (dist > active.attackRange) continue;

      const movedAttacker: BattleUnit = { ...active, col: move.col, row: move.row };
      const est = estimateBattleDamage(battle, movedAttacker, enemy);
      const isLethalGuaranteed = est.min >= enemy.hp;
      const isLethalPossible = est.max >= enemy.hp;

      const terrainPreference =
        (active.attackRange > 1 && move.terrain === 'hills' ? 5 : 0) +
        (move.terrain === 'forest' ? 4 : 0) -
        (move.terrain === 'swamp' ? 1 : 0);
      const score =
        (isLethalGuaranteed ? 40 : 0) +
        (isLethalPossible ? 12 : 0) +
        est.max * 4 +
        est.min * 2 +
        terrainPreference;

      if (!bestChoice || score > bestChoice.score) {
        bestChoice = {
          score,
          order: {
            targetUnitId: enemy.id,
            targetName: enemy.name,
            targetCol: enemy.col,
            targetRow: enemy.row,
            targetHp: enemy.hp,
            targetMaxHp: enemy.maxHp,
            moveToCol: move.col,
            moveToRow: move.row,
            moveTerrain: move.terrain,
            estimatedMinDamage: est.min,
            estimatedMaxDamage: est.max,
            terrainNote: est.terrainNote,
            bonusNote: est.bonusNote,
            isLethalGuaranteed,
            isLethalPossible,
          },
        };
      }
    }

    if (bestChoice) {
      bestPerTarget.push(bestChoice.order);
    }
  }

  bestPerTarget.sort(
    (a, b) =>
      Number(b.isLethalGuaranteed) - Number(a.isLethalGuaranteed) ||
      b.estimatedMaxDamage - a.estimatedMaxDamage ||
      a.targetUnitId.localeCompare(b.targetUnitId),
  );

  return bestPerTarget.slice(0, maxCount);
}

export function computeRecommendedMoves(
  battle: BattleState,
  maxCount = 4,
): RecommendedMoveOrder[] {
  if (battle.status !== 'active' || battle.hasMovedThisTurn) return [];
  const active = getActiveBattleUnit(battle);
  if (!active || active.owner !== 'player') return [];
  if (battle.legalMoves.length === 0) return [];

  const livingEnemies = battle.units.filter((u) => u.owner === 'enemy' && u.hp > 0);
  const scored: RecommendedMoveOrder[] = battle.legalMoves.map((move) => {
    let nearestEnemy: BattleUnit | null = null;
    let nearestDist = Infinity;
    for (const enemy of livingEnemies) {
      const dist = manhattanDistance(move.col, move.row, enemy.col, enemy.row);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestEnemy = enemy;
      }
    }

    const canAttackFromHere = nearestEnemy !== null && nearestDist <= active.attackRange;
    const terrainMeta = getTerrainMeta(move.terrain);
    const isRangedHills = active.attackRange > 1 && move.terrain === 'hills';
    const isForestCover = move.terrain === 'forest';

    let priority = 100 - (Number.isFinite(nearestDist) ? nearestDist * 6 : 0);
    const reasons: string[] = [];

    if (canAttackFromHere && nearestEnemy) {
      priority += 35;
      reasons.push(`in range of ${nearestEnemy.name}`);
    } else if (nearestEnemy) {
      reasons.push(`advance toward ${nearestEnemy.name} (${nearestDist} tiles away)`);
    }

    if (isRangedHills) {
      priority += 16;
      reasons.push('Hills +2 Ranged ATK');
    } else if (isForestCover) {
      priority += 12;
      reasons.push('Forest +2 DEF cover');
    } else if (move.terrain === 'swamp') {
      priority -= 6;
      reasons.push('Swamp slow terrain');
    } else if (reasons.length === 0) {
      reasons.push(terrainMeta.bonusShort);
    }

    return {
      col: move.col,
      row: move.row,
      terrain: move.terrain,
      moveCost: move.moveCost,
      reason: reasons.join(' • '),
      priority,
    };
  });

  scored.sort((a, b) => b.priority - a.priority || a.row - b.row || a.col - b.col);
  return scored.slice(0, maxCount);
}

export function buildBattleCellAriaLabel(params: {
  battle: BattleState;
  col: number;
  row: number;
  unit: BattleUnit | null;
  activeUnit: BattleUnit | null;
  legalMove: LegalBattleMove | null;
  legalAttack: LegalBattleAttack | null;
}): string {
  const { battle, col, row, unit, activeUnit, legalMove, legalAttack } = params;
  const terrain = getTerrainAt(battle, col, row);
  const terrainMeta = getTerrainMeta(terrain);

  const parts: string[] = [
    `Column ${col}, Row ${row}`,
    `${terrainMeta.label} (${terrainMeta.bonusShort})`,
  ];

  if (unit) {
    const ownerLabel = unit.owner === 'player' ? 'Your' : 'Enemy';
    const isActive = activeUnit?.id === unit.id;
    const roleMeta = getUnitMeta(unit.unitType);
    const activePrefix = isActive ? 'Active unit: ' : '';
    const actedNote = unit.hasActedThisRound ? ', already acted this round' : '';
    parts.push(
      `${activePrefix}${ownerLabel} ${unit.name} (${roleMeta.roleLabel}), ${unit.hp} of ${unit.maxHp} HP, Attack ${unit.attack}, Defense ${unit.defense}${actedNote}`,
    );
  } else {
    parts.push('Unoccupied');
  }

  if (legalAttack) {
    const dmg = formatDamageRange(legalAttack.estimatedMinDamage, legalAttack.estimatedMaxDamage);
    const extra = [legalAttack.bonusNote, legalAttack.terrainNote].filter(Boolean).join(', ');
    parts.push(
      `Attackable target! Estimated ${dmg}${extra ? ` (${extra})` : ''}. Press Enter to attack.`,
    );
  } else if (legalMove && activeUnit) {
    parts.push(
      `Reachable move tile (cost ${legalMove.moveCost}). Press Enter to move ${activeUnit.name} here.`,
    );
  }

  return parts.join('. ');
}

export function moveBattleGridCursor(
  current: { col: number; row: number },
  key: string,
  gridWidth: number,
  gridHeight: number,
  ctrlKey = false,
): { col: number; row: number } | null {
  const maxCol = Math.max(0, gridWidth - 1);
  const maxRow = Math.max(0, gridHeight - 1);

  switch (key) {
    case 'ArrowUp':
      return { col: current.col, row: Math.max(0, current.row - 1) };
    case 'ArrowDown':
      return { col: current.col, row: Math.min(maxRow, current.row + 1) };
    case 'ArrowLeft':
      return { col: Math.max(0, current.col - 1), row: current.row };
    case 'ArrowRight':
      return { col: Math.min(maxCol, current.col + 1), row: current.row };
    case 'Home':
      return ctrlKey ? { col: 0, row: 0 } : { col: 0, row: current.row };
    case 'End':
      return ctrlKey ? { col: maxCol, row: maxRow } : { col: maxCol, row: current.row };
    default:
      return null;
  }
}

export function formatBattleOutcomeSummary(battle: BattleState): BattleOutcomeSummary {
  const counts = getBattleCounts(battle);
  const rewardsText =
    battle.status === 'victory'
      ? formatRewardsSummary(battle.rewards, battle.scoreReward)
      : null;

  switch (battle.status) {
    case 'victory':
      return {
        title: `Victory at ${battle.sectorName}!`,
        tone: 'victory',
        message: `Your forces prevailed in Round ${battle.round} with ${counts.playerAlive} of ${counts.playerTotal} allied units standing.`,
        rewardsText,
      };
    case 'defeat':
      return {
        title: `Defeat at ${battle.sectorName}`,
        tone: 'defeat',
        message: `All allied units fell in Round ${battle.round}. Regroup and leverage Forest cover (+2 DEF) and Hills (+2 Ranged ATK) on your next assault.`,
        rewardsText: null,
      };
    case 'retreated':
      return {
        title: `Retreated from ${battle.sectorName}`,
        tone: 'retreated',
        message: `Your forces withdrew cleanly in Round ${battle.round}. You may re-launch the assault from the Campaign Map at any time.`,
        rewardsText: null,
      };
    case 'active':
      return {
        title: `Battle for ${battle.sectorName} — Round ${battle.round}`,
        tone: 'active',
        message: `${counts.playerAlive}/${counts.playerTotal} allies active vs ${counts.enemyAlive}/${counts.enemyTotal} enemies remaining.`,
        rewardsText: null,
      };
  }
}

/** Describes when a conquered sector pays refight rewards again, or null if it isn't conquered. */
export function formatRefightStatus(
  sector: Pick<CampaignSectorStatus, 'nextRewardAtMs'>,
  nowMs: number,
): string | null {
  if (sector.nextRewardAtMs === null) return null;
  const minutes = Math.ceil((sector.nextRewardAtMs - nowMs) / 60_000);
  if (minutes <= 0) return 'Refight rewards are available now (25% coins and supplies).';
  return `Refights pay no rewards for another ${Math.floor(minutes / 60)}h ${minutes % 60}m.`;
}
