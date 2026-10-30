/**
 * Minimal port of web task-manager/brain/llm.ts: only the provider routing the "Duplicate task alert" (aiDuplicate.ts)
 * needs. Same env names as web (backend/lib/council/llm.ts resolveProvider):
 *   COUNCIL_PROVIDER (openai | groq | custom), OPENAI_API_KEY, GROQ_API_KEY, COUNCIL_BASE_URL + COUNCIL_API_KEY.
 * The WhatsApp chatbot's own models (groq:/anthropic: prefixes) are NOT ported: the bot runs on web only.
 */

export interface LlmRequest {
    model: string;
    system: string;
    user: string;
    maxTokens?: number;
    json?: boolean;
}

export interface LlmResponse { text: string; tokensIn: number; tokensOut: number; finishReason?: string }

export interface BrainLlm { complete(req: LlmRequest): Promise<LlmResponse> }

type CouncilProvider = 'openai' | 'groq' | 'custom';
interface ProviderSpec { baseUrl: string; keyVar: string }

const PROVIDERS: Record<CouncilProvider, ProviderSpec> = {
    openai: { baseUrl: 'https://api.openai.com/v1', keyVar: 'OPENAI_API_KEY' },
    groq: { baseUrl: 'https://api.groq.com/openai/v1', keyVar: 'GROQ_API_KEY' },
    custom: { baseUrl: '', keyVar: 'COUNCIL_API_KEY' },
};

/** Same order and rules as web resolveProvider: an explicit COUNCIL_PROVIDER, else the first provider with a key. */
export function resolveProvider(env: NodeJS.ProcessEnv = process.env): { provider: CouncilProvider; spec: ProviderSpec; apiKey: string | null } {
    const explicit = (env.COUNCIL_PROVIDER || '').trim().toLowerCase() as CouncilProvider;
    const order: CouncilProvider[] = explicit && explicit in PROVIDERS ? [explicit] : ['openai', 'groq', 'custom'];
    for (const p of order) {
        const spec = { ...PROVIDERS[p] };
        if (p === 'custom') spec.baseUrl = env.COUNCIL_BASE_URL || '';
        const key = env[spec.keyVar];
        if (typeof key === 'string' && key.trim() && (p !== 'custom' || spec.baseUrl)) return { provider: p, spec, apiKey: key.trim() };
    }
    const fallback = explicit && explicit in PROVIDERS ? explicit : 'openai';
    return { provider: fallback, spec: PROVIDERS[fallback], apiKey: null };
}

const TIMEOUT_MS = 15_000;

