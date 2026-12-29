import { z } from 'zod';

export const EraIdSchema = z.enum(['stone_age', 'bronze_age', 'iron_age']);
export type EraId = z.infer<typeof EraIdSchema>;

export const BuildingCategorySchema = z.enum([
  'town_hall',
  'road',
  'residential',
  'production',
  'goods',
  'cultural',
  'decoration',
]);
export type BuildingCategory = z.infer<typeof BuildingCategorySchema>;

export const GoodsIdSchema = z.enum([
  'lumber',
  'stone',
  'dye',
  'copper',
  'clay',
  'iron_sand',
  'charcoal',
  'cloth',
  'limestone',
  'jewelry',
]);
export type GoodsId = z.infer<typeof GoodsIdSchema>;

export const ControllerTypeSchema = z.enum([
  'human',
  'utility_ai',
  'llm_local',
  'external_harness',
]);
export type ControllerType = z.infer<typeof ControllerTypeSchema>;

export const HappinessTierSchema = z.enum(['unhappy', 'content', 'enthusiastic']);
export type HappinessTier = z.infer<typeof HappinessTierSchema>;

export const GridCoordSchema = z.object({
  col: z.number().int().min(0),
  row: z.number().int().min(0),
});
export type GridCoord = z.infer<typeof GridCoordSchema>;

export const PlotCoordSchema = z.object({
  px: z.number().int().min(0),
  py: z.number().int().min(0),
});
export type PlotCoord = z.infer<typeof PlotCoordSchema>;

export const FootprintSchema = z.object({
  width: z.number().int().min(1),
  height: z.number().int().min(1),
});
export type Footprint = z.infer<typeof FootprintSchema>;

export const BuildingRotationSchema = z.union([
  z.literal(0),
  z.literal(90),
  z.literal(180),
  z.literal(270),
]);
export type BuildingRotation = z.infer<typeof BuildingRotationSchema>;

export const EntranceFacingSchema = z.enum(['S', 'W', 'N', 'E']);
export type EntranceFacing = z.infer<typeof EntranceFacingSchema>;

export const EntranceOffsetSchema = z.object({
  dc: z.number().int().min(0),
  dr: z.number().int().min(0),
});
export type EntranceOffset = z.infer<typeof EntranceOffsetSchema>;

export const ResourceBundleSchema = z.object({
  coins: z.number().int().min(0).optional(),
  supplies: z.number().int().min(0).optional(),
  researchPoints: z.number().int().min(0).optional(),
  goods: z.record(GoodsIdSchema, z.number().int().min(0)).optional(),
});
export type ResourceBundle = z.infer<typeof ResourceBundleSchema>;
