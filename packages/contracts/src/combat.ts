import { z } from 'zod';
import { EraIdSchema, ResourceBundleSchema } from './common.js';

export const UnitTypeSchema = z.enum([
  'spearfighter',
  'slinger',
  'archer',
  'warrior',
  'horseman',
]);
export type UnitType = z.infer<typeof UnitTypeSchema>;

export const UnitRoleSchema = z.enum(['light', 'ranged', 'heavy', 'fast']);
export type UnitRole = z.infer<typeof UnitRoleSchema>;

export const TerrainTypeSchema = z.enum(['plains', 'forest', 'hills', 'swamp']);
export type TerrainType = z.infer<typeof TerrainTypeSchema>;

export const SectorVisibilitySchema = z.enum(['full', 'partial', 'hidden']);
export type SectorVisibility = z.infer<typeof SectorVisibilitySchema>;

export const UnitDefSchema = z.object({
  id: UnitTypeSchema,
  name: z.string().min(1),
  era: EraIdSchema,
  role: UnitRoleSchema,
  roleSummary: z.string().min(1),
  populationCost: z.number().int().min(1),
  equipSuppliesCost: z.number().int().min(0),
  maxHp: z.number().int().min(1),
  attack: z.number().int().min(1),
  defense: z.number().int().min(0),
  moveRange: z.number().int().min(1),
  attackRange: z.number().int().min(1),
  bonusAgainst: UnitTypeSchema.optional(),
  bonusAttack: z.number().int().min(0).default(0),
  description: z.string().min(1),
});
export type UnitDef = z.infer<typeof UnitDefSchema>;

export const ArmySlotSchema = z.object({
  unitType: UnitTypeSchema,
  count: z.number().int().min(1),
});
export type ArmySlot = z.infer<typeof ArmySlotSchema>;

export const CampaignSectorDefSchema = z.object({
  id: z.string().min(1),
  order: z.number().int().min(1),
  name: z.string().min(1),
  era: EraIdSchema,
  visibility: SectorVisibilitySchema.default('full'),
  description: z.string().min(1),
  terrainNote: z.string().min(1),
  gridWidth: z.number().int().min(4),
  gridHeight: z.number().int().min(4),
  terrainRows: z.array(z.array(TerrainTypeSchema)),
  enemyArmy: z.array(ArmySlotSchema),
  playerArmy: z.array(ArmySlotSchema),
  rewards: ResourceBundleSchema,
  scoreReward: z.number().int().min(0),
});
export type CampaignSectorDef = z.infer<typeof CampaignSectorDefSchema>;

export const CampaignSectorStatusSchema = CampaignSectorDefSchema.extend({
  conquered: z.boolean(),
  conqueredAtMs: z.number().int().min(0).nullable(),
  /** Unconquered sectors stay locked until the previous sector and the sector's era are reached. */
  locked: z.boolean(),
  lockReason: z.string().nullable(),
  /** World time at which refighting a conquered sector pays rewards again. */
  nextRewardAtMs: z.number().int().min(0).nullable(),
});
export type CampaignSectorStatus = z.infer<typeof CampaignSectorStatusSchema>;

export const BattleUnitSchema = z.object({
  id: z.string().min(1),
  owner: z.enum(['player', 'enemy']),
  unitType: UnitTypeSchema,
  name: z.string().min(1),
  role: UnitRoleSchema,
  col: z.number().int().min(0),
  row: z.number().int().min(0),
  hp: z.number().int().min(0),
  maxHp: z.number().int().min(1),
  attack: z.number().int().min(1),
  defense: z.number().int().min(0),
  moveRange: z.number().int().min(1),
  attackRange: z.number().int().min(1),
  bonusAgainst: UnitTypeSchema.optional(),
  bonusAttack: z.number().int().min(0),
  hasActedThisRound: z.boolean(),
});
export type BattleUnit = z.infer<typeof BattleUnitSchema>;

export const LegalBattleMoveSchema = z.object({
  col: z.number().int().min(0),
  row: z.number().int().min(0),
  terrain: TerrainTypeSchema,
  moveCost: z.number().int().min(1),
});
export type LegalBattleMove = z.infer<typeof LegalBattleMoveSchema>;

export const LegalBattleAttackSchema = z.object({
  targetUnitId: z.string().min(1),
  targetName: z.string().min(1),
  targetCol: z.number().int().min(0),
  targetRow: z.number().int().min(0),
  estimatedMinDamage: z.number().int().min(1),
  estimatedMaxDamage: z.number().int().min(1),
  terrainNote: z.string(),
  bonusNote: z.string().nullable(),
});
export type LegalBattleAttack = z.infer<typeof LegalBattleAttackSchema>;

