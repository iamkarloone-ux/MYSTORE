import express, { Request, Response, NextFunction } from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import cors from "cors";
import "express-async-errors";
import dotenv from "dotenv";
import { supabaseAdmin } from "./src/lib/supabase.ts";
import { notifyAdmin, notifyReseller } from "./src/lib/telegram.ts";
import { getAccountSession, uploadProfile } from "./src/lib/carx/network.ts";
import { autocompleteBattlePass } from "./src/lib/carx/battlepass.ts";
import * as modifiers from "./src/lib/carx/modifiers.ts";

dotenv.config();

const app = express();
const PORT = 3000;
const JWT_SECRET = process.env.JWT_SECRET || "default_secret";

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(cookieParser());
app.use(cors());

// --- Auth Middleware ---
const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  const token = req.cookies.token || req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ error: "Unauthorized" });

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as any;
    req.user = decoded;
    next();
  } catch (err) {
    res.status(401).json({ error: "Invalid token" });
  }
};

const isAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Forbidden" });
  next();
};

// --- Auth Routes ---
app.post("/api/auth/login", async (req, res) => {
  const { email, password, deviceId } = req.body;
  const { data: user, error } = await supabaseAdmin.from("users").select("*").eq("email", email).single();

  if (error || !user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "Invalid credentials" });
  }

  if (!user.is_active) {
    return res.status(403).json({ error: "Your account is pending admin approval. Please wait for an administrator to activate your account." });
  }

  if (user.role === 'reseller' && deviceId) {
    if (user.device_id) {
      if (user.device_id !== deviceId) {
        return res.status(403).json({ error: "Account is bound to another device. Contact admin to reset." });
      }
    } else {
      await supabaseAdmin.from("users").update({ device_id: deviceId }).eq("id", user.id);
    }
  }

  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: "24h" });
  res.cookie("token", token, { httpOnly: true });
  
  await notifyAdmin(`<b>Login Alert</b>\nUser: ${user.email}\nRole: ${user.role}\nTime: ${new Date().toISOString()}`);
  
  res.json({ token, user: { id: user.id, email: user.email, role: user.role } });
});

app.post("/api/auth/register", async (req, res) => {
  const { email, password, telegram_id } = req.body;
  
  // Check if user already exists
  const { data: existingUser } = await supabaseAdmin.from("users").select("id").eq("email", email).single();
  if (existingUser) return res.status(400).json({ error: "User already exists" });

  const password_hash = bcrypt.hashSync(password, 10);
  const id = crypto.randomUUID();

  // Check if caller is an admin
  let isAdminCaller = false;
  const token = req.cookies?.token || (req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.split(" ")[1] : null);
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      if (decoded?.role === "admin") {
        isAdminCaller = true;
      }
    } catch (_) {}
  }

  // Account active by default only if created by an admin
  const is_active = isAdminCaller;

  const { data, error } = await supabaseAdmin.from("users").insert([
    { id, email, password_hash, role: "reseller", telegram_id, is_active }
  ]).select().single();

  if (error) return res.status(400).json({ error: error.message });
  
  if (isAdminCaller) {
    await notifyAdmin(`<b>New Reseller Added by Admin</b>\nEmail: ${email}\nTime: ${new Date().toISOString()}`);
    const newToken = jwt.sign({ id: data.id, email: data.email, role: data.role }, JWT_SECRET, { expiresIn: "24h" });
    return res.json({ token: newToken, user: { id: data.id, email: data.email, role: data.role, is_active: true } });
  } else {
    await notifyAdmin(`<b>New Reseller Registration (Pending Approval)</b>\nEmail: ${email}\nTelegram ID: ${telegram_id || 'N/A'}\nTime: ${new Date().toISOString()}\n<i>Action required: Please approve this user in Admin Dashboard.</i>`);
    return res.json({ 
      pendingApproval: true,
      message: "Registration successful. Your account is pending admin approval before you can log in.",
      user: { id: data.id, email: data.email, role: data.role, is_active: false }
    });
  }
});

