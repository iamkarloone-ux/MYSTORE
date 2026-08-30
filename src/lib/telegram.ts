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

export async function notifyReseller(telegramId: string, message: string) {
  if (bot && telegramId) {
    try {
      await bot.telegram.sendMessage(telegramId, message, { parse_mode: 'HTML' });
    } catch (error) {
      console.error("Failed to notify reseller via Telegram:", error);
    }
  }
}
