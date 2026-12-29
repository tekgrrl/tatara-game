import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { buildServer } from '../app.js';
import { TataraDatabase } from '../db.js';

const T0 = 1_700_000_000_000;
const HOUR = 3600_000;

async function setup() {
  const clock = { now: T0 };
  const { app, db } = await buildServer({ dbPath: ':memory:', nowFn: () => clock.now });
  const player = db.listPlayersInWorld('default').find((p) => p.controller === 'human')!;
  db.upsertPlayer(
    'default',
    { ...player.state, army: { squad: Array(8).fill('archer') } },
    { nowMs: T0 },
  );
  const post = async (url: string, payload: object = {}) => {
    const res = await app.inject({ method: 'POST', url: `/api/${url}`, payload });
    return { status: res.statusCode, body: res.json() };
  };
  const fight = (sectorId: string) =>
    post('worlds/default/battles/auto-battle', { playerId: player.id, sectorId, seed: 7 });
  const start = (sectorId: string) =>
    post('worlds/default/battles/start', { playerId: player.id, sectorId });
  const current = () => db.getPlayerRecord(player.id)!.state;
  return { app, db, clock, player, post, fight, start, current };
}

describe('campaign gating and refight rewards', () => {
  it('unlocks sectors in order and by era for auto and manual battles', async () => {
    const { app, db, player, fight, start, current } = await setup();
    try {
      for (const attempt of [fight, start]) {
        const early = await attempt('river_crossing');
        expect(early.status).toBe(409);
        expect(early.body.error).toContain('Flint Ridge');
      }
      expect((await fight('flint_ridge')).status).toBe(200);
      expect((await fight('river_crossing')).status).toBe(200);

      const tooEarly = await fight('copper_quarry');
      expect(tooEarly.status).toBe(409);
      expect(tooEarly.body.error).toContain('Bronze Age');

      db.upsertPlayer('default', { ...current(), era: 'bronze_age' }, { nowMs: T0 });
      expect((await fight('copper_quarry')).status).toBe(200);

      const res = await app.inject({ url: `/api/worlds/default/campaign/${player.id}` });
      const sectors = res.json().sectors as Array<{ id: string; locked: boolean }>;
      expect(sectors.filter((s) => s.locked).map((s) => s.id)).toEqual(['tatara_caldera']);
    } finally {
      await app.close();
    }
  });

  it('pays refight rewards at most once per 24 hours across auto and manual battles', async () => {
    const { app, clock, post, fight, start, current } = await setup();
    try {
      await fight('flint_ridge');
      const conquered = current();

      clock.now = T0 + 23 * HOUR;
      const tooSoon = await fight('flint_ridge');
      expect(tooSoon.body.report.outcome).toBe('victory');
      expect(tooSoon.body.report.rewardsGranted).toBe(false);
      expect(current().inventory).toEqual(conquered.inventory);
      expect(current().score).toBe(conquered.score);

      clock.now = T0 + 24 * HOUR;
      expect((await fight('flint_ridge')).body.report.rewardsGranted).toBe(true);
      expect(current().inventory.coins).toBe(conquered.inventory.coins + 30);

      const paid = current();
      const battle = (await start('flint_ridge')).body.battle;
      const resolved = await post(`battles/${battle.id}/auto-resolve`);
      expect(resolved.body.rewardsGranted).toBe(false);
      expect(current().inventory).toEqual(paid.inventory);

      expect((await post(`battles/${battle.id}/auto-resolve`)).status).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('ignores a squad the player never levied', async () => {
    const { app, db, player, post, current } = await setup();
    try {
      db.upsertPlayer('default', { ...current(), army: { squad: [] } }, { nowMs: T0 });
      const res = await post('worlds/default/battles/start', {
        playerId: player.id,
        sectorId: 'flint_ridge',
        squad: ['archer', 'archer'],
      });
      expect(res.status).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('upgrades an existing database and counts the cooldown from the original conquest', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tatara-'));
    const path = join(dir, 'old.db');
    try {
      const old = new DatabaseSync(path);
      old.exec(`CREATE TABLE campaign_progress (
        world_id TEXT NOT NULL, player_id TEXT NOT NULL, sector_id TEXT NOT NULL,
        conquered_at_ms INTEGER NOT NULL, PRIMARY KEY (world_id, player_id, sector_id));
        INSERT INTO campaign_progress VALUES ('w', 'p', 'flint_ridge', ${T0});`);
      old.close();
      const db = new TataraDatabase(path);
      expect(db.listCampaignProgress('w', 'p').get('flint_ridge')).toEqual({
        conqueredAtMs: T0,
        lastRewardedAtMs: T0,
      });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
