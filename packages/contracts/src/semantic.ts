import { z } from 'zod';
import {
  BuildingCategorySchema,
  BuildingRotationSchema,
  EntranceFacingSchema,
  EraIdSchema,
  HappinessTierSchema,
} from './common.js';
import { GameCommandSchema } from './commands.js';

export const PlacementCandidateSchema = z.object({
  col: z.number().int().min(0),
  row: z.number().int().min(0),
  rotation: BuildingRotationSchema.default(0),
  facing: EntranceFacingSchema.optional(),
  connectedToRoad: z.boolean(),
  summary: z.string().min(1),
  score: z.number(),
  /** True when building here would cut free land off from the road network. */
  blocksRoadGrowth: z.boolean().optional(),
});
export type PlacementCandidate = z.infer<typeof PlacementCandidateSchema>;

export const LegalActionSchema = z.object({
  actionId: z.string().min(1),
  category: z.enum([
    'collect',
    'produce',
    'build',
    'research',
    'expand',
    'manage',
  ]),
  label: z.string().min(1),
  description: z.string().min(1),
  command: GameCommandSchema,
  priorityHint: z.number().int().min(0).max(100),
});
export type LegalAction = z.infer<typeof LegalActionSchema>;

export const BuildingStatusSummarySchema = z.object({
  instanceId: z.string().min(1),
  defId: z.string().min(1),
  name: z.string().min(1),
  category: BuildingCategorySchema,
  col: z.number().int().min(0),
  row: z.number().int().min(0),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  rotation: BuildingRotationSchema.default(0),
  entranceFacing: EntranceFacingSchema.optional(),
  connected: z.boolean(),
  status: z.enum(['constructing', 'ready', 'producing', 'idle', 'passive']),
  readyInSec: z.number().int().min(0).optional(),
  motivated: z.boolean().optional(),
  polishedUntilMs: z.number().int().min(0).nullable().optional(),
  summary: z.string().min(1),
});
export type BuildingStatusSummary = z.infer<typeof BuildingStatusSummarySchema>;

export const TechProgressSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  era: EraIdSchema,
  invested: z.number().int().min(0),
  required: z.number().int().min(1),
  canUnlockNow: z.boolean(),
  unlockCostSummary: z.string(),
  unlocksSummary: z.string(),
});
export type TechProgressSummary = z.infer<typeof TechProgressSummarySchema>;

export const SemanticObservationSchema = z.object({
  timestampMs: z.number().int().min(0),
  playerId: z.string().min(1),
  playerName: z.string().min(1),
  cityName: z.string().min(1),
  era: EraIdSchema,
  eraName: z.string().min(1),
  score: z.number().int().min(0),
  resources: z.object({
    coins: z.number().int().min(0),
    supplies: z.number().int().min(0),
    researchPoints: z.number().int().min(0),
    maxRegenPoints: z.number().int().min(1),
    nextRpInSec: z.number().int().min(0).nullable(),
    goods: z.record(z.string(), z.number().int().min(0)),
  }),
  population: z.object({
    total: z.number().int().min(0),
    used: z.number().int().min(0),
    available: z.number().int(),
    levied: z.number().int().min(0).optional(),
    staffingMultiplier: z.number().min(0).max(1).optional(),
  }),
  happiness: z.object({
    provided: z.number().int().min(0),
    required: z.number().int().min(0),
    tier: HappinessTierSchema,
    productivityMultiplier: z.number(),
    deltaToEnthusiastic: z.number().int().min(0),
  }),
  counts: z.object({
    totalBuildings: z.number().int().min(0),
    readyToCollect: z.number().int().min(0),
    idleProduction: z.number().int().min(0),
    constructing: z.number().int().min(0),
    disconnected: z.number().int().min(0),
    unlockedPlots: z.number().int().min(0),
    availableExpansions: z.number().int().min(0),
  }),
  alerts: z.array(z.string()),
  buildings: z.array(BuildingStatusSummarySchema),
  availableTechs: z.array(TechProgressSummarySchema),
  agentNotes: z.string().optional(),
  legalActions: z.array(LegalActionSchema),
});
export type SemanticObservation = z.infer<typeof SemanticObservationSchema>;