/** web engyBrainLlm, provider path only. */
export function engyBrainLlm(options: { thinking?: 'off' | 'default'; timeoutMs?: number } = {}): BrainLlm {
    const thinking = options.thinking ?? 'off';
    const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
    return {
        async complete(req) {
            const { provider, spec, apiKey } = resolveProvider();
            if (!apiKey) throw new Error('no AI key is configured');
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            try {
                const res = await fetch(`${spec.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        model: req.model,
                        max_tokens: req.maxTokens ?? 1200,
                        temperature: 0,
                        messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
                        ...(req.json ? { response_format: { type: 'json_object' } } : {}),
                        ...(thinking === 'off' && provider === 'custom' ? { reasoning_effort: 'none' } : {}),
                    }),
                    signal: controller.signal,
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const j: any = await res.json();
                const text = j?.choices?.[0]?.message?.content;
                const finishReason: string | undefined = j?.choices?.[0]?.finish_reason;
                if (typeof text !== 'string' || !text.trim()) throw new Error(`the model returned nothing (finish_reason=${finishReason ?? 'unknown'})`);
                return { text, tokensIn: j?.usage?.prompt_tokens ?? 0, tokensOut: j?.usage?.completion_tokens ?? 0, finishReason };
            } finally {
                clearTimeout(timer);
            }
        },
    };
}

export const GROQ_PREFIX = 'groq:';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const BOT_GROQ_KEY_NAMES = ['WHATSAPP_BOT_GROQ_API_KEY', 'GROQ_API_KEY', ...[2, 3, 4, 5].map(n => `WHATSAPP_BOT_GROQ_API_KEY_${n}`)];
export function botGroqKeys(env: Record<string, string | undefined> = process.env): string[] {
    return BOT_GROQ_KEY_NAMES.map(n => String(env[n] ?? '').trim()).filter(Boolean);
}

export async function groqComplete(req: LlmRequest, timeoutMs = TIMEOUT_MS): Promise<LlmResponse> {
    const keys = botGroqKeys();
    if (!keys.length) throw new Error('no Groq key is configured');
    const model = req.model.slice(GROQ_PREFIX.length);
    const body = JSON.stringify({
        model,
        max_completion_tokens: (req.maxTokens ?? 1200) + 600,
        temperature: 0,
        messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
        ...(req.json ? { response_format: { type: 'json_object' } } : {}),
        ...(/gpt-oss/.test(model) ? { reasoning_effort: 'low' } : {}),
    });
    const problems: string[] = [];
    for (let k = 0; k < keys.length; k++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let res: Response;
        try {
            res = await fetch(GROQ_URL, { method: 'POST', headers: { Authorization: `Bearer ${keys[k]}`, 'Content-Type': 'application/json' }, body, signal: controller.signal });
        } catch (err) {
            clearTimeout(timer);
            problems.push(`key ${k + 1}: ${err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'network error'}`);
            continue;
        }
        clearTimeout(timer);
        if (res.status === 429 || res.status === 401 || res.status === 403 || res.status >= 500) { problems.push(`key ${k + 1}: HTTP ${res.status}`); continue; }
        if (!res.ok) throw new Error(`Groq HTTP ${res.status}`);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const j: any = await res.json();
        const text = j?.choices?.[0]?.message?.content;
        const finishReason: string | undefined = j?.choices?.[0]?.finish_reason;
        if (typeof text !== 'string' || !text.trim()) throw new Error(`Groq returned nothing (finish_reason=${finishReason ?? 'unknown'})`);
        return { text, tokensIn: j?.usage?.prompt_tokens ?? 0, tokensOut: j?.usage?.completion_tokens ?? 0, finishReason };
    }
    throw new Error(`every Groq key failed (${problems.join('; ')})`);
}

export const ANTHROPIC_PREFIX = 'anthropic:';
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
export const BOT_ANTHROPIC_KEY_NAMES = ['CLAUDE_API_KEY', 'ANTHROPIC_API_KEY'];
export function botAnthropicKeys(env: Record<string, string | undefined> = process.env): string[] {
    return BOT_ANTHROPIC_KEY_NAMES.map(n => String(env[n] ?? '').trim()).filter(Boolean);
}

export const CLAUDE_THINKING_ROOM = 1000;

export async function anthropicComplete(req: LlmRequest, timeoutMs = TIMEOUT_MS): Promise<LlmResponse> {
    const keys = botAnthropicKeys();
    if (!keys.length) throw new Error('CLAUDE_API_KEY is not set');
    const body = JSON.stringify({
        model: req.model.slice(ANTHROPIC_PREFIX.length),
        max_tokens: (req.maxTokens ?? 1200) + CLAUDE_THINKING_ROOM,
        system: req.system,
        messages: [{ role: 'user', content: req.user }],
    });
    const problems: string[] = [];
    for (let k = 0; k < keys.length; k++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let res: Response;
        try {
            res = await fetch(ANTHROPIC_URL, { method: 'POST', headers: { 'x-api-key': keys[k], 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body, signal: controller.signal });
        } catch (err) {
            clearTimeout(timer);
            problems.push(`key ${k + 1}: ${err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'network error'}`);
            continue;
        }
        clearTimeout(timer);
        if (res.status === 429 || res.status === 401 || res.status === 403 || res.status >= 500) { problems.push(`key ${k + 1}: HTTP ${res.status}`); continue; }
        if (!res.ok) throw new Error(`Claude HTTP ${res.status}`);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const j: any = await res.json();
        const text = (j?.content ?? []).filter((b: any) => b?.type === 'text').map((b: any) => b.text ?? '').join('');
        if (!text.trim()) throw new Error(`Claude returned nothing (stop_reason=${j?.stop_reason ?? 'unknown'})`);
        return { text, tokensIn: j?.usage?.input_tokens ?? 0, tokensOut: j?.usage?.output_tokens ?? 0, finishReason: j?.stop_reason };
    }
    throw new Error(`Claude failed (${problems.join('; ')})`);
}

export function extractJson(text: string): unknown {
    const m = text.match(/\{[\s\S]*\}/);
    return JSON.parse(m ? m[0] : text);
}

export interface FallbackTrace { model: string; failures: Array<{ model: string; error: string }> }

export async function withModelFallback<T>(
    models: readonly string[],
    run: (model: string) => Promise<T>,
    label = 'brain'
): Promise<{ value: T; trace: FallbackTrace }> {
    const failures: Array<{ model: string; error: string }> = [];
    for (const model of models) {
        try {
            return { value: await run(model), trace: { model, failures } };
        } catch (err) {
            const error = err instanceof Error ? err.message : String(err);
            failures.push({ model, error });
            console.warn(`[TaskBrain] ${label} failed on ${model}: ${error}`);
        }
    }
    throw new Error(`${label}: every model failed (${failures.map(f => `${f.model}: ${f.error}`).join('; ')})`);
}
