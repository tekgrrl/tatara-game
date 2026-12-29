import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_DATA, PERSONAS } from '@tatara/game-data';
import { createStarterPlayer } from '../city.js';
import { createRng } from '../rng.js';
import { renderPersonaDialogue, runUtilityAgentTurn } from '../utility-ai.js';

describe('headless emulated community simulation', () => {
  it('simulates 5 distinct persona neighbors progressing into the Bronze Age over 48 hours', () => {
    const T0 = 1_700_000_000_000;
    const rng = createRng(2026);

    let neighbors = PERSONAS.map((persona, idx) =>
      createStarterPlayer({
        id: `npc_${idx + 1}`,
        name: persona.name,
        cityName: `${persona.name}'s Valley`,
        controller: 'utility_ai',
        personaId: persona.id,
        nowMs: T0,
      }),
    );

    const communityFeed: string[] = [];

    // Simulate 48 hours with agents checking in every 2 hours
    for (let hour = 0; hour <= 48; hour += 2) {
      const nowMs = T0 + hour * 3600_000;
      neighbors = neighbors.map((npc) => {
        const turn = runUtilityAgentTurn(npc, nowMs, DEFAULT_GAME_DATA, rng, 6);
        const persona = DEFAULT_GAME_DATA.getPersona(npc.personaId!);
        for (const ev of turn.events) {
          if (persona && (ev.type === 'era_advanced' || ev.type === 'tech_unlocked')) {
            const line = renderPersonaDialogue(
              persona,
              ev.type,
              {
                city: turn.state.city.name,
                era: DEFAULT_GAME_DATA.getEra(turn.state.era).name,
                tech:
                  typeof ev.payload.techId === 'string'
                    ? DEFAULT_GAME_DATA.getTech(ev.payload.techId).name
                    : '',
              },
              rng,
            );
            if (line) communityFeed.push(`${persona.name}: ${line}`);
          }
        }
        return turn.state;
      });
    }

    // All 5 neighbors should have grown substantially and entered the Bronze Age!
    for (const npc of neighbors) {
      expect(npc.era).toBe('bronze_age');
      expect(npc.research.unlockedTechs.length).toBeGreaterThanOrEqual(2);
      expect(npc.city.unlockedPlots.length).toBeGreaterThanOrEqual(10);
      expect(npc.score).toBeGreaterThan(350);
    }

    expect(communityFeed.length).toBeGreaterThanOrEqual(5);
  });
});
