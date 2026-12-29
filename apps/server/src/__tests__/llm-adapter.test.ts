import { describe, expect, it } from 'vitest';
import { buildSemanticObservation, createStarterPlayer } from '@tatara/sim-core';
import { extractJsonObject, requestLocalLLMDecision } from '../llm-adapter.js';

function makeMockFetch(responses: Array<{ status?: number; content?: string; throwError?: string }>): typeof fetch {
  let idx = 0;
  return (async () => {
    const next = responses[idx++] ?? responses[responses.length - 1]!;
    if (next.throwError) {
      throw new Error(next.throwError);
    }
    const status = next.status ?? 200;
    const body = JSON.stringify({
      choices: [{ message: { content: next.content ?? '' } }],
    });
    return new Response(body, {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as unknown as typeof fetch;
}

describe('local LLM adapter', () => {
  const T0 = 1_700_000_000_000;

  it('extracts JSON cleanly from <think> blocks and markdown fences', () => {
    const raw = `<think>Let me invest research points into The Wheel first.</think>
\`\`\`json
{"actionId": "invest_rp_wheel", "reasoning": "Unlock Bronze Age path"}
\`\`\``;
    expect(extractJsonObject(raw)).toEqual({
      actionId: 'invest_rp_wheel',
      reasoning: 'Unlock Bronze Age path',
    });
  });

  it('accepts a valid small-model JSON decision and persists agent notes', async () => {
    const player = createStarterPlayer({
      id: 'llm_1',
      name: 'Qwen3-4B',
      controller: 'llm_local',
      nowMs: T0,
    });
    const obs = buildSemanticObservation(player, T0);

    const result = await requestLocalLLMDecision(obs, {
      endpoint: 'http://localhost:11434/v1',
      model: 'qwen3:4b',
      fetchImpl: makeMockFetch([
        {
          content:
            '<think>Wheel gives an expansion.</think>{"actionId":"invest_rp_wheel","reasoning":"Push toward Bronze Age","notes":"Unlock Wheel next"}',
        },
      ]),
    });

    expect(result.ok).toBe(true);
    expect(result.actionId).toBe('invest_rp_wheel');
    expect(result.attempts).toBe(1);
    expect(result.decision?.notesCommand?.type).toBe('update_agent_notes');
  });

  it('self-corrects on retry when a small model hallucinates an invalid actionId', async () => {
    const player = createStarterPlayer({
      id: 'llm_2',
      name: 'Llama-3B',
      controller: 'llm_local',
      nowMs: T0,
    });
    const obs = buildSemanticObservation(player, T0);

    const result = await requestLocalLLMDecision(obs, {
      endpoint: 'http://localhost:11434/v1',
      model: 'llama3.2:3b',
      maxRetries: 1,
      fetchImpl: makeMockFetch([
        { content: '{"actionId": "build_castle_99_99", "reasoning": "hallucinated"}' },
        { content: '{"actionId": "invest_rp_wheel", "reasoning": "corrected to valid action"}' },
      ]),
    });

    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(result.actionId).toBe('invest_rp_wheel');
  });

  it('reports offline local LLM errors cleanly without throwing', async () => {
    const player = createStarterPlayer({ id: 'llm_3', name: 'OfflineBot', nowMs: T0 });
    const obs = buildSemanticObservation(player, T0);

    const result = await requestLocalLLMDecision(obs, {
      endpoint: 'http://localhost:11434/v1',
      model: 'gemma3:4b',
      fetchImpl: makeMockFetch([{ throwError: 'connect ECONNREFUSED 127.0.0.1:11434' }]),
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain('ECONNREFUSED');
  });
});
