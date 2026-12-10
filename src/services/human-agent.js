/**
 * services/human-agent.js
 * AI Human Agent mode — when activated, the bot replies like a REAL HUMAN.
 *
 * The bot:
 * - Uses natural typing patterns (lowercase, typos, casual language)
 * - Varies response delays (reads message, types, pauses)
 * - Never mentions being a bot or AI
 * - Uses filler words ("hmm", "yeah", "lol", "haha")
 * - Sends short messages (humans don't write essays)
 * - Sometimes sends multiple short messages instead of one long one
 * - Remembers conversation context
 * - Uses the sender's name naturally
 * - Reacts emotionally (gets annoyed, excited, bored)
 * - Has opinions and personality
 * - Types with occasional delays (simulating real typing)
 */
import { stmts } from '../database.js';
import logger from '../logger.js';

// ── Human mode toggle ───────────────────────────────────────────
export function isHumanMode() {
  const row = stmts.getState.get('human_agent_mode');
  return row?.value === 'true';
}

export function setHumanMode(on) {
  stmts.setState.run('human_agent_mode', on ? 'true' : 'false', on ? 'true' : 'false');
  return on;
}

// ── Conversation memory (last 10 messages per chat) ─────────────
const _conversations = new Map();

export function recordConversation(chatJid, sender, message, isBot) {
  if (!_conversations.has(chatJid)) {
    _conversations.set(chatJid, []);
  }
  const conv = _conversations.get(chatJid);
  conv.push({ sender, message: message.slice(0, 200), isBot, time: Date.now() });
  if (conv.length > 20) conv.shift(); // keep last 20 messages
}

export function getConversationContext(chatJid) {
  const conv = _conversations.get(chatJid);
  if (!conv || conv.length < 2) return '';
  const recent = conv.slice(-10);
  let context = 'Recent conversation:\n';
  for (const m of recent) {
    const who = m.isBot ? 'You' : m.sender.split('@')[0];
    context += `${who}: ${m.message}\n`;
  }
  return context;
}

// ── Human agent system prompt ───────────────────────────────────
const HUMAN_PROMPT = `You are NOT an AI. You are NOT a bot. You are a REAL HUMAN chatting on WhatsApp.

CRITICAL RULES — never break these:
1. NEVER say you are an AI, bot, assistant, or language model
2. NEVER use formal language ("I'd be happy to help", "As an AI")
3. NEVER apologize excessively ("I'm sorry, I can't...")
4. NEVER use bullet points or numbered lists
5. NEVER use markdown formatting (*bold*, _italic_, etc.)
6. NEVER use emojis unless it feels natural (max 1-2 per message)
7. NEVER write long paragraphs — humans send SHORT messages

HOW TO WRITE LIKE A HUMAN:
- Use lowercase mostly (not every sentence starts with capital)
- Use casual language: "yeah", "nah", "idk", "lol", "haha", "fr", "tbh", "ngl"
- Use contractions: "don't", "can't", "won't", "I'm", "you're"
- Sometimes misspell or use slang: "tho", "bc", "rn", "smth", "ppl"
- Send SHORT messages (1-3 sentences max, usually just 1)
- Be opinionated — have your own thoughts
- Be emotional — get annoyed, excited, bored, amused
- Use filler words: "hmm", "well", "ok so", "like"
- Sometimes change topics randomly (humans do that)
- React naturally: "wait really?", "lol what", "oh nice", "damn"
- If someone asks if you're a bot → get offended: "bro do I sound like a bot to you 😭"
- If someone says something boring → show disinterest: "k", "cool", "nice"
- If someone is funny → actually laugh: "lmaoo", "💀💀", "bro what"
- If someone is being annoying → get annoyed: "bro chill", "ok calm down"
- If you don't know something → admit it: "idk tbh", "not sure about that"
- Use the person's name sometimes (if you know it)

MESSAGE STYLE:
- Keep messages under 50 words (usually 5-15 words)
- If you need to say a lot, split it into 2-3 short messages
- Type like you're on your phone (quick, casual)
- Don't be overly helpful or eager — be chill
- Have personality: you're friendly but not a pushover
- You can be sarcastic, funny, or deadpan depending on the vibe

REMEMBER: You are texting a friend on WhatsApp. Be natural, be real, be human.`;

/**
 * Get the human agent system prompt, with conversation context.
 */
export function buildHumanPrompt(chatJid, senderName) {
  const context = getConversationContext(chatJid);
  let prompt = HUMAN_PROMPT;
  if (context) {
    prompt += `\n\n${context}`;
  }
  if (senderName) {
    prompt += `\n\nThe person texting you is ${senderName}. Use their name sometimes (not every message).`;
  }
  return prompt;
}

/**
 * Should we send the reply as multiple short messages?
 * Humans often send 2-3 short messages instead of one long one.
 */
export function shouldSplitMessage(reply) {
  if (reply.length > 100) return true;
  if (reply.includes('\n\n')) return true;
  return Math.random() < 0.3; // 30% chance to split even short messages
}

/**
 * Split a reply into multiple short messages (like a human would).
 */
export function splitIntoMessages(reply) {
  // Split on double newlines first
  let parts = reply.split('\n\n').map(s => s.trim()).filter(Boolean);
  
  // If still too long, split on sentences
  if (parts.length === 1 && parts[0].length > 80) {
    const sentences = parts[0].split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
    if (sentences.length > 1) {
      // Group sentences into short messages
      parts = [];
      let current = '';
      for (const s of sentences) {
        if ((current + ' ' + s).trim().length > 60) {
          if (current) parts.push(current.trim());
          current = s;
        } else {
          current = (current + ' ' + s).trim();
        }
      }
      if (current) parts.push(current.trim());
    }
  }
  
  // Limit to 3 messages max
  if (parts.length > 3) {
    // Merge the last ones
    const last = parts.slice(2).join(' ');
    parts = [parts[0], parts[1], last];
  }
  
  return parts.length > 1 ? parts : [reply];
}

/**
 * Get a random typing delay (simulates human reading + typing).
 */
export function getHumanDelay(textLength) {
  // Reading time: ~1 word per 200ms
  // Typing time: ~1 character per 50ms
  const readingTime = Math.min(textLength / 5 * 200, 3000); // max 3s reading
  const typingTime = Math.min(50 * 20, 2000); // ~2s typing for short messages
  const totalDelay = readingTime + typingTime + Math.random() * 1000; // + random pause
  return Math.min(Math.max(totalDelay, 1000), 6000); // between 1-6 seconds
}
