import type { EraDef } from '@tatara/contracts';

export const ERAS: readonly EraDef[] = [
  {
    id: 'stone_age',
    order: 0,
    name: 'Stone Age',
    description: 'Early settlements built around fire, flint, and timber trails.',
    townHallDailyCoins: 250,
  },
  {
    id: 'bronze_age',
    order: 1,
    name: 'Bronze Age',
    description: 'Kilns, smithies, and alloyed bronze unlock structured workshops and trade goods.',
    townHallDailyCoins: 500,
  },
  {
    id: 'iron_age',
    order: 2,
    name: 'Iron Age',
    description: 'Civic masonry and tatara clay furnaces usher in forged iron and grand monuments.',
    townHallDailyCoins: 1000,
  },
] as const;
