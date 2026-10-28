import Groq from "groq-sdk";

/**
 * Vision model call shared by score-photo and test-vision.
 * Same provider chain, models, env names and parameters as web
 * (saas_one .../sop/completions/[completionId]/score-photo and .../sop/test-vision):
 *   1. engy.ai OpenAI-compatible endpoint, model qwen3.8-27b
 *      key: env `engy` or `COUNCIL_API_KEY`; base URL: `COUNCIL_BASE_URL` (default https://api.engy.ai/v1)
 *   2. Groq fallback, model `GROQ_VISION_MODEL` (default qwen/qwen3.6-27b)
 *      key: `GROQ_API_KEY` or `GROQ_LAYOUT_API_KEY`
 * Returns an empty rawText when neither provider answered (callers return 503 like web).
 */
export async function callVisionModel(
  imageContents: any[],
  logTag: string,
): Promise<{ rawText: string; modelUsed: string }> {
  const engyKey = process.env.engy || process.env.COUNCIL_API_KEY;
  const engyBaseUrl = process.env.COUNCIL_BASE_URL || "https://api.engy.ai/v1";

  let rawText = "";
  let modelUsed = "";

  if (engyKey) {
    try {
      const engyRes = await fetch(`${engyBaseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${engyKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "qwen3.8-27b",
          messages: [
            {
              role: "system",
              content: "You are an expert cleanliness auditor. Output raw JSON only with no markdown wrapping.",
            },
            { role: "user", content: imageContents },
          ],
          max_tokens: 4096,
          temperature: 0.1,
          response_format: { type: "json_object" },
        }),
      });

      if (engyRes.ok) {
        const engyData = await engyRes.json();
        const choiceMsg = engyData.choices?.[0]?.message;
        rawText = (choiceMsg?.content || "").trim();
        if (!rawText && choiceMsg?.reasoning_content) {
          const jsonMatch =
            choiceMsg.reasoning_content.match(/\{[\s\S]*"overall_score"[\s\S]*\}/) ||
            choiceMsg.reasoning_content.match(/\{[\s\S]*"score"[\s\S]*\}/);
          if (jsonMatch) rawText = jsonMatch[0];
        }
        if (rawText) modelUsed = "qwen3.8-27b (engy.ai)";
      } else {
        // Status only; the provider's error body is not logged
        console.warn(`${logTag} engy.ai returned status:`, engyRes.status);
      }
    } catch (engyErr: any) {
      console.warn(`${logTag} engy.ai request failed, attempting Groq fallback:`, engyErr?.message || engyErr);
    }
  }

  if (!rawText) {
    const groqApiKey = process.env.GROQ_API_KEY || process.env.GROQ_LAYOUT_API_KEY;
    if (groqApiKey) {
      try {
        const groq = new Groq({ apiKey: groqApiKey });
        const visionModel = process.env.GROQ_VISION_MODEL || "qwen/qwen3.6-27b";
        const comp = await groq.chat.completions.create({
          model: visionModel,
          messages: [
            { role: "system", content: "You are an expert cleanliness auditor. Output raw JSON only." },
            { role: "user", content: imageContents },
          ],
          max_tokens: 2048,
          temperature: 0.1,
          response_format: { type: "json_object" },
        });
        rawText = comp.choices[0]?.message?.content ?? "";
        modelUsed = `${visionModel} (groq)`;
      } catch (groqErr: any) {
        console.warn(`${logTag} Groq fallback failed:`, groqErr?.message || groqErr);
      }
    }
  }

  return { rawText, modelUsed };
}

/** Same cleanup + JSON extraction as web (strips <think> blocks and code fences). */
export function parseVisionJson(rawText: string): any {
  const cleanText = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*/gi, "")
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  try {
    return JSON.parse(cleanText);
  } catch {
    const match = cleanText.match(/\{[\s\S]*?\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
  }
  return null;
}
