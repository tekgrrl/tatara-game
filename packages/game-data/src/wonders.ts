import type { WonderDef } from '@tatara/contracts';

export const WONDERS: readonly WonderDef[] = [
  {
    id: 'grand_tatara',
    name: 'Grand Tatara Monument',
    era: 'stone_age',
    footprint: { width: 3, height: 3 },
    description:
      'A towering communal iron-sand monument celebrating the artisans of the valley. Neighbors can invest Research Points to raise its level together.',
    passiveSummary: '+15% coin & supply boost per level',
    buildCost: { coins: 150, supplies: 100, goods: { lumber: 5 } },
    baseRequiredRp: 15,
    rpStepPerLevel: 10,
  },
  {
    id: 'hall_of_scrolls',
    name: 'Hall of Scrolls',
    era: 'stone_age',
    footprint: { width: 3, height: 3 },
    description:
      'A shared archive of woodblock maps, blueprints, and chronicles that accelerates scholarship across the realm.',
    passiveSummary: '+1 daily bonus RP per level',
    buildCost: { coins: 150, supplies: 100, goods: { stone: 5 } },
    baseRequiredRp: 15,
    rpStepPerLevel: 10,
  },
  {
    id: 'hanging_terraces',
    name: 'Terraced Sanctuary',
    era: 'bronze_age',
    footprint: { width: 3, height: 3 },
    description:
      'Tiered stone gardens fed by hill springs, lifting citizen spirits to festival heights.',
    passiveSummary: '+120 happiness per level',
    buildCost: { coins: 250, supplies: 150, goods: { copper: 5 } },
    baseRequiredRp: 20,
    rpStepPerLevel: 12,
  },
] as const;
