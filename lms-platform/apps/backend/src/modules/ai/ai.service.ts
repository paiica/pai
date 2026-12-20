import { BadRequestException, HttpException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import OpenAI from "openai";
import * as pdfParse from "pdf-parse";
import * as mammoth from "mammoth";
import { SiteSettingsService } from "../site-settings/site-settings.service";

// Groq deprecated llama-3.3-70b-versatile (confirmed gone from their /models
// list) — gpt-oss-20b is their current general-purpose model with solid
// JSON-mode support, a safe default until an admin picks something else.
// (Not gpt-oss-120b: same quality tier, but 120b's daily token budget is
// shared/smaller in practice — confirmed live, it ran out mid-session during
// a bulk translation pass while every other model still had full quota.)
const PROVIDER_DEFAULTS: Record<string, { baseURL?: string; model: string }> = {
  openai: { model: "gpt-4o" },
  groq:   { baseURL: "https://api.groq.com/openai/v1",                              model: "openai/gpt-oss-20b" },
  gemini: { baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",    model: "gemini-2.0-flash" },
};

// Each Groq model has its own separate daily token budget. When the
// configured model's quota runs out mid-task (confirmed live during a bulk
// translation run), automatically retry with the next model here instead of
// failing outright — ordered roughly by general-purpose capability, most
// capable first.
//
// Only models on Groq's current models page (console.groq.com/docs/models,
// checked Dec 17 2026). qwen/qwen3.6-27b was shut down (Groq's deprecations
// page names qwen/qwen3.8-27b as its direct successor) and allam-2-7b is no
// longer listed: from Dec 15 every translation that fell back that far died
// on a 404. qwen3.8 is a preview model, so it can disappear again; the loop
// below therefore skips any model Groq says doesn't exist instead of failing.
const GROQ_FALLBACK_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"];

// Groq's free/on-demand tier allows 8,000 tokens per minute per model, and a
// single request is charged prompt + max_tokens up front — a request over
// that is refused outright with a 413 (confirmed live Dec 16-17: large
// certifications asked for 8,052-8,366 tokens with max_tokens 6000 and could
// never be translated). translateFields therefore splits big records into
// chunks whose estimated prompt fits TRANSLATE_INPUT_TOKEN_BUDGET, and asks
// for TRANSLATE_MAX_OUTPUT_TOKENS, so prompt + output stays under 8,000.
// Output gets the larger share because French and especially Arabic take
// more tokens than the English source.
const TRANSLATE_INPUT_TOKEN_BUDGET = 1500;
const TRANSLATE_MAX_OUTPUT_TOKENS = 5500;

// Rough token estimate for budgeting only. ~3 characters per token is a
// deliberately pessimistic ratio for English JSON (keys, quotes, HTML tags),
// so chunks err on the small side.
function estimateTokens(value: unknown): number {
  return Math.ceil(JSON.stringify(value ?? "").length / 3);
}

// Errors where a *different* Groq model can still succeed:
//   429 — this model's rate limit / daily quota is used up
//   413 — request bigger than this model's per-minute token allowance
//   404 — model shut down or not offered on this account (preview models)
//   400 json_validate_failed — this model produced invalid JSON in JSON mode
function isRetryableOnAnotherModel(err: any): boolean {
  const status = err?.status ?? err?.response?.status;
  if (status === 429 || status === 413 || status === 404) return true;
  const code = err?.code ?? err?.error?.code;
  return status === 400 && code === "json_validate_failed";
}

// Seconds to wait from a 429's retry-after header, in ms (null if absent).
function retryAfterMs(err: any): number | null {
  const headers = err?.headers ?? err?.response?.headers;
  const raw = typeof headers?.get === "function" ? headers.get("retry-after") : headers?.["retry-after"];
  const secs = Number(raw);
  return Number.isFinite(secs) && secs >= 0 ? secs * 1000 : null;
}

// Reasoning models spend completion tokens on hidden reasoning before the
// answer; for straight translation that only eats into max_tokens (and can
// truncate the JSON). Keep it minimal for the models that support the knob.
function groqReasoningParams(model: string): Record<string, any> {
  if (model.startsWith("openai/gpt-oss")) return { reasoning_effort: "low" };
  if (model.startsWith("qwen/qwen3")) return { reasoning_effort: "none" };
  return {};
}

// Some Groq models also cap output tokens per minute (OTPM) on the free /
// on-demand tier, and refuse up front any request whose expected output is
// over that cap — confirmed live Dec 17 2026: qwen/qwen3.8-27b has a 1,000
// OTPM cap and refused every certification chunk (expected output
// 1,086-1,352). For those models, max_tokens is lowered to fit; if a chunk
// then needs more output than that, translateChunk splits it in half.
const GROQ_MAX_OUTPUT_TOKENS: Record<string, number> = {
  "qwen/qwen3.8-27b": 900,
};

function groqModelParams(model: string, params: Record<string, any>): Record<string, any> {
  const extra: Record<string, any> = { ...groqReasoningParams(model) };
  const cap = GROQ_MAX_OUTPUT_TOKENS[model];
  if (cap && typeof params.max_tokens === "number" && params.max_tokens > cap) extra.max_tokens = cap;
  return extra;
}

// A 413, or a 429 that says "Request too large", means this one request can
// never fit that model's limits — waiting won't help, but a smaller request
// might.
function isTooLargeForModel(err: any): boolean {
  const status = err?.status ?? err?.response?.status;
  return status === 413 || (status === 429 && /request too large/i.test(String(err?.message ?? "")));
}

// Worth retrying as two smaller requests: too large for the model, or the
// model's JSON broke (on long outputs this is usually a cut-off answer).
function isWorthSplitting(err: any): boolean {
  if (isTooLargeForModel(err)) return true;
  const status = err?.status ?? err?.response?.status;
  const code = err?.code ?? err?.error?.code;
  return status === 400 && code === "json_validate_failed";
}

// Certification badge icons are Lucide icon keys, not emoji — keeps every
// cert badge on the same stroke-icon visual language as the rest of the UI.
const CERT_ICON_KEYS = [
  "graduation-cap", "award", "shield-check", "target", "compass",
  "bar-chart", "briefcase", "layers", "network", "brain", "cpu", "line-chart",
];

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly settings: SiteSettingsService,
  ) {}

  async getClientAndModel(): Promise<{ client: OpenAI; model: string; provider: string }> {
    const all = await this.settings.getAll();
    const provider = all.ai_provider || "openai";
    const def = PROVIDER_DEFAULTS[provider] ?? PROVIDER_DEFAULTS.openai;
    const model = (all.ai_model || def.model).trim();

    let apiKey = "";
    if (provider === "groq")        apiKey = all.ai_groq_key   || "";
    else if (provider === "gemini") apiKey = all.ai_gemini_key || "";
    else                            apiKey = all.ai_openai_key || this.config.get<string>("openai.apiKey") || "";

    if (!apiKey) {
      throw new BadRequestException(
        `No API key configured for ${provider}. Add it in Settings → AI Configuration.`
      );
    }

    const client = new OpenAI({ apiKey, ...(def.baseURL ? { baseURL: def.baseURL } : {}) });
    return { client, model, provider };
  }

  // Wraps client.chat.completions.create with automatic model fallback —
  // only for Groq, and only on errors where a *different* model can actually
  // succeed (see isRetryableOnAnotherModel: rate limit, too large for this
  // model's per-minute allowance, model gone, invalid JSON from this model).
  // Anything else (bad key, malformed prompt) fails identically on every
  // model, so it's raised immediately.
  private async createChatCompletion(
    client: OpenAI, provider: string, primaryModel: string, params: Record<string, any>,
  ): Promise<{ res: any; modelUsed: string }> {
    const candidates = provider === "groq"
      ? [primaryModel, ...GROQ_FALLBACK_MODELS.filter((m) => m !== primaryModel)]
      : [primaryModel];

    let lastErr: any;
    // When every model is only rate-limited for the current minute, wait for
    // the shortest retry-after Groq gives (capped) and go round once or twice
    // more, rather than dropping the request. Daily-quota 429s carry long
    // waits and are not retried.
    for (let round = 0; round < 3; round++) {
      let shortestWaitMs: number | null = null;
      for (const model of candidates) {
        try {
          const extra = provider === "groq" ? groqModelParams(model, params) : {};
          const res = await client.chat.completions.create({ ...params, ...extra, model } as any);
          return { res, modelUsed: model };
        } catch (err: any) {
          lastErr = err;
          if (provider !== "groq" || !isRetryableOnAnotherModel(err)) throw err;
          const status = err?.status ?? err?.response?.status;
          this.logger.warn(`Model ${model} failed with ${status} (${err?.message ?? "error"}), trying next fallback…`);
          const waitMs = status === 429 && !isTooLargeForModel(err) ? retryAfterMs(err) : null;
          if (waitMs !== null && waitMs <= 60_000) shortestWaitMs = Math.min(shortestWaitMs ?? waitMs, waitMs);
        }
      }
      if (shortestWaitMs === null) break;
      this.logger.warn(`All models rate-limited; retrying in ${Math.ceil(shortestWaitMs / 1000)}s`);
      await new Promise((r) => setTimeout(r, shortestWaitMs! + 500));
    }
    throw lastErr;
  }

  async getSettings() {
    const all = await this.settings.getAll();
    return {
      provider:       all.ai_provider  || "openai",
      model:          all.ai_model     || "",
      openai_key_set: !!all.ai_openai_key,
      groq_key_set:   !!all.ai_groq_key,
      gemini_key_set: !!all.ai_gemini_key,
    };
  }

  async updateSettings(data: {
    provider?: string;
    model?: string;
    openai_key?: string;
    groq_key?: string;
    gemini_key?: string;
  }) {
    const update: Record<string, string> = {};
    if (data.provider   !== undefined) update.ai_provider   = data.provider;
    if (data.model      !== undefined) update.ai_model      = data.model;
    if (data.openai_key !== undefined) update.ai_openai_key = data.openai_key;
    if (data.groq_key   !== undefined) update.ai_groq_key   = data.groq_key;
    if (data.gemini_key !== undefined) update.ai_gemini_key = data.gemini_key;
    if (Object.keys(update).length) await this.settings.upsertMany(update);
    return this.getSettings();
  }

  async testConnection() {
    const { client, model, provider } = await this.getClientAndModel();
    try {
      const res = await client.chat.completions.create({
        model,
        messages: [{ role: "user", content: "Say hello in one word." }],
        max_tokens: 10,
      });
      return { ok: true, provider, model, reply: res.choices[0]?.message?.content };
    } catch (err: any) {
      const msg = err?.message ?? err?.error?.message ?? "Connection failed";
      throw new BadRequestException(`${provider} error: ${msg}`);
    }
  }

  // Generic English→target-language field translator, reused by every admin
  // content editor's "Translate" button (Pages, Blog, Nav, Footer,
  // Certifications, Courses) and by TranslationsService's auto-translate-on-
  // save/bulk-language-enable flows. One AI call translates a whole record's
  // fields together (title/description/etc.) so terminology stays
  // consistent within a record, rather than one call per field. Accepts
  // arbitrarily nested JSON (strings, arrays, nested objects — e.g. a
  // course's `content` marketing JSON or a certification's
  // `curriculum_overview`) and preserves that exact shape in the response.
  // Callers own writing the result into that entity's `translations` column
  // — the AI output is an editable starting point, not a locked final value.
  async translateFields(fields: Record<string, any>, targetLocale: string, languageName: string): Promise<Record<string, any>> {
    const entries = Object.entries(fields).filter(([, v]) => this.hasTranslatableContent(v));
    if (!entries.length) return {};
    const payload = Object.fromEntries(entries);

    const { client, model, provider } = await this.getClientAndModel();

    // Small records go in one request, as before. Big ones are split so each
    // request fits the provider's per-minute token allowance; the pieces are
    // translated one after another and put back together in the same shape.
    if (estimateTokens(payload) <= TRANSLATE_INPUT_TOKEN_BUDGET) {
      return this.translateChunk(client, model, provider, payload, targetLocale, languageName);
    }
    return this.translateLarge(client, model, provider, payload, targetLocale, languageName);
  }

  // Splits an object into groups of keys that each fit the budget. A single
  // key whose value is too big on its own is split further: arrays into
  // slices, objects into their keys (recursively). A lone oversized string is
  // sent by itself — nothing smaller to split it into without breaking HTML.
  private async translateLarge(
    client: OpenAI, model: string, provider: string,
    obj: Record<string, any>, targetLocale: string, languageName: string,
  ): Promise<Record<string, any>> {
    const out: Record<string, any> = {};
    let batch: Record<string, any> = {};
    const flush = async () => {
      if (!Object.keys(batch).length) return;
      Object.assign(out, await this.translateChunk(client, model, provider, batch, targetLocale, languageName));
      batch = {};
    };

    for (const [key, value] of Object.entries(obj)) {
      if (!this.hasTranslatableContent(value)) continue;
      const size = estimateTokens({ [key]: value });
      if (size > TRANSLATE_INPUT_TOKEN_BUDGET && (Array.isArray(value) || (value && typeof value === "object"))) {
        await flush();
        out[key] = await this.translateLargeValue(client, model, provider, value, targetLocale, languageName);
        continue;
      }
      if (estimateTokens({ ...batch, [key]: value }) > TRANSLATE_INPUT_TOKEN_BUDGET) await flush();
      batch[key] = value;
    }
    await flush();
    return out;
  }

  private async translateLargeValue(
    client: OpenAI, model: string, provider: string,
    value: any, targetLocale: string, languageName: string,
  ): Promise<any> {
    if (!Array.isArray(value)) {
      return this.translateLarge(client, model, provider, value, targetLocale, languageName);
    }
    // Arrays: translate consecutive slices that fit the budget, wrapped in an
    // object so JSON mode (which requires an object) still applies, then
    // concatenate. Items that are too big alone are recursed into.
    const result: any[] = [];
    let slice: any[] = [];
    const flush = async () => {
      if (!slice.length) return;
      const translated = await this.translateChunk(client, model, provider, { items: slice }, targetLocale, languageName);
      if (Array.isArray(translated?.items) && translated.items.length === slice.length) {
        result.push(...translated.items);
      } else {
        throw new BadRequestException(`Translation to ${targetLocale} failed: the AI changed the number of list items`);
      }
      slice = [];
    };
    for (const item of value) {
      if (estimateTokens(item) > TRANSLATE_INPUT_TOKEN_BUDGET && item && typeof item === "object") {
        await flush();
        result.push(await this.translateLargeValue(client, model, provider, item, targetLocale, languageName));
        continue;
      }
      if (estimateTokens({ items: [...slice, item] }) > TRANSLATE_INPUT_TOKEN_BUDGET) await flush();
      slice.push(item);
    }
    await flush();
    return result;
  }

  // Translates one chunk. If every model refuses it as too large, or the
  // answer comes back cut off, the chunk is split in half and each half is
  // translated on its own (down to a single field), then put back together.
  private async translateChunk(
    client: OpenAI, model: string, provider: string,
    payload: Record<string, any>, targetLocale: string, languageName: string,
  ): Promise<Record<string, any>> {
    try {
      return await this.translateChunkOnce(client, model, provider, payload, targetLocale, languageName);
    } catch (err: any) {
      if (!err?.splittable) throw err;
      const halves = this.splitPayload(payload);
      if (!halves) throw err;
      this.logger.warn(`Translation chunk to ${targetLocale} too large for the available model, splitting in two`);
      const out: Record<string, any> = {};
      for (const half of halves) {
        const part = await this.translateChunk(client, model, provider, half.payload, targetLocale, languageName);
        half.merge(out, part);
      }
      return out;
    }
  }

  // Splits a chunk into two smaller ones, with a function that puts each
  // translated half back. Returns null when there is nothing left to split
  // (one string field).
  private splitPayload(payload: Record<string, any>): { payload: Record<string, any>; merge: (out: Record<string, any>, part: Record<string, any>) => void }[] | null {
    const keys = Object.keys(payload);
    if (keys.length > 1) {
      const mid = Math.ceil(keys.length / 2);
      const pick = (ks: string[]) => Object.fromEntries(ks.map((k) => [k, payload[k]]));
      const merge = (out: Record<string, any>, part: Record<string, any>) => Object.assign(out, part);
      return [{ payload: pick(keys.slice(0, mid)), merge }, { payload: pick(keys.slice(mid)), merge }];
    }
    if (keys.length !== 1) return null;
    const key = keys[0];
    const value = payload[key];
    if (Array.isArray(value) && value.length > 1) {
      const mid = Math.ceil(value.length / 2);
      const merge = (out: Record<string, any>, part: Record<string, any>) => {
        const items = part?.[key];
        if (!Array.isArray(items)) throw new BadRequestException("AI returned an unexpected format. Please try again.");
        out[key] = [...(out[key] ?? []), ...items];
      };
      return [{ payload: { [key]: value.slice(0, mid) }, merge }, { payload: { [key]: value.slice(mid) }, merge }];
    }
    if (Array.isArray(value) && value.length === 1 && value[0] && typeof value[0] === "object") {
      const inner = this.splitPayload(value[0]);
      if (!inner) return null;
      return inner.map((h) => ({
        payload: { [key]: [h.payload] },
        merge: (out: Record<string, any>, part: Record<string, any>) => {
          const item = Array.isArray(part?.[key]) ? part[key][0] : undefined;
          const acc = Array.isArray(out[key]) ? out[key][0] ?? {} : {};
          h.merge(acc, item ?? {});
          out[key] = [acc];
        },
      }));
    }
    if (typeof value === "string") {
      // One long text field: cut it at a paragraph / list-item / sentence
      // boundary near the middle, so no HTML tag is broken, and join the two
      // translated parts back together.
      const cut = this.findTextSplitPoint(value);
      if (cut === null) return null;
      const merge = (out: Record<string, any>, part: Record<string, any>) => {
        const text = part?.[key];
        if (typeof text !== "string") throw new BadRequestException("AI returned an unexpected format. Please try again.");
        out[key] = (out[key] ?? "") + text;
      };
      return [{ payload: { [key]: value.slice(0, cut) }, merge }, { payload: { [key]: value.slice(cut) }, merge }];
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const inner = this.splitPayload(value);
      if (!inner) return null;
      return inner.map((h) => ({
        payload: { [key]: h.payload },
        merge: (out: Record<string, any>, part: Record<string, any>) => {
          out[key] = out[key] ?? {};
          h.merge(out[key], part?.[key] ?? {});
        },
      }));
    }
    return null;
  }

  // Index to cut a long string at, preferring the end of an HTML block, then a
  // blank line, then a sentence end, whichever is closest to the middle.
  // Null for short strings or ones with no safe place to cut.
  private findTextSplitPoint(text: string): number | null {
    if (text.length < 400) return null;
    const mid = text.length / 2;
    const patterns = [/<\/(p|li|ul|ol|h[1-6]|div|section|blockquote|table|tr)>/gi, /\n\s*\n/g, /[.!?]\s+(?=[A-Z<])/g];
    for (const re of patterns) {
      let best: number | null = null;
      for (const m of text.matchAll(re)) {
        const end = (m.index ?? 0) + m[0].length;
        if (end <= 0 || end >= text.length) continue;
        if (best === null || Math.abs(end - mid) < Math.abs(best - mid)) best = end;
      }
      if (best !== null && best > text.length * 0.2 && best < text.length * 0.8) return best;
    }
    return null;
  }

  private async translateChunkOnce(
    client: OpenAI, model: string, provider: string,
    payload: Record<string, any>, targetLocale: string, languageName: string,
  ): Promise<Record<string, any>> {
    const useJsonMode = provider === "openai" || provider === "groq";

    const createParams: any = {
      messages: [
        {
          role: "system",
          content: `You are a professional English-to-${languageName} translator for a professional AI-certification institute's marketing and course content. Translate into natural, formal ${languageName} suitable for a global professional audience. Preserve any HTML tags exactly as they appear in the source, only translating the text content between them. Preserve the exact JSON structure, keys, nesting, and array lengths of the input exactly — only translate string leaf values, never translate or alter keys, URLs, numbers, or booleans. Return ONLY a JSON object with the same shape, each translatable string replaced by its ${languageName} translation.`,
        },
        { role: "user", content: JSON.stringify(payload) },
      ],
      temperature: 0.3,
      // Without an explicit ceiling, some models' JSON mode truncates mid-object
      // on longer content and returns invalid/incomplete JSON rather than an
      // error — confirmed live. On Groq the ceiling also counts against the
      // per-minute token allowance together with the prompt, which is why
      // translateFields keeps each prompt under TRANSLATE_INPUT_TOKEN_BUDGET.
      max_tokens: TRANSLATE_MAX_OUTPUT_TOKENS,
    };
    if (useJsonMode) createParams.response_format = { type: "json_object" };

    let raw = "";
    let truncated = false;
    try {
      const { res, modelUsed } = await this.createChatCompletion(client, provider, model, createParams);
      raw = res.choices[0]?.message?.content ?? "";
      truncated = res.choices[0]?.finish_reason === "length";
      if (modelUsed !== model) this.logger.log(`Translation to ${targetLocale} used fallback model ${modelUsed} (${model} failed)`);
    } catch (err: any) {
      const wrapped: any = new BadRequestException(`Translation to ${targetLocale} failed: ${err?.message ?? "AI request failed"}`);
      wrapped.splittable = isWorthSplitting(err);
      throw wrapped;
    }

    try {
      if (truncated) throw new Error("truncated");
      const cleaned = raw.replace(/^```json?\s*/i, "").replace(/\s*```$/, "").trim();
      return JSON.parse(cleaned);
    } catch {
      this.logger.error(`translateFields(${targetLocale}) raw response${truncated ? " (cut off at max_tokens)" : ""}:`, raw);
      const wrapped: any = new BadRequestException("AI returned an unexpected format. Please try again.");
      wrapped.splittable = truncated;
      throw wrapped;
    }
  }

  private hasTranslatableContent(value: any): boolean {
    if (Array.isArray(value)) return value.length > 0 && value.some((v) => this.hasTranslatableContent(v));
    if (value && typeof value === "object") return Object.keys(value).length > 0 && Object.values(value).some((v) => this.hasTranslatableContent(v));
    return typeof value === "string" ? value.trim().length > 0 : false;
  }

  async generateExamStructure(params: {
    exam_title: string;
    topic?: string;
    difficulty?: string;
    num_sections?: number;
    questions_per_section?: number;
    question_types?: string[];
    cert_name?: string;
    learning_objectives?: string;
    custom_prompt?: string;
  }) {
    try {
      const { client, model } = await this.getClientAndModel();

      const types = Array.isArray(params.question_types) && params.question_types.length
        ? params.question_types
        : null;

      const details: string[] = [
        `Certification: ${params.cert_name ?? "(unspecified)"}`,
        `Exam title: ${params.exam_title ?? "Untitled Exam"}`,
      ];
      if (params.topic)                         details.push(`Topic: ${params.topic}`);
      if (params.difficulty)                    details.push(`Difficulty: ${params.difficulty}`);
      if (params.num_sections != null)          details.push(`Number of sections: ${params.num_sections} (each covering a distinct sub-topic)`);
      if (params.questions_per_section != null) details.push(`Questions per section: ${params.questions_per_section}`);
      if (types)                                details.push(`Question types to distribute: ${types.join(", ")}`);
      if (params.learning_objectives)           details.push(`Learning objectives:\n${params.learning_objectives}`);

      const userPrompt = `${params.custom_prompt ? `USER DESCRIPTION (treat this as the primary instruction — override the defaults below if they conflict):\n${params.custom_prompt}\n\n` : ""}Generate a complete structured exam.

${details.join("\n")}

Return JSON: { "sections": [ { "title": "...", "description": "1-2 sentence overview of this section", "questions": [...] } ] }

Each question: { "type", "question_text": "<p>HTML</p>", "explanation": "...", "points": 1, "options"?: [...] }
Options: mcq_single→4 opts 1 correct, mcq_multiple→4-5 opts 2-3 correct, true_false→[{text:"True",...},{text:"False",...}], matching→{text,match_text,is_correct:true,sort_order}, ordering→correct order all is_correct:true, dropdown→4 opts 1 correct.
All option objects must have sort_order (0-indexed) and is_correct (boolean).`;

      let content = "";
      try {
        const res = await client.chat.completions.create({
          model,
          messages: [
            { role: "system", content: "You are an expert professional certification exam writer. Output only valid JSON." },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.7,
          response_format: { type: "json_object" },
        });
        content = res.choices[0]?.message?.content ?? "";
      } catch (err: any) {
        const msg = err?.message ?? err?.error?.message ?? "AI request failed";
        throw new BadRequestException(`AI error: ${msg}`);
      }

      const parsed = JSON.parse(content);
      const sections = parsed.sections ?? (Array.isArray(parsed) ? parsed : null);
      if (!Array.isArray(sections)) throw new BadRequestException("AI returned an unexpected format. Please try again.");
      return { sections };
    } catch (err: any) {
      if (err instanceof HttpException) throw err;
      throw new BadRequestException(err?.message ?? "Failed to generate exam structure.");
    }
  }

  async generateSection(params: {
    topic?: string;
    difficulty?: string;
    num_questions?: number;
    question_types?: string[];
    cert_name?: string;
    learning_objectives?: string;
    custom_prompt?: string;
  }) {
    try {
      const { client, model } = await this.getClientAndModel();

      const types = Array.isArray(params.question_types) && params.question_types.length
        ? params.question_types
        : null;

      const details: string[] = [
        `Certification: ${params.cert_name ?? "(unspecified)"}`,
      ];
      if (params.topic)               details.push(`Topic: ${params.topic}`);
      if (params.difficulty)          details.push(`Difficulty: ${params.difficulty}`);
      if (params.num_questions != null) details.push(`Questions: ${params.num_questions}`);
      if (types)                      details.push(`Question types: ${types.join(", ")}`);
      if (params.learning_objectives) details.push(`Learning objectives:\n${params.learning_objectives}`);

      const userPrompt = `${params.custom_prompt ? `USER DESCRIPTION (treat this as the primary instruction — override the defaults below if they conflict):\n${params.custom_prompt}\n\n` : ""}Generate a single exam section.

${details.join("\n")}

Return JSON: { "section": { "title": "...", "description": "1-2 sentence overview", "questions": [...] } }

Each question: { "type", "question_text": "<p>HTML</p>", "explanation": "...", "points": 1, "options"?: [...] }
Same options rules as standard: sort_order (0-indexed), is_correct (boolean) on every option.`;

      let content = "";
      try {
        const res = await client.chat.completions.create({
          model,
          messages: [
            { role: "system", content: "You are an expert professional certification exam writer. Output only valid JSON." },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.7,
          response_format: { type: "json_object" },
        });
        content = res.choices[0]?.message?.content ?? "";
      } catch (err: any) {
        const msg = err?.message ?? err?.error?.message ?? "AI request failed";
        throw new BadRequestException(`AI error: ${msg}`);
      }

      const parsed = JSON.parse(content);
      const section = parsed.section ?? parsed;
      if (!section?.title) throw new BadRequestException("AI returned an unexpected format. Please try again.");
      return { section };
    } catch (err: any) {
      if (err instanceof HttpException) throw err;
      throw new BadRequestException(err?.message ?? "Failed to generate section.");
    }
  }

  async generateExamQuestions(params: {
    topic?: string;
    difficulty?: string;
    num_questions?: number;
    question_types?: string[];
    cert_name?: string;
    learning_objectives?: string;
    section_title?: string;
    custom_prompt?: string;
  }) {
    try {
      const { client, model } = await this.getClientAndModel();
      const { cert_name, learning_objectives, section_title, custom_prompt } = params;
      const types = Array.isArray(params.question_types) && params.question_types.length
        ? params.question_types
        : null;

      const details: string[] = [
        `Certification: ${cert_name ?? "(unspecified)"}`,
      ];
      if (params.topic)               details.push(`Topic: ${params.topic}`);
      if (section_title)              details.push(`Section: ${section_title}`);
      if (params.difficulty)          details.push(`Difficulty: ${params.difficulty}`);
      if (types)                      details.push(`Question types to use (distribute evenly): ${types.join(", ")}`);
      if (learning_objectives)        details.push(`Learning objectives:\n${learning_objectives}`);

      const typeSpec = types
        ? `one of [${types.join("|")}]`
        : `most appropriate type (mcq_single, mcq_multiple, true_false, open_short, open_long, essay, fill_blank, matching, ordering, dropdown)`;

      const userPrompt = `${custom_prompt ? `USER DESCRIPTION (treat this as the primary instruction — override the defaults below if they conflict):\n${custom_prompt}\n\n` : ""}Generate ${params.num_questions != null ? params.num_questions : "an appropriate number of"} exam questions.

${details.join("\n")}

Return a JSON object: { "questions": [...] }

Each question object must have:
{
  "type": ${typeSpec},
  "question_text": "<p>HTML question text</p>",
  "explanation": "Why the correct answer is right (1-2 sentences)",
  "points": 1,
  "options": [...] // required for choice-based types
}

Options rules:
- mcq_single: 4 options, exactly 1 with is_correct:true
- mcq_multiple: 4-5 options, 2-3 with is_correct:true
- true_false: exactly [{text:"True",is_correct:BOOL,sort_order:0},{text:"False",is_correct:BOOL,sort_order:1}]
- dropdown: 4 options, exactly 1 with is_correct:true
- matching: pairs with {text:"left",match_text:"right",is_correct:true,sort_order:N}
- ordering: items in correct sequence, all is_correct:true
- open_short/open_long/essay/fill_blank: no options field needed

All option objects must have sort_order (0-indexed integer) and is_correct (boolean).`;

      let content = "";
      try {
        const res = await client.chat.completions.create({
          model,
          messages: [
            { role: "system", content: "You are an expert professional certification exam writer. Output only valid JSON." },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.7,
          response_format: { type: "json_object" },
        });
        content = res.choices[0]?.message?.content ?? "";
      } catch (err: any) {
        const msg = err?.message ?? err?.error?.message ?? "AI request failed";
        throw new BadRequestException(`AI error: ${msg}`);
      }

      const parsed = JSON.parse(content);
      const questions = parsed.questions ?? (Array.isArray(parsed) ? parsed : null);
      if (!Array.isArray(questions)) throw new BadRequestException("AI returned an unexpected format. Please try again.");
      return { questions };
    } catch (err: any) {
      if (err instanceof HttpException) throw err;
      throw new BadRequestException(err?.message ?? "Failed to generate questions.");
    }
  }

  async generateCourseContent(params: {
    lesson_title: string;
    lesson_type: string;
    topic?: string;
    course_title?: string;
    module_title?: string;
    num_questions?: number;
    word_count?: number;
    tone?: string;
    level?: string;
    document_text?: string;
  }) {
    const { client, model, provider } = await this.getClientAndModel();

    const useJsonMode = provider === "openai" || provider === "groq";
    const sourceMaterial = params.document_text
      ? `\n\nSOURCE DOCUMENT — base the content on this material rather than general knowledge:\n"""\n${params.document_text.slice(0, 60000)}\n"""`
      : "";

    if (params.lesson_type === "quiz") {
      const n = params.num_questions || 5;
      const userPrompt = `Return ONLY a JSON object. Generate ${n} multiple-choice quiz questions.

Course: ${params.course_title || "(unspecified)"}
Module: ${params.module_title || "(unspecified)"}
Lesson: ${params.lesson_title}
Topic: ${params.topic || params.lesson_title}${sourceMaterial}

Required format: {"questions":[{"question_text":"...","question_type":"multiple_choice","options":["A","B","C","D"],"correct_index":0,"explanation":"..."}]}

Rules: exactly 4 string options, correct_index is 0-based, no HTML in question text.${params.document_text ? " Questions must test material actually covered in the source document." : ""}`;

      let raw = "";
      try {
        const createParams: any = {
          model,
          messages: [{ role: "user", content: userPrompt }],
          temperature: 0.7,
        };
        if (useJsonMode) createParams.response_format = { type: "json_object" };
        const res = await client.chat.completions.create(createParams);
        raw = res.choices[0]?.message?.content ?? "";
      } catch (err: any) {
        throw new BadRequestException(`AI error: ${err?.message ?? "Failed"}`);
      }
      try {
        const cleaned = raw.replace(/^```json?\s*/i, "").replace(/\s*```$/, "").trim();
        const parsed = JSON.parse(cleaned);
        const questions = this.extractArray(parsed, "questions");
        return { questions };
      } catch {
        this.logger.error("generateCourseContent quiz raw:", raw);
        throw new BadRequestException("AI returned unexpected format. Please try again.");
      }
    }

    const typeGuide: Record<string, string> = {
      reading:      "a comprehensive reading lesson with headings, explanatory paragraphs, key concepts, and a summary. Use <h2>, <h3>, <p>, <ul>, <li> HTML tags.",
      assignment:   "clear assignment instructions with an overview, numbered requirements, submission guidelines, and grading criteria in HTML.",
      video:        "supplementary notes for a video lesson: learning objectives, key terms, summary, and reflection questions in HTML.",
      live_session: "a session guide with learning objectives, agenda, discussion questions, and key takeaways in HTML.",
      html:         "well-formatted HTML page content with headings, paragraphs, and lists covering the topic.",
      download:     "a description and usage guide for the downloadable resource in HTML.",
    };
    const guide = typeGuide[params.lesson_type] ?? typeGuide.reading;
    const wordCount = Math.min(2500, Math.max(50, params.word_count ?? 500));
    // A single "approximately N words" mention is routinely under-followed by LLMs, which tend to
    // stop once the content feels structurally complete rather than actually hitting the target.
    // Restating the requirement as a firm minimum, plus a concrete section plan, gives the model
    // a reason to keep going instead of wrapping up early.
    const sectionCount = Math.max(2, Math.round(wordCount / 300));

    const userPrompt = `Return ONLY a JSON object. Create ${guide}

Course: ${params.course_title || "(unspecified)"}
Module: ${params.module_title || "(unspecified)"}
Lesson: ${params.lesson_title}
Topic/Focus: ${params.topic || params.lesson_title}${sourceMaterial}

LENGTH REQUIREMENT — READ CAREFULLY: The content must be AT LEAST ${wordCount} words. This is a firm minimum, not a rough guide. Structure it as roughly ${sectionCount} distinct <h2>/<h3> sections, each with multiple full paragraphs, so the length comes from real depth and detail (more examples, more explanation, more nuance) — not from padding or repetition. If you reach a natural stopping point before ${wordCount} words, keep going: add another section, more examples, or deeper explanation rather than ending the lesson short.

Requirements: ${params.tone ?? "professional"} tone, ${params.level ?? "intermediate"} level, well-structured, HTML formatted.${params.document_text ? " Content must be drawn directly from the source document, not general knowledge." : ""}

Required format: {"content":"<h2>...</h2><p>...</p>"}

Before finishing, check your draft: if it is under ${wordCount} words, expand it further.`;

    let raw = "";
    try {
      const createParams: any = {
        model,
        messages: [{ role: "user", content: userPrompt }],
        temperature: 0.7,
        // Without an explicit cap, some providers (notably Groq) fall back to a low
        // default completion length regardless of what the prompt asks for — scale
        // this with the requested word count so longer lessons aren't silently cut off.
        max_tokens: Math.min(8000, wordCount * 2 + 300),
      };
      if (useJsonMode) createParams.response_format = { type: "json_object" };
      const res = await client.chat.completions.create(createParams);
      raw = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      throw new BadRequestException(`AI error: ${err?.message ?? "Failed"}`);
    }

    try {
      const cleaned = raw.replace(/^```json?\s*/i, "").replace(/\s*```$/, "").trim();
      const parsed = JSON.parse(cleaned);
      const content = parsed.content ?? parsed.lesson_content ?? parsed.html ?? "";
      return { content };
    } catch {
      this.logger.error("generateCourseContent raw:", raw);
      throw new BadRequestException("AI returned unexpected format. Please try again.");
    }
  }

  private extractArray(parsed: any, key: string): any[] {
    // parsed IS the array
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    // Direct key on object
    if (parsed && typeof parsed === "object" && Array.isArray(parsed[key]) && parsed[key].length > 0) return parsed[key];
    // One level deep
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const val of Object.values(parsed)) {
        if (val && typeof val === "object" && !Array.isArray(val)) {
          const nested = (val as any)[key];
          if (Array.isArray(nested) && nested.length > 0) return nested;
        }
      }
      // First top-level array value (fallback)
      for (const val of Object.values(parsed)) {
        if (Array.isArray(val) && val.length > 0) return val as any[];
      }
    }
    return [];
  }

  async extractDocumentText(file: Express.Multer.File): Promise<string> {
    const mime = file.mimetype || "";
    const name = (file.originalname || "").toLowerCase();

    try {
      if (mime === "application/pdf" || name.endsWith(".pdf")) {
        const data = await (pdfParse as any)(file.buffer);
        return (data.text ?? "").trim();
      }
      if (
        mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
        name.endsWith(".docx")
      ) {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        return (result.value ?? "").trim();
      }
      if (mime.startsWith("text/") || name.endsWith(".txt") || name.endsWith(".md")) {
        return file.buffer.toString("utf-8").trim();
      }
      throw new BadRequestException("Unsupported file type. Upload a PDF, DOCX, or plain text file.");
    } catch (err: any) {
      if (err instanceof HttpException) throw err;
      throw new BadRequestException(`Could not read document: ${err?.message ?? "unknown error"}`);
    }
  }

  async generateModuleStructure(params: {
    course_title?: string;
    module_title: string;
    topic?: string;
    num_lessons?: number;
    lesson_types?: string[];
    document_text?: string;
  }) {
    const { client, model, provider } = await this.getClientAndModel();
    const num = params.lesson_types?.length
      ? Math.min(20, params.lesson_types.length)
      : params.num_lessons != null
        ? Math.min(20, Math.max(1, params.num_lessons))
        : undefined;

    const typeInstructions = params.lesson_types?.length
      ? `Lesson types, in order — use exactly these, one per lesson, in this exact sequence:\n${params.lesson_types.map((t, i) => `${i + 1}. ${t}`).join("\n")}`
      : "type must be one of: reading, video, quiz, assignment, download, live_session — mix types sensibly, starting with reading/intro and ending with quiz when there are 3+ lessons";

    const sourceMaterial = params.document_text
      ? `\n\nSOURCE DOCUMENT — base the lessons on this material, breaking it into logical topics/sections in a sensible teaching order:\n"""\n${params.document_text.slice(0, 60000)}\n"""`
      : "";

    const userPrompt = `You are an instructional design expert. Return ONLY a JSON object with no extra text.

Task: Design ${num != null ? num : "an appropriate number of"} lessons for a course module.

Course: ${params.course_title || "(unspecified)"}
Module: ${params.module_title}
${params.topic ? `Topic / Goals: ${params.topic}` : ""}${sourceMaterial}

Required JSON format:
{"lessons":[{"title":"Lesson title","type":"reading","topic":"What this lesson covers"}]}

Rules:
${num != null ? `- Exactly ${num} objects in the lessons array` : "- Choose however many lessons best represent the material, typically 3-10"}
- ${typeInstructions}
- Each title and topic must be specific and unique${params.document_text ? "\n- Lesson topics must be drawn directly from the source document, covering it in a logical sequence" : ""}`;

    let raw = "";
    try {
      const createParams: any = {
        model,
        messages: [{ role: "user", content: userPrompt }],
        temperature: 0.5,
        max_tokens: 3072,
      };
      if (provider === "openai" || provider === "groq") {
        createParams.response_format = { type: "json_object" };
      }
      const res = await client.chat.completions.create(createParams);
      raw = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      throw new BadRequestException(`AI error: ${err?.message ?? "Failed"}`);
    }
    try {
      const cleaned = raw.replace(/^```json?\s*/i, "").replace(/\s*```$/, "").trim();
      const parsed = JSON.parse(cleaned);
      const lessons = this.extractArray(parsed, "lessons");
      if (!lessons.length) throw new Error("empty");
      return { lessons };
    } catch {
      this.logger.error("generateModuleStructure raw response:", raw);
      throw new BadRequestException(`AI returned unexpected format. Raw: ${raw.substring(0, 400)}`);
    }
  }

  async generateCourseStructure(params: {
    course_title: string;
    topic: string;
    num_modules: number;
    lessons_per_module: number;
  }) {
    const { client, model, provider } = await this.getClientAndModel();
    const mods = Math.min(10, Math.max(1, params.num_modules));
    const lpm  = Math.min(10, Math.max(1, params.lessons_per_module));

    const userPrompt = `You are an instructional design expert. Return ONLY a JSON object with no extra text.

Task: Design a complete course with ${mods} modules, each containing ${lpm} lessons.

Course: ${params.course_title}
Topic / Goals: ${params.topic}

Required JSON format:
{"modules":[{"title":"Module title","description":"One sentence summary","lessons":[{"title":"Lesson title","type":"reading","topic":"What this lesson covers"}]}]}

Rules:
- Exactly ${mods} module objects in the modules array
- Each module must have exactly ${lpm} lesson objects in its lessons array
- Lesson types: reading, video, quiz, assignment, download, live_session — vary per module
- Modules progress logically: foundations → intermediate → advanced → application
- End each module with quiz when lpm >= 3
- All titles must be specific and unique`;

    let raw = "";
    try {
      const createParams: any = {
        model,
        messages: [{ role: "user", content: userPrompt }],
        temperature: 0.5,
        max_tokens: 4096,
      };
      if (provider === "openai" || provider === "groq") {
        createParams.response_format = { type: "json_object" };
      }
      const res = await client.chat.completions.create(createParams);
      raw = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      throw new BadRequestException(`AI error: ${err?.message ?? "Failed"}`);
    }
    try {
      const cleaned = raw.replace(/^```json?\s*/i, "").replace(/\s*```$/, "").trim();
      const parsed = JSON.parse(cleaned);
      const modules = this.extractArray(parsed, "modules");
      if (!modules.length) throw new Error("empty");
      return { modules };
    } catch {
      this.logger.error("generateCourseStructure raw response:", raw);
      throw new BadRequestException(`AI returned unexpected format. Raw: ${raw.substring(0, 400)}`);
    }
  }

  async generateCertification(params: { prompt: string }) {
    const { client, model, provider } = await this.getClientAndModel();
    const { prompt } = params;

    const userPrompt = `Design a complete professional certification program based on this description:

"${prompt}"

Return ONLY a JSON object with this exact shape (fill in every field with realistic, specific content — never placeholders like "Lorem ipsum" or "TBD"):

{
  "acronym": "3-6 letter code, e.g. CAIP",
  "title": "Full certification name",
  "level": "pre_certificate | foundation | advanced | specialist | executive",
  "badge_icon": "one of: graduation-cap, award, shield-check, target, compass, bar-chart, briefcase, layers, network, brain, cpu, line-chart — pick whichever best fits this certification's subject, never an emoji",
  "description": "1-2 sentence catalog summary",
  "long_description": "3-5 sentence hero description",
  "price": 499,
  "duration_weeks": 6,
  "total_lessons": 40,
  "total_hours": 30,
  "passing_score": 70,
  "exam_duration_minutes": 90,
  "exam_questions_count": 75,
  "validity_years": 2,
  "max_retakes_included": 2,
  "retake_fee": 99,
  "min_years_experience": 0,
  "min_training_hours": 0,
  "learning_outcomes": ["5-8 specific outcomes"],
  "target_audience": ["4-6 audience descriptions"],
  "skills": ["6-10 specific skills taught"],
  "curriculum_overview": [{ "title": "Module title", "description": "1 sentence", "lessons": 6 }],
  "faqs_json": [{ "question": "...", "answer": "..." }],
  "testimonials": [{ "name": "Full Name", "role": "Job Title", "company": "Company", "quote": "...", "avatar_initials": "AB" }],
  "marketing_meta": {
    "reviews_rating": "4.9",
    "reviews_count": "1,200+",
    "social_proof": "Join 3,200+ certified professionals",
    "hero_badge_label": "Professional Certification",
    "prerequisites": "...",
    "enrollment_includes": ["4 items"],
    "page_tabs": {
      "right_for_you": {
        "headline": "...", "body": "...",
        "stats": [{ "value": "...", "label": "..." }],
        "requirements": ["..."],
        "not_ready_text": "...", "not_ready_href": "/certifications"
      },
      "path":        { "headline": "...", "body": "...", "steps":     [{ "title": "...", "description": "..." }] },
      "prepare":     { "headline": "...", "body": "...", "resources": [{ "title": "...", "description": "..." }] },
      "maintenance": { "headline": "...", "body": "...", "renewal_items": ["..."] }
    }
  }
}

Rules:
- curriculum_overview: 5-8 modules, lesson counts should sum close to total_lessons
- faqs_json: 5-8 realistic Q&As specific to this certification
- testimonials: exactly 3, varied names/roles/companies
- Every string must be real, specific content — never generic filler`;

    let raw = "";
    try {
      const createParams: any = {
        model,
        messages: [
          { role: "system", content: "You are an expert curriculum designer and copywriter for a professional AI certification body. Output only valid JSON, no markdown fences, no commentary." },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.8,
        max_tokens: 4096,
      };
      if (provider === "openai" || provider === "groq") {
        createParams.response_format = { type: "json_object" };
      }
      const res = await client.chat.completions.create(createParams);
      raw = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      const msg = err?.message ?? err?.error?.message ?? "AI request failed";
      throw new BadRequestException(`AI error: ${msg}`);
    }

    try {
      const cleaned = raw.replace(/^```json?\s*/i, "").replace(/\s*```$/, "").trim();
      const parsed = JSON.parse(cleaned);
      return this.normalizeCertificationDraft(parsed);
    } catch {
      this.logger.error("generateCertification raw response:", raw);
      throw new BadRequestException("AI returned an unexpected format. Please try again.");
    }
  }

  private normalizeCertificationDraft(raw: any) {
    const s   = (v: any, d = "") => (typeof v === "string" ? v : d);
    const n   = (v: any, d = 0) => (typeof v === "number" && !isNaN(v) ? v : d);
    const arr = (v: any) => (Array.isArray(v) ? v : []);
    const obj = (v: any) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
    const strs = (v: any) => arr(v).filter((x: any) => typeof x === "string");

    const mm   = obj(raw.marketing_meta);
    const pt   = obj(mm.page_tabs);
    const rfy  = obj(pt.right_for_you);
    const path = obj(pt.path);
    const prep = obj(pt.prepare);
    const mnt  = obj(pt.maintenance);

    return {
      acronym:               s(raw.acronym).toUpperCase().slice(0, 10),
      title:                 s(raw.title),
      level:                 ["pre_certificate", "foundation", "advanced", "specialist", "executive", "other"].includes(raw.level) ? raw.level : "foundation",
      badge_icon:            CERT_ICON_KEYS.includes(raw.badge_icon) ? raw.badge_icon : "graduation-cap",
      description:           s(raw.description),
      long_description:      s(raw.long_description),
      price:                 n(raw.price, 499),
      duration_weeks:        n(raw.duration_weeks, 6),
      total_lessons:         n(raw.total_lessons, 30),
      total_hours:           n(raw.total_hours, 20),
      passing_score:         n(raw.passing_score, 70),
      exam_duration_minutes: n(raw.exam_duration_minutes, 90),
      exam_questions_count:  n(raw.exam_questions_count, 75),
      validity_years:        n(raw.validity_years, 2),
      max_retakes_included:  n(raw.max_retakes_included, 2),
      retake_fee:            n(raw.retake_fee, 99),
      min_years_experience:  n(raw.min_years_experience, 0),
      min_training_hours:    n(raw.min_training_hours, 0),
      learning_outcomes:     strs(raw.learning_outcomes),
      target_audience:       strs(raw.target_audience),
      skills:                strs(raw.skills),
      curriculum_overview: arr(raw.curriculum_overview).map((c: any) => ({
        title: s(c?.title), description: s(c?.description), lessons: n(c?.lessons, 4),
      })),
      faqs_json: arr(raw.faqs_json).map((f: any) => ({ question: s(f?.question), answer: s(f?.answer) })),
      testimonials: arr(raw.testimonials).map((t: any) => ({
        name: s(t?.name), role: s(t?.role), company: s(t?.company), quote: s(t?.quote), avatar_initials: s(t?.avatar_initials),
      })),
      marketing_meta: {
        reviews_rating:      s(mm.reviews_rating, "4.9"),
        reviews_count:       s(mm.reviews_count, "1,200+"),
        social_proof:        s(mm.social_proof),
        hero_badge_label:    s(mm.hero_badge_label, "Professional Certification"),
        prerequisites:       s(mm.prerequisites),
        enrollment_includes: strs(mm.enrollment_includes),
        page_tabs: {
          right_for_you: {
            headline:       s(rfy.headline),
            body:           s(rfy.body),
            stats:          arr(rfy.stats).map((x: any) => ({ value: s(x?.value), label: s(x?.label) })),
            requirements:   strs(rfy.requirements),
            not_ready_text: s(rfy.not_ready_text),
            not_ready_href: s(rfy.not_ready_href, "/certifications"),
          },
          path: {
            headline: s(path.headline),
            body:     s(path.body),
            steps:    arr(path.steps).map((x: any) => ({ title: s(x?.title), description: s(x?.description) })),
          },
          prepare: {
            headline:  s(prep.headline),
            body:      s(prep.body),
            resources: arr(prep.resources).map((x: any) => ({ title: s(x?.title), description: s(x?.description) })),
          },
          maintenance: {
            headline:      s(mnt.headline),
            body:          s(mnt.body),
            renewal_items: strs(mnt.renewal_items),
          },
        },
      },
    };
  }

  // Unlike generateCertification (which drafts everything from a free-text
  // prompt for a brand-new cert), this drafts only the catalog-facing
  // Overview/Content fields — grounded strictly in the certification's
  // actual built modules/lessons, for certs where the curriculum already
  // exists but the marketing copy is blank or stale.
  async generateCertificationOverviewFromBuild(params: {
    title: string;
    acronym: string;
    level: string;
    modules: { title: string; lessons: { title: string; type: string; excerpt: string }[] }[];
  }) {
    const { client, model, provider } = await this.getClientAndModel();
    const { title, acronym, level, modules } = params;

    const curriculumText = modules
      .map((m, i) => {
        const lessonLines = m.lessons
          .map((l) => `   - [${l.type}] ${l.title}${l.excerpt ? `: ${l.excerpt}` : ""}`)
          .join("\n");
        return `${i + 1}. ${m.title}\n${lessonLines || "   (no lessons yet)"}`;
      })
      .join("\n\n");

    const userPrompt = `Write catalog/marketing copy for this professional certification, based strictly on its ACTUAL built curriculum below — do not invent topics that aren't covered by the real lessons.

Certification: "${title}" (${acronym}), level: ${level}

Actual curriculum (in order):
${curriculumText}

Return ONLY a JSON object with this exact shape:
{
  "badge_icon": "one of: graduation-cap, award, shield-check, target, compass, bar-chart, briefcase, layers, network, brain, cpu, line-chart — pick whichever best fits this certification's subject, never an emoji",
  "description": "1-2 sentence catalog summary of what this certification actually teaches",
  "long_description": "3-5 sentence hero description, specific to the real curriculum above",
  "curriculum_overview": [{ "title": "exact module title as given above", "description": "1 sentence summarizing what this module actually covers, based on its lessons", "lessons": 0 }],
  "learning_outcomes": ["4-8 short 'By the end, you will be able to...' style bullets, each grounded in a specific lesson or module above"],
  "target_audience": ["3-6 short bullets describing who this curriculum is actually suited for, based on its difficulty and topics — not generic marketing personas"],
  "skills": ["5-10 short skill/tool names actually taught across the lessons above, e.g. specific techniques, frameworks, or software named in the curriculum"]
}

Rules:
- curriculum_overview must have exactly one entry per module listed above, in the same order, with the exact same titles. Set "lessons" to the number of lessons listed under that module.
- Every description, outcome, audience bullet, and skill must be grounded in the actual lesson content given — never generic filler, never claim topics not present above.`;

    let raw = "";
    try {
      const createParams: any = {
        model,
        messages: [
          { role: "system", content: "You are an expert curriculum copywriter for a professional AI certification body. You only describe content that was actually given to you. Output only valid JSON, no markdown fences, no commentary." },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.6,
        max_tokens: 2048,
      };
      if (provider === "openai" || provider === "groq") {
        createParams.response_format = { type: "json_object" };
      }
      const res = await client.chat.completions.create(createParams);
      raw = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      const msg = err?.message ?? err?.error?.message ?? "AI request failed";
      throw new BadRequestException(`AI error: ${msg}`);
    }

    try {
      const cleaned = raw.replace(/^```json?\s*/i, "").replace(/\s*```$/, "").trim();
      const parsed = JSON.parse(cleaned);
      const s = (v: any, d = "") => (typeof v === "string" ? v : d);
      const n = (v: any, d = 0) => (typeof v === "number" && !isNaN(v) ? v : d);
      const arr = (v: any) => (Array.isArray(v) ? v : []);
      const strs = (v: any) => arr(v).filter((x: any) => typeof x === "string" && x.trim());
      return {
        badge_icon: CERT_ICON_KEYS.includes(parsed.badge_icon) ? parsed.badge_icon : "graduation-cap",
        description: s(parsed.description),
        long_description: s(parsed.long_description),
        curriculum_overview: arr(parsed.curriculum_overview).map((c: any) => ({
          title: s(c?.title), description: s(c?.description), lessons: n(c?.lessons, 0),
        })),
        learning_outcomes: strs(parsed.learning_outcomes),
        target_audience: strs(parsed.target_audience),
        skills: strs(parsed.skills),
      };
    } catch {
      this.logger.error("generateCertificationOverviewFromBuild raw response:", raw);
      throw new BadRequestException("AI returned an unexpected format. Please try again.");
    }
  }

  // Same "ground it in the real build" approach as
  // generateCertificationOverviewFromBuild, adapted to the standalone
  // prep-course's Overview/Content field shape (subtitle, overview/how-it-
  // works/exam-prep sections) instead of a certification's.
  async generateCourseOverviewFromBuild(params: {
    title: string;
    level: string;
    modules: { title: string; lessons: { title: string; type: string; excerpt: string }[] }[];
  }) {
    const { client, model, provider } = await this.getClientAndModel();
    const { title, level, modules } = params;

    const curriculumText = modules
      .map((m, i) => {
        const lessonLines = m.lessons
          .map((l) => `   - [${l.type}] ${l.title}${l.excerpt ? `: ${l.excerpt}` : ""}`)
          .join("\n");
        return `${i + 1}. ${m.title}\n${lessonLines || "   (no lessons yet)"}`;
      })
      .join("\n\n");

    const userPrompt = `Write catalog/marketing copy for this course, based strictly on its ACTUAL built curriculum below — do not invent topics that aren't covered by the real lessons.

Course: "${title}", level: ${level}

Actual curriculum (in order):
${curriculumText}

Return ONLY a JSON object with this exact shape:
{
  "subtitle": "short tagline for the course card, under 12 words",
  "description": "1-2 sentence summary of what students actually learn",
  "overview_headline": "short headline for the overview section",
  "overview_body": "2-4 sentence detailed overview, specific to the real curriculum above",
  "learning_outcomes": ["4-8 specific outcomes grounded in the real lessons"],
  "how_it_works_headline": "short headline describing how the course is structured",
  "how_it_works_steps": [{ "title": "...", "description": "..." }],
  "training_exam_prep_headline": "short headline for a training/exam-prep section",
  "training_exam_prep_body": "1-3 sentences on how this course prepares a student",
  "training_exam_prep_items": ["3-6 short items, e.g. Practice exams, Study guides"]
}

Rules:
- how_it_works_steps: 3-5 steps that reflect how the actual modules/lessons above progress.
- Every claim must be grounded in the actual lesson content given — never generic filler, never claim topics not present above.`;

    let raw = "";
    try {
      const createParams: any = {
        model,
        messages: [
          { role: "system", content: "You are an expert curriculum copywriter for a professional AI training provider. You only describe content that was actually given to you. Output only valid JSON, no markdown fences, no commentary." },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.6,
        max_tokens: 2048,
      };
      if (provider === "openai" || provider === "groq") {
        createParams.response_format = { type: "json_object" };
      }
      const res = await client.chat.completions.create(createParams);
      raw = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      const msg = err?.message ?? err?.error?.message ?? "AI request failed";
      throw new BadRequestException(`AI error: ${msg}`);
    }

    try {
      const cleaned = raw.replace(/^```json?\s*/i, "").replace(/\s*```$/, "").trim();
      const parsed = JSON.parse(cleaned);
      const s = (v: any, d = "") => (typeof v === "string" ? v : d);
      const arr = (v: any) => (Array.isArray(v) ? v : []);
      const strs = (v: any) => arr(v).filter((x: any) => typeof x === "string");
      return {
        subtitle: s(parsed.subtitle),
        description: s(parsed.description),
        overview_headline: s(parsed.overview_headline),
        overview_body: s(parsed.overview_body),
        learning_outcomes: strs(parsed.learning_outcomes),
        how_it_works_headline: s(parsed.how_it_works_headline),
        how_it_works_steps: arr(parsed.how_it_works_steps).map((x: any) => ({
          title: s(x?.title), description: s(x?.description),
        })),
        training_exam_prep_headline: s(parsed.training_exam_prep_headline),
        training_exam_prep_body: s(parsed.training_exam_prep_body),
        training_exam_prep_items: strs(parsed.training_exam_prep_items),
      };
    } catch {
      this.logger.error("generateCourseOverviewFromBuild raw response:", raw);
      throw new BadRequestException("AI returned an unexpected format. Please try again.");
    }
  }

  // Drafts an entire new Program from a free-text prompt — mirrors
  // generateCertification, but deliberately excludes curriculum/course
  // selection: a Program's curriculum is a set of real Course foreign-key
  // references chosen by an admin, not content the AI can invent. Also
  // excludes exam settings (Programs have no exam) and testimonials are
  // included for parity with the certification draft, same as there.
  async generateProgram(params: { prompt: string }) {
    const { client, model, provider } = await this.getClientAndModel();
    const { prompt } = params;

    const userPrompt = `Design a professional multi-course training program based on this description:

"${prompt}"

Return ONLY a JSON object with this exact shape (fill in every field with realistic, specific content — never placeholders like "Lorem ipsum" or "TBD"):

{
  "title": "Full program name",
  "code": "short internal code, e.g. AILP-2026",
  "level": "beginner | intermediate | advanced",
  "short_description": "1-2 sentence catalog summary",
  "description": "2-4 sentence description",
  "overview": "3-6 sentence longer-form overview for the program landing page",
  "price": 999,
  "duration_weeks": 12,
  "estimated_hours": 40,
  "learning_outcomes": ["5-8 specific outcomes"],
  "target_audience": ["4-6 audience descriptions"],
  "prerequisites": ["2-5 prerequisite items, or an empty array if none"],
  "certificate_title": "e.g. Certificate of Completion — <Program Name>",
  "certificate_description": "1-2 sentences describing what the completion certificate represents",
  "faqs_json": [{ "question": "...", "answer": "..." }],
  "testimonials": [{ "name": "Full Name", "role": "Job Title", "company": "Company", "quote": "...", "avatar_initials": "AB" }],
  "marketing_meta": {
    "reviews_rating": "4.9",
    "reviews_count": "1,200+",
    "social_proof": "Join 3,200+ program graduates",
    "hero_badge_label": "Professional Program",
    "enrollment_includes": ["4 items, e.g. Certificate of completion, Capstone project review"]
  }
}

Rules:
- Do NOT invent a curriculum or list of courses — the admin selects existing courses separately.
- faqs_json: 4-6 realistic Q&As specific to this program
- testimonials: exactly 3, varied names/roles/companies
- Every string must be real, specific content — never generic filler`;

    let raw = "";
    try {
      const createParams: any = {
        model,
        messages: [
          { role: "system", content: "You are an expert curriculum designer and copywriter for a professional training organization. Output only valid JSON, no markdown fences, no commentary." },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.8,
        max_tokens: 3072,
      };
      if (provider === "openai" || provider === "groq") {
        createParams.response_format = { type: "json_object" };
      }
      const res = await client.chat.completions.create(createParams);
      raw = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      const msg = err?.message ?? err?.error?.message ?? "AI request failed";
      throw new BadRequestException(`AI error: ${msg}`);
    }

    try {
      const cleaned = raw.replace(/^```json?\s*/i, "").replace(/\s*```$/, "").trim();
      const parsed = JSON.parse(cleaned);
      return this.normalizeProgramDraft(parsed);
    } catch {
      this.logger.error("generateProgram raw response:", raw);
      throw new BadRequestException("AI returned an unexpected format. Please try again.");
    }
  }

  private normalizeProgramDraft(raw: any) {
    const s   = (v: any, d = "") => (typeof v === "string" ? v : d);
    const n   = (v: any, d = 0) => (typeof v === "number" && !isNaN(v) ? v : d);
    const arr = (v: any) => (Array.isArray(v) ? v : []);
    const obj = (v: any) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
    const strs = (v: any) => arr(v).filter((x: any) => typeof x === "string");

    const mm = obj(raw.marketing_meta);

    return {
      title:                   s(raw.title),
      code:                    s(raw.code),
      level:                   ["beginner", "intermediate", "advanced"].includes(raw.level) ? raw.level : "beginner",
      short_description:       s(raw.short_description),
      description:             s(raw.description),
      overview:                s(raw.overview),
      price:                   n(raw.price, 999),
      duration_weeks:          n(raw.duration_weeks, 12),
      estimated_hours:         n(raw.estimated_hours, 40),
      learning_outcomes:       strs(raw.learning_outcomes),
      target_audience:         strs(raw.target_audience),
      prerequisites:           strs(raw.prerequisites),
      certificate_title:       s(raw.certificate_title),
      certificate_description: s(raw.certificate_description),
      faqs_json: arr(raw.faqs_json).map((f: any) => ({ question: s(f?.question), answer: s(f?.answer) })),
      testimonials: arr(raw.testimonials).map((t: any) => ({
        name: s(t?.name), role: s(t?.role), company: s(t?.company), quote: s(t?.quote), avatar_initials: s(t?.avatar_initials),
      })),
      marketing_meta: {
        reviews_rating:      s(mm.reviews_rating, "4.9"),
        reviews_count:       s(mm.reviews_count, "1,200+"),
        social_proof:        s(mm.social_proof),
        hero_badge_label:    s(mm.hero_badge_label, "Professional Program"),
        enrollment_includes: strs(mm.enrollment_includes),
        certificate_template_html: "",
      },
    };
  }

  // Same "ground it in the real build" approach as
  // generateCertificationOverviewFromBuild, adapted to a Program: since a
  // Program bundles existing Course rows rather than owning modules/lessons
  // directly, this grounds itself in each bundled course's own title/
  // description/level plus the capstone, instead of raw lesson excerpts.
  async generateProgramOverviewFromBuild(params: {
    title: string;
    level: string;
    courses: { title: string; description?: string; is_required: boolean }[];
    capstone?: { title: string; description?: string } | null;
  }) {
    const { client, model, provider } = await this.getClientAndModel();
    const { title, level, courses, capstone } = params;

    const curriculumText = courses
      .map((c, i) => `${i + 1}. [${c.is_required ? "required" : "elective"}] ${c.title}${c.description ? `: ${c.description}` : ""}`)
      .join("\n");
    const capstoneText = capstone ? `\n\nCapstone project: "${capstone.title}"${capstone.description ? ` — ${capstone.description}` : ""}` : "";

    const userPrompt = `Write catalog/marketing copy for this multi-course training program, based strictly on its ACTUAL bundled courses below — do not invent topics that aren't covered by the real courses.

Program: "${title}", level: ${level}

Actual bundled courses (in order):
${curriculumText || "(no courses added yet)"}${capstoneText}

Return ONLY a JSON object with this exact shape:
{
  "short_description": "1-2 sentence catalog summary of what this program actually covers",
  "description": "2-4 sentence description, specific to the real courses above",
  "overview": "3-6 sentence longer-form overview for the program landing page, specific to the real courses and capstone above",
  "learning_outcomes": ["4-8 short 'By the end, you will be able to...' style bullets, each grounded in a specific course or the capstone above"],
  "target_audience": ["3-6 short bullets describing who this program is actually suited for, based on its courses' difficulty and topics"]
}

Rules:
- Every description, overview sentence, and outcome must be grounded in the actual courses/capstone given — never generic filler, never claim topics not present above.`;

    let raw = "";
    try {
      const createParams: any = {
        model,
        messages: [
          { role: "system", content: "You are an expert curriculum copywriter for a professional training organization. You only describe content that was actually given to you. Output only valid JSON, no markdown fences, no commentary." },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.6,
        max_tokens: 1536,
      };
      if (provider === "openai" || provider === "groq") {
        createParams.response_format = { type: "json_object" };
      }
      const res = await client.chat.completions.create(createParams);
      raw = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      const msg = err?.message ?? err?.error?.message ?? "AI request failed";
      throw new BadRequestException(`AI error: ${msg}`);
    }

    try {
      const cleaned = raw.replace(/^```json?\s*/i, "").replace(/\s*```$/, "").trim();
      const parsed = JSON.parse(cleaned);
      const s = (v: any, d = "") => (typeof v === "string" ? v : d);
      const arr = (v: any) => (Array.isArray(v) ? v : []);
      const strs = (v: any) => arr(v).filter((x: any) => typeof x === "string" && x.trim());
      return {
        short_description: s(parsed.short_description),
        description: s(parsed.description),
        overview: s(parsed.overview),
        learning_outcomes: strs(parsed.learning_outcomes),
        target_audience: strs(parsed.target_audience),
      };
    } catch {
      this.logger.error("generateProgramOverviewFromBuild raw response:", raw);
      throw new BadRequestException("AI returned an unexpected format. Please try again.");
    }
  }

  // The "AI Professor" corner chat a student can open while viewing a
  // lesson. Grounded in the actual lesson content (an excerpt, same
  // stripHtmlExcerpt helper the overview-from-build features use) so
  // answers stay relevant to what the student is looking at rather than
  // drifting into generic chit-chat. Plain request/response, no
  // streaming — matches every other method in this service, and this
  // codebase has no WebSocket/SSE infrastructure to stream over yet.
  async chatWithAiProfessor(params: {
    courseTitle: string;
    lessonTitle: string;
    lessonExcerpt: string;
    message: string;
    history: { role: "user" | "assistant"; content: string }[];
  }) {
    const { client, model } = await this.getClientAndModel();
    const { courseTitle, lessonTitle, lessonExcerpt, message, history } = params;

    const systemPrompt = `You are the AI Professor for "${courseTitle}" — a friendly, encouraging expert helping a student who is currently on the lesson "${lessonTitle}".

Here is the content of the lesson the student is looking at right now:
"""
${lessonExcerpt || "(no excerpt available for this lesson)"}
"""

Explain concepts and theories clearly, give concrete real-world examples, and check for understanding. Keep answers focused and conversational — a few short paragraphs, not an essay. Stay grounded in this course's subject matter; if the student asks something wildly unrelated to the lesson or course, gently steer the conversation back.`;

    let raw = "";
    try {
      const res = await client.chat.completions.create({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          ...history.map((h) => ({ role: h.role, content: h.content })),
          { role: "user", content: message },
        ],
        temperature: 0.7,
        max_tokens: 800,
      });
      raw = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      const msg = err?.message ?? err?.error?.message ?? "AI request failed";
      throw new BadRequestException(`AI error: ${msg}`);
    }

    if (!raw.trim()) {
      throw new BadRequestException("The AI Professor didn't return a response. Please try again.");
    }
    return { reply: raw };
  }

  // A nudge toward the fix, not the fix itself — mirrors chatWithAiProfessor's
  // framing/length but is pointed at a specific exercise instead of general
  // lesson content, and explicitly told never to hand over working code.
  async getLabHint(params: {
    lessonTitle: string;
    exercisePrompt: string;
    studentCode: string;
    attempts: number;
  }) {
    const { client, model } = await this.getClientAndModel();
    const { lessonTitle, exercisePrompt, studentCode, attempts } = params;

    const systemPrompt = `You are a patient coding mentor helping a student stuck on a practice exercise in the lesson "${lessonTitle}".

The exercise asks for:
"""
${exercisePrompt || "(no prompt provided)"}
"""

Here is the student's current code, which is not yet passing:
\`\`\`python
${studentCode || "(empty)"}
\`\`\`

This is attempt number ${attempts + 1}. Give ONE short, encouraging hint that nudges them toward the fix — point at the specific line, concept, or edge case they're likely missing. Never write the corrected code or the full solution, even if asked. Keep it to 2-4 sentences.`;

    let raw = "";
    try {
      const res = await client.chat.completions.create({
        model,
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: "Give me a hint." }],
        temperature: 0.6,
        max_tokens: 300,
      });
      raw = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      const msg = err?.message ?? err?.error?.message ?? "AI request failed";
      throw new BadRequestException(`AI error: ${msg}`);
    }

    if (!raw.trim()) throw new BadRequestException("The AI didn't return a hint. Please try again.");
    return { hint: raw };
  }

  // Drafts a full lab (markdown explanation + starter-code exercise with
  // hidden tests) from a professor's topic/objective — never auto-published,
  // just pre-fills the admin course builder's lab editor for review/editing.
  // Test code is taught the same __check__(name, condition) convention
  // LabsService's harness wraps around it (see labs.service.ts), so
  // generated exercises are gradable without any translation step.
  async generateLabExercise(params: {
    topic: string;
    learningObjective?: string;
    difficulty?: string;
  }) {
    const { client, model } = await this.getClientAndModel();
    const { topic, learningObjective, difficulty } = params;

    const userPrompt = `Create a short, hands-on Python coding lab for the topic: "${topic}".
${learningObjective ? `Learning objective: ${learningObjective}` : ""}
${difficulty ? `Difficulty: ${difficulty}` : ""}

Return a JSON object: { "cells": [ ... ] } where each cell is one of:
- { "type": "markdown", "content": "<brief explanation/context, 2-4 sentences>" }
- { "type": "exercise", "content": "<starter code with a function stub the student completes>", "prompt": "<clear instructions for what the student must implement>", "test_code": "<Python code that calls __check__(name, condition) at least 2-3 times to verify the student's function>" }

Rules for test_code:
- Only call the already-defined __check__(name, condition) function — do not define it yourself, do not use assert, do not import a testing framework.
- Reference only names the starter code's function signature defines (e.g. if the starter code defines "def add(a, b):", tests should call add(...)).
- Cover at least one normal case and one edge case.

Structure: 1-2 markdown cells for context, followed by exactly one exercise cell. Keep the starter code short (a function signature plus a "# your code here" placeholder body), not a worked solution.`;

    let content = "";
    try {
      const res = await client.chat.completions.create({
        model,
        messages: [
          { role: "system", content: "You are an expert programming instructor designing autograded practice exercises. Output only valid JSON." },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.7,
        response_format: { type: "json_object" },
      });
      content = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      const msg = err?.message ?? err?.error?.message ?? "AI request failed";
      throw new BadRequestException(`AI error: ${msg}`);
    }

    try {
      const parsed = JSON.parse(content);
      const cells = Array.isArray(parsed.cells) ? parsed.cells : [];
      if (!cells.length) throw new Error("empty");
      return { cells };
    } catch {
      throw new BadRequestException("AI returned an unexpected format. Please try again.");
    }
  }

  async improveQuestion(params: { question: object; action: string; cert_name?: string }) {
    const { client, model } = await this.getClientAndModel();
    const { question, action, cert_name } = params;

    const actionInstructions: Record<string, string> = {
      improve:              "Improve the clarity, accuracy, and quality. Fix grammar, remove ambiguity, and strengthen distractors.",
      rewrite:              "Completely rewrite on the same topic and difficulty, keeping the same question type.",
      increase_difficulty:  "Increase difficulty significantly. Require deeper knowledge, add nuance, or make distractors more plausible.",
      simplify:             "Simplify for beginners. Keep the same topic and question type.",
      add_distractors:      "Improve the distractor (wrong) options to be more challenging and plausible. Keep the question text and correct answer unchanged.",
      generate_explanation: "Keep the question and options exactly unchanged. Write a comprehensive 2-3 sentence explanation for why the correct answer is right.",
      alternative_version:  "Create an alternative version testing the same concept in a different way (different scenario, wording, or angle).",
    };

    const userPrompt = `${actionInstructions[action] ?? "Improve this question."}
${cert_name ? `\nCertification: ${cert_name}` : ""}

Current question:
${JSON.stringify(question, null, 2)}

Return a JSON object: { "question": { ...improved question with same structure } }

The returned question must include: type, question_text (HTML string), explanation, points, and options (if the type requires them).`;

    let content = "";
    try {
      const res = await client.chat.completions.create({
        model,
        messages: [
          { role: "system", content: "You are an expert professional certification exam writer. Output only valid JSON." },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.7,
        response_format: { type: "json_object" },
      });
      content = res.choices[0]?.message?.content ?? "";
    } catch (err: any) {
      const msg = err?.message ?? err?.error?.message ?? "AI request failed";
      throw new BadRequestException(`AI error: ${msg}`);
    }

    try {
      const parsed = JSON.parse(content);
      return { question: parsed.question ?? parsed };
    } catch {
      throw new BadRequestException("AI returned an unexpected format. Please try again.");
    }
  }
}
