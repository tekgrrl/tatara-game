import { z } from 'zod';
import {
  ControllerTypeSchema,
  EraIdSchema,
  FootprintSchema,
  ResourceBundleSchema,
} from './common.js';

export const GuildMemberSchema = z.object({
  playerId: z.string().min(1),
  name: z.string().min(1),
  cityName: z.string().min(1),
  controller: ControllerTypeSchema,
  personaId: z.string().nullable(),
  era: EraIdSchema,
  eraName: z.string().min(1),
  score: z.number().int().min(0),
  role: z.enum(['founder', 'member']),
  joinedAtMs: z.number().int().min(0),
});
export type GuildMember = z.infer<typeof GuildMemberSchema>;

export const GuildMessageSchema = z.object({
  id: z.string().min(1),
  guildId: z.string().min(1),
  playerId: z.string().min(1),
  playerName: z.string().min(1),
  body: z.string().min(1).max(500),
  createdAtMs: z.number().int().min(0),
});
export type GuildMessage = z.infer<typeof GuildMessageSchema>;

export const GuildSchema = z.object({
  id: z.string().min(1),
  worldId: z.string().min(1),
  name: z.string().min(1),
  motto: z.string(),
  founderPlayerId: z.string().min(1),
  createdAtMs: z.number().int().min(0),
  memberCount: z.number().int().min(0),
  aidBonusPct: z.number().int().min(0),
  members: z.array(GuildMemberSchema),
  messages: z.array(GuildMessageSchema),
});
export type Guild = z.infer<typeof GuildSchema>;

export const WonderDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  era: EraIdSchema,
  footprint: FootprintSchema,
  description: z.string().min(1),
  passiveSummary: z.string().min(1),
  buildCost: ResourceBundleSchema,
  baseRequiredRp: z.number().int().min(1),
  rpStepPerLevel: z.number().int().min(1),
});
export type WonderDef = z.infer<typeof WonderDefSchema>;

export const WonderContributorSchema = z.object({
  rank: z.number().int().min(1),
  playerId: z.string().min(1),
  playerName: z.string().min(1),
  rpContributed: z.number().int().min(1),
});
export type WonderContributor = z.infer<typeof WonderContributorSchema>;

export const WonderInstanceSchema = z.object({
  id: z.string().min(1),
  worldId: z.string().min(1),
  ownerPlayerId: z.string().min(1),
  ownerName: z.string().min(1),
  ownerCityName: z.string().min(1),
  defId: z.string().min(1),
  name: z.string().min(1),
  era: EraIdSchema,
  passiveSummary: z.string().min(1),
  level: z.number().int().min(1),
  investedRp: z.number().int().min(0),
  requiredRp: z.number().int().min(1),
  createdAtMs: z.number().int().min(0),
  contributors: z.array(WonderContributorSchema),
});
export type WonderInstance = z.infer<typeof WonderInstanceSchema>;
