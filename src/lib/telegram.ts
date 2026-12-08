import { Telegraf } from 'telegraf';
import dotenv from 'dotenv';

dotenv.config();

const botToken = process.env.TELEGRAM_BOT_TOKEN;
const adminChatId = process.env.ADMIN_CHAT_ID;

export const bot = botToken ? new Telegraf(botToken) : null;

if (bot) {
  bot.launch().catch(err => console.error("Telegram Bot failed to launch:", err));
  console.log("Telegram Bot initialized");
} else {
  console.warn("TELEGRAM_BOT_TOKEN not provided, notifications disabled");
}

export async function notifyAdmin(message: string) {
  if (bot && adminChatId) {
    try {
      await bot.telegram.sendMessage(adminChatId, message, { parse_mode: 'HTML' });
    } catch (error) {
      console.error("Failed to notify admin via Telegram:", error);
    }
  }
}

export async function notifyAdminPhoto(
  imageBuffer: Buffer,
  filename: string,
  caption: string
): Promise<boolean> {
  if (!bot || !adminChatId) return false;
  try {
    // Telegram photo captions have a 1024-char limit; send full details as follow-up if longer
    const shortCaption = caption.length > 980 ? caption.slice(0, 977) + "..." : caption;
    await bot.telegram.sendPhoto(
      adminChatId,
      { source: imageBuffer, filename },
      { caption: shortCaption, parse_mode: 'HTML' }
    );
    if (caption.length > 980) {
      await bot.telegram.sendMessage(adminChatId, caption, { parse_mode: 'HTML' });
    }
    return true;
  } catch (error) {
    console.error("Failed to forward receipt photo to Telegram:", error);
    // Fallback to text alert so admin never misses an order
    try {
      await bot.telegram.sendMessage(adminChatId, caption, { parse_mode: 'HTML' });
    } catch (_) {}
    return false;
  }
}

export async function notifyReseller(telegramId: string, message: string) {
  if (bot && telegramId) {
    try {
      await bot.telegram.sendMessage(telegramId, message, { parse_mode: 'HTML' });
    } catch (error) {
      console.error("Failed to notify reseller via Telegram:", error);
    }
  }
}
