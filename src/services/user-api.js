/**
 * services/user-api.js
 * Per-user custom AI API keys.
 *
 * Users can set their own API provider (OpenRouter, Gemini, NVIDIA, OpenAI, etc.)
 * to get unlimited AI — no daily limit, their own key, their own provider.
 *
 * Supported providers:
 *   openrouter — https://openrouter.ai/api/v1/chat/completions
 *   gemini     — https://generativelanguage.googleapis.com/v1beta/models
 *   nvidia     — https://integrate.api.nvidia.com/v1/chat/completions
 *   openai     — https://api.openai.com/v1/chat/completions (or custom base)
 *   custom     — any OpenAI-compatible endpoint
 */
import { stmts } from '../database.js';
import axios from 'axios';
import logger from '../logger.js';

const PROVIDERS = {
  openrouter: {
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: ['google/gemini-flash-1.5', 'meta-llama/llama-3.3-70b-instruct', 'qwen/qwen-2.5-72b-instruct', 'deepseek/deepseek-chat'],
    headerKey: 'Authorization',
    headerPrefix: 'Bearer ',
    signup: 'https://openrouter.ai/keys',
  },
  gemini: {
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    models: ['gemini-1.5-flash-latest', 'gemini-1.5-pro-latest', 'gemini-2.0-flash-exp'],
    headerKey: 'x-goog-api-key',
    headerPrefix: '',
    signup: 'https://aistudio.google.com/apikey',
    isGemini: true,
  },
  nvidia: {
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    models: ['meta/llama-3.1-70b-instruct', 'meta/llama-3.3-70b-instruct', 'nvidia/llama-3.1-nemotron-70b-instruct'],
    headerKey: 'Authorization',
    headerPrefix: 'Bearer ',
    signup: 'https://build.nvidia.com/',
  },
  openai: {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-3.5-turbo'],
    headerKey: 'Authorization',
    headerPrefix: 'Bearer ',
    signup: 'https://platform.openai.com/api-keys',
  },
  custom: {
    name: 'Custom (OpenAI-compatible)',
    baseUrl: '', // user provides
    models: [],
    headerKey: 'Authorization',
    headerPrefix: 'Bearer ',
    signup: '',
  },
};

// ── Storage (GLOBAL — not per-chat, so it works for ALL chats) ──
// Uses fixed keys without chat-specific suffix.
function _key(suffix) { return `userapi_global_${suffix}`; }

export function getUserApi(chatId) {
  // Ignore chatId — API key is global
  const provider = stmts.getState.get(_key('provider'))?.value || '';
  const apiKey = stmts.getState.get(_key('key'))?.value || '';
  const model = stmts.getState.get(_key('model'))?.value || '';
  const baseUrl = stmts.getState.get(_key('baseurl'))?.value || '';
  return { provider, apiKey, model, baseUrl };
}

export function setUserApi(chatId, { provider, apiKey, model, baseUrl }) {
  // chatId is ignored — API key is global
  if (provider) stmts.setState.run(_key('provider'), provider, provider);
  if (apiKey) stmts.setState.run(_key('key'), apiKey, apiKey);
  if (model) stmts.setState.run(_key('model'), model, model);
  if (baseUrl) stmts.setState.run(_key('baseurl'), baseUrl, baseUrl);
}

export function clearUserApi(chatId) {
  for (const s of ['provider', 'key', 'model', 'baseurl']) {
    stmts.setState.run(_key(s), '', '');
  }
}

export function hasUserApi(chatId) {
  const api = getUserApi(chatId);
  return !!(api.provider && api.apiKey);
}

export function getProviders() {
  return Object.entries(PROVIDERS).map(([key, p]) => ({
    key,
    name: p.name,
    models: p.models,
    signup: p.signup,
  }));
}

/**
 * Fetch available models from OpenRouter (live).
 * Returns: [{ id, name, free, pricing }]
 */
