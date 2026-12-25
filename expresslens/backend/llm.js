/**
 * ExpressLens — AI Engine (backend/llm.js)
 *
 * Connects route code strings to any OpenAI-compatible API
 * (Groq, OpenAI, Ollama, Together AI, etc.) to auto-generate
 * realistic JSON test payloads.
 *
 * ES Modules.
 */

import { setTimeout } from 'node:timers/promises';

export class ProviderError extends Error {
  constructor(status, message, retryAfter = null) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const DEFAULT_AI_CONFIG = {
  baseURL: 'https://api.groq.com/openai/v1',
  model: 'llama-3.3-70b-versatile'
};

/**
 * Universal helper to call any OpenAI-compatible Chat Completions API.
 */
async function callLLM(aiConfig, options) {
  const baseURL = (aiConfig?.baseURL || DEFAULT_AI_CONFIG.baseURL).replace(/\/$/, '');
  const model = aiConfig?.model || DEFAULT_AI_CONFIG.model;
  const apiKey = aiConfig?.apiKey;

  const headers = {
    'Content-Type': 'application/json',
  };
  
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const payload = {
    model,
    messages: options.messages,
    temperature: options.temperature ?? 0.7,
    max_tokens: options.max_tokens ?? 1024,
  };

  if (options.response_format) {
    payload.response_format = options.response_format;
  }
  if (options.top_p !== undefined) {
    payload.top_p = options.top_p;
  }

  const signal = AbortSignal.timeout(15000);
  let response;
  let data;
  try {
    const request = {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      redirect: 'error',
      signal,
    };
    response = await fetch(`${baseURL}/chat/completions`, request);
    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after');
      const delayMs = !retryAfter ? NaN : /^\d+$/.test(retryAfter)
        ? Number(retryAfter) * 1000
        : Math.max(0, Date.parse(retryAfter) - Date.now());
      if (delayMs >= 0 && delayMs <= 2000) {
        await response.body?.cancel();
        await setTimeout(delayMs, undefined, { signal });
        response = await fetch(`${baseURL}/chat/completions`, request);
      }
    }

    if (response.ok) data = await response.json();
  } catch (error) {
    if (signal.aborted) throw new ProviderError(504, 'AI provider timed out.');
    if (error instanceof SyntaxError) throw new ProviderError(502, 'AI provider returned invalid JSON.');
    throw new ProviderError(502, 'Could not reach the AI provider.');
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 429) {
      throw new ProviderError(429, 'AI provider rate limit reached.', response.headers.get('retry-after'));
    }
    throw new ProviderError(502, `AI provider returned HTTP ${response.status}.`);
  }

  const rawText = data?.choices?.[0]?.message?.content;
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new ProviderError(502, 'AI provider returned no response content.');
  }

  return rawText;
}

/**
 * analyzeRoute
 * Sends the route's handler code to the AI and returns a realistic
 * JSON payload object for testing.
 *
 * @param {string} rawCodeString - The .toString() output of the route handler
 * @param {string} routeId       - Unique identifier (e.g. "POST_api_auth_login")
 * @param {object} aiConfig      - AI configuration (baseURL, apiKey, model)
 * @param {object} [globalContext] - Recently used IDs from the frontend
 * @returns {object}             - Parsed JSON payload object
 */
export async function analyzeRoute(rawCodeString, routeId, aiConfig, globalContext = {}) {
  console.log(`[ExpressLens/LLM] 🤖 Calling AI (${aiConfig?.model || DEFAULT_AI_CONFIG.model}) for: ${routeId || 'unknown route'}`);

  const prompt = `You are a testing assistant for backend APIs.

Look at this Express.js route handler function:

${rawCodeString}

Carefully read every req.body field it accesses (look for patterns like req.body.fieldName, const { field } = req.body, destructuring, etc.).
${globalContext && Object.keys(globalContext).length > 0 ? `
IMPORTANT CONTEXT:
The developer recently interacted with the following entities in their API tests:
${JSON.stringify(globalContext, null, 2)}
If the route you are analyzing requires an ID or references any of these entities (like userId, productId, etc.), you MUST prioritize using these exact values to maintain compatibility across tests.
` : ''}
Your task: Generate realistic, human-looking mock test data as a JSON object that would successfully satisfy this route.

Rules:
- Use realistic values (real-looking emails, strong passwords, proper names, valid prices, etc.)
- Include ALL fields the function reads from req.body
- Do NOT include fields not referenced in the code
- Reply ONLY with valid JSON. No markdown. No explanation. No code blocks. Just the raw JSON object.`;

  const rawText = await callLLM(aiConfig, {
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.3,
    max_tokens: 512,
    top_p: 0.8
  });

  const cleanText = rawText
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  let parsedPayload;
  try {
    parsedPayload = JSON.parse(cleanText);
  } catch {
    throw new ProviderError(502, 'AI provider returned an invalid request body.');
  }

  if (!parsedPayload || typeof parsedPayload !== 'object' || Array.isArray(parsedPayload)) {
    throw new ProviderError(502, 'AI provider returned an invalid request body.');
  }
  return parsedPayload;
}

