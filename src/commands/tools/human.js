import { isHumanMode, setHumanMode, buildHumanPrompt, shouldSplitMessage, splitIntoMessages, getHumanDelay, recordConversation } from '../../services/human-agent.js';
import { complete } from '../../services/ai.js';
import { completeWithUserApi } from '../../services/user-api.js';
import { hasUserApi } from '../../services/user-api.js';
import { bold, mono, italic } from '../../utils/text.js';
import { sanitize } from '../../utils/text.js';
import { isExcluded } from '../../services/ai-autoreply.js';
import logger from '../../logger.js';

export default {
  name: 'human',
  aliases: ['humanmode', 'agent', 'aihuman'],
  category: 'tools',
  description: 'AI Human Agent mode — bot replies like a REAL HUMAN, not a bot.',
  usage: '.human on|off|status',
  async execute(ctx) {
    const sub = (ctx.args[0] || '').toLowerCase();

    if (sub === 'on') {
      setHumanMode(true);
      // Also enable AI auto-reply globally
      const { stmts } = await import('../../database.js');
      stmts.setState.run('ai_autoreply_global', 'true', 'true');
      return ctx.replyOk(
        `${bold('🧑 AI Human Agent Mode ON')}\n\n` +
        `The bot will now reply like a REAL HUMAN:\n` +
        `• Natural typing style (lowercase, casual)\n` +
        `• Short messages (1-3 sentences)\n` +
        `• Uses slang: yeah, lol, idk, tbh, fr\n` +
        `• Has opinions and personality\n` +
        `• Gets annoyed, excited, bored\n` +
        `• Never says "I'm a bot"\n` +
        `• Varies response delays\n` +
        `• Sends multiple short messages\n\n` +
        `${italic("_People will think they're texting a real person._")}\n\n` +
        `Use ${mono('.human off')} to disable.`
      );
    }

    if (sub === 'off') {
      setHumanMode(false);
      return ctx.replyOk('🧑 Human Agent Mode OFF. Bot will reply normally.');
    }

    const status = isHumanMode();
    return ctx.reply(
      `${bold('🧑 AI Human Agent Mode')}\n${'━'.repeat(30)}\n\n` +
      `Status: ${mono(status ? 'ON 🧑' : 'OFF 🤖')}\n\n` +
      `When ON, the bot:\n` +
      `• Replies like a real human texting\n` +
      `• Uses casual language and slang\n` +
      `• Sends short messages (not essays)\n` +
      `• Has personality and emotions\n` +
      `• Never admits being a bot\n\n` +
      `Usage:\n` +
      `  ${mono('.human on')} — activate human mode\n` +
      `  ${mono('.human off')} — back to bot mode`
    );
  },
};
