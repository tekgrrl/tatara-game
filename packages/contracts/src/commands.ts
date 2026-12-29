import { z } from 'zod';
import { BuildingRotationSchema } from './common.js';
import { UnitTypeSchema } from './combat.js';

export const PlaceBuildingCommandSchema = z.object({
  type: z.literal('place_building'),
  defId: z.string().min(1),
  col: z.number().int().min(0),
  row: z.number().int().min(0),
  rotation: BuildingRotationSchema.optional(),
});

export const MoveBuildingCommandSchema = z.object({
  type: z.literal('move_building'),
  instanceId: z.string().min(1),
  col: z.number().int().min(0),
  row: z.number().int().min(0),
  rotation: BuildingRotationSchema.optional(),
});

export const SellBuildingCommandSchema = z.object({
  type: z.literal('sell_building'),
  instanceId: z.string().min(1),
});

export const StartProductionCommandSchema = z.object({
  type: z.literal('start_production'),
  instanceId: z.string().min(1),
  optionId: z.string().min(1),
});

export const CollectBuildingCommandSchema = z.object({
  type: z.literal('collect_building'),
  instanceId: z.string().min(1),
});

export const CollectAllCommandSchema = z.object({
  type: z.literal('collect_all'),
});

export const InvestResearchCommandSchema = z.object({
  type: z.literal('invest_research'),
  techId: z.string().min(1),
  points: z.number().int().min(1),
});

export const UnlockTechCommandSchema = z.object({
  type: z.literal('unlock_tech'),
  techId: z.string().min(1),
});

export const PlaceExpansionCommandSchema = z.object({
  type: z.literal('place_expansion'),
  px: z.number().int().min(0),
  py: z.number().int().min(0),
});

export const UpdateAgentNotesCommandSchema = z.object({
  type: z.literal('update_agent_notes'),
  notes: z.string().max(1000),
});

export const LevyUnitCommandSchema = z.object({
  type: z.literal('levy_unit'),
  unitType: UnitTypeSchema,
});

export const DismissUnitCommandSchema = z.object({
  type: z.literal('dismiss_unit'),
  index: z.number().int().min(0).max(7),
});

export const GameCommandSchema = z.discriminatedUnion('type', [
  PlaceBuildingCommandSchema,
  MoveBuildingCommandSchema,
  SellBuildingCommandSchema,
  StartProductionCommandSchema,
  CollectBuildingCommandSchema,
  CollectAllCommandSchema,
  InvestResearchCommandSchema,
  UnlockTechCommandSchema,
  PlaceExpansionCommandSchema,
  UpdateAgentNotesCommandSchema,
  LevyUnitCommandSchema,
  DismissUnitCommandSchema,
]);
export type GameCommand = z.infer<typeof GameCommandSchema>;

/**
 * Constrained JSON output schema for small local LLM agents (3B-8B).
 * Models choose from pre-validated legal action IDs (or "wait") and may
 * optionally persist a short multi-turn memory scratchpad.
 */
export const LLMActionChoiceSchema = z.object({
  actionId: z.string().min(1),
  reasoning: z.string().max(300).optional(),
  notes: z.string().max(400).optional(),
});
export type LLMActionChoice = z.infer<typeof LLMActionChoiceSchema>;
