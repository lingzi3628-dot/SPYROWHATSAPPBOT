import {
  getUserApi,
  setUserApi,
  clearUserApi,
  hasUserApi,
  getProviders,
  testUserApi,
} from '../../services/user-api.js';
import { bold, mono, italic } from '../../utils/text.js';
import { sanitize } from '../../utils/text.js';

export default {
  name: 'api',
  aliases: ['apikey', 'apiset', 'provider'],
  category: 'tools',
  description: 'Set your own AI API key — unlimited AI, no daily limit!',
  usage: '.api set <provider> <key> [model] | .api list | .api status | .api test | .api clear',
  async execute(ctx) {
    const sub = (ctx.args[0] || '').toLowerCase();

    // ── .api list — show available providers ───────────────────
    if (sub === 'list' || sub === 'providers') {
      const providers = getProviders();
      let out = `${bold('🔌 Available AI Providers')}\n${'━'.repeat(40)}\n\n`;
      for (const p of providers) {
        out += `${bold(p.name)} ${mono('(' + p.key + ')')}\n`;
        if (p.models.length) {
          out += `  Models: ${mono(p.models.slice(0, 3).join(', '))}\n`;
        }
        if (p.signup) {
          out += `  Get key: ${mono(p.signup)}\n`;
        }
        out += '\n';
      }
      out += `${italic('_Free tiers available on OpenRouter, Gemini, NVIDIA!_')}\n\n`;
      out += `Usage: ${mono('.api set openrouter sk-or-xxxxx')}\n`;
      out += `With model: ${mono('.api set openrouter sk-or-xxxxx google/gemini-2.0-flash-exp:free')}`;
      return ctx.replyLong(out);
    }

    // ── .api set <provider> <key> [model] ──────────────────────
    if (sub === 'set') {
      const provider = (ctx.args[1] || '').toLowerCase();
      const apiKey = sanitize(ctx.args[2] || '');
      const model = sanitize(ctx.args[3] || '');

      if (!provider || !apiKey) {
        return ctx.reply(
          `${bold('🔌 Set Your AI API')}\n\n` +
          `Usage: ${mono('.api set <provider> <key> [model]')}\n\n` +
          `Providers: ${mono('openrouter, gemini, nvidia, openai, custom')}\n\n` +
          `Examples:\n` +
          `  ${mono('.api set openrouter sk-or-v1-xxxxxx')}\n` +
          `  ${mono('.api set openrouter sk-or-v1-xxxxxx google/gemini-2.0-flash-exp:free')}\n` +
          `  ${mono('.api set gemini AIzaXxxxxxxx')}\n` +
          `  ${mono('.api set nvidia nvapi-xxxxxx')}\n\n` +
          `Get free keys:\n` +
          `  OpenRouter: ${mono('https://openrouter.ai/keys')}\n` +
          `  Gemini: ${mono('https://aistudio.google.com/apikey')}\n` +
          `  NVIDIA: ${mono('https://build.nvidia.com/')}\n\n` +
          `${italic('_Once set, you get UNLIMITED AI — no 30/day limit!_')}`
        );
      }

      setUserApi(ctx.chatId, { provider, apiKey, model });
      const providerName = { openrouter: 'OpenRouter', gemini: 'Google Gemini', nvidia: 'NVIDIA NIM', openai: 'OpenAI', custom: 'Custom' }[provider] || provider;
      
      return ctx.replyOk(
        `${bold('🔌 AI API Set!')}\n\n` +
        `Provider: ${bold(providerName)}\n` +
        `Key: ${mono(apiKey.slice(0, 8) + '...' + apiKey.slice(-4))}\n` +
        `Model: ${mono(model || '(default)')}\n\n` +
        `${bold('✅ You now have UNLIMITED AI!')}\n` +
        `• No 30/day limit\n` +
        `• Your own key, your own provider\n` +
        `• AI auto-reply uses YOUR key\n\n` +
        `Test it: ${mono('.api test')}\n` +
        `Remove: ${mono('.api clear')}`
      );
    }

    // ── .api test ──────────────────────────────────────────────
    if (sub === 'test') {
      if (!hasUserApi(ctx.chatId)) {
        return ctx.replyError('No API set. Use .api set <provider> <key>');
      }
      await ctx.reply('🔌 Testing your API...');
      const result = await testUserApi(ctx.chatId);
      if (result.ok) {
        return ctx.replyOk(`API test successful!\n\nResponse: ${result.reply}`);
      }
      return ctx.replyError(`API test failed: ${result.error}`);
    }

    // ── .api clear ─────────────────────────────────────────────
    if (sub === 'clear' || sub === 'remove' || sub === 'reset') {
      clearUserApi(ctx.chatId);
      return ctx.replyOk('AI API cleared. Bot will use free providers (30/day limit).');
    }

    // ── .api status ────────────────────────────────────────────
    if (sub === 'status' || !sub) {
      const api = getUserApi(ctx.chatId);
      if (!api.provider || !api.apiKey) {
        return ctx.reply(
          `${bold('🔌 AI API Status')}\n${'━'.repeat(30)}\n\n` +
          `Custom API: ${mono('NOT SET')}\n` +
          `Using: ${mono('Free providers (30/day limit)')}\n\n` +
          `Set your own: ${mono('.api set openrouter <key>')}\n` +
          `List providers: ${mono('.api list')}`
        );
      }
      return ctx.reply(
        `${bold('🔌 AI API Status')}\n${'━'.repeat(30)}\n\n` +
        `Provider: ${mono(api.provider)}\n` +
        `Key: ${mono(api.apiKey.slice(0, 8) + '...' + api.apiKey.slice(-4))}\n` +
        `Model: ${mono(api.model || '(default)')}\n` +
        `Limit: ${mono('UNLIMITED ✅')}\n\n` +
        `Test: ${mono('.api test')}\n` +
        `Remove: ${mono('.api clear')}`
      );
    }

    return ctx.reply(
      `${bold('🔌 AI API Configuration')}\n\n` +
      `Set your own AI provider for unlimited AI!\n\n` +
      `Usage:\n` +
      `  ${mono('.api set <provider> <key> [model]')} — set API\n` +
      `  ${mono('.api list')} — show providers\n` +
      `  ${mono('.api status')} — check current\n` +
      `  ${mono('.api test')} — test your API\n` +
      `  ${mono('.api clear')} — remove API\n\n` +
      `${italic('_Free keys: OpenRouter, Gemini, NVIDIA_')}`
    );
  },
};
