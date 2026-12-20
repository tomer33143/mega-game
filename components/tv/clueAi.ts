'use client';

import {
  CLUES_SCHEMA,
  cluesPrompt,
  parseClues,
  parseRank,
  RANK_SCHEMA,
  rankPrompt,
  setSemanticProvider,
  setThinker,
  type SemanticProvider,
  type ThinkRequest,
} from '@/lib/games/clue/semantic';
import { CLUE_LLM_WAIT_SECONDS } from '@/lib/economy/config';
import { debugLog } from '@/lib/debug/log';

/**
 * Stage 10: the TV's language model for the מבצע רמז bots (see lib/games/clue/semantic.ts
 * and public/ai/clue-worker.js). Started once, when a room with bots picks מבצע רמז (the
 * model downloads while the host explains the rules), and kept for the evening.
 */
let started = false;

export function ensureClueAi(): void {
  ensureThinker();
  if (started || typeof window === 'undefined' || typeof Worker === 'undefined') return;
  started = true;
  let worker: Worker;
  try {
    worker = new Worker('/ai/clue-worker.js', { type: 'module' });
  } catch {
    return;
  }
  const vectors = new Map<string, Float32Array>();
  const asked = new Map<string, number>();
  const inFlight = new Set<string>();
  let state: 'loading' | 'ready' | 'off' = 'loading';
  let seq = 0;
  const t0 = Date.now();

  worker.onmessage = (e: MessageEvent) => {
    const m = e.data as {
      type: string;
      texts?: string[];
      vectors?: number[][];
      error?: string;
    };
    if (m.type === 'ready') {
      state = 'ready';
      debugLog(`🧠 מודל השפה נטען (${Math.round((Date.now() - t0) / 1000)} שניות)`);
    } else if (m.type === 'vectors' && m.texts && m.vectors) {
      m.texts.forEach((t, i) => {
        vectors.set(t, Float32Array.from(m.vectors![i]));
        inFlight.delete(t);
      });
      state = 'ready';
    } else if (m.type === 'failed') {
      debugLog(`🧠 מודל השפה לא נטען: ${m.error}`);
      state = 'off';
      inFlight.clear();
    }
  };
  worker.onerror = () => {
    state = 'off';
  };
  worker.postMessage({ type: 'load' });

  const provider: SemanticProvider = {
    want(texts) {
      const now = Date.now();
      const fresh = texts.filter((t) => !vectors.has(t) && !inFlight.has(t));
      for (const t of texts) if (!asked.has(t)) asked.set(t, now);
      if (!fresh.length || state === 'off') return;
      fresh.forEach((t) => inFlight.add(t));
      worker.postMessage({ type: 'embed', id: ++seq, texts: fresh });
    },
    vector: (t) => vectors.get(t),
    state: () => state,
    waited: (t) => {
      const at = asked.get(t);
      return at ? Date.now() - at : 0;
    },
  };
  setSemanticProvider(provider);
}

/**
 * Stage 10: the thinking model. A real language model (gemma3:4b) through Ollama on the
 * TV's own computer (http://127.0.0.1:11434; free, no API key, nothing leaves the
 * computer). It ranks the cards for a clue and thinks up clues (lib/games/clue/semantic.ts
 * has the prompts). One request at a time (it runs on the processor), each answer kept.
 * Ollama must allow the site: OLLAMA_ORIGINS=https://mega-game-black.vercel.app (see
 * docs/bots.md). Without Ollama or the model, the bots go on with the map and embeddings.
 */
export const CLUE_LLM_MODEL = 'gemma3:4b';
const OLLAMA = 'http://127.0.0.1:11434';

let thinkerStarted = false;

interface Job {
  status: 'queued' | 'running' | 'done' | 'failed';
  at: number;
  req: ThinkRequest;
  result?: unknown;
}

function ensureThinker(): void {
  if (thinkerStarted || typeof window === 'undefined' || typeof fetch === 'undefined') return;
  thinkerStarted = true;
  let state: 'checking' | 'ready' | 'off' = 'checking';
  const checkedAt = Date.now();
  const jobs = new Map<string, Job>();
  const queue: string[] = [];
  let busy = false;

  const chat = async (prompt: string, schema: object, maxTokens: number) => {
    const res = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST',
      body: JSON.stringify({
        model: CLUE_LLM_MODEL,
        messages: [{ role: 'user', content: prompt }],
        format: schema,
        stream: false,
        keep_alive: '30m',
        options: { temperature: 0.3, num_predict: maxTokens, num_ctx: 2048 },
      }),
    });
    if (!res.ok) throw new Error(`ollama ${res.status}`);
    const body = (await res.json()) as { message?: { content?: string } };
    return JSON.parse(body.message?.content ?? '{}') as unknown;
  };

  const pump = async () => {
    if (busy) return;
    const key = queue.shift();
    if (!key) return;
    const job = jobs.get(key)!;
    busy = true;
    job.status = 'running';
    const t0 = Date.now();
    try {
      const r = job.req;
      if (r.kind === 'rank') {
        job.result = parseRank(
          await chat(rankPrompt(r.clue, r.count, r.words), RANK_SCHEMA, 260),
          r.words,
        );
      } else {
        job.result = parseClues(await chat(cluesPrompt(r), CLUES_SCHEMA, 420), r.ours);
      }
      job.status = job.result ? 'done' : 'failed';
      debugLog(
        `🧠 ${CLUE_LLM_MODEL} ${key} (${((Date.now() - t0) / 1000).toFixed(1)} שנ׳): ${JSON.stringify(job.result)}`,
      );
    } catch (e) {
      job.status = 'failed';
      debugLog(`🧠 ${CLUE_LLM_MODEL} נכשל: ${String(e)}`);
    }
    busy = false;
    void pump();
  };

  // Is Ollama here with the model? Then warm it up (load it into memory) right away.
  fetch(`${OLLAMA}/api/tags`)
    .then((r) => r.json())
    .then((tags: { models?: Array<{ name: string }> }) => {
      if (!tags.models?.some((m) => m.name === CLUE_LLM_MODEL)) {
        state = 'off';
        debugLog(`🧠 Ollama בלי ${CLUE_LLM_MODEL}: ממשיכים בלי מודל חושב`);
        return;
      }
      state = 'ready';
      debugLog(`🧠 ${CLUE_LLM_MODEL} מוכן ב-Ollama`);
      void fetch(`${OLLAMA}/api/generate`, {
        method: 'POST',
        body: JSON.stringify({ model: CLUE_LLM_MODEL, prompt: '', keep_alive: '30m' }),
      }).catch(() => undefined);
    })
    .catch(() => {
      state = 'off';
      debugLog('🧠 Ollama לא נמצא במחשב: ממשיכים בלי מודל חושב');
    });

  setThinker({
    ask(key, req) {
      if (state === 'off') return null;
      if (state === 'checking') return Date.now() - checkedAt > 5000 ? null : 'pending';
      let job = jobs.get(key);
      if (!job) {
        job = { status: 'queued', at: Date.now(), req };
        jobs.set(key, job);
        queue.push(key);
        void pump();
      }
      if (job.status === 'done') return job.result;
      if (job.status === 'failed') return null;
      return Date.now() - job.at > CLUE_LLM_WAIT_SECONDS * 1000 ? null : 'pending';
    },
  });
}