// --- Admin Routes ---
app.get("/api/admin/users", authenticate, isAdmin, async (req, res) => {
  const { data, error } = await supabaseAdmin.from("users").select("*");
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.delete("/api/admin/users/:id", authenticate, isAdmin, async (req, res) => {
  const userId = req.params.id;

  // Clear related records in tool_logs to prevent foreign key constraint violation
  const { error: logsError } = await supabaseAdmin.from("tool_logs").delete().eq("user_id", userId);
  if (logsError) {
    console.warn("Notice: Error clearing user tool_logs:", logsError.message);
  }

  // Clear created_by reference in profile_sets if created by this user
  const { error: setsError } = await supabaseAdmin.from("profile_sets").update({ created_by: null }).eq("created_by", userId);
  if (setsError) {
    console.warn("Notice: Error unlinking user profile_sets:", setsError.message);
  }

  const { error } = await supabaseAdmin.from("users").delete().eq("id", userId);
  if (error) return res.status(400).json({ error: error.message });
  res.json({ success: true });
});

app.delete("/api/admin/users/:id/reset-device", authenticate, isAdmin, async (req, res) => {
  const { error } = await supabaseAdmin.from("users")
    .update({ device_id: null })
    .eq("id", req.params.id);
  if (error) return res.status(400).json({ error: error.message });
  res.json({ success: true });
});

app.put("/api/admin/users/:id", authenticate, isAdmin, async (req, res) => {
  const { role, is_active, telegram_id } = req.body;
  const { data, error } = await supabaseAdmin.from("users").update({ role, is_active, telegram_id }).eq("id", req.params.id).select().single();
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.get("/api/admin/profile-sets", authenticate, async (req, res) => {
  const { data, error } = await supabaseAdmin.from("profile_sets").select("*");
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.delete("/api/admin/profile-sets/:id", authenticate, isAdmin, async (req, res) => {
  const { data: ps } = await supabaseAdmin.from("profile_sets").select("storage_path").eq("id", req.params.id).single();
  if (ps?.storage_path) {
    await supabaseAdmin.storage.from("profile-sets").remove([ps.storage_path]);
  }
  const { error } = await supabaseAdmin.from("profile_sets").delete().eq("id", req.params.id);
  if (error) return res.status(400).json({ error: error.message });
  res.json({ success: true });
});

app.post("/api/admin/profile-sets", authenticate, isAdmin, async (req, res) => {
  const { label, description, file_content } = req.body;
  const storage_path = `profile-sets/${label}_${Date.now()}.json`;

  const { error: uploadError } = await supabaseAdmin.storage.from("profile-sets").upload(storage_path, JSON.stringify(file_content));
  if (uploadError) return res.status(400).json({ error: uploadError.message });

  const { data, error } = await supabaseAdmin.from("profile_sets").insert([
    { label, storage_path, description, created_by: req.user.id }
  ]).select().single();

  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.get("/api/admin/cosmetics", authenticate, async (req, res) => {
  const { data, error } = await supabaseAdmin.from("cosmetics").select("*");
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.post("/api/admin/cosmetics", authenticate, isAdmin, async (req, res) => {
  const { category, key, name } = req.body;
  const { data, error } = await supabaseAdmin.from("cosmetics").insert([{ category, key, name, is_active: true }]).select().single();
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.post("/api/admin/cosmetics/bulk", authenticate, isAdmin, async (req, res) => {
  const { items } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Invalid items format" });
  }
  const { data, error } = await supabaseAdmin
    .from("cosmetics")
    .upsert(
      items.map(item => ({
        category: item.category,
        key: item.key,
        name: item.name || null,
        is_active: item.is_active !== false
      })),
      { onConflict: "key" }
    )
    .select();

  if (error) return res.status(400).json({ error: error.message });
  res.json({ count: data.length, items: data });
});

app.delete("/api/admin/cosmetics/:id", authenticate, isAdmin, async (req, res) => {
  const { error } = await supabaseAdmin.from("cosmetics").delete().eq("id", req.params.id);
  if (error) return res.status(400).json({ error: error.message });
  res.json({ success: true });
});

// --- Currency Presets Store & API Routes ---
const initialPresets = [
  { id: 'preset-1', label: '1,600,000 Silver & 1,750 Gold', name: '1,600,000 Silver & 1,750 Gold', silver: 1600000, gold: 1750, xp: 0, is_active: true, created_at: new Date().toISOString() },
  { id: 'preset-2', label: '2,500,000 Silver & 2,900 Gold', name: '2,500,000 Silver & 2,900 Gold', silver: 2500000, gold: 2900, xp: 0, is_active: true, created_at: new Date().toISOString() },
  { id: 'preset-3', label: '4,000,000 Silver & 4,000 Gold', name: '4,000,000 Silver & 4,000 Gold', silver: 4000000, gold: 4000, xp: 0, is_active: true, created_at: new Date().toISOString() },
  { id: 'preset-4', label: '6,000,000 Silver & 6,000 Gold', name: '6,000,000 Silver & 6,000 Gold', silver: 6000000, gold: 6000, xp: 0, is_active: true, created_at: new Date().toISOString() },
  { id: 'preset-5', label: '8,000,000 Silver & 8,000 Gold', name: '8,000,000 Silver & 8,000 Gold', silver: 8000000, gold: 8000, xp: 0, is_active: true, created_at: new Date().toISOString() },
  { id: 'preset-6', label: '10,000,000 Silver & 10,000 Gold', name: '10,000,000 Silver & 10,000 Gold', silver: 10000000, gold: 10000, xp: 0, is_active: true, created_at: new Date().toISOString() },
];

let localCurrencyPresets: any[] = [...initialPresets];

// Helpers to safely execute insert/update on currency_presets without crashing if is_active column is missing in Supabase
async function safeSupabaseInsertPreset(payload: any) {
  let { data, error } = await supabaseAdmin.from("currency_presets").insert([payload]).select().single();
  if (error && (error.message?.includes("is_active") || error.code === "PGRST204" || error.code === "42703")) {
    const { is_active, ...cleanPayload } = payload;
    const retry = await supabaseAdmin.from("currency_presets").insert([cleanPayload]).select().single();
    data = retry.data;
    error = retry.error;
  }
  return { data, error };
}

async function safeSupabaseUpdatePreset(id: string, payload: any) {
  let { data, error } = await supabaseAdmin.from("currency_presets").update(payload).eq("id", id).select().single();
  if (error && (error.message?.includes("is_active") || error.code === "PGRST204" || error.code === "42703")) {
    const { is_active, ...cleanPayload } = payload;
    const retry = await supabaseAdmin.from("currency_presets").update(cleanPayload).eq("id", id).select().single();
    data = retry.data;
    error = retry.error;
  }
  return { data, error };
}

// Get active presets (or all if admin/all=true)
app.get("/api/presets", authenticate, async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin.from("currency_presets").select("*").order("created_at", { ascending: false });
    if (!error && data && data.length > 0) {
      localCurrencyPresets = data.map(item => ({
        ...item,
        label: item.label || item.name || 'Untitled Preset',
        name: item.name || item.label || 'Untitled Preset',
        is_active: item.is_active !== false
      }));
    } else if (error) {
      console.warn("Supabase fetch presets error:", error.message);
    }
  } catch (e) {
    console.warn("Get presets exception:", e);
  }

  const showAll = req.query.all === "true" || req.user?.role === "admin";
  const result = showAll ? localCurrencyPresets : localCurrencyPresets.filter(p => p.is_active !== false);
  res.json(result);
});

// Create preset handler
const createPresetHandler = async (req: Request, res: Response) => {
  const { label, name, silver, gold, xp, is_active } = req.body;
  const presetName = (label || name || "").trim();
  if (!presetName) {
    return res.status(400).json({ error: "Preset label/name is required" });
  }

  const insertPayload = {
    label: presetName,
    silver: Number(silver) || 0,
    gold: Number(gold) || 0,
    xp: Number(xp) || 0,
    is_active: is_active !== false
  };

  try {
    const { data, error } = await safeSupabaseInsertPreset(insertPayload);

    if (!error && data) {
      const formatted = {
        ...data,
        label: data.label || data.name || presetName,
        name: data.name || data.label || presetName,
        is_active: is_active !== false
      };
      localCurrencyPresets = localCurrencyPresets.filter(p => p.id !== formatted.id);
      localCurrencyPresets.unshift(formatted);
      return res.json(formatted);
    } else if (error) {
      console.warn("Supabase insert preset error:", error.message);
    }
  } catch (e) {
    console.warn("Insert preset exception:", e);
  }

  const fallbackPreset = {
    id: `preset-${Date.now()}`,
    label: presetName,
    name: presetName,
    silver: Number(silver) || 0,
    gold: Number(gold) || 0,
    xp: Number(xp) || 0,
    is_active: is_active !== false,
    created_at: new Date().toISOString()
  };
  localCurrencyPresets.unshift(fallbackPreset);
  res.json(fallbackPreset);
};

app.post("/api/presets", authenticate, isAdmin, createPresetHandler);
app.post("/api/admin/presets", authenticate, isAdmin, createPresetHandler);

// Update preset handler
const updatePresetHandler = async (req: Request, res: Response) => {
  const { label, name, silver, gold, xp, is_active } = req.body;
  const presetName = label !== undefined ? label : name;
  const idx = localCurrencyPresets.findIndex(p => p.id === req.params.id);

  const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(req.params.id);

  if (isUuid) {
    try {
      const updatePayload: any = {};
      if (presetName !== undefined) updatePayload.label = String(presetName).trim();
      if (silver !== undefined) updatePayload.silver = Number(silver) || 0;
      if (gold !== undefined) updatePayload.gold = Number(gold) || 0;
      if (xp !== undefined) updatePayload.xp = Number(xp) || 0;
      if (is_active !== undefined) updatePayload.is_active = Boolean(is_active);

      const { data, error } = await safeSupabaseUpdatePreset(req.params.id, updatePayload);
      if (!error && data) {
        const formatted = {
          ...data,
          label: data.label || data.name || (presetName ? String(presetName).trim() : 'Preset'),
          name: data.name || data.label || (presetName ? String(presetName).trim() : 'Preset'),
          is_active: is_active !== undefined ? Boolean(is_active) : (data.is_active !== false)
        };
        if (idx !== -1) localCurrencyPresets[idx] = formatted;
        return res.json(formatted);
      } else if (error) {
        console.warn("Supabase update preset error:", error.message);
      }
    } catch (e) {
      console.warn("Update preset exception:", e);
    }
  } else {
    // Non-UUID ID (e.g., initial preset 'preset-1') -> insert as new row in Supabase
    try {
      const existing = idx !== -1 ? localCurrencyPresets[idx] : {};
      const newLabel = presetName !== undefined ? String(presetName).trim() : (existing.label || existing.name || 'Preset');
      const insertPayload = {
        label: newLabel,
        silver: silver !== undefined ? Number(silver) || 0 : (existing.silver || 0),
        gold: gold !== undefined ? Number(gold) || 0 : (existing.gold || 0),
        xp: xp !== undefined ? Number(xp) || 0 : (existing.xp || 0),
        is_active: is_active !== undefined ? Boolean(is_active) : (existing.is_active !== false)
      };

      const { data, error } = await safeSupabaseInsertPreset(insertPayload);
      if (!error && data) {
        const formatted = {
          ...data,
          label: data.label || data.name || newLabel,
          name: data.name || data.label || newLabel,
          is_active: is_active !== undefined ? Boolean(is_active) : true
        };
        if (idx !== -1) {
          localCurrencyPresets[idx] = formatted;
        } else {
          localCurrencyPresets.unshift(formatted);
        }
        return res.json(formatted);
      }
    } catch (e) {
      console.warn("Insert fallback preset exception:", e);
    }
  }

  const updatedLocal = {
    ...(idx !== -1 ? localCurrencyPresets[idx] : { id: req.params.id }),
    ...(presetName !== undefined && { label: String(presetName).trim(), name: String(presetName).trim() }),
    ...(silver !== undefined && { silver: Number(silver) || 0 }),
    ...(gold !== undefined && { gold: Number(gold) || 0 }),
    ...(xp !== undefined && { xp: Number(xp) || 0 }),
    ...(is_active !== undefined && { is_active: Boolean(is_active) })
  };

  if (idx !== -1) {
    localCurrencyPresets[idx] = updatedLocal;
  }

  res.json(updatedLocal);
};

app.put("/api/presets/:id", authenticate, isAdmin, updatePresetHandler);
app.put("/api/admin/presets/:id", authenticate, isAdmin, updatePresetHandler);

// Delete preset handler
const deletePresetHandler = async (req: Request, res: Response) => {
  localCurrencyPresets = localCurrencyPresets.filter(p => p.id !== req.params.id);
  const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(req.params.id);
  if (isUuid) {
    try {
      await supabaseAdmin.from("currency_presets").delete().eq("id", req.params.id);
    } catch (e) {
      // Ignore error
    }
  }
  res.json({ success: true });
};

app.delete("/api/presets/:id", authenticate, isAdmin, deletePresetHandler);
app.delete("/api/admin/presets/:id", authenticate, isAdmin, deletePresetHandler);

// --- Base Accounts Store & API Routes (with Supabase DB & Storage Synchronization) ---
let localBaseAccounts: any[] = [];

async function syncBaseAccountsToSupabaseStorage(accounts: any[]) {
  try {
    const jsonStr = JSON.stringify(accounts, null, 2);
    await supabaseAdmin.storage
      .from("profile-sets")
      .upload("system/base_accounts.json", jsonStr, {
        contentType: "application/json",
        upsert: true
      });
  } catch (e: any) {
    console.warn("[Supabase Storage] Notice: Could not sync base_accounts.json:", e?.message);
  }
}

async function loadBaseAccountsFromSupabase() {
  try {
    // 1. Try fetching from Supabase database table
    const { data: dbData, error: dbError } = await supabaseAdmin
      .from("base_accounts")
      .select("*")
      .order("created_at", { ascending: false });

    if (!dbError && dbData && dbData.length > 0) {
      localBaseAccounts = dbData;
      // Background sync to storage
      syncBaseAccountsToSupabaseStorage(dbData).catch(() => {});
      return localBaseAccounts;
    }

    // 2. If table query had error or was empty, check Supabase Storage backup
    const { data: storageFile, error: storageError } = await supabaseAdmin.storage
      .from("profile-sets")
      .download("system/base_accounts.json");

    if (!storageError && storageFile) {
      const text = await storageFile.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.length > 0) {
        localBaseAccounts = parsed;
        console.log(`[Supabase Storage] Restored ${parsed.length} base accounts from storage backup.`);
        return localBaseAccounts;
      }
    }
  } catch (e: any) {
    console.warn("[Base Accounts] Supabase load notice:", e?.message);
  }
  return localBaseAccounts;
}

// --- Total Wipe & Clone Created Accounts History Store & Sync ---
let localWipeCloneHistory: any[] = [];

async function syncWipeCloneHistoryToSupabaseStorage(history: any[]) {
  try {
    const jsonStr = JSON.stringify(history, null, 2);
    await supabaseAdmin.storage
      .from("profile-sets")
      .upload("system/wipe_clone_history.json", jsonStr, {
        contentType: "application/json",
        upsert: true
      });
  } catch (e: any) {
    console.warn("[Supabase Storage] Notice: Could not sync wipe_clone_history.json:", e?.message);
  }
}

async function loadWipeCloneHistoryFromSupabase() {
  try {
    // 1. Try fetching from Supabase database table
    const { data: dbData, error: dbError } = await supabaseAdmin
      .from("wipe_clone_history")
      .select("*")
      .order("created_at", { ascending: false });

    if (!dbError && dbData && dbData.length > 0) {
      localWipeCloneHistory = dbData;
      // Background sync to storage
      syncWipeCloneHistoryToSupabaseStorage(dbData).catch(() => {});
      return localWipeCloneHistory;
    }

    // 2. Fallback to Supabase Storage backup
    const { data: storageFile, error: storageError } = await supabaseAdmin.storage
      .from("profile-sets")
      .download("system/wipe_clone_history.json");

    if (!storageError && storageFile) {
      const text = await storageFile.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.length > 0) {
        localWipeCloneHistory = parsed;
        console.log(`[Supabase Storage] Restored ${parsed.length} wipe clone history records.`);
        return localWipeCloneHistory;
      }
    }
  } catch (e: any) {
    console.warn("[Wipe Clone History] Supabase load notice:", e?.message);
  }
  return localWipeCloneHistory;
}

async function saveWipeCloneHistoryEntry(entry: any) {
  try {
    const { data, error } = await supabaseAdmin
      .from("wipe_clone_history")
      .insert([entry])
      .select()
      .single();
    if (!error && data) {
      entry = data;
    }
  } catch (e: any) {
    console.warn("[Supabase DB] Note saving wipe_clone_history:", e?.message);
  }

  // Update in-memory
  localWipeCloneHistory = localWipeCloneHistory.filter(h => h.id !== entry.id);
  localWipeCloneHistory.unshift(entry);

  // Sync to Storage
  await syncWipeCloneHistoryToSupabaseStorage(localWipeCloneHistory);
  return entry;
}

// Initial loads on boot
loadBaseAccountsFromSupabase().catch(() => {});
loadWipeCloneHistoryFromSupabase().catch(() => {});

// Get Wipe & Clone Created Accounts History
app.get("/api/reseller/wipe-clone-history", authenticate, async (req, res) => {
  await loadWipeCloneHistoryFromSupabase();
  if (req.user?.role === 'admin') {
    return res.json(localWipeCloneHistory);
  }
  const userHistory = localWipeCloneHistory.filter(h => h.user_id === req.user?.id || h.user_email === req.user?.email);
  res.json(userHistory);
});

// Delete specific Wipe & Clone History Item
app.delete("/api/reseller/wipe-clone-history/:id", authenticate, async (req, res) => {
  const id = req.params.id;
  const item = localWipeCloneHistory.find(h => h.id === id);
  if (item && req.user?.role !== 'admin' && item.user_id !== req.user?.id && item.user_email !== req.user?.email) {
    return res.status(403).json({ error: "Unauthorized to delete this record" });
  }

  localWipeCloneHistory = localWipeCloneHistory.filter(h => h.id !== id);

  const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id);
  if (isUuid) {
    try {
      await supabaseAdmin.from("wipe_clone_history").delete().eq("id", id);
    } catch (_) {}
  }

  await syncWipeCloneHistoryToSupabaseStorage(localWipeCloneHistory);
  res.json({ success: true });
});

// Clear all Wipe & Clone History for current user
app.delete("/api/reseller/wipe-clone-history", authenticate, async (req, res) => {
  if (req.user?.role === 'admin') {
    localWipeCloneHistory = [];
    try {
      await supabaseAdmin.from("wipe_clone_history").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    } catch (_) {}
  } else {
    localWipeCloneHistory = localWipeCloneHistory.filter(h => h.user_id !== req.user?.id && h.user_email !== req.user?.email);
    try {
      await supabaseAdmin.from("wipe_clone_history").delete().eq("user_id", req.user?.id);
    } catch (_) {}
  }

  await syncWipeCloneHistoryToSupabaseStorage(localWipeCloneHistory);
  res.json({ success: true });
});

// Admin Get Base Accounts
app.get("/api/admin/base-accounts", authenticate, isAdmin, async (req, res) => {
  await loadBaseAccountsFromSupabase();
  res.json(localBaseAccounts);
});

// Reseller Get Active Base Accounts
app.get("/api/reseller/base-accounts", authenticate, async (req, res) => {
  await loadBaseAccountsFromSupabase();
  const activeOnly = localBaseAccounts.filter(a => a.is_active !== false);
  res.json(activeOnly);
});

// Admin Create Base Account
app.post("/api/admin/base-accounts", authenticate, isAdmin, async (req, res) => {
  const { label, email, password, description, is_active } = req.body;
  if (!label || !email || !password) {
    return res.status(400).json({ error: "Label, email, and password are required" });
  }

  const payload: any = {
    label: String(label).trim(),
    email: String(email).trim(),
    password: String(password).trim(),
    description: description ? String(description).trim() : "",
    is_active: is_active !== false
  };

  let savedRecord: any = null;

  // 1. Insert into Supabase table
  try {
    const { data, error } = await supabaseAdmin.from("base_accounts").insert([payload]).select().single();
    if (!error && data) {
      savedRecord = data;
    } else if (error) {
      console.warn("[Supabase] Insert base_accounts table warning:", error.message);
    }
  } catch (e: any) {
    console.warn("[Supabase] Insert base_accounts exception:", e.message);
  }

  if (!savedRecord) {
    savedRecord = {
      id: crypto.randomUUID(),
      ...payload,
      created_at: new Date().toISOString()
    };
  }

  // Update memory store
  localBaseAccounts = localBaseAccounts.filter(a => a.id !== savedRecord.id && a.email !== savedRecord.email);
  localBaseAccounts.unshift(savedRecord);

  // 2. Persist to Supabase Storage
  await syncBaseAccountsToSupabaseStorage(localBaseAccounts);

  res.json(savedRecord);
});

// Admin Update Base Account
app.put("/api/admin/base-accounts/:id", authenticate, isAdmin, async (req, res) => {
  const { label, email, password, description, is_active } = req.body;
  const id = req.params.id;

  const updatePayload: any = {};
  if (label !== undefined) updatePayload.label = String(label).trim();
  if (email !== undefined) updatePayload.email = String(email).trim();
  if (password !== undefined) updatePayload.password = String(password).trim();
  if (description !== undefined) updatePayload.description = String(description).trim();
  if (is_active !== undefined) updatePayload.is_active = Boolean(is_active);

  const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id);

  let updatedRecord: any = null;

  if (isUuid) {
    try {
      const { data, error } = await supabaseAdmin.from("base_accounts").update(updatePayload).eq("id", id).select().single();
      if (!error && data) {
        updatedRecord = data;
      }
    } catch (e: any) {
      console.warn("[Supabase] Update base_accounts exception:", e.message);
    }
  }

  const idx = localBaseAccounts.findIndex(a => a.id === id);
  if (idx !== -1) {
    localBaseAccounts[idx] = { ...localBaseAccounts[idx], ...updatePayload, ...(updatedRecord || {}) };
    updatedRecord = localBaseAccounts[idx];
  } else if (!updatedRecord) {
    return res.status(404).json({ error: "Base account not found" });
  }

  // Persist updated list to Supabase Storage
  await syncBaseAccountsToSupabaseStorage(localBaseAccounts);

  res.json(updatedRecord);
});

// Admin Delete Base Account
app.delete("/api/admin/base-accounts/:id", authenticate, isAdmin, async (req, res) => {
  const id = req.params.id;
  localBaseAccounts = localBaseAccounts.filter(a => a.id !== id);

  const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id);
  if (isUuid) {
    try {
      await supabaseAdmin.from("base_accounts").delete().eq("id", id);
    } catch (e) {
      // Ignore
    }
  }

  // Persist updated list to Supabase Storage
  await syncBaseAccountsToSupabaseStorage(localBaseAccounts);

  res.json({ success: true });
});

// Admin Test Base Account Connection (Verifies login against CarX server)
app.post("/api/admin/base-accounts/test", authenticate, isAdmin, async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: "Email and password are required" });

  try {
    const session = await getAccountSession(email, password, false);
    const prof = session.profile || {};
    const nickname = prof.profile?.name || prof.profile?.nickname || "Player";
    const soft = prof.resources?.soft?.amount || 0;
    const gold = prof.resources?.gold?.amount || 0;
    const carCount = prof.cars?.items ? Object.keys(prof.cars.items).length : 0;

    res.json({
      status: "success",
      message: `CarX Login Verified! Profile: "${nickname}", Soft: ${soft.toLocaleString()}, Gold: ${gold.toLocaleString()}, Vehicles: ${carCount}`,
      details: { nickname, soft, gold, carCount }
    });
  } catch (err: any) {
    res.status(400).json({ error: `Connection Test Failed: ${err.message}` });
  }
});




// --- Image Upload to Supabase Storage 'images' bucket ---
app.post("/api/admin/upload-image", authenticate, isAdmin, async (req, res) => {
  try {
    const { fileName, fileData, mimeType } = req.body;
    if (!fileData) return res.status(400).json({ error: "No file data provided." });

    let buffer: Buffer;
    let contentType = mimeType || 'image/jpeg';

    const matches = fileData.match(/^data:(.+);base64,(.+)$/);
    if (matches) {
      contentType = matches[1];
      buffer = Buffer.from(matches[2], 'base64');
    } else {
      buffer = Buffer.from(fileData, 'base64');
    }

    const cleanName = (fileName || `car_${Date.now()}.jpg`).replace(/[^a-zA-Z0-9_.-]/g, '_');
    const storagePath = `vehicles/${Date.now()}_${cleanName}`;

    const { error: uploadError } = await supabaseAdmin.storage
      .from("images")
      .upload(storagePath, buffer, {
        contentType,
        upsert: true
      });

    if (uploadError) {
      console.error("Supabase images storage upload error:", uploadError);
      return res.status(400).json({ error: uploadError.message });
    }

    const { data: publicUrlData } = supabaseAdmin.storage
      .from("images")
      .getPublicUrl(storagePath);

    const publicUrl = publicUrlData?.publicUrl || '';
    res.json({ url: publicUrl, path: storagePath });
  } catch (err: any) {
    console.error("Upload handler error:", err);
    res.status(500).json({ error: err.message || "Upload failed" });
  }
});

// --- Vehicle Metadata Routes with local fallback in case Supabase table isn't created yet ---
const localVehicleMetadata: Record<string, { desc_id: string; thumbnail_url: string; created_at: string }> = {};

app.get("/api/admin/vehicles", authenticate, isAdmin, async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin.from("vehicle_metadata").select("*");
    if (error) {
      // Return local fallback gracefully when table is not in schema cache yet
      return res.json(Object.values(localVehicleMetadata));
    }
    data?.forEach(item => {
      localVehicleMetadata[item.desc_id.toLowerCase()] = item;
    });
    res.json(data || []);
  } catch (err) {
    res.json(Object.values(localVehicleMetadata));
  }
});

