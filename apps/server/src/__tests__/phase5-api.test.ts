import { describe, expect, it } from 'vitest';
import { buildServer } from '../app.js';

describe('Phase 5 REST API: Rotatable Placement, Guilds, Cooperative Wonders, and Tactical Combat', () => {
  const T0 = 1_700_000_000_000;

  it('seeds Guilds, supports join/chat/leave/create, and grants +10% guild coin bonus on Neighbor Aid', async () => {
    const { app } = await buildServer({ dbPath: ':memory:', nowFn: () => T0 });
    try {
      const lbRes = await app.inject({ method: 'GET', url: '/api/worlds/default/leaderboard' });
      const leaderboard = lbRes.json().leaderboard as Array<{
        playerId: string;
        name: string;
        controller: string;
      }>;
      const founder = leaderboard.find((p) => p.controller === 'human')!;
      const kenji = leaderboard.find((p) => p.name === 'Kenji')!;

      // 1. Default world has 2 seeded guilds (The Iron Hearth & Chronicle Keepers)
      const guildsRes = await app.inject({ method: 'GET', url: '/api/worlds/default/guilds' });
      expect(guildsRes.statusCode).toBe(200);
      const guilds = guildsRes.json().guilds as Array<{
        id: string;
        name: string;
        memberCount: number;
        messages: Array<{ body: string }>;
      }>;
      expect(guilds.length).toBe(2);
      const ironHearth = guilds.find((g) => g.name === 'The Iron Hearth')!;
      expect(ironHearth).toBeDefined();
      expect(ironHearth.memberCount).toBe(2);
      expect(ironHearth.messages.length).toBeGreaterThanOrEqual(1);

      // 2. Founder joins The Iron Hearth & posts a guild chat message
      const joinRes = await app.inject({
        method: 'POST',
        url: `/api/worlds/default/guilds/${ironHearth.id}/join`,
        payload: { playerId: founder.playerId },
      });
      expect(joinRes.statusCode).toBe(200);
      expect(joinRes.json().guild.memberCount).toBe(3);

      const msgRes = await app.inject({
        method: 'POST',
        url: `/api/worlds/default/guilds/${ironHearth.id}/messages`,
        payload: { playerId: founder.playerId, body: 'Happy to join The Iron Hearth!' },
      });
      expect(msgRes.statusCode).toBe(201);
      expect(msgRes.json().guild.messages.some((m: { body: string }) => m.body.includes('Happy to join'))).toBe(true);

      // 3. Guild member earns +10% bonus coins on Neighbor Aid (Stone Age 20 -> 22 coins!)
      const aidRes = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/aid',
        payload: { fromPlayerId: founder.playerId, toPlayerId: kenji.playerId },
      });
      expect(aidRes.statusCode).toBe(200);
      expect(aidRes.json().rewardCoins).toBe(22);

      // 4. Leave and create own guild
      const leaveRes = await app.inject({
        method: 'POST',
        url: `/api/worlds/default/guilds/${ironHearth.id}/leave`,
        payload: { playerId: founder.playerId },
      });
      expect(leaveRes.statusCode).toBe(200);

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/guilds',
        payload: {
          founderPlayerId: founder.playerId,
          name: 'Hearthstone Crafters',
          motto: 'Build together!',
        },
      });
      expect(createRes.statusCode).toBe(201);
      expect(createRes.json().guild.name).toBe('Hearthstone Crafters');
      expect(createRes.json().guild.memberCount).toBe(1);
    } finally {
      await app.close();
    }
  });

  it('seeds Maren Grand Tatara Monument, supports constructing Wonders, RP contribution, and level-up rewards', async () => {
    let nowMs = T0;
    const { app } = await buildServer({ dbPath: ':memory:', nowFn: () => nowMs });
    try {
      const lbRes = await app.inject({ method: 'GET', url: '/api/worlds/default/leaderboard' });
      const founder = lbRes
        .json()
        .leaderboard.find((p: { controller: string }) => p.controller === 'human');

      // 1. Seeded world has Maren's Level 1 Grand Tatara Monument (4/15 RP) + 3 Wonder blueprints
      const wRes = await app.inject({ method: 'GET', url: '/api/worlds/default/wonders' });
      expect(wRes.statusCode).toBe(200);
      const wJson = wRes.json();
      expect(wJson.wonderDefs.length).toBe(3);
      expect(wJson.wonders.length).toBe(1);
      const marenWonder = wJson.wonders[0];
      expect(marenWonder.defId).toBe('grand_tatara');
      expect(marenWonder.investedRp).toBe(4);
      expect(marenWonder.requiredRp).toBe(15);

      // 2. Founder contributes 5 RP (starter has 5 RP) -> 9/15 RP
      const c1 = await app.inject({
        method: 'POST',
        url: `/api/worlds/default/wonders/${marenWonder.id}/contribute`,
        payload: { contributorPlayerId: founder.playerId, points: 5 },
      });
      expect(c1.statusCode).toBe(200);
      expect(c1.json().spentPoints).toBe(5);
      expect(c1.json().wonder.investedRp).toBe(9);
      expect(c1.json().leveledUp).toBe(false);

      // 3. Advance 7 hours (regen 7 RP) and contribute 6 RP -> levels up to Level 2 with rewards + persona dialogue!
      nowMs = T0 + 7 * 3600_000;
      const c2 = await app.inject({
        method: 'POST',
        url: `/api/worlds/default/wonders/${marenWonder.id}/contribute`,
        payload: { contributorPlayerId: founder.playerId, points: 6 },
      });
      expect(c2.statusCode).toBe(200);
      expect(c2.json().leveledUp).toBe(true);
      expect(c2.json().newLevel).toBe(2);
      expect(c2.json().rewardsAwarded.length).toBeGreaterThanOrEqual(2);
      expect(c2.json().dialogue).toBeTruthy();

      // 4. Founder builds their own Hall of Scrolls (costs 150c, 100s, 5 stone — Founder now has plenty from 1st place reward!)
      const buildRes = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/wonders',
        payload: { ownerPlayerId: founder.playerId, defId: 'hall_of_scrolls' },
      });
      expect(buildRes.statusCode).toBe(201);
      expect(buildRes.json().wonder.defId).toBe('hall_of_scrolls');
      expect(buildRes.json().wonder.level).toBe(1);
    } finally {
      await app.close();
    }
  });

  it('runs full Citizen Levy -> Forecast -> Up-Front Auto-Battle -> Manual Grid Battle lifecycle', async () => {
    const { app } = await buildServer({ dbPath: ':memory:', nowFn: () => T0 });
    try {
      const lbRes = await app.inject({ method: 'GET', url: '/api/worlds/default/leaderboard' });
      const founder = lbRes
        .json()
        .leaderboard.find((p: { controller: string }) => p.controller === 'human');

      // 1. Fetch campaign sectors (4 sectors, none conquered yet) & game-data has 5 units incl. archer
      const gdRes = await app.inject({ method: 'GET', url: '/api/game-data' });
      expect(gdRes.statusCode).toBe(200);
      expect(gdRes.json().units.some((u: { id: string }) => u.id === 'archer')).toBe(true);

      const campRes = await app.inject({
        method: 'GET',
        url: `/api/worlds/default/campaign/${founder.playerId}`,
      });
      expect(campRes.statusCode).toBe(200);
      expect(campRes.json().sectors.length).toBe(4);
      expect(campRes.json().activeBattle).toBeNull();

      // Starting manual battle or auto-battle with empty squad fails with 400
      const emptyStart = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/battles/start',
        payload: { playerId: founder.playerId, sectorId: 'flint_ridge' },
      });
      expect(emptyStart.statusCode).toBe(400);

      const emptyForecast = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/battles/forecast',
        payload: { playerId: founder.playerId, sectorId: 'flint_ridge' },
      });
      expect(emptyForecast.statusCode).toBe(200);
      expect(emptyForecast.json().forecast.canFight).toBe(false);

      // 2. Levy 2 Spearfighters + 1 Archer + 1 Slinger into Strike Squad
      for (const unitType of ['spearfighter', 'spearfighter', 'archer', 'slinger']) {
        const levyRes = await app.inject({
          method: 'POST',
          url: `/api/players/${founder.playerId}/commands`,
          payload: { type: 'levy_unit', unitType },
        });
        expect(levyRes.statusCode).toBe(200);
      }

      // Forecast now shows high win probability for Flint Ridge
      const forecastRes = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/battles/forecast',
        payload: { playerId: founder.playerId, sectorId: 'flint_ridge' },
      });
      expect(forecastRes.statusCode).toBe(200);
      expect(forecastRes.json().forecast.canFight).toBe(true);
      expect(forecastRes.json().forecast.winProbability).toBeGreaterThanOrEqual(80);

      // 3. Run Up-Front Algorithmic Auto-Battle on Flint Ridge!
      const autoBattleRes = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/battles/auto-battle',
        payload: { playerId: founder.playerId, sectorId: 'flint_ridge', seed: 1337 },
      });
      expect(autoBattleRes.statusCode).toBe(200);
      const abJson = autoBattleRes.json();
      expect(abJson.report.outcome).toBe('victory');
      expect(abJson.report.rewardsGranted).toBe(true);
      expect(abJson.report.phases.length).toBeGreaterThanOrEqual(2);
      expect(abJson.observation.resources.coins).toBe(200 + 120);
      expect(abJson.observation.resources.goods.stone).toBe(10 + 5);
      expect(
        abJson.sectors.find((s: { id: string }) => s.id === 'flint_ridge').conquered,
      ).toBe(true);

      // 4. Launch Manual 8x6 Grid Battle on River Crossing with surviving squad, move, and retreat cleanly
      const start2 = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/battles/start',
        payload: { playerId: founder.playerId, sectorId: 'river_crossing' },
      });
      expect(start2.statusCode).toBe(201);
      const battle2 = start2.json().battle;
      expect(battle2.status).toBe('active');
      expect(battle2.legalMoves.length).toBeGreaterThan(0);

      const move = battle2.legalMoves[0];
      const actRes = await app.inject({
        method: 'POST',
        url: `/api/battles/${battle2.id}/action`,
        payload: { action: { type: 'move', col: move.col, row: move.row } },
      });
      expect(actRes.statusCode).toBe(200);

      const retreatRes = await app.inject({
        method: 'POST',
        url: `/api/battles/${battle2.id}/retreat`,
      });
      expect(retreatRes.statusCode).toBe(200);
      expect(retreatRes.json().battle.status).toBe('retreated');
    } finally {
      await app.close();
    }
  });
});
