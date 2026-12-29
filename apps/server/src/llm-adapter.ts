import type { SemanticObservation } from '@tatara/contracts';
import {
  formatObservationForLLM,
  resolveLLMActionChoice,
  type ResolvedLLMDecision,
} from '@tatara/sim-core';

export interface LocalLLMConfig {
  /** OpenAI-compatible base URL (e.g., http://localhost:11434/v1 for Ollama, http://localhost:8080/v1 for llama.cpp). */
  endpoint: string;
  model: string;
  apiKey?: string;
  timeoutMs?: number;
  temperature?: number;
  maxRetries?: number;
  personaBio?: string;
  fetchImpl?: typeof fetch;
}

export interface LLMDecisionAttemptResult {
  ok: boolean;
  decision?: Extract<ResolvedLLMDecision, { ok: true }>;
  actionId: string | null;
  reasoning: string | null;
  rawResponse: string;
  promptChars: number;
  responseChars: number;
  latencyMs: number;
  attempts: number;
  error: string | null;
}

const SYSTEM_PROMPT_BASE = [
  'You are playing Tatara: Ages of Making, a historical city-building strategy game.',
  'Grow your city from the Stone Age through the Bronze Age and Iron Age by managing coins, supplies, population, happiness (120% Enthusiastic bonus), road-connected buildings, and technologies.',
  'Pick ONE legal actionId from the provided list (or "wait" if saving resources).',
  'Always respond with a single valid JSON object matching: {"actionId": "<id>", "reasoning": "<brief reason>", "notes": "<optional short plan for future turns>"}.',
  'Do not include markdown or prose outside the JSON object.',
].join(' ');

/**
 * Extracts a JSON object cleanly even if a small local model wraps it in
 * <think>...</think> reasoning tags or markdown code fences.
 */
export function extractJsonObject(raw: string): unknown {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch ? fenceMatch[1]! : withoutThink).trim();

  // Direct parse first
  try {
    return JSON.parse(candidate);
  } catch {
    // Fallback: locate outermost {...}
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('No valid JSON object found in model output.');
  }
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

async function callChatCompletion(
  config: LocalLLMConfig,
  messages: ChatMessage[],
): Promise<string> {
  const fetchFn = config.fetchImpl ?? fetch;
  const baseUrl = config.endpoint.replace(/\/+$/, '');
  const url = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const controller = new AbortController();
  const timeoutMs = config.timeoutMs ?? 25_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey ?? 'local-model'}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: config.temperature ?? 0.2,
        response_format: { type: 'json_object' },
        messages,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`LLM endpoint returned HTTP ${res.status}: ${body.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      message?: { content?: string };
    };
    const content = data.choices?.[0]?.message?.content ?? data.message?.content;
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new Error('LLM response contained no message content.');
    }
    return content;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Queries a local OpenAI-compatible LLM (Ollama, llama.cpp, LM Studio, vLLM)
 * using the compact SemanticObservation prompt, validates its choice against
 * the pre-computed legal action space, and supports 1 self-correction retry.
 */
export async function requestLocalLLMDecision(
  obs: SemanticObservation,
  config: LocalLLMConfig,
): Promise<LLMDecisionAttemptResult> {
  const systemPrompt = config.personaBio
    ? `${SYSTEM_PROMPT_BASE} Your persona: ${config.personaBio}`
    : SYSTEM_PROMPT_BASE;
  const userPrompt = formatObservationForLLM(obs);

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  const maxAttempts = 1 + (config.maxRetries ?? 1);
  const startMs = Date.now();
  let totalPromptChars = systemPrompt.length + userPrompt.length;
  let totalResponseChars = 0;
  let lastRaw = '';
  let lastError = 'Unknown error';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const raw = await callChatCompletion(config, messages);
      lastRaw = raw;
      totalResponseChars += raw.length;

      let parsedObj: unknown;
      try {
        parsedObj = extractJsonObject(raw);
      } catch (parseErr) {
        lastError = parseErr instanceof Error ? parseErr.message : String(parseErr);
        if (attempt < maxAttempts) {
          const correction = `Your reply was not valid JSON (${lastError}). Reply ONLY with valid JSON: {"actionId": "<valid id or wait>", "reasoning": "<short>"}`;
          messages.push({ role: 'assistant', content: raw }, { role: 'user', content: correction });
          totalPromptChars += raw.length + correction.length;
          continue;
        }
        break;
      }

      const resolved = resolveLLMActionChoice(obs, parsedObj);
      if (resolved.ok) {
        const obj = parsedObj as { reasoning?: string };
        return {
          ok: true,
          decision: resolved,
          actionId: resolved.wait ? 'wait' : resolved.action.actionId,
          reasoning: typeof obj.reasoning === 'string' ? obj.reasoning.slice(0, 300) : null,
          rawResponse: raw,
          promptChars: totalPromptChars,
          responseChars: totalResponseChars,
          latencyMs: Date.now() - startMs,
          attempts: attempt,
          error: null,
        };
      }

      lastError = resolved.error;
      if (attempt < maxAttempts) {
        const validIds = [...obs.legalActions.slice(0, 15).map((a) => a.actionId), 'wait'].join(
          ', ',
        );
        const correction = `Invalid action: ${resolved.error} Pick ONLY one of these actionIds: ${validIds}`;
        messages.push({ role: 'assistant', content: raw }, { role: 'user', content: correction });
        totalPromptChars += raw.length + correction.length;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      // Network/timeout errors should not retry blindly inside the same sweep
      break;
    }
  }

  return {
    ok: false,
    actionId: null,
    reasoning: null,
    rawResponse: lastRaw,
    promptChars: totalPromptChars,
    responseChars: totalResponseChars,
    latencyMs: Date.now() - startMs,
    attempts: maxAttempts,
    error: lastError,
  };
}