app.post("/api/admin/vehicles", authenticate, isAdmin, async (req, res) => {
  const { desc_id, thumbnail_url } = req.body;
  const key = (desc_id || "").trim();
  if (!key) return res.status(400).json({ error: "Vehicle ID is required." });

  const record = { desc_id: key, thumbnail_url, created_at: new Date().toISOString() };
  localVehicleMetadata[key.toLowerCase()] = record;

  try {
    const { data, error } = await supabaseAdmin.from("vehicle_metadata").upsert({ desc_id: key, thumbnail_url }).select().single();
    if (error) {
      return res.json(record);
    }
    res.json(data);
  } catch (err) {
    res.json(record);
  }
});

app.delete("/api/admin/vehicles/:desc_id", authenticate, isAdmin, async (req, res) => {
  const key = (req.params.desc_id || "").toLowerCase();
  delete localVehicleMetadata[key];
  try {
    const { error } = await supabaseAdmin.from("vehicle_metadata").delete().eq("desc_id", req.params.desc_id);
    if (error) {
      console.warn("Supabase vehicle_metadata delete warning:", error.message);
    }
  } catch (err) {
    // Ignore error
  }
  res.json({ success: true });
});

app.get("/api/admin/logs", authenticate, isAdmin, async (req, res) => {
  const { data, error } = await supabaseAdmin.from("tool_logs").select("*, users(email)").order("created_at", { ascending: false });
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

// --- Reseller Routes ---
const carNamesMap: Record<string, string> = {
  "toyotasupra2020": "Toyota Supra (2020)",
  "datsun620": "Datsun 620",
  "skyliner35": "Nissan Skyline R35 GT-R",
  "ferrarif40": "Ferrari F40",
  "skyliner32": "Nissan Skyline R32 GT-R",
  "nissansilvias14": "Nissan Silvia S14",
  "nissansilvias13": "Nissan Silvia S13",
  "silvias15": "Nissan Silvia S15",
  "toyotamark2_100": "Toyota Mark II JZX100",
  "toyotacresta100": "Toyota Cresta JZX100",
  "mazdarx7": "Mazda RX-7",
  "corvettec7": "Chevrolet Corvette C7",
  "hondas2000": "Honda S2000",
  "skyliner34": "Nissan Skyline R34 GT-R",
  "toyotasuprarz": "Toyota Supra RZ",
  "nissan400z": "Nissan 400Z",
  "nissanskyliner33vspec": "Nissan Skyline R33 GT-R V-Spec",
  "mitsubishieclipse99": "Mitsubishi Eclipse (1999)",
  "nissans30z": "Nissan Fairlady Z S30",
  "toyotagt86": "Toyota GT86",
  "mustangs197": "Ford Mustang S197",
  "lamborghinievo": "Lamborghini Huracán Evo",
  "toyotagr86": "Toyota GR86",
  "charger": "Dodge Charger",
  "hondacivictr2020": "Honda Civic Type R (2020)",
  "auditt": "Audi TT",
  "dodgecharger2020": "Dodge Charger (2020)",
  "nissan350z": "Nissan 350Z",
  "mustangrtx": "Ford Mustang RTX",
  "chevroletcamaro2016": "Chevrolet Camaro (2016)",
  "bmwm6e24": "BMW M6 (E24)",
  "mitsubishievo6": "Mitsubishi Lancer Evolution VI",
  "mclaren720s": "McLaren 720S",
  "viper": "Dodge Viper",
  "lamborghinimurcielago": "Lamborghini Murciélago",
  "corvettec3": "Chevrolet Corvette C3",
  "mclarenf1": "McLaren F1",
  "mustang650": "Ford Mustang (S650)",
  "bmwe46m3": "BMW E46 M3",
  "nissan370z": "Nissan 370Z",
  "nissanskyline2000gtx": "Nissan Skyline 2000GT-X"
};

app.get("/api/reseller/profile-sets/:label/cars", authenticate, async (req, res) => {
  const { label } = req.params;
  try {
    const { data: set } = await supabaseAdmin.from("profile_sets").select("*").eq("label", label).single();
    if (!set) return res.status(404).json({ error: "Profile set not found" });

    const { data: fileData, error: fileError } = await supabaseAdmin.storage.from("profile-sets").download(set.storage_path);
    if (fileError) return res.status(400).json({ error: "Failed to download profile set" });
    const sourceProfile = JSON.parse(await fileData.text()); 

    const carsDict = sourceProfile.cars?.items || {};
    
    // Fetch all vehicle metadata to map thumbnails
    const thumbMap: Record<string, string> = {};
    Object.values(localVehicleMetadata).forEach(m => {
      if (m.desc_id && m.thumbnail_url) {
        thumbMap[m.desc_id.toLowerCase()] = m.thumbnail_url;
      }
    });

    try {
      const { data: metaList, error: metaError } = await supabaseAdmin.from("vehicle_metadata").select("*");
      if (!metaError && metaList) {
        metaList.forEach(m => {
          if (m.desc_id && m.thumbnail_url) {
            thumbMap[m.desc_id.toLowerCase()] = m.thumbnail_url;
            localVehicleMetadata[m.desc_id.toLowerCase()] = m;
          }
        });
      }
    } catch (e) {
      // Ignore DB schema error gracefully
    }

    const carsList = Object.keys(carsDict).map(key => {
      const car = carsDict[key];
      const descId = car.__desc_id || "";
      const mappedName = carNamesMap[descId.toLowerCase()] || "";
      let displayName = car.name || car.custom_name || mappedName;
      if (!displayName) {
        const base = descId || key;
        displayName = base.replace('car_', '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      }

      // Extract basic specs/stages
      const tuning = car.tuning?.cells || {};
      const getStage = (cellIdx: string, partPrefix: string) => {
        const cell = tuning[cellIdx];
        if (!cell?.stack?._lv?.value?.cells) return "Stock";
        const parts = cell.stack._lv.value.cells;
        let maxStage = 0;
        Object.values(parts).forEach((p: any) => {
          const id = p.stack?.id || "";
          const match = id.match(new RegExp(`${partPrefix}_(\\d+)`));
          if (match) maxStage = Math.max(maxStage, parseInt(match[1]));
        });
        return maxStage > 0 ? `Stage ${maxStage}` : "Stock";
      };

      const profileSpecificKey = `${label}:${key}`.toLowerCase();
      const globalSeedKey = key.toLowerCase();
      const modelKey = descId.toLowerCase();

      return {
        key: key,
        id: car.id || key,
        name: displayName,
        descId: descId,
        thumbnail: thumbMap[profileSpecificKey] || thumbMap[globalSeedKey] || thumbMap[modelKey] || null,
        specs: {
          engine: getStage("0", "engine"),
          body: getStage("1", "body"),
          transmission: getStage("2", "transmission"),
          suspension: getStage("3", "suspension")
        }
      };
    });

    res.json({ cars: carsList });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/reseller/snapshot", authenticate, async (req, res) => {
  const { email, password } = req.body;
  try {
    const session = await getAccountSession(email, password);
    const profile = session.profile;
    
    // Extract meaningful stats from the JSON blob
    const rawCars = profile.cars?.items || {};
    const carsList = Object.entries(rawCars).map(([id, carObj]: [string, any]) => ({
      id,
      descId: carObj?.__desc_id || 'Unknown Vehicle'
    }));

    const resData = {
      nickname: profile.profile?.nickname || "Unknown",
      level: profile.resources?.experience?.award_index || 0,
      silver: profile.resources?.soft?.amount || 0,
      gold: profile.resources?.hard?.amount || 0,
      xp: profile.resources?.experience?.amount || 0,
      cars: Object.keys(rawCars).length,
      carsList,
      apartments: Object.keys(profile.real_estates || {}).filter(k => profile.real_estates[k].is_bought).length,
      maps: Object.keys(profile.game_world_parts || {}).filter(k => profile.game_world_parts[k].unlocked).join(", "),
      distance: `${((profile.statistics?.statistic_total_distance?.amount || 0) / 1000).toFixed(2)} km`,
      maxSpeed: `${(profile.statistics?.statistic_max_speed?.amount || 0).toFixed(2)} km/h`,
      playTime: `${((profile.statistics?.statistic_playing_time?.amount || 0) / 3600).toFixed(1)} hours`
    };
    
    res.json(resData);
  } catch (err: any) {
    res.status(500).json({ error: "Failed to fetch cloud snapshot: " + err.message });
  }
});

app.post("/api/reseller/execute", authenticate, async (req, res) => {
  const { action, profile_set_label, target, parameters } = req.body;
  
  // 1. Log Start
  const { data: log, error: logError } = await supabaseAdmin.from("tool_logs").insert([
    { user_id: req.user.id, action, profile_set_label, target_type: target.type, target_identifier: target.email || "local", status: "started" }
  ]).select().single();

  try {
    // 2. Load Profile Set
    const { data: set } = await supabaseAdmin.from("profile_sets").select("*").eq("label", profile_set_label).single();
    if (!set) throw new Error("Profile set not found");

    const { data: fileData, error: fileError } = await supabaseAdmin.storage.from("profile-sets").download(set.storage_path);
    if (fileError) throw new Error("Failed to download profile set");
    const sourceProfile = JSON.parse(await fileData.text()); 

    // 3. Prepare Target
    let targetProfile, container, headers;
    if (target.type === "cloud") {
      const autoRegister = (action === "wipe_and_clone" || action === "total_wipe_clone");
      const session = await getAccountSession(target.email, target.password, autoRegister);
      targetProfile = session.profile;
      container = session.container;
      headers = session.headers;
    } else {
      throw new Error("Local file injection not implemented in web version");
    }

    // 4. Execute Action
    let message = "Action completed";
    switch (action) {
      case "wipe_and_clone":
      case "total_wipe_clone": {
        targetProfile = modifiers.wipeAndReplaceProfile(sourceProfile, targetProfile);
        message = `Total wipe & clone complete! Successfully cloned "${profile_set_label}" dataset to target account.`;
        break;
      }
      case "car_injector":
        if (!targetProfile.cars) targetProfile.cars = { items: {} };
        if (!targetProfile.cars.items) targetProfile.cars.items = {};
        if (!targetProfile.car_models) targetProfile.car_models = { keys: [], values: [] };
        if (!targetProfile.car_models.keys) targetProfile.car_models.keys = [];
        if (!targetProfile.car_models.values) targetProfile.car_models.values = [];

        let nextId = 1000;
        if (targetProfile.cars.items) {
          const ids = Object.keys(targetProfile.cars.items).map(Number).filter(n => !isNaN(n));
          if (ids.length > 0) {
            nextId = Math.max(...ids) + 1;
          }
        }

        const addCar = (carObj: any, modelKey: string) => {
          targetProfile.cars.items[String(nextId)] = JSON.parse(JSON.stringify(carObj));
          nextId++;
          
          const existingIndex = targetProfile.car_models.keys.indexOf(modelKey);
          if (existingIndex === -1) {
            targetProfile.car_models.keys.push(modelKey);
            targetProfile.car_models.values.push(1);
          } else {
            targetProfile.car_models.values[existingIndex] = 1;
          }
        };

        if (parameters.inject_all) {
          if (sourceProfile.cars?.items) {
            for (const [key, carObj] of Object.entries(sourceProfile.cars.items)) {
              const modelKey = (carObj as any).__desc_id || 'unknown';
              addCar(carObj, modelKey);
            }
          }
        } else if (parameters.selected_cars && Array.isArray(parameters.selected_cars)) {
          const selectedCars = parameters.selected_cars;
          for (const carKey of selectedCars) {
            if (sourceProfile.cars?.items?.[carKey]) {
              const carObj = sourceProfile.cars.items[carKey];
              const modelKey = (carObj as any).__desc_id || 'unknown';
              addCar(carObj, modelKey);
            }
          }
        }

        const validCarIds = Object.keys(targetProfile.cars.items);
        const currentCar = String(targetProfile.current_car_id || "");
        if (validCarIds.length > 0 && (!currentCar || !validCarIds.includes(currentCar))) {
          targetProfile.current_car_id = String(validCarIds[0]);
        }

        if (parameters.max_out) {
          for (const carId in targetProfile.cars.items) {
            modifiers.maxOutCar(targetProfile.cars.items[carId]);
          }
        }
        message = "Cars injected successfully";
        break;
      case "currency_edit":
        modifiers.updateResources(targetProfile, parameters.silver, parameters.gold, parameters.xp);
        message = "Resources updated successfully";
        break;
      case "plate_unlocker": {
        const { data: plates } = await supabaseAdmin.from("cosmetics").select("key").eq("is_active", true).eq("category", "plate");
        modifiers.unlockCosmetics(targetProfile, plates?.map(c => c.key) || []);
        message = "Number Plates unlocked successfully";
        break;
      }
      case "avatar_banner_frame_unlocker": {
        const { data: items } = await supabaseAdmin.from("cosmetics").select("key").eq("is_active", true).in("category", ["avatar", "banner", "frame"]);
        modifiers.unlockCosmetics(targetProfile, items?.map(c => c.key) || []);
        message = "Avatars, Banners, and Frames unlocked successfully";
        break;
      }
      case "emoji_unlocker": {
        const { data: emojis } = await supabaseAdmin.from("cosmetics").select("key").eq("is_active", true).eq("category", "emoji");
        modifiers.unlockCosmetics(targetProfile, emojis?.map(c => c.key) || []);
        message = "Emojis unlocked successfully";
        break;
      }
      case "map_unlocker":
        modifiers.unlockMaps(targetProfile);
        modifiers.unlockApartments(targetProfile);
        modifiers.unlockLocations(targetProfile);
        message = "All maps, locations and apartments unlocked successfully";
        break;
      case "inventory_injector":
        modifiers.injectEliteInventory(targetProfile);
        message = "Inventory items injected successfully";
        break;
      case "cooldown_bypass":
        modifiers.resetDeliveryCooldowns(targetProfile);
        message = "Cooldowns bypassed successfully";
        break;
      case "statistics_edit":
        modifiers.editStatistics(targetProfile, parameters.distance, parameters.max_speed, parameters.playing_time);
        message = "Statistics updated successfully";
        break;
      case "battle_pass": {
        const bpRes = await autocompleteBattlePass(headers);
        message = bpRes.message;
        break;
      }
      case "nomaps_bug_fixer":
      case "profile_nomaps_fixer":
      case "ProfileNomapsBugFixerTool":
      case "profile_repair": {
        const repairRes = modifiers.repairProfileAndNoMapsBug(targetProfile);
        if (!repairRes.wasRepaired || repairRes.actionsTaken.length === 0) {
          message = "No profile or map integrity issues detected. Profile is healthy!";
        } else {
          const actionSummary = repairRes.actionsTaken.slice(0, 8).join("; ");
          const moreText = repairRes.actionsTaken.length > 8 ? ` (+${repairRes.actionsTaken.length - 8} more repairs)` : "";
          message = `Full profile & no-maps bug repair completed! Actions: [${actionSummary}${moreText}]`;
        }
        break;
      }
      case "part_remover":
      case "car_part_remover": {
        const { car_id, part_keys } = parameters || {};
        const removeRes = modifiers.removeCarStylingParts(targetProfile, car_id, part_keys);
        if (removeRes.removedCount === 0) {
          message = "No custom styling parts were found to remove.";
        } else {
          message = `Successfully stripped ${removeRes.removedCount} styling part(s) across ${removeRes.carsModifiedCount} vehicle(s)!`;
        }
        break;
      }
      default:
        throw new Error("Unknown tool action");
    }

    // 5. Upload Modified Profile
    console.log(`Cars before upload: ${Object.keys(targetProfile.cars?.items || {}).length}`); await uploadProfile(targetProfile, container, headers);

    // 6. Update Log & Notify
    await supabaseAdmin.from("tool_logs").update({ status: "success", message }).eq("id", log.id);
    
    const softAmount = targetProfile?.resources?.soft?.amount || 0;
    const hardAmount = targetProfile?.resources?.hard?.amount || 0;

    let currencyInfo = `\nSilver Balance: ${softAmount.toLocaleString()}\nGold Balance: ${hardAmount.toLocaleString()}`;
    if (action === "currency_edit") {
      const silverUsed = Number(parameters?.silver || 0);
      const goldUsed = Number(parameters?.gold || 0);
      currencyInfo = `\nSilver Used/Added: ${silverUsed.toLocaleString()}\nGold Used/Added: ${goldUsed.toLocaleString()}\nTarget New Balance: ${softAmount.toLocaleString()} Silver | ${hardAmount.toLocaleString()} Gold`;
    }

    const notifyMsg = `<b>Tool Executed</b>\nUser: ${req.user.email}\nAction: ${action}\nTarget: ${target.email}${currencyInfo}\nStatus: Success`;
    await notifyAdmin(notifyMsg);
    
    const { data: user } = await supabaseAdmin.from("users").select("telegram_id").eq("id", req.user.id).single();
    if (user?.telegram_id) await notifyReseller(user.telegram_id, notifyMsg);

    res.json({ status: "success", message });
  } catch (err: any) {
    await supabaseAdmin.from("tool_logs").update({ status: "error", message: err.message }).eq("id", log.id);
    await notifyAdmin(`<b>Tool Failed</b>\nUser: ${req.user.email}\nAction: ${action}\nError: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/reseller/wipe-clone", authenticate, async (req, res) => {
  const { base_account_id, source_email, source_password, profile_set_label, email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: "Target account email and password are required" });

  let sourceProfile: any = null;
  let sourceIdentifier = "";

  // 1. Resolve Base Source Account or Profile Set
  let baseAcc: any = null;
  if (base_account_id) {
    baseAcc = localBaseAccounts.find(a => a.id === base_account_id);
    if (!baseAcc) {
      const reloaded = await loadBaseAccountsFromSupabase();
      baseAcc = reloaded.find(a => a.id === base_account_id);
    }
    if (!baseAcc) {
      try {
        const { data } = await supabaseAdmin.from("base_accounts").select("*").eq("id", base_account_id).single();
        if (data) baseAcc = data;
      } catch (_) {}
    }
  }

  const srcEmailToUse = baseAcc?.email || source_email;
  const srcPasswordToUse = baseAcc?.password || source_password;

  if (srcEmailToUse && srcPasswordToUse) {
    sourceIdentifier = baseAcc?.label ? `Base Account: ${baseAcc.label}` : `Base Account: ${srcEmailToUse}`;
  } else if (profile_set_label) {
    sourceIdentifier = `Profile Set: ${profile_set_label}`;
  } else {
    return res.status(400).json({ error: "Please select an Admin Base Source Account or a Profile Set" });
  }

  const historyId = crypto.randomUUID();
  const historyRecord: any = {
    id: historyId,
    user_id: req.user.id,
    user_email: req.user.email,
    email: String(email).trim(),
    password: String(password).trim(),
    source_identifier: sourceIdentifier,
    status: "started",
    created_at: new Date().toISOString()
  };

  const { data: log } = await supabaseAdmin.from("tool_logs").insert([
    { user_id: req.user.id, action: "wipe_and_clone", profile_set_label: sourceIdentifier, target_type: "cloud", target_identifier: email, status: "started" }
  ]).select().single();

  try {
    if (srcEmailToUse && srcPasswordToUse) {
      console.log(`[Wipe & Clone] Option 3 Direct Clone from Source Base Account ${srcEmailToUse}...`);
      const srcSession = await getAccountSession(srcEmailToUse, srcPasswordToUse, false);
      if (!srcSession.profile) throw new Error("Could not retrieve profile from Source Base Account.");
      sourceProfile = srcSession.profile;
    } else {
      console.log(`[Wipe & Clone] Option 2 File Set Clone from Profile Set ${profile_set_label}...`);
      const { data: set } = await supabaseAdmin.from("profile_sets").select("*").eq("label", profile_set_label).single();
      if (!set) throw new Error("Profile set not found in vault");

      const { data: fileData, error: fileError } = await supabaseAdmin.storage.from("profile-sets").download(set.storage_path);
      if (fileError) throw new Error("Failed to download profile set from storage");
      sourceProfile = JSON.parse(await fileData.text());
    }

    // Fetch target session (auto-registering on CarX server if not registered)
    console.log(`[Wipe & Clone] Logging into/registering Target Client Account ${email}...`);
    const session = await getAccountSession(email, password, true);
    const clonedProfile = modifiers.wipeAndReplaceProfile(sourceProfile, session.profile);

    console.log(`[Wipe & Clone] Uploading cloned profile dataset to Target Account...`);
    await uploadProfile(clonedProfile, session.container, session.headers);

    const message = `Total wipe & clone complete! Replaced target account profile using [${sourceIdentifier}].`;
    if (log?.id) {
      await supabaseAdmin.from("tool_logs").update({ status: "success", message }).eq("id", log.id);
    }

    // Update & Save to Created Accounts History
    historyRecord.status = "success";
    historyRecord.message = message;
    await saveWipeCloneHistoryEntry(historyRecord);

    const notifyMsg = `<b>Total Wipe & Clone Executed</b>\nUser: ${req.user.email}\nTarget Email: ${email}\nSource: ${sourceIdentifier}\nStatus: Success`;
    await notifyAdmin(notifyMsg);
    
    const { data: user } = await supabaseAdmin.from("users").select("telegram_id").eq("id", req.user.id).single();
    if (user?.telegram_id) await notifyReseller(user.telegram_id, notifyMsg);

    res.json({ status: "success", message, history_entry: historyRecord });
  } catch (err: any) {
    if (log?.id) {
      await supabaseAdmin.from("tool_logs").update({ status: "error", message: err.message }).eq("id", log.id);
    }

    historyRecord.status = "error";
    historyRecord.message = err.message;
    await saveWipeCloneHistoryEntry(historyRecord);

    await notifyAdmin(`<b>Total Wipe & Clone Failed</b>\nUser: ${req.user.email}\nTarget: ${email}\nError: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/reseller/logs", authenticate, async (req, res) => {
  const { data, error } = await supabaseAdmin.from("tool_logs").select("*").eq("user_id", req.user.id).order("created_at", { ascending: false });
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

// --- Vite Middleware ---
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => res.sendFile(path.join(distPath, "index.html")));
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        role: string;
      };
    }
  }
}
