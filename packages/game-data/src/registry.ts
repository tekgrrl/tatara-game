import {
  BuildingDefSchema,
  CampaignSectorDefSchema,
  EraDefSchema,
  PersonaDefSchema,
  TechDefSchema,
  UnitDefSchema,
  WonderDefSchema,
  type BuildingDef,
  type CampaignSectorDef,
  type EraDef,
  type EraId,
  type PersonaDef,
  type TechDef,
  type UnitDef,
  type UnitType,
  type WonderDef,
} from '@tatara/contracts';
import { BUILDINGS } from './buildings.js';
import { CAMPAIGN_SECTORS, UNITS } from './combat.js';
import { ERAS } from './eras.js';
import { PERSONAS } from './personas.js';
import { TECHNOLOGIES } from './technologies.js';
import { WONDERS } from './wonders.js';

export interface GameDataRegistry {
  readonly eras: ReadonlyMap<EraId, EraDef>;
  readonly erasOrdered: readonly EraDef[];
  readonly buildings: ReadonlyMap<string, BuildingDef>;
  readonly technologies: ReadonlyMap<string, TechDef>;
  readonly personas: ReadonlyMap<string, PersonaDef>;
  readonly wonders: ReadonlyMap<string, WonderDef>;
  readonly wondersOrdered: readonly WonderDef[];
  readonly units: ReadonlyMap<UnitType, UnitDef>;
  readonly campaignSectors: ReadonlyMap<string, CampaignSectorDef>;
  readonly campaignSectorsOrdered: readonly CampaignSectorDef[];
  getEra(id: EraId): EraDef;
  getBuilding(id: string): BuildingDef;
  getTech(id: string): TechDef;
  getPersona(id: string): PersonaDef | undefined;
  getWonder(id: string): WonderDef | undefined;
  getUnit(id: UnitType): UnitDef;
  getCampaignSector(id: string): CampaignSectorDef | undefined;
  getEraOrder(id: EraId): number;
}

export function createGameDataRegistry(
  erasList: readonly EraDef[] = ERAS,
  buildingsList: readonly BuildingDef[] = BUILDINGS,
  techsList: readonly TechDef[] = TECHNOLOGIES,
  personasList: readonly PersonaDef[] = PERSONAS,
  wondersList: readonly WonderDef[] = WONDERS,
  unitsList: readonly UnitDef[] = UNITS,
  sectorsList: readonly CampaignSectorDef[] = CAMPAIGN_SECTORS,
): GameDataRegistry {
  const eras = new Map<EraId, EraDef>();
  for (const raw of erasList) {
    const era = EraDefSchema.parse(raw);
    if (eras.has(era.id)) {
      throw new Error(`Duplicate era id: ${era.id}`);
    }
    eras.set(era.id, era);
  }
  const erasOrdered = [...eras.values()].sort((a, b) => a.order - b.order);

  const buildings = new Map<string, BuildingDef>();
  for (const raw of buildingsList) {
    const def = BuildingDefSchema.parse(raw);
    if (buildings.has(def.id)) {
      throw new Error(`Duplicate building id: ${def.id}`);
    }
    if (!eras.has(def.era)) {
      throw new Error(`Building ${def.id} references unknown era ${def.era}`);
    }
    buildings.set(def.id, def);
  }

  const technologies = new Map<string, TechDef>();
  for (const raw of techsList) {
    const tech = TechDefSchema.parse(raw);
    if (technologies.has(tech.id)) {
      throw new Error(`Duplicate tech id: ${tech.id}`);
    }
    if (!eras.has(tech.era)) {
      throw new Error(`Tech ${tech.id} references unknown era ${tech.era}`);
    }
    technologies.set(tech.id, tech);
  }

  // Referential integrity checks
  for (const tech of technologies.values()) {
    for (const prereq of tech.prerequisites) {
      if (!technologies.has(prereq)) {
        throw new Error(`Tech ${tech.id} references unknown prerequisite ${prereq}`);
      }
    }
    for (const bId of tech.unlocksBuildings) {
      const b = buildings.get(bId);
      if (!b) {
        throw new Error(`Tech ${tech.id} unlocks unknown building ${bId}`);
      }
      if (b.unlockedByTech !== tech.id) {
        throw new Error(
          `Building ${bId} unlockedByTech (${b.unlockedByTech}) does not match tech ${tech.id}`,
        );
      }
    }
  }

  for (const b of buildings.values()) {
    if (b.unlockedByTech && !technologies.has(b.unlockedByTech)) {
      throw new Error(`Building ${b.id} references unknown tech ${b.unlockedByTech}`);
    }
  }

  const personas = new Map<string, PersonaDef>();
  for (const raw of personasList) {
    const persona = PersonaDefSchema.parse(raw);
    if (personas.has(persona.id)) {
      throw new Error(`Duplicate persona id: ${persona.id}`);
    }
    personas.set(persona.id, persona);
  }

  const wonders = new Map<string, WonderDef>();
  for (const raw of wondersList) {
    const wonder = WonderDefSchema.parse(raw);
    if (wonders.has(wonder.id)) {
      throw new Error(`Duplicate wonder id: ${wonder.id}`);
    }
    wonders.set(wonder.id, wonder);
  }
  const wondersOrdered = [...wonders.values()];

  const units = new Map<UnitType, UnitDef>();
  for (const raw of unitsList) {
    const unit = UnitDefSchema.parse(raw);
    if (units.has(unit.id)) {
      throw new Error(`Duplicate unit id: ${unit.id}`);
    }
    units.set(unit.id, unit);
  }

  const campaignSectors = new Map<string, CampaignSectorDef>();
  for (const raw of sectorsList) {
    const sector = CampaignSectorDefSchema.parse(raw);
    if (campaignSectors.has(sector.id)) {
      throw new Error(`Duplicate sector id: ${sector.id}`);
    }
    campaignSectors.set(sector.id, sector);
  }
  const campaignSectorsOrdered = [...campaignSectors.values()].sort((a, b) => a.order - b.order);

  return {
    eras,
    erasOrdered,
    buildings,
    technologies,
    personas,
    wonders,
    wondersOrdered,
    units,
    campaignSectors,
    campaignSectorsOrdered,
    getEra(id: EraId): EraDef {
      const e = eras.get(id);
      if (!e) throw new Error(`Unknown era: ${id}`);
      return e;
    },
    getBuilding(id: string): BuildingDef {
      const b = buildings.get(id);
      if (!b) throw new Error(`Unknown building: ${id}`);
      return b;
    },
    getTech(id: string): TechDef {
      const t = technologies.get(id);
      if (!t) throw new Error(`Unknown tech: ${id}`);
      return t;
    },
    getPersona(id: string): PersonaDef | undefined {
      return personas.get(id);
    },
    getWonder(id: string): WonderDef | undefined {
      return wonders.get(id);
    },
    getUnit(id: UnitType): UnitDef {
      const u = units.get(id);
      if (!u) throw new Error(`Unknown unit: ${id}`);
      return u;
    },
    getCampaignSector(id: string): CampaignSectorDef | undefined {
      return campaignSectors.get(id);
    },
    getEraOrder(id: EraId): number {
      return this.getEra(id).order;
    },
  };
}

export const DEFAULT_GAME_DATA: GameDataRegistry = createGameDataRegistry();
