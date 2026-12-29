import type {
  ArmySlot,
  BattleState,
  BattleUnit,
  CampaignSectorStatus,
  EraId,
  LegalBattleAttack,
  LegalBattleMove,
  ResourceBundle,
  TerrainType,
  UnitType,
} from '@tatara/contracts';
import { estimateBattleDamage, getTerrainAt, manhattanDistance } from '@tatara/sim-core';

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
  bonusSummary: string;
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

const ERA_ORDER: readonly EraId[] = ['stone_age', 'bronze_age', 'iron_age'];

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
    bonusSummary: '+3 Attack vs Outrider Horseman',
  },
  slinger: {
    unitType: 'slinger',
    name: 'Slinger',
    shortCode: 'SL',
    symbol: '◎',
    roleLabel: 'Ranged (Range 3)',
    bonusSummary: '+2 Attack vs Bronze Warrior; +2 Attack from Hills',
  },
  warrior: {
    unitType: 'warrior',
    name: 'Bronze Warrior',
    shortCode: 'WR',
    symbol: '⛨',
    roleLabel: 'Heavy Melee',
    bonusSummary: '+3 Attack vs Spearfighter',
  },
  horseman: {
    unitType: 'horseman',
    name: 'Outrider Horseman',
    shortCode: 'HR',
    symbol: '♞',
    roleLabel: 'Fast Cavalry',
    bonusSummary: '+3 Attack vs Slinger',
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