export async function fetchOpenRouterModels() {
  try {
    const res = await axios.get('https://openrouter.ai/api/v1/models', {
      timeout: 15_000,
      headers: { 'User-Agent': 'SpyroBot/1.0' },
    });
    const models = res.data?.data || [];
    // Sort: free models first, then by name
    return models
      .map(m => ({
        id: m.id,
        name: m.name || m.id,
        free: m.pricing?.prompt === '0' && m.pricing?.completion === '0',
        context: m.context_length || 0,
      }))
      .sort((a, b) => {
        if (a.free !== b.free) return a.free ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  } catch (err) {
    logger.warn({ err: err.message }, 'failed to fetch OpenRouter models');
    return [];
  }
}

/**
 * Fetch available Gemini models (live).
 */
export async function fetchGeminiModels(apiKey) {
  if (!apiKey) return PROVIDERS.gemini.models.map(id => ({ id, name: id, free: true }));
  try {
    const res = await axios.get(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
      { timeout: 15_000 }
    );
    const models = res.data?.models || [];
    return models
      .filter(m => m.supportedGenerationMethods?.includes('generateContent'))
      .map(m => ({
        id: m.name?.replace('models/', '') || m.name,
        name: m.displayName || m.name,
        free: true,
      }));
  } catch (err) {
    logger.warn({ err: err.message }, 'failed to fetch Gemini models');
    return PROVIDERS.gemini.models.map(id => ({ id, name: id, free: true }));
  }
}

/**
 * Generate a completion using the user's custom API.
 * Returns null if no custom API is set.
 */
export async function completeWithUserApi(chatId, prompt, opts = {}) {
  const api = getUserApi(chatId);
  if (!api.provider || !api.apiKey) return null;

  const provider = PROVIDERS[api.provider];
  if (!provider) return null;

  try {
    // ── Gemini has a different API format ──
    if (provider.isGemini) {
      const result = await _geminiComplete(api, provider, prompt, opts);
      return result;
    }

    // ── OpenAI-compatible (OpenRouter, NVIDIA, OpenAI, Custom) ──
    const baseUrl = api.baseUrl || provider.baseUrl;
    const model = api.model || provider.models[0];
    const messages = [];
    if (opts.system) messages.push({ role: 'system', content: opts.system });
    messages.push({ role: 'user', content: prompt });

    const headers = { 'Content-Type': 'application/json' };
    headers[provider.headerKey] = provider.headerPrefix + api.apiKey;

    // OpenRouter-specific headers
    if (api.provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://spyro.bot';
      headers['X-Title'] = 'Spyro Bot';
    }

    const res = await axios.post(`${baseUrl}/chat/completions`, {
      model,
      messages,
      max_tokens: opts.maxTokens || 800,
      temperature: opts.temperature ?? 0.7,
    }, { headers, timeout: 30_000, validateStatus: () => true });

    // Check for HTTP errors
    if (res.status !== 200) {
      const errMsg = res.data?.error?.message || res.data?.message || `HTTP ${res.status}`;
      logger.warn({ provider: api.provider, status: res.status, errMsg, model }, 'user API returned error');
      return null; // Return null so caller falls back to free providers
    }

    const reply = res.data?.choices?.[0]?.message?.content?.trim();
    if (reply) {
      logger.info({ provider: api.provider, model, length: reply.length }, 'user API completion succeeded');
      return reply;
    }
    logger.warn({ provider: api.provider, data: JSON.stringify(res.data).slice(0, 200) }, 'user API returned empty');
    return null;
  } catch (err) {
    logger.warn({ provider: api.provider, err: err.message?.slice(0, 80) }, 'user API completion failed');
    return null;
  }
}

// ── Gemini-specific completion ──────────────────────────────────
async function _geminiComplete(api, provider, prompt, opts) {
  const model = api.model || provider.models[0];
  const url = `${provider.baseUrl}/models/${model}:generateContent?key=${api.apiKey}`;

  const contents = [];
  if (opts.system) {
    contents.push({ role: 'user', parts: [{ text: opts.system }] });
    contents.push({ role: 'model', parts: [{ text: 'Understood.' }] });
  }
  contents.push({ role: 'user', parts: [{ text: prompt }] });

  const res = await axios.post(url, {
    contents,
    generationConfig: {
      maxOutputTokens: opts.maxTokens || 800,
      temperature: opts.temperature ?? 0.7,
    },
  }, { timeout: 30_000 });

  const reply = res.data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  return reply || null;
}

/**
 * Test a user's API key by sending a simple ping.
 * Returns detailed error info on failure.
 */
export async function testUserApi(chatId) {
  const api = getUserApi(chatId);
  if (!api.provider || !api.apiKey) {
    return { ok: false, error: 'No API configured. Use .api set <provider> <key>' };
  }

  const provider = PROVIDERS[api.provider];
  if (!provider) {
    return { ok: false, error: `Unknown provider: ${api.provider}` };
  }

  try {
    if (provider.isGemini) {
      const result = await _geminiComplete(api, provider, 'Say "API working!" and nothing else.', { maxTokens: 20 });
      if (result) return { ok: true, reply: result };
      return { ok: false, error: 'Gemini returned empty response. Check your key and model name.' };
    }

    const baseUrl = api.baseUrl || provider.baseUrl;
    const model = api.model || provider.models[0];
    const headers = { 'Content-Type': 'application/json' };
    headers[provider.headerKey] = provider.headerPrefix + api.apiKey;
    if (api.provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://spyro.bot';
      headers['X-Title'] = 'Spyro Bot';
    }

    const res = await axios.post(`${baseUrl}/chat/completions`, {
      model,
      messages: [{ role: 'user', content: 'Say "API working!" and nothing else.' }],
      max_tokens: 20,
    }, { headers, timeout: 30_000, validateStatus: () => true });

    if (res.status !== 200) {
      const errMsg = res.data?.error?.message || res.data?.message || `HTTP ${res.status}`;
      return { ok: false, error: `${errMsg} (HTTP ${res.status}, model: ${model})` };
    }

    const reply = res.data?.choices?.[0]?.message?.content?.trim();
    if (reply) return { ok: true, reply };

    return { ok: false, error: `Empty response from API. Model: ${model}. Response: ${JSON.stringify(res.data).slice(0, 200)}` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
