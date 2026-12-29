import { describe, expect, it } from 'vitest';
import { createStarterPlayer } from '../city.js';
import { executeCommand } from '../engine.js';
import {
  buildSemanticObservation,
  formatObservationForLLM,
  resolveLLMActionChoice,
} from '../semantic.js';

describe('semantic observation & local LLM action layer', () => {
  const T0 = 1_700_000_000_000;

  it('produces a compact token-friendly prompt and legal actions for small local LLMs', () => {
    const player = createStarterPlayer({
      id: 'bot_qwen',
      name: 'Qwen-3B',
      controller: 'llm_local',
      llmConfig: { model: 'qwen2.5:3b' },
      nowMs: T0,
    });

    const obs = buildSemanticObservation(player, T0);
    expect(obs.legalActions.length).toBeGreaterThan(0);
    expect(obs.legalActions.some((a) => a.actionId === 'invest_rp_wheel')).toBe(true);
    expect(obs.alerts.length).toBeGreaterThan(0);

    const prompt = formatObservationForLLM(obs);
    // Compact enough for fast 3B-8B local model inference (< 4000 chars ~ < 1000 tokens)
    expect(prompt.length).toBeLessThan(4000);
    expect(prompt).toContain('Tatara: Ages of Making');
    expect(prompt).toContain('[invest_rp_wheel]');
    expect(prompt).toContain('[wait]');
  });

  it('resolves valid structured LLM decisions, notes updates, and rejects hallucinated actionIds', () => {
    const player = createStarterPlayer({ id: 'bot_llm', name: 'LocalBot', nowMs: T0 });
    const obs = buildSemanticObservation(player, T0);

    // Valid decision with rolling scratchpad note
    const good = resolveLLMActionChoice(obs, {
      actionId: 'invest_rp_wheel',
      reasoning: 'Unlocking The Wheel grants an expansion and Bronze Age access.',
      notes: 'Next turn: unlock Wheel and start Hunter production.',
    });
    expect(good.ok).toBe(true);
    if (!good.ok || good.wait) return;
    expect(good.action.command.type).toBe('invest_research');
    expect(good.notesCommand?.type).toBe('update_agent_notes');

    // Execute the resolved command directly through the standard engine
    const exec = executeCommand(player, good.action.command, T0);
    expect(exec.ok).toBe(true);

    // Hallucinated actionId is rejected cleanly
    const bad = resolveLLMActionChoice(obs, {
      actionId: 'build_spaceship_99_99',
      reasoning: 'hallucination',
    });
    expect(bad.ok).toBe(false);

    // Wait decision is handled cleanly
    const wait = resolveLLMActionChoice(obs, { actionId: 'wait' });
    expect(wait.ok).toBe(true);
    if (wait.ok) expect(wait.wait).toBe(true);
  });
});
