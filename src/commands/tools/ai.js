import {
  isAiAutoReplyOn,
  setAiAutoReply,
  setAiPersonality,
  setAiMode,
  getAiSettings,
  AI_MODES,
  getExcludedNumbers,
  setExcludedNumbers,
  addExcludedNumber,
  removeExcludedNumber,
  isExcluded,
} from '../../services/ai-autoreply.js';
import { completeWithLimit } from '../../services/ai.js';
import { bold, mono, italic } from '../../utils/text.js';
import { sanitize } from '../../utils/text.js';

export default {
  name: 'ai',
  aliases: ['aireply', 'autoreply'],
  category: 'tools',
  description: 'AI auto-reply toggle, personality, modes — OR ask AI a question.',
  usage: '.ai <question> | .ai on/off | .ai set <text> | .ai mode <name> | .ai modes | .ai status',
  async execute(ctx) {
    const sub = (ctx.args[0] || '').toLowerCase();
    const settings = getAiSettings(ctx.chatId);

    // ── .ai on / .ai off ───────────────────────────────────────
    if (sub === 'on' || sub === 'off') {
      setAiAutoReply(ctx.chatId, sub === 'on');
      // ALSO set the GLOBAL flag — so AI replies work in ALL chats
      const { stmts } = await import('../../database.js');
      stmts.setState.run('ai_autoreply_global', sub === 'on' ? 'true' : 'false', sub === 'on' ? 'true' : 'false');
      return ctx.replyOk(
        `AI auto-reply is now ${sub.toUpperCase()} for ALL chats.\n\n` +
        (sub === 'on'
          ? `Every non-command message in any chat will get an AI reply.\nMode: ${mono(settings.mode || 'assistant')}\n\nType \`.ai modes\` to see personalities.\nFor groups: use .aigroup on + mention the bot to trigger AI.`
          : 'Bot will only respond to commands now.')
      );
    }

    // ── .ai exclude <numbers> ──────────────────────────────────
    if (sub === 'exclude' || sub === 'blocklist') {
      const input = sanitize(ctx.body?.split(' ').slice(1).join(' ') || '');
      if (!input) {
        const list = getExcludedNumbers();
        return ctx.reply(
          `${bold('🚫 AI Exclude List')}\n${'━'.repeat(30)}\n\n` +
          (list.length ? list.map(n => `• +${n}`).join('\n') : '(empty — no exclusions)') +
          `\n\nUsage:\n  ${mono('.ai exclude 254700000000,254711111111')}\n  ${mono('.ai exclude @user')} (mention)\n  ${mono('.ai unexclude 254700000000')}\n  ${mono('.ai exclude clear')}`
        );
      }
      if (input.toLowerCase() === 'clear') {
        setExcludedNumbers('');
        return ctx.replyOk('AI exclude list cleared.');
      }
      // Parse numbers (from text or mentions)
      const numbers = [];
      // From mentions
      const mentions = ctx.msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
      for (const jid of mentions) {
        const num = jid.split('@')[0]?.replace(/[^\d]/g, '');
        if (num) numbers.push(num);
      }
      // From text (comma-separated)
      for (const part of input.split(',')) {
        const num = part.trim().replace(/[^\d]/g, '');
        if (num && num.length > 5) numbers.push(num);
      }
      if (!numbers.length) {
        return ctx.replyError('No valid numbers. Usage: .ai exclude 254700000000,254711111111');
      }
      for (const num of [...new Set(numbers)]) {
        addExcludedNumber(num);
      }
      return ctx.replyOk(
        `${bold('🚫 AI Excluded numbers added')}\n\n` +
        [...new Set(numbers)].map(n => `• +${n}`).join('\n') +
        `\n\n_AI will NOT reply to these numbers._`
      );
    }

    // ── .ai unexclude <numbers> ────────────────────────────────
    if (sub === 'unexclude' || sub === 'allow') {
      const input = sanitize(ctx.body?.split(' ').slice(1).join(' ') || '');
      if (!input) {
        return ctx.reply(`Usage: ${mono('.ai unexclude 254700000000')}`);
      }
      const numbers = input.split(',').map(n => n.trim().replace(/[^\d]/g, '')).filter(n => n.length > 5);
      for (const num of numbers) {
        removeExcludedNumber(num);
      }
      return ctx.replyOk(`Removed from AI exclude list: ${numbers.map(n => '+' + n).join(', ')}`);
    }

    // ── .ai set <personality> ──────────────────────────────────
    if (sub === 'set') {
      const personality = sanitize(ctx.body?.split(' ').slice(1).join(' ') || '').slice(0, 2000);
      if (!personality) {
        const cur = settings.personality || '(none)';
        return ctx.reply(
          `${bold('🎨 Current AI Personality:')}\n${italic(cur)}\n\n` +
          `Usage: ${mono('.ai set You are a sarcastic tech genius who loves coffee')}\n\n` +
          `This overrides the preset mode. Clear with ${mono('.ai set clear')}.`
        );
      }
      if (personality.toLowerCase() === 'clear') {
        setAiPersonality(ctx.chatId, '');
        return ctx.replyOk('AI personality cleared. Will use preset mode.');
      }
      setAiPersonality(ctx.chatId, personality);
      return ctx.replyOk(`AI personality set!\n\n${italic(personality.slice(0, 200))}`);
    }

    // ── .ai mode <name> ────────────────────────────────────────
    if (sub === 'mode') {
      const mode = ctx.args[1]?.toLowerCase();
      if (!mode) {
        return ctx.reply(
          `${bold('🎭 Current mode:')} ${mono(settings.mode || 'assistant')}\n\n` +
          `Usage: ${mono('.ai mode <name>')}\n\nType ${mono('.ai modes')} to see all options.`
        );
      }
      if (!AI_MODES[mode]) {
        return ctx.replyError(`Unknown mode "${mode}". Type \`.ai modes\` to see options.`);
      }
      setAiMode(ctx.chatId, mode);
      return ctx.replyOk(`AI mode set to: ${bold(AI_MODES[mode].name)}\n\n${italic(AI_MODES[mode].system.slice(0, 150))}`);
    }

    // ── .ai modes ──────────────────────────────────────────────
    if (sub === 'modes' || sub === 'list') {
      let out = `${bold('🎭 AI Modes')}\n${'━'.repeat(30)}\n`;
      for (const [key, m] of Object.entries(AI_MODES)) {
        const cur = settings.mode === key ? ' ← current' : '';
        out += `\n${mono('.' + key.padEnd(12))} ${bold(m.name)}${cur}`;
        out += `\n  ${italic(m.system.slice(0, 70))}...`;
      }
      out += `\n\n${'━'.repeat(30)}\nUsage: ${mono('.ai mode <name>')}`;
      return ctx.replyLong(out);
    }

    // ── .ai status ─────────────────────────────────────────────
    if (sub === 'status' || (sub === '' && !ctx.body)) {
      const on = isAiAutoReplyOn(ctx.chatId);
      const mode = AI_MODES[settings.mode]?.name || 'Assistant';
      const personality = settings.personality ? ' (custom)' : '';
      // Get usage stats
      const { getUsageStats } = await import('../../services/ai-limiter.js');
      const usage = getUsageStats(ctx.chatId);
      const excluded = getExcludedNumbers();
      return ctx.reply(
        `${bold('🤖 AI Auto-Reply Status')}\n${'━'.repeat(30)}\n\n` +
        `${bold('Auto-reply:')} ${mono(on ? 'ON' : 'OFF')}\n` +
        `${bold('Mode:')} ${mono(mode)}${personality}\n` +
        `${bold('Personality:')} ${settings.personality ? italic(settings.personality.slice(0, 80) + '...') : italic('(using mode default)')}\n` +
        `${bold('Excluded:')} ${excluded.length ? mono(excluded.map(n => '+' + n).join(', ')) : mono('(none)')}\n\n` +
        `${bold('📊 Daily Usage:')}\n` +
        `  Used: ${mono(String(usage.used) + '/' + usage.limit)}\n` +
        `  Remaining: ${mono(String(usage.remaining))}\n` +
        `  Resets: ${mono(new Date(usage.resetsAt).toLocaleString())}\n\n` +
        `${bold('Commands:')}\n` +
        `  ${mono('.ai <question>')} — ask AI something\n` +
        `  ${mono('.ai on/off')} — toggle auto-reply\n` +
        `  ${mono('.ai exclude <numbers>')} — exclude from AI\n` +
        `  ${mono('.ai unexclude <numbers>')} — remove exclusion\n` +
        `  ${mono('.ai set <text>')} — custom personality\n` +
        `  ${mono('.ai mode <name>')} — pick preset mode\n` +
        `  ${mono('.ai modes')} — list all modes`
      );
    }

    // ── .ai <question> — ask the AI something (with daily limit) ──
    const prompt = sanitize(ctx.body || '').slice(0, 4000);
    if (!prompt) {
      return ctx.reply(
        `${bold('🤖 AI Chat (FREE — no API key!)')}\n\n` +
        `Usage: ${mono('.ai <question>')}\n\n` +
        `Examples:\n` +
        `• ${mono('.ai What is the meaning of life?')}\n` +
        `• ${mono('.ai Write a poem about coffee')}\n\n` +
        `Or use auto-reply: ${mono('.ai on')}\n` +
        `Type ${mono('.ai status')} for full options.\n\n` +
        `${italic('_30 AI requests per day — resets at midnight_')}`
      );
    }
    await ctx.reply('🤖 Thinking… (free AI)');
    try {
      const result = await completeWithLimit(ctx.chatId, prompt);
      if (!result.ok) {
        return ctx.reply(result.error);
      }
      let response = result.reply || '(no response)';
      if (result.remaining <= 5) {
        response += `\n\n${italic(`_⚠️ ${result.remaining} AI requests left today_`)}`;
      }
      await ctx.replyLong(response);
    } catch (err) {
      await ctx.replyError(`AI failed: ${err.message || err}`);
    }
  },
};
