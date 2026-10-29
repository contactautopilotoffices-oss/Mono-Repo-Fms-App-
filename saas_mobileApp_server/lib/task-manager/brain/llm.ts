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
