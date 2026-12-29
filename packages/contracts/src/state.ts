import { z } from 'zod';
import { BuildingRotationSchema, ControllerTypeSchema, EraIdSchema } from './common.js';
import { UnitTypeSchema } from './combat.js';

export const ActiveProductionSchema = z.object({
  optionId: z.string().min(1),
  startedAtMs: z.number().int().min(0),
  completesAtMs: z.number().int().min(0),
});
export type ActiveProduction = z.infer<typeof ActiveProductionSchema>;

export const PlacedBuildingSchema = z.object({
  instanceId: z.string().min(1),
  defId: z.string().min(1),
  col: z.number().int().min(0),
  row: z.number().int().min(0),
  rotation: BuildingRotationSchema.optional(),
  placedAtMs: z.number().int().min(0),
  constructionCompletesAtMs: z.number().int().min(0),
  lastCollectedAtMs: z.number().int().min(0),
  activeProduction: ActiveProductionSchema.nullable(),
  motivatedBy: z.string().nullable().optional(),
  polishedUntilMs: z.number().int().min(0).nullable().optional(),
});
export type PlacedBuilding = z.infer<typeof PlacedBuildingSchema>;

export const CityStateSchema = z.object({
  name: z.string().min(1),
  gridWidthPlots: z.number().int().min(1),
  gridHeightPlots: z.number().int().min(1),
  plotSize: z.number().int().min(1),
  unlockedPlots: z.array(z.string().min(1)),
  availableExpansions: z.number().int().min(0),
  buildings: z.array(PlacedBuildingSchema),
});
export type CityState = z.infer<typeof CityStateSchema>;

export const ResearchStateSchema = z.object({
  points: z.number().int().min(0),
  maxRegenPoints: z.number().int().min(1),
  lastRegenAtMs: z.number().int().min(0),
  investedByTech: z.record(z.string(), z.number().int().min(0)),
  unlockedTechs: z.array(z.string().min(1)),
});
export type ResearchState = z.infer<typeof ResearchStateSchema>;

export const InventoryStateSchema = z.object({
  coins: z.number().int().min(0),
  supplies: z.number().int().min(0),
  goods: z.record(z.string(), z.number().int().min(0)),
});
export type InventoryState = z.infer<typeof InventoryStateSchema>;

export const ArmyStateSchema = z.object({
  squad: z.array(UnitTypeSchema).max(8),
});
export type ArmyState = z.infer<typeof ArmyStateSchema>;

export const PlayerStateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  controller: ControllerTypeSchema,
  personaId: z.string().min(1).optional(),
  llmConfig: z
    .object({
      model: z.string().min(1),
      endpoint: z.string().min(1).optional(),
    })
    .optional(),
  agentNotes: z.string().max(1000).optional(),
  era: EraIdSchema,
  score: z.number().int().min(0),
  createdAtMs: z.number().int().min(0),
  lastActiveAtMs: z.number().int().min(0),
  nextInstanceSeq: z.number().int().min(1),
  inventory: InventoryStateSchema,
  research: ResearchStateSchema,
  city: CityStateSchema,
  army: ArmyStateSchema.optional(),
});
export type PlayerState = z.infer<typeof PlayerStateSchema>;

export const DomainEventSchema = z.object({
  id: z.string().min(1),
  type: z.enum([
    'building_placed',
    'building_moved',
    'building_sold',
    'production_started',
    'resources_collected',
    'research_invested',
    'tech_unlocked',
    'era_advanced',
    'expansion_placed',
    'agent_notes_updated',
    'neighbor_aided',
    'trade_posted',
    'trade_accepted',
    'guild_joined',
    'wonder_built',
    'wonder_leveled',
    'sector_conquered',
    'unit_levied',
    'unit_dismissed',
    'battle_resolved',
  ]),
  playerId: z.string().min(1),
  timestampMs: z.number().int().min(0),
  summary: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
});
export type DomainEvent = z.infer<typeof DomainEventSchema>;