/**
 * generateFuzzPayloads
 * Asks AI to generate an array of 3 malicious/edge-case JSON payloads
 * designed to try and break the route (SQL injection, wrong types, overflow, etc.)
 *
 * @param {string} rawCodeString - The .toString() output of the route handler
 * @param {object} aiConfig      - AI configuration (baseURL, apiKey, model)
 * @param {number} [limit=3]     - Number of payloads to generate
 * @returns {Array}              - Array of payload objects
 */
export async function generateFuzzPayloads(rawCodeString, aiConfig, limit = 3) {
  console.log(`[ExpressLens/Fuzz] 🔥 Generating chaos payloads via AI (${aiConfig?.model || DEFAULT_AI_CONFIG.model})`);

  const prompt = `You are a security testing assistant for backend APIs.

Look at this Express.js route handler function:

${rawCodeString}

Your task: Generate a JSON object containing exactly ${limit} malicious/adversarial JSON payloads designed to try and break this API route.

Each payload should test a different attack vector (e.g. SQL injection, Wrong data types, Extreme values).

For each payload, include a "_fuzzLabel" field describing the attack type (e.g. "SQL Injection", "Type Confusion", "Overflow Attack").

Rules:
- Reply ONLY with a valid JSON object in this exact format: { "payloads": [ { ... }, { ... } /* exactly ${limit} objects */ ] }
- Each object must match the field names the route expects from req.body
- No markdown. No explanation. No code blocks. Just the raw JSON object.`;

  const rawText = await callLLM(aiConfig, {
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7,
    max_tokens: 4000,
    top_p: 0.9,
    response_format: { type: 'json_object' }
  });

  let data;
  try {
    data = JSON.parse(rawText);
  } catch (err) {
    const cleanText = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
    try {
      data = JSON.parse(cleanText);
    } catch {
      throw new ProviderError(502, 'AI provider returned invalid output.');
    }
  }

  if (!data.payloads || !Array.isArray(data.payloads)) {
    throw new Error('AI output did not contain a "payloads" array.');
  }

  return data.payloads;
}

/**
 * analyzeFuzzResults
 * Analyzes the outcomes of fuzz payloads.
 */
export async function analyzeFuzzResults(rawCodeString, report, aiConfig) {
  const prompt = `You are a security testing assistant.
  
I have fuzzed the following Express route handler:
${rawCodeString}

Here are the results of the fuzz payloads:
${JSON.stringify(report.map(({ statusCode, verdict }) => ({ statusCode, verdict })), null, 2)}

Summarize the observed outcomes in 2-3 sentences. Describe HTTP status patterns and any follow-up needed to establish the cause. Do not infer vulnerabilities or safety from status codes alone.
Keep it concise and reply ONLY with plain text (no markdown formatting like bolding or headers).`;

  const rawText = await callLLM(aiConfig, {
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.4,
    max_tokens: 1024,
  });

  return rawText.trim() || "Analysis failed.";
}

/**
 * getCacheStats
 * Thin compatibility shim — real cache stats now live in local-cache.js.
 */
export function getCacheStats() {
  return { note: 'Cache is now disk-backed. Use /__expresslens_cache_stats endpoint.' };
}

/**
 * generateSeedPayloads
 * Generates an array of N unique, highly realistic, valid payloads for seeding.
 */
export async function generateSeedPayloads(rawCodeString, count, aiConfig) {
  console.log(`[ExpressLens/Seed] 🌱 Generating ${count} seed payloads via AI (${aiConfig?.model || DEFAULT_AI_CONFIG.model})`);
  
  const prompt = `You are an expert data seeding assistant for a backend API.
  
Look at this Express.js route handler code:
${rawCodeString}

Your task: Generate an array of exactly ${count} completely UNIQUE, highly realistic, and VALID JSON objects that will successfully pass all validation logic in this route.

CRITICAL INSTRUCTIONS for accuracy:
1. Deeply analyze the code for any validation rules (e.g., minimum password lengths, required fields, email regex patterns, specific string formats).
2. Ensure EVERY generated payload perfectly satisfies these constraints.
3. Each object must have different data (different names, realistic emails, different values).
4. Do NOT include fields that are not accessed in the code.
5. The output MUST be a valid JSON object containing a "payloads" key which is an array of objects.
6. Return ONLY valid JSON. No markdown, no explanations, no code blocks.

Example Output Format:
{
  "payloads": [
    { "firstName": "Alice", "email": "alice@example.com", "password": "SecurePassword123!" },
    { "firstName": "Bob", "email": "bob@example.com", "password": "AnotherSecure456!" }
  ]
}`;

  const rawText = await callLLM(aiConfig, {
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7,
    max_tokens: 2048,
    response_format: { type: 'json_object' }
  });

  const cleanText = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();

  if (Buffer.byteLength(cleanText, 'utf8') > 100 * 1024) {
    throw new ProviderError(502, 'AI provider returned a seed batch larger than 100 KiB.');
  }

  let data;
  try {
    data = JSON.parse(cleanText);
  } catch {
    throw new ProviderError(502, 'AI provider returned invalid output.');
  }
  const payloads = data?.payloads;
  if (!Array.isArray(payloads) || payloads.length !== count ||
      payloads.some((item) => item === null || typeof item !== 'object' || Array.isArray(item))) {
    throw new ProviderError(502, `AI provider must return exactly ${count} seed records as JSON objects.`);
  }
  return payloads;
}

