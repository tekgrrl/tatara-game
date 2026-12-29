import { describe, expect, it } from 'vitest';
import { buildServer } from '../app.js';

describe('Tatara Fastify REST API & Community Orchestrator', () => {
  const T0 = 1_700_000_000_000;

  it('serves default seeded world, human commands, semantic observations, and smart placement', async () => {
    const { app } = await buildServer({ dbPath: ':memory:', nowFn: () => T0 });
    try {
      const health = await app.inject({ method: 'GET', url: '/api/health' });
      expect(health.statusCode).toBe(200);
      expect(health.json().game).toBe('Tatara: Ages of Making');

      const lb = await app.inject({ method: 'GET', url: '/api/worlds/default/leaderboard' });
      expect(lb.statusCode).toBe(200);
      const lbJson = lb.json();
      // 1 human Founder + 5 utility-AI persona neighbors
      expect(lbJson.leaderboard.length).toBe(6);

      const founder = lbJson.leaderboard.find(
        (p: { controller: string }) => p.controller === 'human',
      );
      expect(founder).toBeDefined();

      // Semantic observation in both JSON and LLM Markdown formats
      const obsJsonRes = await app.inject({
        method: 'GET',
        url: `/api/players/${founder.playerId}/observation`,
      });
      expect(obsJsonRes.statusCode).toBe(200);
      expect(obsJsonRes.json().observation.era).toBe('stone_age');

      const obsLlmRes = await app.inject({
        method: 'GET',
        url: `/api/players/${founder.playerId}/observation?format=llm`,
      });
      expect(obsLlmRes.statusCode).toBe(200);
      expect(obsLlmRes.body).toContain('# Tatara: Ages of Making');

      // Smart placement candidates for Accessible UI
      const candsRes = await app.inject({
        method: 'GET',
        url: `/api/players/${founder.playerId}/placement-candidates/hut?limit=3`,
      });
      expect(candsRes.statusCode).toBe(200);
      expect(candsRes.json().candidates.length).toBeGreaterThan(0);

      // Execute command as human player
      const cmdRes = await app.inject({
        method: 'POST',
        url: `/api/players/${founder.playerId}/commands`,
        payload: { type: 'invest_research', techId: 'wheel', points: 3 },
      });
      expect(cmdRes.statusCode).toBe(200);
      expect(cmdRes.json().state.research.investedByTech.wheel).toBe(3);
    } finally {
      await app.close();
    }
  });

  it('authenticates external_harness agents and runs local LLM + fallback telemetry on ticks', async () => {
    let callCount = 0;
    const mockFetch = (async () => {
      callCount++;
      // First call succeeds with valid JSON; subsequent calls simulate local GPU going offline
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    actionId: 'invest_rp_wheel',
                    reasoning: 'Start tech progression immediately',
                    notes: 'Unlock The Wheel next',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error('connect ECONNREFUSED 127.0.0.1:11434');
    }) as unknown as typeof fetch;

    const { app } = await buildServer({
      dbPath: ':memory:',
      nowFn: () => T0,
      fetchImpl: mockFetch,
    });

    try {
      // 1. Add an external_harness player (gets Bearer token)
      const extRes = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/players',
        payload: {
          name: 'ExternalAgent',
          controller: 'external_harness',
        },
      });
      expect(extRes.statusCode).toBe(201);
      const { playerId: extId, apiToken } = extRes.json();
      expect(apiToken).toMatch(/^tat_/);

      // Without token -> 401
      const unauth = await app.inject({
        method: 'POST',
        url: `/api/players/${extId}/llm-decision`,
        payload: { actionId: 'invest_rp_wheel' },
      });
      expect(unauth.statusCode).toBe(401);

      // With Bearer token -> 200 and updates notes
      const authDec = await app.inject({
        method: 'POST',
        url: `/api/players/${extId}/llm-decision`,
        headers: { Authorization: `Bearer ${apiToken}` },
        payload: {
          actionId: 'invest_rp_wheel',
          reasoning: 'External harness move',
          notes: 'Plan saved via API',
        },
      });
      expect(authDec.statusCode).toBe(200);
      expect(authDec.json().observation.agentNotes).toBe('Plan saved via API');

      // 2. Add a built-in llm_local player
      const llmRes = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/players',
        payload: {
          name: 'Qwen-3B',
          controller: 'llm_local',
          llmConfig: { model: 'qwen2.5:3b', endpoint: 'http://localhost:11434/v1' },
        },
      });
      expect(llmRes.statusCode).toBe(201);

      // 3. Tick the world (+120 minutes, forceAll) — first LLM call succeeds, second falls back gracefully!
      const tickRes = await app.inject({
        method: 'POST',
        url: '/api/worlds/default/tick',
        payload: {
          advanceMinutes: 120,
          forceAll: true,
          maxActionsPerTurn: 3,
          fallbackToUtilityAI: true,
        },
      });
      expect(tickRes.statusCode).toBe(200);
      const report = tickRes.json().report;
      expect(report.playersProcessed).toBe(6); // 5 utility_ai + 1 llm_local
      expect(report.llmCalls).toBe(2);
      expect(report.llmValidCalls).toBe(1);
      expect(report.fallbacks).toBe(1);

      // 4. Verify telemetry & feed endpoints
      const telRes = await app.inject({
        method: 'GET',
        url: '/api/worlds/default/telemetry',
      });
      expect(telRes.statusCode).toBe(200);
      const qwenSummary = telRes
        .json()
        .summary.find((s: { model: string }) => s.model === 'qwen2.5:3b');
      expect(qwenSummary.totalDecisions).toBe(2);
      expect(qwenSummary.validDecisions).toBe(1);
      expect(qwenSummary.fallbacks).toBe(1);

      const feedRes = await app.inject({
        method: 'GET',
        url: '/api/worlds/default/feed?limit=20',
      });
      expect(feedRes.statusCode).toBe(200);
      expect(feedRes.json().events.length).toBeGreaterThan(0);
    } finally {
      await app.close();
    }
  });
});