export const BattleActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('move'),
    col: z.number().int().min(0),
    row: z.number().int().min(0),
  }),
  z.object({
    type: z.literal('attack'),
    targetUnitId: z.string().min(1),
    moveToCol: z.number().int().min(0).optional(),
    moveToRow: z.number().int().min(0).optional(),
  }),
  z.object({
    type: z.literal('wait'),
  }),
]);
export type BattleAction = z.infer<typeof BattleActionSchema>;

export const BattleStateSchema = z.object({
  id: z.string().min(1),
  sectorId: z.string().min(1),
  sectorName: z.string().min(1),
  era: EraIdSchema,
  gridWidth: z.number().int().min(4),
  gridHeight: z.number().int().min(4),
  terrain: z.array(z.array(TerrainTypeSchema)),
  round: z.number().int().min(1),
  status: z.enum(['active', 'victory', 'defeat', 'retreated']),
  activeUnitId: z.string().nullable(),
  hasMovedThisTurn: z.boolean(),
  units: z.array(BattleUnitSchema),
  legalMoves: z.array(LegalBattleMoveSchema),
  legalAttacks: z.array(LegalBattleAttackSchema),
  log: z.array(z.string()),
  rewards: ResourceBundleSchema.optional(),
  scoreReward: z.number().int().min(0).optional(),
  seed: z.number().int(),
});
export type BattleState = z.infer<typeof BattleStateSchema>;

// === UP-FRONT ALGORITHMIC AUTO-BATTLE WITH RATIONALIZABLE RNG ===

export const AutoBattleOutcomeLabelSchema = z.enum([
  'Decisive Victory',
  'Favorable',
  'Close Fight',
  'Risky',
  'Unfavorable',
]);
export type AutoBattleOutcomeLabel = z.infer<typeof AutoBattleOutcomeLabelSchema>;

export const AutoBattleForecastSchema = z.object({
  sectorId: z.string().min(1),
  squadSize: z.number().int().min(0).max(8),
  maxSquadSize: z.number().int().min(1),
  canFight: z.boolean(),
  blockReason: z.string().optional(),
  winProbability: z.number().int().min(0).max(100),
  outcomeLabel: AutoBattleOutcomeLabelSchema,
  projectedCasualtiesMin: z.number().int().min(0),
  projectedCasualtiesMax: z.number().int().min(0),
  playerEffectivePower: z.number().min(0),
  enemyEffectivePower: z.number().min(0),
  matchupNotes: z.array(z.string()),
  terrainNotes: z.array(z.string()),
  tacticalTip: z.string().min(1),
});
export type AutoBattleForecast = z.infer<typeof AutoBattleForecastSchema>;

export const AutoBattleClashSchema = z.object({
  attackerSide: z.enum(['player', 'enemy']),
  attackerName: z.string().min(1),
  attackerType: UnitTypeSchema,
  defenderName: z.string().min(1),
  defenderType: UnitTypeSchema,
  baseDamage: z.number(),
  counterMultiplier: z.number(),
  terrainMultiplier: z.number(),
  rngMultiplier: z.number(),
  rngDeltaPct: z.number().int(),
  rngReason: z.string().min(1),
  finalDamage: z.number().int().min(1),
  defenderHpBefore: z.number().int().min(0),
  defenderHpAfter: z.number().int().min(0),
  eliminated: z.boolean(),
  narrative: z.string().min(1),
});
export type AutoBattleClash = z.infer<typeof AutoBattleClashSchema>;

export const AutoBattlePhaseSchema = z.object({
  phaseNumber: z.number().int().min(1),
  title: z.string().min(1),
  summary: z.string().min(1),
  clashes: z.array(AutoBattleClashSchema),
});
export type AutoBattlePhase = z.infer<typeof AutoBattlePhaseSchema>;

export const AutoBattleReportSchema = z.object({
  seed: z.number().int(),
  sectorId: z.string().min(1),
  sectorName: z.string().min(1),
  outcome: z.enum(['victory', 'defeat']),
  forecastWinProbability: z.number().int().min(0).max(100),
  phases: z.array(AutoBattlePhaseSchema),
  playerInitialCount: z.number().int().min(0),
  playerSurvivors: z.array(UnitTypeSchema),
  playerCasualties: z.array(UnitTypeSchema),
  enemyTotalCount: z.number().int().min(0),
  enemyEliminatedCount: z.number().int().min(0),
  rewardsGranted: z.boolean(),
  rewards: ResourceBundleSchema.optional(),
  scoreReward: z.number().int().min(0),
});
export type AutoBattleReport = z.infer<typeof AutoBattleReportSchema>;
