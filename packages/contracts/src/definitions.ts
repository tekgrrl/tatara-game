import { z } from 'zod';
import {
  BuildingCategorySchema,
  EntranceOffsetSchema,
  EraIdSchema,
  FootprintSchema,
  ResourceBundleSchema,
} from './common.js';

export const EraDefSchema = z.object({
  id: EraIdSchema,
  order: z.number().int().min(0),
  name: z.string().min(1),
  description: z.string().min(1),
  townHallDailyCoins: z.number().int().min(0),
});
export type EraDef = z.infer<typeof EraDefSchema>;

export const ProductionOptionDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  durationSec: z.number().int().min(1),
  cost: ResourceBundleSchema.optional(),
  outputs: ResourceBundleSchema,
});
export type ProductionOptionDef = z.infer<typeof ProductionOptionDefSchema>;

export const VisualHintSchema = z.object({
  primaryColor: z.string().min(1),
  accentColor: z.string().min(1),
  heightTiles: z.number().min(0),
  silhouette: z.enum([
    'hall',
    'road',
    'hut',
    'house',
    'workshop',
    'kiln',
    'monument',
    'garden',
  ]),
});
export type VisualHint = z.infer<typeof VisualHintSchema>;

export const BuildingDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  era: EraIdSchema,
  category: BuildingCategorySchema,
  footprint: FootprintSchema,
  entranceOffset: EntranceOffsetSchema.optional(),
  requiresRoad: z.boolean(),
  buildCost: ResourceBundleSchema,
  buildTimeSec: z.number().int().min(0),
  unlockedByTech: z.string().min(1).optional(),
  populationProvided: z.number().int().min(0).default(0),
  populationRequired: z.number().int().min(0).default(0),
  happinessProvided: z.number().int().min(0).default(0),
  coinCycle: z
    .object({
      durationSec: z.number().int().min(1),
      coins: z.number().int().min(1),
    })
    .optional(),
  productionOptions: z.array(ProductionOptionDefSchema).optional(),
  isUnique: z.boolean().default(false),
  canSell: z.boolean().default(true),
  accessibleSummary: z.string().min(1),
  visualHint: VisualHintSchema,
});
export type BuildingDef = z.infer<typeof BuildingDefSchema>;

export const TechDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  era: EraIdSchema,
  description: z.string().min(1),
  prerequisites: z.array(z.string().min(1)),
  researchPointsCost: z.number().int().min(1),
  unlockCost: ResourceBundleSchema,
  unlocksBuildings: z.array(z.string().min(1)),
  grantsExpansions: z.number().int().min(0).default(0),
});
export type TechDef = z.infer<typeof TechDefSchema>;

export const PersonaWeightsSchema = z.object({
  growth: z.number().min(0).max(10),
  production: z.number().min(0).max(10),
  research: z.number().min(0).max(10),
  happiness: z.number().min(0).max(10),
  expansion: z.number().min(0).max(10),
  goods: z.number().min(0).max(10),
});
export type PersonaWeights = z.infer<typeof PersonaWeightsSchema>;

export const PersonaDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  archetype: z.enum(['builder', 'scholar', 'artisan', 'harmonizer', 'casual']),
  bio: z.string().min(1),
  weights: PersonaWeightsSchema,
  preferredProductionSec: z.number().int().min(60),
  dialogueTemplates: z.record(z.string(), z.array(z.string().min(1))),
});
export type PersonaDef = z.infer<typeof PersonaDefSchema>;
