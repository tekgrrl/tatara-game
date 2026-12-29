import { describe, expect, it } from 'vitest';
import { buildServer } from '../app.js';

describe('Phase 4 Social Economy REST API & Emulated Community Social Behavior', () => {
  const T0 = 1_700_000_000_000;

  it('supports neighbor listing, 24h cooldown aid, visiting neighbor cities, and persona dialogue', async () => {
    let nowMs = T0;
    const { app } = await buildServer({ dbPath: ':memory:', nowFn: () => nowMs });
    try {
      const lbRes = await app.inject({ method: 'GET', url: '/api/worlds/default/leaderboard' });
      const leaderboard = lbRes.json().leaderboard as Array<{
        playerId: string;
        name: string;
        controller: string;
      }>;
      const founder = leaderboard.find((p) => p.controller === 'human')!;
      const kenji = leaderboard.find((p) => p.name === 'Kenji')!;

      // 1. List neighbors for Founder -> 5 emulated neighbors, all aidable initially
      const neighborsRes = await app.inject({
        method: 'GET',
        url: `/api/worlds/default/neighbors/${founder.playerId}`,
      });
      expect(neighborsRes.statusCode).toBe(200);
      const neighborsJson = neighborsRes.json();
      expect(neighborsJson.neighbors.length).toBe(5);
      expect(neighborsJson.neighbors.every((n: { canAid: boolean }) => n.canAid)).toBe(true);

      // 2. Aid Kenji -> awards 20 coins (stone_age), +5 score, returns persona dialogue & observation
      const aidRes = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/aid',
        payload: { fromPlayerId: founder.playerId, toPlayerId: kenji.playerId },
      });
      expect(aidRes.statusCode).toBe(200);
      const aidJson = aidRes.json();
      expect(aidJson.ok).toBe(true);
      expect(['motivate', 'polish']).toContain(aidJson.aidType);
      expect(aidJson.targetBuildingName).toBeTruthy();
      expect(aidJson.rewardCoins).toBe(20);
      expect(aidJson.dialogue).toBeTruthy();
      expect(aidJson.observation.resources.coins).toBe(220);
      expect(aidJson.observation.score).toBe(105);

      // 3. Re-aiding Kenji within 24h fails with cooldown error
      const secondAid = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/aid',
        payload: { fromPlayerId: founder.playerId, toPlayerId: kenji.playerId },
      });
      expect(secondAid.statusCode).toBe(400);
      expect(secondAid.json().nextAidInSec).toBeGreaterThan(0);

      // 4. Neighbors endpoint now reflects cooldown for Kenji
      const neighborsAfter = await app.inject({
        method: 'GET',
        url: `/api/worlds/default/neighbors/${founder.playerId}`,
      });
      const kenjiEntry = neighborsAfter
        .json()
        .neighbors.find((n: { playerId: string }) => n.playerId === kenji.playerId);
      expect(kenjiEntry.canAid).toBe(false);
      expect(kenjiEntry.nextAidInSec).toBeGreaterThan(86_000);
      expect(kenjiEntry.lastAidType).toBe(aidJson.aidType);
      expect(kenjiEntry.lastAidedBuilding).toBe(aidJson.targetBuildingName);

      // 5. Visit Kenji's city -> read-only snapshot with buffed building visible in state & observation
      const visitRes = await app.inject({
        method: 'GET',
        url: `/api/players/${kenji.playerId}/visit`,
      });
      expect(visitRes.statusCode).toBe(200);
      const visitJson = visitRes.json();
      expect(visitJson.player.id).toBe(kenji.playerId);
      expect(visitJson.player.cityName).toBe("Kenji's Valley");
      expect(visitJson.state.city.buildings.length).toBeGreaterThan(0);
      const hasBuffedBuilding = visitJson.observation.buildings.some(
        (b: { motivated?: boolean; polishedUntilMs?: number | null }) =>
          Boolean(b.motivated) || Boolean(b.polishedUntilMs),
      );
      expect(hasBuffedBuilding).toBe(true);

      // 6. After 24h, cooldown expires and Founder can aid Kenji again
      nowMs = T0 + 24 * 3600_000 + 1_000;
      const aidAfter24h = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/aid',
        payload: { fromPlayerId: founder.playerId, toPlayerId: kenji.playerId },
      });
      expect(aidAfter24h.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it('seeds open neighbor trades and handles escrow, accept swap, and cancel refund atomically', async () => {
    const { app } = await buildServer({ dbPath: ':memory:', nowFn: () => T0 });
    try {
      const lbRes = await app.inject({ method: 'GET', url: '/api/worlds/default/leaderboard' });
      const founder = lbRes
        .json()
        .leaderboard.find((p: { controller: string }) => p.controller === 'human');

      // 1. World starts with 3 seeded fair open neighbor trade offers
      const initialTrades = await app.inject({
        method: 'GET',
        url: '/api/worlds/default/trades',
      });
      expect(initialTrades.statusCode).toBe(200);
      const seededOffers = initialTrades.json().offers as Array<{
        id: string;
        creatorPlayerId: string;
        offerGood: string;
        offerAmount: number;
        requestGood: string;
        requestAmount: number;
        status: string;
      }>;
      expect(seededOffers.length).toBe(3);
      expect(seededOffers.every((o) => o.status === 'open')).toBe(true);

      // 2. Founder accepts Maren's 5 copper for 5 lumber trade (+10 score to both buyer and creator!)
      const copperOffer = seededOffers.find((o) => o.offerGood === 'copper')!;
      expect(copperOffer).toBeDefined();

      const acceptRes = await app.inject({
        method: 'POST',
        url: `/api/worlds/default/trades/${copperOffer.id}/accept`,
        payload: { buyerPlayerId: founder.playerId },
      });
      expect(acceptRes.statusCode).toBe(200);
      const acceptJson = acceptRes.json();
      expect(acceptJson.offer.status).toBe('accepted');
      expect(acceptJson.offer.acceptedByPlayerId).toBe(founder.playerId);
      expect(acceptJson.observation.score).toBe(110);
      // Founder started with 10 lumber, 10 stone, 5 copper -> now 5 lumber, 10 stone, 10 copper
      expect(acceptJson.observation.resources.goods.lumber).toBe(5);
      expect(acceptJson.observation.resources.goods.copper).toBe(10);

      // Verify Maren also earned +10 score and leaderboard exposes unlockedPlotsCount
      const lbAfterTrade = await app.inject({ method: 'GET', url: '/api/worlds/default/leaderboard' });
      const marenRow = lbAfterTrade
        .json()
        .leaderboard.find((p: { playerId: string }) => p.playerId === copperOffer.creatorPlayerId);
      expect(marenRow.score).toBe(110);
      expect(marenRow.unlockedPlotsCount).toBe(9);

      // Accepting again fails
      const reAccept = await app.inject({
        method: 'POST',
        url: `/api/worlds/default/trades/${copperOffer.id}/accept`,
        payload: { buyerPlayerId: founder.playerId },
      });
      expect(reAccept.statusCode).toBe(400);

      // 3. Founder posts a new trade offer (escrows 4 stone for 4 clay)
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/trades',
        payload: {
          creatorPlayerId: founder.playerId,
          offerGood: 'stone',
          offerAmount: 4,
          requestGood: 'clay',
          requestAmount: 4,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json();
      expect(created.offer.status).toBe('open');
      // 10 stone - 4 escrowed = 6 stone
      expect(created.observation.resources.goods.stone).toBe(6);

      // Validation: cannot trade a good for itself
      const badSameGood = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/trades',
        payload: {
          creatorPlayerId: founder.playerId,
          offerGood: 'stone',
          offerAmount: 1,
          requestGood: 'stone',
          requestAmount: 1,
        },
      });
      expect(badSameGood.statusCode).toBe(400);

      // Validation: cannot accept own offer
      const selfAccept = await app.inject({
        method: 'POST',
        url: `/api/worlds/default/trades/${created.offer.id}/accept`,
        payload: { buyerPlayerId: founder.playerId },
      });
      expect(selfAccept.statusCode).toBe(400);

      // 4. Cancel own offer -> refunds 4 escrowed stone back to 10 stone
      const cancelRes = await app.inject({
        method: 'DELETE',
        url: `/api/worlds/default/trades/${created.offer.id}?playerId=${founder.playerId}`,
      });
      expect(cancelRes.statusCode).toBe(200);
      const cancelJson = cancelRes.json();
      expect(cancelJson.offer.status).toBe('cancelled');
      expect(cancelJson.observation.resources.goods.stone).toBe(10);
    } finally {
      await app.close();
    }
  });

  it('emulated neighbors aid each other/human, trade fairly, and post persona dialogue during sweeps', async () => {
    const { app } = await buildServer({ dbPath: ':memory:', nowFn: () => T0 });
    try {
      const tickRes = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/tick',
        payload: {
          advanceMinutes: 60,
          forceAll: true,
          maxActionsPerTurn: 3,
        },
      });
      expect(tickRes.statusCode).toBe(200);
      const report = tickRes.json().report;
      expect(report.aidsPerformed).toBeGreaterThanOrEqual(3);
      expect(report.tradesAccepted + report.tradesPosted).toBeGreaterThanOrEqual(1);

      const feedRes = await app.inject({
        method: 'GET',
        url: '/api/worlds/default/feed?limit=50',
      });
      const events = feedRes.json().events as Array<{
        type: string;
        dialogue: string | null;
      }>;
      const aidEvents = events.filter((e) => e.type === 'neighbor_aided');
      expect(aidEvents.length).toBeGreaterThanOrEqual(3);
      expect(aidEvents.some((e) => Boolean(e.dialogue))).toBe(true);

      const tradeEvents = events.filter(
        (e) => e.type === 'trade_posted' || e.type === 'trade_accepted',
      );
      expect(tradeEvents.length).toBeGreaterThanOrEqual(3);
      expect(tradeEvents.some((e) => Boolean(e.dialogue))).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('gives seeded bots a 15-35m orientation grace window before waking naturally while forceAll still ticks immediately', async () => {
    const { app } = await buildServer({ dbPath: ':memory:', nowFn: () => T0 });
    try {
      // Non-forced tick at T0+1m should process 0 bots during the 15-35m grace window
      const earlyTick = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/tick',
        payload: { advanceMinutes: 1, forceAll: false },
      });
      expect(earlyTick.statusCode).toBe(200);
      expect(earlyTick.json().report.playersProcessed).toBe(0);

      // Forced Dev Tick still processes all 5 bots immediately
      const forcedTick = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/tick',
        payload: { advanceMinutes: 60, forceAll: true, maxActionsPerTurn: 3 },
      });
      expect(forcedTick.statusCode).toBe(200);
      expect(forcedTick.json().report.playersProcessed).toBe(5);
    } finally {
      await app.close();
    }
  });
});
