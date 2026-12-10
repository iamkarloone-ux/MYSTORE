import express, { Request, Response, NextFunction } from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import cors from "cors";
import "express-async-errors";
import dotenv from "dotenv";
import crypto from "crypto";
import { supabaseAdmin } from "./src/lib/supabase.ts";
import { notifyAdmin, notifyAdminPhoto, notifyReseller } from "./src/lib/telegram.ts";
import {
  verifyPaymentReceiptWithOpenRouter,
  ReceiptVerificationResult,
  DEFAULT_OPENROUTER_FALLBACK_MODELS,
} from "./src/lib/openrouterReceiptVerifier.ts";
import { getAccountSession, uploadProfile, recreateAndRestoreAccount, pushPartUpdate, fetchCarsStorage, pushAccountCars } from "./src/lib/carx/network.ts";
import { autocompleteBattlePass } from "./src/lib/carx/battlepass.ts";
import * as modifiers from "./src/lib/carx/modifiers.ts";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "default_secret";

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(cookieParser());
app.use(cors());
app.use("/assets/store/uploads", express.static(path.join(process.cwd(), "public", "assets", "store", "uploads")));

// --- Auth Middleware ---
const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.split(" ")[1] : null;
  const token = authHeader || req.cookies.token;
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

const LEGACY_PREMIUM_CARS_LABELS = ["carx premium cars updated", "carx_premium_cars_updated"];
const DELETED_DEFAULT_SETS_MARKER = "system/deleted_default_sets.json";
const DEFAULT_PROFILE_SET_ASSETS = [
  {
    label: "fb_firstsetsp1",
    assetPath: path.join(process.cwd(), "public", "assets", "aistudio", "fb_firstsetsp1_1b347af2.json"),
    storagePath: "profile-sets/fb_firstsetsp1.json",
  },
  {
    label: "fb_secondsetsp1",
    assetPath: path.join(process.cwd(), "public", "assets", "aistudio", "fb_secondsetsp1_44be40f0.json"),
    storagePath: "profile-sets/fb_secondsetsp1.json",
  },
  {
    label: "fb_thirdsetsp1",
    assetPath: path.join(process.cwd(), "public", "assets", "aistudio", "fb_thirdsetsp1_95c3acd3.json"),
    storagePath: "profile-sets/fb_thirdsetsp1.json",
  },
  {
    label: "fb_fourthsetsp1",
    assetPath: path.join(process.cwd(), "public", "assets", "aistudio", "fb_fourthsetsp1_c30a58a7.json"),
    storagePath: "profile-sets/fb_fourthsetsp1.json",
  },
];

let catalogSyncPromise: Promise<void> | null = null;
let catalogSynced = false;
let cachedFallbackCatalogCars: Record<string, any> | null = null;

function loadDefaultProfileSetAsset(label: string): any | null {
  const match = DEFAULT_PROFILE_SET_ASSETS.find((item) => item.label === label);
  if (!match || !fs.existsSync(match.assetPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(match.assetPath, "utf-8"));
  } catch (_) {
    return null;
  }
}

function getFallbackCatalogCars(): Record<string, any> | null {
  if (!cachedFallbackCatalogCars) {
    const merged: Record<string, any> = {};
    for (const item of DEFAULT_PROFILE_SET_ASSETS) {
      if (!fs.existsSync(item.assetPath)) continue;
      try {
        const db = JSON.parse(fs.readFileSync(item.assetPath, "utf-8"));
        const cars = db?.cars || {};
        for (const [key, entry] of Object.entries<any>(cars)) {
          if (!entry || typeof entry !== "object") continue;
          if (!merged[key]) merged[key] = entry;
          const model = String(entry.model || entry.body?.__desc_id || "").trim();
          if (model && !merged[model]) {
            merged[model] = entry;
          }
        }
      } catch (_) {}
    }
    cachedFallbackCatalogCars = merged;
  }
  return cachedFallbackCatalogCars;
}

async function loadDeletedDefaultSetLabels(): Promise<Set<string>> {
  try {
    const { data, error } = await supabaseAdmin.storage
      .from("profile-sets")
      .download(DELETED_DEFAULT_SETS_MARKER);
    if (!error && data) {
      const parsed = JSON.parse(await data.text());
      if (Array.isArray(parsed)) {
        return new Set(parsed.map((x) => String(x)));
      }
    }
  } catch (_) {}
  return new Set<string>();
}

async function saveDeletedDefaultSetLabels(labels: Set<string>): Promise<void> {
  await supabaseAdmin.storage
    .from("profile-sets")
    .upload(DELETED_DEFAULT_SETS_MARKER, JSON.stringify(Array.from(labels)), {
      contentType: "application/json",
      upsert: true,
    });
}

async function removeStorageFolder(folder: string): Promise<number> {
  let removedCount = 0;
  try {
    const { data: items } = await supabaseAdmin.storage.from("profile-sets").list(folder, { limit: 1000 });
    const paths = (items || [])
      .filter((f) => f.name && f.id !== null)
      .map((f) => `${folder}/${f.name}`);
    for (let i = 0; i < paths.length; i += 50) {
      const batch = paths.slice(i, i + 50);
      await supabaseAdmin.storage.from("profile-sets").remove(batch);
      removedCount += batch.length;
    }
  } catch (_) {}
  return removedCount;
}

async function syncDefaultProfileSetsCatalog(): Promise<void> {
  try {
    const { data: buckets } = await supabaseAdmin.storage.listBuckets();
    if (buckets && !buckets.some((b) => b.name === "profile-sets")) {
      await supabaseAdmin.storage.createBucket("profile-sets", { public: false });
    }
  } catch (e: any) {
    console.warn("[CatalogSync] Bucket check notice:", e?.message);
  }

  // Always remove the deprecated 'carx premium cars updated' rows & storage folders if present
  const { data: existingSets } = await supabaseAdmin.from("profile_sets").select("*");
  const legacyRows = (existingSets || []).filter((s) =>
    LEGACY_PREMIUM_CARS_LABELS.includes(String(s.label || "").trim().toLowerCase())
  );
  if (legacyRows.length > 0) {
    for (const s of legacyRows) {
      if (s.storage_path && !String(s.storage_path).startsWith("backups/") && !String(s.storage_path).startsWith("system/")) {
        await supabaseAdmin.storage.from("profile-sets").remove([s.storage_path]).catch(() => {});
      }
      await supabaseAdmin.from("profile_sets").delete().eq("id", s.id);
    }
    console.log(`[CatalogSync] Deleted ${legacyRows.length} legacy premium cars profile_sets row(s).`);
  }

  for (const legacyFolder of LEGACY_PREMIUM_CARS_LABELS) {
    const removed = await removeStorageFolder(legacyFolder);
    if (removed > 0) {
      console.log(`[CatalogSync] Removed ${removed} legacy storage file(s) from '${legacyFolder}/'.`);
    }
  }

  // Clean up old one-time marker if still present
  await supabaseAdmin.storage.from("profile-sets").remove(["system/fb_sets_seeded_v1.json"]).catch(() => {});

  const deletedLabels = await loadDeletedDefaultSetLabels();
  const { data: currentRows } = await supabaseAdmin.from("profile_sets").select("id, label, storage_path");
  const existingByLabel = new Map<string, any>(
    (currentRows || []).map((r) => [String(r.label), r])
  );

  const storageFiles = new Set<string>();
  try {
    const { data: listed } = await supabaseAdmin.storage.from("profile-sets").list("profile-sets", { limit: 1000 });
    for (const f of listed || []) {
      if (f.name && f.id !== null) storageFiles.add(f.name);
    }
  } catch (_) {}

  for (const item of DEFAULT_PROFILE_SET_ASSETS) {
    if (deletedLabels.has(item.label)) continue;
    if (!fs.existsSync(item.assetPath)) {
      console.warn("[CatalogSync] Asset not found:", item.assetPath);
      continue;
    }

    const existing = existingByLabel.get(item.label);
    const expectedFilename = path.basename(item.storagePath);
    const hasRow = Boolean(existing && existing.storage_path === item.storagePath);
    const hasFile = storageFiles.has(expectedFilename);

    if (hasRow && hasFile) continue;

    const rawText = fs.readFileSync(item.assetPath, "utf-8");
    const parsed = JSON.parse(rawText);
    const carCount = Object.keys(parsed?.cars || {}).length;
    const sourceAcc = parsed?.source_account ? ` | Source: ${parsed.source_account}` : "";
    const description = `CarX Street 1.25.0 Profile Set (${carCount} Vehicles${sourceAcc})`;

    if (!hasFile) {
      const { error: upErr } = await supabaseAdmin.storage
        .from("profile-sets")
        .upload(item.storagePath, rawText, { contentType: "application/json", upsert: true });
      if (upErr) {
        throw new Error(`Failed uploading ${item.storagePath}: ${upErr.message}`);
      }
    }

    if (existing) {
      await supabaseAdmin
        .from("profile_sets")
        .update({ storage_path: item.storagePath, description })
        .eq("id", existing.id);
    } else {
      const { error: insertErr } = await supabaseAdmin
        .from("profile_sets")
        .insert([{ label: item.label, storage_path: item.storagePath, description }]);
      if (insertErr) {
        throw new Error(`Failed registering profile set '${item.label}': ${insertErr.message}`);
      }
    }
    console.log(`[CatalogSync] Registered '${item.label}' (${carCount} vehicles) at '${item.storagePath}'.`);
  }

  catalogSynced = true;
}

function ensureCatalogSynced(force = false): Promise<void> {
  if (force) {
    catalogSynced = false;
    catalogSyncPromise = null;
  }
  if (catalogSynced) return Promise.resolve();
  if (!catalogSyncPromise) {
    catalogSyncPromise = syncDefaultProfileSetsCatalog().catch((err) => {
      catalogSyncPromise = null;
      console.error("[CatalogSync] Error:", err?.message || err);
    });
  }
  return catalogSyncPromise;
}

app.get("/api/admin/profile-sets", authenticate, async (req, res) => {
  await ensureCatalogSynced();
  await loadStoreConfig();
  let { data, error } = await supabaseAdmin
    .from("profile_sets")
    .select("*")
    .order("created_at", { ascending: true });
  if (error) return res.status(400).json({ error: error.message });

  if (!data || data.length === 0) {
    await ensureCatalogSynced(true);
    const retry = await supabaseAdmin
      .from("profile_sets")
      .select("*")
      .order("created_at", { ascending: true });
    if (retry.error) return res.status(400).json({ error: retry.error.message });
    data = retry.data;
  }

  const allSets = data || [];
  if (req.user?.role !== "admin") {
    const allowedSets = allSets.filter((s) => isProfileSetEnabledForReseller(String(s.label || "")));
    return res.json(allowedSets);
  }

  res.json(allSets);
});

app.get("/api/admin/profile-sets/:id/download", authenticate, isAdmin, async (req, res) => {
  const { data: ps, error: psError } = await supabaseAdmin
    .from("profile_sets")
    .select("id, label, storage_path")
    .eq("id", req.params.id)
    .single();
  if (psError || !ps) {
    return res.status(404).json({ error: "Profile set not found" });
  }
  const { data: fileData, error: fileError } = await supabaseAdmin.storage
    .from("profile-sets")
    .download(ps.storage_path);
  if (fileError || !fileData) {
    return res.status(400).json({ error: fileError?.message || "Failed to download profile set" });
  }
  const content = await fileData.text();
  const safeName = String(ps.label || "profile_set").replace(/[^a-zA-Z0-9_-]/g, "_");
  res.setHeader("Content-Disposition", `attachment; filename="${safeName}.json"`);
  res.setHeader("Content-Type", "application/json");
  res.send(content);
});

app.delete("/api/admin/profile-sets/:id", authenticate, isAdmin, async (req, res) => {
  const { data: ps } = await supabaseAdmin.from("profile_sets").select("label, storage_path").eq("id", req.params.id).single();
  if (ps?.storage_path) {
    await supabaseAdmin.storage.from("profile-sets").remove([ps.storage_path]);
  }
  const { error } = await supabaseAdmin.from("profile_sets").delete().eq("id", req.params.id);
  if (error) return res.status(400).json({ error: error.message });

  if (ps?.label && DEFAULT_PROFILE_SET_ASSETS.some((item) => item.label === ps.label)) {
    const deletedLabels = await loadDeletedDefaultSetLabels();
    deletedLabels.add(ps.label);
    await saveDeletedDefaultSetLabels(deletedLabels).catch(() => {});
  }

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

  if (label && DEFAULT_PROFILE_SET_ASSETS.some((item) => item.label === label)) {
    const deletedLabels = await loadDeletedDefaultSetLabels();
    if (deletedLabels.delete(label)) {
      await saveDeletedDefaultSetLabels(deletedLabels).catch(() => {});
    }
  }

  res.json(data);
});

const VALID_COSMETIC_CATEGORIES = new Set(["banner", "avatar", "frame", "plate", "emoji", "rim"]);

function normalizeCosmeticCategory(rawCategory: any, rawKey: string): string {
  const cat = String(rawCategory || "").trim().toLowerCase();
  const aliasMap: Record<string, string> = {
    banners: "banner",
    avatars: "avatar",
    frames: "frame",
    plates: "plate",
    numberplate: "plate",
    number_plate: "plate",
    emojis: "emoji",
    rims: "rim",
    wheel_rim: "rim",
  };
  if (VALID_COSMETIC_CATEGORIES.has(cat)) return cat;
  if (aliasMap[cat]) return aliasMap[cat];

  const k = rawKey.toLowerCase();
  if (k.includes("banner")) return "banner";
  if (k.includes("avatar")) return "avatar";
  if (k.includes("frame")) return "frame";
  if (k.includes("plate")) return "plate";
  if (k.includes("emoji")) return "emoji";
  if (k.includes("rim")) return "rim";
  return "avatar";
}

app.get("/api/admin/cosmetics", authenticate, async (req, res) => {
  const { data, error } = await supabaseAdmin.from("cosmetics").select("*").order("created_at", { ascending: false });
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.post("/api/admin/cosmetics", authenticate, isAdmin, async (req, res) => {
  const key = String(req.body?.key || "").trim();
  if (!key) return res.status(400).json({ error: "Cosmetic key identifier is required" });
  const category = normalizeCosmeticCategory(req.body?.category, key);
  const name = req.body?.name ? String(req.body.name).trim() : null;
  const { data, error } = await supabaseAdmin
    .from("cosmetics")
    .upsert([{ category, key, name, is_active: true }], { onConflict: "key" })
    .select()
    .single();
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.post("/api/admin/cosmetics/bulk", authenticate, isAdmin, async (req, res) => {
  const { items } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Invalid items format" });
  }

  const deduped = new Map<string, { category: string; key: string; name: string | null; is_active: boolean }>();
  for (const item of items) {
    const key = String(item?.key || "").trim();
    if (!key) continue;
    deduped.set(key, {
      category: normalizeCosmeticCategory(item?.category, key),
      key,
      name: item?.name ? String(item.name).trim() : null,
      is_active: item?.is_active !== false,
    });
  }

  const rows = Array.from(deduped.values());
  if (rows.length === 0) {
    return res.status(400).json({ error: "No valid cosmetic keys found to import" });
  }

  const saved: any[] = [];
  for (let i = 0; i < rows.length; i += 200) {
    const batch = rows.slice(i, i + 200);
    const { data, error } = await supabaseAdmin
      .from("cosmetics")
      .upsert(batch, { onConflict: "key" })
      .select();
    if (error) return res.status(400).json({ error: error.message });
    if (data) saved.push(...data);
  }

  res.json({ count: saved.length, items: saved });
});

app.patch("/api/admin/cosmetics/:id", authenticate, isAdmin, async (req, res) => {
  const updates: Record<string, any> = {};
  if (typeof req.body?.is_active === "boolean") {
    updates.is_active = req.body.is_active;
  }
  if (req.body?.category !== undefined) {
    updates.category = normalizeCosmeticCategory(req.body.category, String(req.body?.key || ""));
  }
  if (req.body?.name !== undefined) {
    updates.name = req.body.name ? String(req.body.name).trim() : null;
  }
  if (req.body?.key !== undefined && String(req.body.key).trim()) {
    updates.key = String(req.body.key).trim();
  }
  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: "No valid fields to update" });
  }
  const { data, error } = await supabaseAdmin
    .from("cosmetics")
    .update(updates)
    .eq("id", req.params.id)
    .select()
    .single();
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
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

// --- Base Accounts Store & API Routes (with Supabase DB, Storage & Local Fallback Synchronization) ---
let localBaseAccounts: any[] = [];
const BASE_ACCOUNTS_LOCAL_FILE = path.join(process.cwd(), "data", "base_accounts.json");
const BASE_ACCOUNT_SNAPSHOTS_DIR = path.join(process.cwd(), "data", "base_account_snapshots");

async function syncBaseAccountsToSupabaseStorage(accounts: any[]) {
  try {
    const dir = path.dirname(BASE_ACCOUNTS_LOCAL_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(BASE_ACCOUNTS_LOCAL_FILE, JSON.stringify(accounts, null, 2), "utf-8");
  } catch (_) {}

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

async function loadBaseAccountsFromSupabase(force = false) {
  if (!force && localBaseAccounts.length > 0) {
    return localBaseAccounts;
  }

  try {
    if (localBaseAccounts.length === 0 && fs.existsSync(BASE_ACCOUNTS_LOCAL_FILE)) {
      const localParsed = JSON.parse(fs.readFileSync(BASE_ACCOUNTS_LOCAL_FILE, "utf-8"));
      if (Array.isArray(localParsed) && localParsed.length > 0) {
        localBaseAccounts = localParsed;
      }
    }
  } catch (_) {}

  try {
    // 1. Try fetching from Supabase database table
    const { data: dbData, error: dbError } = await supabaseAdmin
      .from("base_accounts")
      .select("*")
      .order("created_at", { ascending: false });

    if (!dbError && dbData && dbData.length > 0) {
      const map = new Map<string, any>();
      for (const a of localBaseAccounts) map.set(a.id, a);
      for (const a of dbData) {
        const existing = map.get(a.id) || {};
        map.set(a.id, { ...existing, ...a });
      }
      localBaseAccounts = Array.from(map.values()).sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
      // Background sync to storage
      syncBaseAccountsToSupabaseStorage(localBaseAccounts).catch(() => {});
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
        const map = new Map<string, any>();
        for (const a of parsed) map.set(a.id, a);
        // Retain any newly created or in-memory accounts that might not yet be reflected in storage cache
        for (const a of localBaseAccounts) map.set(a.id, { ...(map.get(a.id) || {}), ...a });
        localBaseAccounts = Array.from(map.values()).sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
        console.log(`[Supabase Storage] Restored/merged ${localBaseAccounts.length} base accounts from storage backup.`);
        syncBaseAccountsToSupabaseStorage(localBaseAccounts).catch(() => {});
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

// --- Tool Administration Configuration & Persistence ---
let toolSettings = {
  recreate_restore_enabled: true,
  backup_restore_enabled: true,
  default_cooldown: 3,
  max_retries: 3,
  allowed_sources: "all"
};

// --- Account Backups Infrastructure ---
interface AccountBackup {
  id: string;
  user_id: string;
  user_email: string;
  target_email: string;
  target_password?: string;
  label: string;
  note?: string;
  stats: {
    level: number;
    silver: number;
    gold: number;
    xp: number;
    cars_count: number;
    apartments_count?: number;
    distance?: number;
    max_speed?: number;
    play_time?: number;
  };
  storage_path: string;
  created_at: string;
}

const BACKUP_LOCAL_FILE = path.join(process.cwd(), "data", "account_backups.json");

function saveBackupsToLocalDisk(backups: AccountBackup[]) {
  try {
    const dir = path.dirname(BACKUP_LOCAL_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(BACKUP_LOCAL_FILE, JSON.stringify(backups, null, 2), "utf-8");
  } catch (e: any) {
    console.warn("[Local Disk Backup Save]:", e?.message);
  }
}

function loadBackupsFromLocalDisk(): AccountBackup[] {
  try {
    if (fs.existsSync(BACKUP_LOCAL_FILE)) {
      const data = fs.readFileSync(BACKUP_LOCAL_FILE, "utf-8");
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (e: any) {
    console.warn("[Local Disk Backup Load]:", e?.message);
  }
  return [];
}

function mergeBackups(listA: AccountBackup[], listB: AccountBackup[]): AccountBackup[] {
  const map = new Map<string, AccountBackup>();
  for (const b of listB) {
    if (b && b.id) map.set(b.id, b);
  }
  for (const a of listA) {
    if (a && a.id) map.set(a.id, a);
  }
  return Array.from(map.values()).sort((a, b) => {
    return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
  });
}

let localBackups: AccountBackup[] = loadBackupsFromLocalDisk();

function extractProfileStats(raw: any) {
  const { profile, bundledCars } = modifiers.unwrapProfilePayload(raw);
  const silver = profile?.resources?.soft?.amount ?? 0;
  const gold = profile?.resources?.hard?.amount ?? 0;
  const xp = profile?.resources?.experience?.amount ?? 0;
  const itemKeys = profile?.cars?.items ? Object.keys(profile.cars.items) : [];
  const bundledKeys = Object.keys(bundledCars || {});
  const cars_count = itemKeys.length > 0 ? itemKeys.length : bundledKeys.length;
  const apartments_count = profile?.real_estates
    ? Object.values(profile.real_estates).filter((e: any) => e && typeof e === "object" && e.is_bought).length
    : (profile?.apartments?.items ? Object.keys(profile.apartments.items).length : 0);
  const level = profile?.resources?.experience?.award_index ?? profile?.profile?.level ?? 1;
  const distance = profile?.statistics?.statistic_total_distance?.amount ?? profile?.statistics?.statistic_distance?.amount ?? 0;
  const max_speed = profile?.statistics?.statistic_max_speed?.amount ?? 0;
  const play_time = profile?.statistics?.statistic_playing_time?.amount ?? 0;

  return {
    level,
    silver,
    gold,
    xp,
    cars_count,
    apartments_count,
    distance,
    max_speed,
    play_time
  };
}

async function syncBackupsToSupabaseStorage(backups: AccountBackup[]) {
  saveBackupsToLocalDisk(backups);
  try {
    await supabaseAdmin.storage
      .from("profile-sets")
      .upload("system/account_backups_index.json", Buffer.from(JSON.stringify(backups, null, 2)), {
        contentType: "application/json",
        cacheControl: "0",
        upsert: true
      });
  } catch (err: any) {
    console.warn("[Backup Storage Sync] Note:", err?.message);
  }
}

async function loadBackupsFromSupabase(): Promise<AccountBackup[]> {
  try {
    // 1. Merge disk cache first
    const diskBackups = loadBackupsFromLocalDisk();
    if (diskBackups.length > 0) {
      localBackups = mergeBackups(localBackups, diskBackups);
    }

    // 2. Check DB table if present
    try {
      const { data: dbData, error: dbError } = await supabaseAdmin
        .from("account_backups")
        .select("*")
        .order("created_at", { ascending: false });

      if (!dbError && dbData && dbData.length > 0) {
        localBackups = mergeBackups(localBackups, dbData);
        saveBackupsToLocalDisk(localBackups);
        return localBackups;
      }
    } catch (_) {}

    // 3. Download and merge storage index
    const { data: storageFile, error: storageError } = await supabaseAdmin.storage
      .from("profile-sets")
      .download("system/account_backups_index.json");

    if (!storageError && storageFile) {
      const text = await storageFile.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.length > 0) {
        localBackups = mergeBackups(localBackups, parsed);
        saveBackupsToLocalDisk(localBackups);
        return localBackups;
      }
    }
  } catch (err: any) {
    console.warn("[Backup Load Note]:", err?.message);
  }
  return localBackups;
}

loadBackupsFromSupabase().catch(() => {});

async function loadToolSettings() {
  try {
    const { data, error } = await supabaseAdmin.storage
      .from("profile-sets")
      .download("system/tool_settings.json");
    if (!error && data) {
      const parsed = JSON.parse(await data.text());
      toolSettings = { ...toolSettings, ...parsed };
      console.log("[Tool Admin] Loaded tool settings from Supabase storage:", toolSettings);
    }
  } catch (_) {}
}

async function saveToolSettings() {
  try {
    await supabaseAdmin.storage
      .from("profile-sets")
      .upload("system/tool_settings.json", Buffer.from(JSON.stringify(toolSettings, null, 2)), {
        contentType: "application/json",
        upsert: true
      });
  } catch (err: any) {
    console.warn("[Tool Admin] Note saving settings:", err?.message);
  }
}

loadToolSettings().catch(() => {});

// Admin: Get Tool Administration Settings
app.get("/api/admin/tool-settings", authenticate, isAdmin, async (req, res) => {
  await loadToolSettings();
  res.json(toolSettings);
});

// Reseller / Client: Check Real-time Tool Status
app.get("/api/tools/status", async (req, res) => {
  await loadStoreConfig();
  const enabledTools: Record<string, boolean> = {};
  for (const [toolId, cfg] of Object.entries(storeConfig.tools)) {
    enabledTools[toolId] = cfg.reseller_enabled !== false;
  }
  const backupEnabled = (toolSettings.backup_restore_enabled ?? true) && (enabledTools.backup_and_restore !== false);
  enabledTools.backup_and_restore = backupEnabled;

  res.json({
    backup_restore_enabled: backupEnabled,
    wipe_and_clone_enabled: enabledTools.wipe_and_clone !== false,
    enabled_tools: enabledTools,
  });
});

// Admin: Update Tool Administration Settings
app.put("/api/admin/tool-settings", authenticate, isAdmin, async (req, res) => {
  const { recreate_restore_enabled, backup_restore_enabled, default_cooldown, max_retries, allowed_sources } = req.body;
  if (recreate_restore_enabled !== undefined) toolSettings.recreate_restore_enabled = Boolean(recreate_restore_enabled);
  if (backup_restore_enabled !== undefined) {
    toolSettings.backup_restore_enabled = Boolean(backup_restore_enabled);
    if (storeConfig.tools.backup_and_restore) {
      storeConfig.tools.backup_and_restore.reseller_enabled = Boolean(backup_restore_enabled);
      await saveStoreConfig();
    }
  }
  if (default_cooldown !== undefined) toolSettings.default_cooldown = Math.max(1, Math.min(15, Number(default_cooldown)));
  if (max_retries !== undefined) toolSettings.max_retries = Math.max(1, Math.min(5, Number(max_retries)));
  if (allowed_sources !== undefined) toolSettings.allowed_sources = allowed_sources;

  await saveToolSettings();
  console.log("[Tool Admin] Updated toolSettings in real-time:", toolSettings);
  res.json({ success: true, settings: toolSettings });
});

// ============================================================
// CLIENT STOREFRONT CONFIG, VISIBILITY CONTROLS & ORDERS
// ============================================================
interface StoreToolControl {
  id: string;
  name: string;
  category: "garage" | "currency" | "unlocks" | "account";
  description: string;
  price: number;
  store_visible: boolean;
  reseller_enabled: boolean;
}

interface StoreProfileSetControl {
  label: string;
  display_name: string;
  description: string;
  price: number;
  cover_image: string;
  gallery_images?: string[];
  store_visible: boolean;
  reseller_enabled: boolean;
}

interface CurrencyPackage {
  id: string;
  price: number;
  silver: number;
  gold: number;
  enabled: boolean;
}

interface StoreConfig {
  store_name: string;
  hero_headline: string;
  hero_subheadline: string;
  currency_symbol: string;
  contact_label: string;
  contact_url: string;
  store_enabled: boolean;
  gcash_number: string;
  gcash_name: string;
  gcash_qr_url: string;
  payment_instructions: string;
  ai_verification_enabled: boolean;
  auto_fulfill_enabled: boolean;
  openrouter_model: string;
  openrouter_fallback_models: string[];
  receipt_purge_timezone: string;
  currency_pack_silver: number;
  currency_pack_gold: number;
  currency_pack_xp: number;
  silver_price_per_million: number;
  gold_price_per_thousand: number;
  currency_min_price: number;
  currency_max_silver: number;
  currency_max_gold: number;
  currency_packages: CurrencyPackage[];
  tools: Record<string, StoreToolControl>;
  profile_sets: Record<string, StoreProfileSetControl>;
}

interface SelectedInjectionCar {
  source_label: string;
  key: string;
  name?: string;
}

interface StoreOrderItem {
  type: "profile_set" | "tool";
  id: string;
  name: string;
  price: number;
  quantity: number;
  clone_mode?: "wipe_and_clone" | "inject_only";
  currency_package_id?: string;
  custom_silver?: number;
  custom_gold?: number;
  selected_cars?: SelectedInjectionCar[];
  max_out?: boolean;
}

interface StoreOrderAiVerification {
  status: "validated" | "rejected" | "manual_review" | "unconfigured" | "skipped";
  detected_amount: number | null;
  detected_currency: string;
  reference_number: string;
  payment_provider: string;
  recipient_name?: string;
  recipient_number?: string;
  confidence: number;
  reason: string;
  model_used: string;
  checked_at: string;
}

interface StoreOrderFulfillmentStep {
  item: string;
  ok: boolean;
  message: string;
}

interface StoreOrderFulfillment {
  status: "completed" | "partial" | "failed" | "pending" | "not_started";
  steps: StoreOrderFulfillmentStep[];
  completed_at?: string;
}

interface StoreOrder {
  id: string;
  reference: string;
  customer_name: string;
  contact_handle: string;
  carx_email: string;
  payment_method: string;
  notes: string;
  items: StoreOrderItem[];
  total: number;
  currency_symbol: string;
  status: "pending" | "processing" | "completed" | "cancelled";
  created_at: string;
  receipt_id?: string | null;
  receipt_sha256?: string | null;
  receipt_purged_at?: string | null;
  telegram_forwarded?: boolean;
  ai_verification?: StoreOrderAiVerification;
  fulfillment?: StoreOrderFulfillment;
}

interface PaymentReceiptRecord {
  id: string;
  order_id: string;
  order_reference: string;
  storage_path: string;
  mime_type: string;
  sha256: string;
  reference_number: string;
  expected_amount: number;
  detected_amount: number | null;
  ai_status: string;
  created_at: string;
  created_day_key: string;
}

const DEFAULT_STORE_PACK_COVERS = [
  "/assets/store/pack_jdm_legends.jpg",
  "/assets/store/pack_supercar_vault.jpg",
  "/assets/store/pack_street_builds.jpg",
  "/assets/store/pack_euro_gt.jpg",
];

const DEFAULT_STORE_PROFILE_SET_META: Record<string, Partial<StoreProfileSetControl>> = {
  fb_firstsetsp1: {
    display_name: "Street Pack 01 — JDM & Euro Collection",
    description: "45 tuned street and drift vehicles ready for CarX Street 1.25.0.",
    price: 25,
    cover_image: "/assets/store/pack_jdm_legends.jpg",
    store_visible: true,
    reseller_enabled: true,
  },
  fb_secondsetsp1: {
    display_name: "Street Pack 02 — Exotic & Grand Touring",
    description: "32 supercars, grand tourers, and high-tier street builds.",
    price: 20,
    cover_image: "/assets/store/pack_supercar_vault.jpg",
    store_visible: true,
    reseller_enabled: true,
  },
  fb_thirdsetsp1: {
    display_name: "Street Pack 03 — Porsche & Skyline Icons",
    description: "16 iconic Porsche, Skyline, and Silvia tuner builds.",
    price: 15,
    cover_image: "/assets/store/pack_street_builds.jpg",
    store_visible: true,
    reseller_enabled: true,
  },
  fb_fourthsetsp1: {
    display_name: "Street Pack 04 — Track & Muscle Essentials",
    description: "8 focused track weapons including Supra, Viper, and Vantage builds.",
    price: 10,
    cover_image: "/assets/store/pack_euro_gt.jpg",
    store_visible: true,
    reseller_enabled: true,
  },
};

const DEFAULT_STORE_TOOLS: Record<string, StoreToolControl> = {
  car_injector: {
    id: "car_injector",
    name: "Custom Car Injection",
    category: "garage",
    description: "Add specific tuned vehicles from our curated collections directly into your existing garage.",
    price: 12,
    store_visible: true,
    reseller_enabled: true,
  },
  wipe_and_clone: {
    id: "wipe_and_clone",
    name: "Full Account Setup & Clone",
    category: "account",
    description: "Complete turnkey CarX Street 1.25.0 garage transfer onto a fresh or existing account.",
    price: 25,
    store_visible: true,
    reseller_enabled: true,
  },
  currency_edit: {
    id: "currency_edit",
    name: "Silver & Gold Top-Up",
    category: "currency",
    description: "Safe server-aligned Silver and Gold top-up packages within CarX 1.25.0 limits.",
    price: 10,
    store_visible: true,
    reseller_enabled: true,
  },
  max_xp_boost: {
    id: "max_xp_boost",
    name: "Max Level XP Boost (93,000 XP)",
    category: "account",
    description: "Boost your driver profile straight to Max Level with 93,000 XP synced directly to CarX Street 1.25.0 cloud.",
    price: 20,
    store_visible: true,
    reseller_enabled: true,
  },
  map_unlocker: {
    id: "map_unlocker",
    name: "All Maps & Apartments Unlock",
    category: "unlocks",
    description: "Unlock every Sunset City district, club location, showroom, and apartment slot.",
    price: 8,
    store_visible: true,
    reseller_enabled: true,
  },
  avatar_banner_frame_unlocker: {
    id: "avatar_banner_frame_unlocker",
    name: "Avatars, Banners & Frames",
    category: "unlocks",
    description: "Unlock exclusive profile avatars, banners, and collector frames across Battle Pass tiers.",
    price: 6,
    store_visible: true,
    reseller_enabled: true,
  },
  plate_unlocker: {
    id: "plate_unlocker",
    name: "Custom License Plates",
    category: "unlocks",
    description: "Unlock all special edition number plates for every vehicle in your garage.",
    price: 5,
    store_visible: true,
    reseller_enabled: true,
  },
  battle_pass: {
    id: "battle_pass",
    name: "Street Pass 1k+ EP Boost",
    category: "currency",
    description: "Complete Street Pass milestones with 1,000+ EP points and task progression.",
    price: 10,
    store_visible: true,
    reseller_enabled: true,
  },
  inventory_injector: {
    id: "inventory_injector",
    name: "Elite Tuning & Rims Pack",
    category: "garage",
    description: "Stock your inventory with top-stage engine, suspension, transmission parts, and rims.",
    price: 8,
    store_visible: true,
    reseller_enabled: true,
  },
  nomaps_bug_fixer: {
    id: "nomaps_bug_fixer",
    name: "Profile & No-Maps Repair",
    category: "account",
    description: "Repair corrupted saves, stuck loading screens, orphan cars, and missing map zones.",
    price: 7,
    store_visible: true,
    reseller_enabled: true,
  },
  emoji_unlocker: {
    id: "emoji_unlocker",
    name: "Chat Emojis Unlock",
    category: "unlocks",
    description: "Unlock Battle Pass chat emoji rewards with safe standard slot alignment.",
    price: 4,
    store_visible: false,
    reseller_enabled: true,
  },
  part_remover: {
    id: "part_remover",
    name: "Custom Body Part Strip",
    category: "garage",
    description: "Remove specific exterior styling parts, spoilers, hoods, or underglow cleanly.",
    price: 5,
    store_visible: false,
    reseller_enabled: true,
  },
  cooldown_bypass: {
    id: "cooldown_bypass",
    name: "Delivery Cooldown Reset",
    category: "account",
    description: "Reset active delivery mission timers across Sunset City.",
    price: 4,
    store_visible: false,
    reseller_enabled: true,
  },
  statistics_edit: {
    id: "statistics_edit",
    name: "Profile Stats Customizer",
    category: "account",
    description: "Customize driven distance, recorded top speed, and total playtime statistics.",
    price: 5,
    store_visible: false,
    reseller_enabled: true,
  },
  backup_and_restore: {
    id: "backup_and_restore",
    name: "Cloud Profile Backup & Restore",
    category: "account",
    description: "Archive a complete cloud snapshot of your garage and restore whenever needed.",
    price: 6,
    store_visible: false,
    reseller_enabled: true,
  },
};

const DEFAULT_CURRENCY_PACKAGES: CurrencyPackage[] = [
  { id: "tier_30", price: 30, silver: 1_600_000, gold: 1_750, enabled: true },
  { id: "tier_50", price: 50, silver: 2_500_000, gold: 2_900, enabled: true },
  { id: "tier_70", price: 70, silver: 4_000_000, gold: 4_000, enabled: true },
  { id: "tier_100", price: 100, silver: 6_000_000, gold: 6_000, enabled: true },
  { id: "tier_135", price: 135, silver: 8_000_000, gold: 8_000, enabled: true },
  { id: "tier_160", price: 160, silver: 10_000_000, gold: 10_000, enabled: true },
];

function createDefaultStoreConfig(): StoreConfig {
  return {
    store_name: "CarX Street KarloWorks",
    hero_headline: "Curated CarX Street Garages & Account Services",
    hero_subheadline:
      "Verified CarX Street 1.25.0 vehicle collections, currency top-ups, and full map unlocks delivered straight to your cloud account.",
    currency_symbol: "₱",
    contact_label: "Message Support",
    contact_url: "https://m.me/lark.abalunan.1",
    store_enabled: true,
    gcash_number: "+63 912 396 3204",
    gcash_name: "Karl Abalunan (KA•L A.)",
    gcash_qr_url: "",
    payment_instructions:
      "Send the exact order total via GCash Express Send to +63 912 396 3204 — Karl Abalunan (masked on GCash as KA•L A.), then upload your completed GCash receipt screenshot below for instant AI verification.",
    ai_verification_enabled: true,
    auto_fulfill_enabled: true,
    openrouter_model: process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash",
    openrouter_fallback_models: [...DEFAULT_OPENROUTER_FALLBACK_MODELS],
    receipt_purge_timezone: process.env.RECEIPT_PURGE_TIMEZONE || "Asia/Manila",
    currency_pack_silver: 1_600_000,
    currency_pack_gold: 1_750,
    currency_pack_xp: 0,
    silver_price_per_million: 0.2,
    gold_price_per_thousand: 0.1,
    currency_min_price: 30,
    currency_max_silver: 500000000,
    currency_max_gold: 500000,
    currency_packages: DEFAULT_CURRENCY_PACKAGES.map((p) => ({ ...p })),
    tools: JSON.parse(JSON.stringify(DEFAULT_STORE_TOOLS)),
    profile_sets: {},
  };
}

const STORE_CONFIG_LOCAL_FILE = path.join(process.cwd(), "data", "store_config.json");
const STORE_ORDERS_LOCAL_FILE = path.join(process.cwd(), "data", "store_orders.json");
const STORE_RECEIPTS_LOCAL_FILE = path.join(process.cwd(), "data", "store_receipts.json");
const RECEIPTS_LOCAL_DIR = path.resolve(process.cwd(), "data", "receipts");

let storeConfig: StoreConfig = createDefaultStoreConfig();
let storeConfigLoaded = false;
let storeOrders: StoreOrder[] = [];
let storeOrdersLoaded = false;
let storeReceipts: PaymentReceiptRecord[] = [];
let storeReceiptsLoaded = false;
let lastReceiptPurgeAt: string | null = null;
let lastReceiptPurgeCount = 0;
let lastPurgeDayKey = "";
const profileSetPreviewCache = new Map<string, { vehicle_count: number; featured_models: string[]; cached_at: number }>();
const storeOrderRateLimit = new Map<string, number[]>();
const storeVerifyRateLimit = new Map<string, number[]>();

function sanitizeTimeZone(raw: any, fallback: string): string {
  const tz = typeof raw === "string" ? raw.trim().slice(0, 60) : "";
  if (!tz) return fallback;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
    return tz;
  } catch (_) {
    return fallback;
  }
}

function getCalendarDateKey(date: Date, timeZone: string): string {
  const safeTz = sanitizeTimeZone(timeZone, "UTC");
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getClockTimeInZone(date: Date, timeZone: string): { hour: number; minute: number } {
  const safeTz = sanitizeTimeZone(timeZone, "UTC");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")?.value || 0) % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value || 0);
  return { hour, minute };
}

function mergeStoreConfig(raw: any): StoreConfig {
  const base = createDefaultStoreConfig();
  if (!raw || typeof raw !== "object") return base;

  const mergedTools: Record<string, StoreToolControl> = {};
  for (const [id, defTool] of Object.entries(base.tools)) {
    const saved = raw.tools?.[id];
    const savedName =
      typeof saved?.name === "string" && saved.name.trim() ? saved.name.trim().slice(0, 80) : defTool.name;
    mergedTools[id] = {
      ...defTool,
      ...(saved && typeof saved === "object"
        ? {
            name: id === "currency_edit" && savedName === "Silver, Gold & XP Top-Up" ? defTool.name : savedName,
            description:
              typeof saved.description === "string" && saved.description.trim()
                ? saved.description.trim().slice(0, 240)
                : defTool.description,
            price: Number.isFinite(Number(saved.price)) && Number(saved.price) >= 0 ? Number(saved.price) : defTool.price,
            store_visible: saved.store_visible !== undefined ? Boolean(saved.store_visible) : defTool.store_visible,
            reseller_enabled:
              saved.reseller_enabled !== undefined ? Boolean(saved.reseller_enabled) : defTool.reseller_enabled,
          }
        : {}),
    };
  }

  const mergedSets: Record<string, StoreProfileSetControl> = {};
  if (raw.profile_sets && typeof raw.profile_sets === "object") {
    for (const [label, saved] of Object.entries<any>(raw.profile_sets)) {
      if (!saved || typeof saved !== "object") continue;
      mergedSets[label] = {
        label,
        display_name: typeof saved.display_name === "string" && saved.display_name.trim() ? saved.display_name.trim().slice(0, 100) : label,
        description: typeof saved.description === "string" ? saved.description.trim().slice(0, 260) : "",
        price: Number.isFinite(Number(saved.price)) && Number(saved.price) >= 0 ? Number(saved.price) : 15,
        cover_image: sanitizeCoverImage(saved.cover_image, DEFAULT_STORE_PACK_COVERS[0]),
        gallery_images: sanitizeGalleryImages(saved.gallery_images),
        store_visible: saved.store_visible !== undefined ? Boolean(saved.store_visible) : true,
        reseller_enabled: saved.reseller_enabled !== undefined ? Boolean(saved.reseller_enabled) : true,
      };
    }
  }

  const hasSavedCurrencyPackages = Array.isArray(raw.currency_packages) && raw.currency_packages.length > 0;
  const sanitizedPackages: CurrencyPackage[] = hasSavedCurrencyPackages
    ? raw.currency_packages
        .slice(0, 20)
        .map((pkg: any, idx: number) => {
          const id =
            typeof pkg?.id === "string" && pkg.id.trim()
              ? pkg.id.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40)
              : `tier_${idx + 1}`;
          const price = Number.isFinite(Number(pkg?.price)) && Number(pkg?.price) > 0
            ? Math.round(Number(pkg.price) * 100) / 100
            : 30;
          const silver = Number.isFinite(Number(pkg?.silver)) && Number(pkg?.silver) >= 0
            ? Math.min(modifiers.SOFT_TARGET_CAP, Math.trunc(Number(pkg.silver)))
            : 0;
          const gold = Number.isFinite(Number(pkg?.gold)) && Number(pkg?.gold) >= 0
            ? Math.min(modifiers.HARD_TARGET_CAP, Math.trunc(Number(pkg.gold)))
            : 0;
          return {
            id: id || `tier_${idx + 1}`,
            price,
            silver,
            gold,
            enabled: pkg?.enabled !== false,
          };
        })
        .filter((p: CurrencyPackage) => p.silver > 0 || p.gold > 0)
    : base.currency_packages;

  const resolvedCurrencySymbol =
    !hasSavedCurrencyPackages && raw.currency_symbol === "$"
      ? "₱"
      : typeof raw.currency_symbol === "string" && raw.currency_symbol.trim()
      ? raw.currency_symbol.trim().slice(0, 6)
      : base.currency_symbol;

  return {
    store_name:
      typeof raw.store_name === "string" && raw.store_name.trim() && raw.store_name.trim() !== "CarX Street Atelier"
        ? raw.store_name.trim().slice(0, 60)
        : base.store_name,
    hero_headline:
      typeof raw.hero_headline === "string" && raw.hero_headline.trim() ? raw.hero_headline.trim().slice(0, 120) : base.hero_headline,
    hero_subheadline:
      typeof raw.hero_subheadline === "string" && raw.hero_subheadline.trim()
        ? raw.hero_subheadline.trim().slice(0, 280)
        : base.hero_subheadline,
    currency_symbol: resolvedCurrencySymbol,
    contact_label:
      typeof raw.contact_label === "string" && raw.contact_label.trim() ? raw.contact_label.trim().slice(0, 40) : base.contact_label,
    contact_url: sanitizeContactUrl(raw.contact_url),
    store_enabled: raw.store_enabled !== undefined ? Boolean(raw.store_enabled) : true,
    gcash_number:
      typeof raw.gcash_number === "string" && raw.gcash_number.trim()
        ? raw.gcash_number.trim().slice(0, 40)
        : base.gcash_number,
    gcash_name:
      typeof raw.gcash_name === "string" && raw.gcash_name.trim()
        ? raw.gcash_name.trim().slice(0, 60)
        : base.gcash_name,
    gcash_qr_url:
      typeof raw.gcash_qr_url === "string" &&
      (raw.gcash_qr_url.startsWith("/assets/") ||
        /^https?:\/\//i.test(raw.gcash_qr_url) ||
        /^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(raw.gcash_qr_url)) &&
      raw.gcash_qr_url.length < 2_500_000
        ? raw.gcash_qr_url.trim()
        : "",
    payment_instructions:
      typeof raw.payment_instructions === "string" &&
      raw.payment_instructions.trim() &&
      !raw.payment_instructions.includes("GCash, PayPal, Wise, or USDT")
        ? raw.payment_instructions.trim().slice(0, 600)
        : base.payment_instructions,
    ai_verification_enabled:
      raw.ai_verification_enabled !== undefined ? Boolean(raw.ai_verification_enabled) : base.ai_verification_enabled,
    auto_fulfill_enabled:
      raw.auto_fulfill_enabled !== undefined ? Boolean(raw.auto_fulfill_enabled) : base.auto_fulfill_enabled,
    openrouter_model:
      typeof raw.openrouter_model === "string" && raw.openrouter_model.trim()
        ? raw.openrouter_model.trim().slice(0, 120)
        : base.openrouter_model,
    openrouter_fallback_models: Array.isArray(raw.openrouter_fallback_models)
      ? Array.from(
          new Set<string>(
            raw.openrouter_fallback_models
              .map((m: any) => (typeof m === "string" ? m.trim().slice(0, 120) : ""))
              .filter(Boolean)
          )
        ).slice(0, 10)
      : base.openrouter_fallback_models,
    receipt_purge_timezone: sanitizeTimeZone(raw.receipt_purge_timezone, base.receipt_purge_timezone),
    currency_pack_silver:
      Number.isFinite(Number(raw.currency_pack_silver)) && Number(raw.currency_pack_silver) >= 0
        ? Math.min(modifiers.SOFT_TARGET_CAP, Math.trunc(Number(raw.currency_pack_silver)))
        : base.currency_pack_silver,
    currency_pack_gold:
      Number.isFinite(Number(raw.currency_pack_gold)) && Number(raw.currency_pack_gold) >= 0
        ? Math.min(modifiers.HARD_TARGET_CAP, Math.trunc(Number(raw.currency_pack_gold)))
        : base.currency_pack_gold,
    currency_pack_xp:
      Number.isFinite(Number(raw.currency_pack_xp)) && Number(raw.currency_pack_xp) >= 0
        ? Math.min(modifiers.XP_CAP, Math.trunc(Number(raw.currency_pack_xp)))
        : base.currency_pack_xp,
    silver_price_per_million:
      Number.isFinite(Number(raw.silver_price_per_million)) && Number(raw.silver_price_per_million) >= 0
        ? Math.round(Number(raw.silver_price_per_million) * 10000) / 10000
        : base.silver_price_per_million,
    gold_price_per_thousand:
      Number.isFinite(Number(raw.gold_price_per_thousand)) && Number(raw.gold_price_per_thousand) >= 0
        ? Math.round(Number(raw.gold_price_per_thousand) * 10000) / 10000
        : base.gold_price_per_thousand,
    currency_min_price:
      Number.isFinite(Number(raw.currency_min_price)) && Number(raw.currency_min_price) >= 0
        ? Math.round(Number(raw.currency_min_price) * 100) / 100
        : base.currency_min_price,
    currency_max_silver:
      Number.isFinite(Number(raw.currency_max_silver)) && Number(raw.currency_max_silver) > 0
        ? Math.min(modifiers.SOFT_TARGET_CAP, Math.trunc(Number(raw.currency_max_silver)))
        : base.currency_max_silver,
    currency_max_gold:
      Number.isFinite(Number(raw.currency_max_gold)) && Number(raw.currency_max_gold) > 0
        ? Math.min(modifiers.HARD_TARGET_CAP, Math.trunc(Number(raw.currency_max_gold)))
        : base.currency_max_gold,
    currency_packages: sanitizedPackages.length > 0 ? sanitizedPackages : base.currency_packages,
    tools: mergedTools,
    profile_sets: mergedSets,
  };
}

function formatCompactCurrencyAmount(num: number): string {
  if (num >= 1_000_000) {
    const m = num / 1_000_000;
    return `${Number.isInteger(m) ? m : Number(m.toFixed(1))}M`;
  }
  return num.toLocaleString("en-US");
}

function formatCurrencyPackageLabel(pkg: { silver: number; gold: number }): string {
  const parts: string[] = [];
  if (pkg.silver > 0) parts.push(`${formatCompactCurrencyAmount(pkg.silver)} Silver`);
  if (pkg.gold > 0) parts.push(`${pkg.gold.toLocaleString("en-US")} Gold`);
  return parts.join(" & ");
}

function calculateCustomCurrencyQuote(
  rawSilver: any,
  rawGold: any,
  cfg: StoreConfig
): { silver: number; gold: number; price: number; label: string } {
  const maxSilver = Math.min(cfg.currency_max_silver || 500000000, modifiers.SOFT_TARGET_CAP);
  const maxGold = Math.min(cfg.currency_max_gold || 500000, modifiers.HARD_TARGET_CAP);

  const silverNum = Number(rawSilver ?? 0);
  const goldNum = Number(rawGold ?? 0);

  if (!Number.isFinite(silverNum) || silverNum < 0 || !Number.isFinite(goldNum) || goldNum < 0) {
    throw new Error("Silver and Gold amounts must be valid non-negative numbers.");
  }

  const silver = Math.min(maxSilver, Math.trunc(silverNum));
  const gold = Math.min(maxGold, Math.trunc(goldNum));

  if (silver <= 0 && gold <= 0) {
    throw new Error("Please select at least some Silver or Gold.");
  }

  const silverCost = (silver / 1_000_000) * (cfg.silver_price_per_million ?? 0.2);
  const goldCost = (gold / 1_000) * (cfg.gold_price_per_thousand ?? 0.1);
  const rawPrice = Math.round((silverCost + goldCost) * 100) / 100;
  const price = Math.max(cfg.currency_min_price ?? 0, rawPrice);

  const parts: string[] = [];
  if (silver > 0) parts.push(`${formatCompactCurrencyAmount(silver)} Silver`);
  if (gold > 0) parts.push(`${formatCompactCurrencyAmount(gold)} Gold`);

  return {
    silver,
    gold,
    price,
    label: parts.join(" + "),
  };
}

function sanitizeContactUrl(raw: any): string {
  const val = typeof raw === "string" ? raw.trim().slice(0, 200) : "";
  if (!val) return "https://m.me/lark.abalunan.1";
  if (/^https?:\/\//i.test(val)) return val;
  if (/^(m\.me|t\.me|wa\.me|facebook\.com|fb\.com)\//i.test(val)) return `https://${val}`;
  if (val.startsWith("@")) return `https://t.me/${val.slice(1).replace(/[^a-zA-Z0-9_]/g, "")}`;
  return "https://m.me/lark.abalunan.1";
}

function sanitizeCoverImage(raw: any, fallback: string): string {
  const val = typeof raw === "string" ? raw.trim() : "";
  if (!val) return fallback;
  if (val.length <= 1000 && (val.startsWith("/assets/") || /^https?:\/\//i.test(val))) {
    return val;
  }
  if (
    val.length <= 2_500_000 &&
    /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(val)
  ) {
    return val;
  }
  return fallback;
}

function escapeHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sanitizeGalleryImages(raw: any): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  for (const item of raw.slice(0, 30)) {
    const clean = sanitizeCoverImage(item, "");
    if (clean && !result.includes(clean)) {
      result.push(clean);
    }
  }
  return result;
}

function getProfileSetControl(label: string, index = 0, rawDescription?: string | null): StoreProfileSetControl {
  const saved = storeConfig.profile_sets[label];
  const defaults = DEFAULT_STORE_PROFILE_SET_META[label];
  const fallbackCover = defaults?.cover_image || DEFAULT_STORE_PACK_COVERS[index % DEFAULT_STORE_PACK_COVERS.length];
  const cleanRawDesc = String(rawDescription || "")
    .replace(/\s*\|\s*Source:\s*[^)]+/gi, "")
    .trim();

  if (saved) {
    return {
      ...saved,
      label,
      cover_image: sanitizeCoverImage(saved.cover_image, fallbackCover),
      gallery_images: sanitizeGalleryImages(saved.gallery_images),
    };
  }

  return {
    label,
    display_name:
      defaults?.display_name ||
      label.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    description: defaults?.description || cleanRawDesc || "Curated CarX Street 1.25.0 vehicle collection.",
    price: defaults?.price ?? 15,
    cover_image: fallbackCover,
    gallery_images: [],
    store_visible: defaults?.store_visible ?? true,
    reseller_enabled: defaults?.reseller_enabled ?? true,
  };
}

function getBaseAccountStoreControl(acc: any, index = 0): StoreProfileSetControl {
  const label = String(acc?.label || acc?.id || `Account_${index + 1}`).trim();
  const id = String(acc?.id || label).trim();
  const saved = storeConfig.profile_sets[label] || storeConfig.profile_sets[id];
  const defaultCover = DEFAULT_STORE_PACK_COVERS[index % DEFAULT_STORE_PACK_COVERS.length];
  const gallery = sanitizeGalleryImages(
    Array.isArray(saved?.gallery_images) && saved.gallery_images.length > 0
      ? saved.gallery_images
      : acc?.gallery_images
  );
  const fallbackCover = sanitizeCoverImage(acc?.cover_image || gallery[0], defaultCover);
  const cleanRawDesc = String(acc?.description || "")
    .replace(/\s*\|\s*Source:\s*[^)]+/gi, "")
    .trim();
  const defaultPrice =
    Number.isFinite(Number(acc?.price)) && Number(acc?.price) >= 0 ? Number(acc.price) : 150;

  if (saved) {
    const resolvedCover = sanitizeCoverImage(
      saved.cover_image && !DEFAULT_STORE_PACK_COVERS.includes(saved.cover_image)
        ? saved.cover_image
        : acc?.cover_image || gallery[0] || saved.cover_image,
      fallbackCover
    );
    return {
      label,
      display_name:
        saved.display_name && saved.display_name !== id
          ? saved.display_name
          : acc?.display_name || label.replace(/[_-]+/g, " "),
      description:
        saved.description ||
        cleanRawDesc ||
        "Ready-to-play CarX Street 1.25.0 source base account synced directly to your cloud login.",
      price: Number.isFinite(Number(saved.price)) && Number(saved.price) >= 0 ? Number(saved.price) : defaultPrice,
      cover_image: resolvedCover,
      gallery_images: gallery,
      store_visible: saved.store_visible !== undefined ? Boolean(saved.store_visible) : acc?.is_active !== false,
      reseller_enabled:
        saved.reseller_enabled !== undefined ? Boolean(saved.reseller_enabled) : acc?.is_active !== false,
    };
  }

  return {
    label,
    display_name: acc?.display_name || label.replace(/[_-]+/g, " "),
    description:
      cleanRawDesc ||
      "Ready-to-play CarX Street 1.25.0 source base account synced directly to your cloud login.",
    price: defaultPrice,
    cover_image: fallbackCover,
    gallery_images: gallery,
    store_visible: acc?.store_visible !== undefined ? Boolean(acc.store_visible) : acc?.is_active !== false,
    reseller_enabled: acc?.is_active !== false,
  };
}

function isToolEnabledForReseller(action: string): boolean {
  const normalized = action === "total_wipe_clone" ? "wipe_and_clone" : action;
  if (normalized === "backup_and_restore" && toolSettings.backup_restore_enabled === false) {
    return false;
  }
  const cfg = storeConfig.tools[normalized];
  if (!cfg) return true;
  return cfg.reseller_enabled !== false;
}

function isProfileSetEnabledForReseller(label: string): boolean {
  const baseAcc = localBaseAccounts.find((a) => a.label === label || a.id === label);
  if (baseAcc && baseAcc.is_active === false) return false;
  const saved = storeConfig.profile_sets[label] || (baseAcc ? storeConfig.profile_sets[baseAcc.id] : undefined);
  if (!saved) return true;
  return saved.reseller_enabled !== false;
}

async function loadStoreConfig(force = false): Promise<StoreConfig> {
  if (storeConfigLoaded && !force) return storeConfig;
  try {
    if (fs.existsSync(STORE_CONFIG_LOCAL_FILE)) {
      const localParsed = JSON.parse(fs.readFileSync(STORE_CONFIG_LOCAL_FILE, "utf-8"));
      storeConfig = mergeStoreConfig(localParsed);
    }
  } catch (_) {}

  try {
    const { data, error } = await supabaseAdmin.storage
      .from("profile-sets")
      .download("system/store_config.json");
    if (!error && data) {
      const parsed = JSON.parse(await data.text());
      storeConfig = mergeStoreConfig(parsed);
    }
  } catch (_) {}

  storeConfigLoaded = true;
  return storeConfig;
}

async function saveStoreConfig(): Promise<void> {
  try {
    const dir = path.dirname(STORE_CONFIG_LOCAL_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(STORE_CONFIG_LOCAL_FILE, JSON.stringify(storeConfig, null, 2), "utf-8");
  } catch (_) {}

  try {
    await supabaseAdmin.storage
      .from("profile-sets")
      .upload("system/store_config.json", Buffer.from(JSON.stringify(storeConfig, null, 2)), {
        contentType: "application/json",
        cacheControl: "0",
        upsert: true,
      });
  } catch (err: any) {
    console.warn("[StoreConfig] Storage sync note:", err?.message);
  }
}

async function loadStoreOrders(force = false): Promise<StoreOrder[]> {
  if (storeOrdersLoaded && !force) return storeOrders;
  let merged: StoreOrder[] = [];
  try {
    if (fs.existsSync(STORE_ORDERS_LOCAL_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_ORDERS_LOCAL_FILE, "utf-8"));
      if (Array.isArray(parsed)) merged = parsed;
    }
  } catch (_) {}

  try {
    const { data, error } = await supabaseAdmin.storage
      .from("profile-sets")
      .download("system/store_orders.json");
    if (!error && data) {
      const parsed = JSON.parse(await data.text());
      if (Array.isArray(parsed)) {
        const byId = new Map<string, StoreOrder>();
        for (const o of merged) if (o?.id) byId.set(o.id, o);
        for (const o of parsed) if (o?.id) byId.set(o.id, o);
        merged = Array.from(byId.values()).sort(
          (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
        );
      }
    }
  } catch (_) {}

  storeOrders = merged;
  storeOrdersLoaded = true;
  return storeOrders;
}

async function saveStoreOrders(): Promise<void> {
  try {
    const dir = path.dirname(STORE_ORDERS_LOCAL_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(STORE_ORDERS_LOCAL_FILE, JSON.stringify(storeOrders, null, 2), "utf-8");
  } catch (_) {}

  try {
    await supabaseAdmin.storage
      .from("profile-sets")
      .upload("system/store_orders.json", Buffer.from(JSON.stringify(storeOrders, null, 2)), {
        contentType: "application/json",
        cacheControl: "0",
        upsert: true,
      });
  } catch (err: any) {
    console.warn("[StoreOrders] Storage sync note:", err?.message);
  }
}

function extractVehicleSummaryFromSourceProfile(
  sourceProfile: any,
  fallbackDescription?: string
): { vehicle_count: number; featured_models: string[] } {
  let vehicleCount = 0;
  const featured: string[] = [];
  if (sourceProfile) {
    const unwrappedObj = modifiers.unwrapProfilePayload(sourceProfile);
    const unwrapped = unwrappedObj.profile;
    const bundledCarsMap = unwrappedObj.bundledCars || {};
    if (unwrapped?.format === 2 && unwrapped?.cars && !unwrapped.cars.items) {
      const entries = Object.entries<any>(unwrapped.cars);
      vehicleCount = entries.length;
      for (const [key, entry] of entries) {
        if (featured.length >= 4) break;
        const descId = String(entry?.model || entry?.body?.__desc_id || key);
        const mapped =
          carNamesMap[descId.toLowerCase()] ||
          descId.replace(/^car_/, "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        if (mapped && !featured.includes(mapped)) featured.push(mapped);
      }
    } else if (unwrapped?.cars?.items) {
      const entries = Object.entries<any>(unwrapped.cars.items);
      vehicleCount = entries.length;
      for (const [key, item] of entries) {
        if (featured.length >= 4) break;
        let parsedExternal: any = null;
        if (bundledCarsMap[key]) {
          try {
            parsedExternal = JSON.parse(bundledCarsMap[key]);
          } catch (_) {}
        }
        const descId = String(parsedExternal?.__desc_id || item?.__desc_id || key);
        const mapped =
          carNamesMap[descId.toLowerCase()] ||
          descId.replace(/^car_/, "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        if (mapped && !featured.includes(mapped)) featured.push(mapped);
      }
    }
  } else if (fallbackDescription) {
    const m = fallbackDescription.match(/(\d+)\s+Vehicle/i);
    if (m) vehicleCount = parseInt(m[1], 10) || 0;
  }
  return { vehicle_count: vehicleCount, featured_models: featured };
}

const baseAccountSnapshotCache = new Map<
  string,
  {
    bundle: any;
    summary: { vehicle_count: number; featured_models: string[] };
    cached_at: number;
  }
>();

function getSafeBaseAccountSnapshotFile(idOrLabel: string): string {
  const clean = String(idOrLabel || "base")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 80);
  return path.join(BASE_ACCOUNT_SNAPSHOTS_DIR, `${clean}.json`);
}

async function loadBaseAccountSnapshot(baseAcc: any, forceLive = false): Promise<any | null> {
  if (!baseAcc) return null;
  const cacheKey = String(baseAcc.id || baseAcc.label || baseAcc.email || "");
  if (!cacheKey) return null;

  if (!forceLive) {
    const mem = baseAccountSnapshotCache.get(cacheKey);
    if (mem && Date.now() - mem.cached_at < 15 * 60 * 1000) {
      return mem.bundle;
    }
    try {
      const diskFile = getSafeBaseAccountSnapshotFile(cacheKey);
      if (fs.existsSync(diskFile)) {
        const parsed = JSON.parse(fs.readFileSync(diskFile, "utf-8"));
        const summary = extractVehicleSummaryFromSourceProfile(parsed, baseAcc.description);
        baseAccountSnapshotCache.set(cacheKey, {
          bundle: parsed,
          summary,
          cached_at: Date.now(),
        });
        return parsed;
      }
    } catch (_) {}
  }

  if (baseAcc.email && baseAcc.password) {
    try {
      const session = await getAccountSession(String(baseAcc.email).trim(), String(baseAcc.password).trim(), false);
      if (session?.profile) {
        const carsStorage = await fetchCarsStorage(session.headers, true);
        const bundle = { profile: session.profile, cars: carsStorage };
        const summary = extractVehicleSummaryFromSourceProfile(bundle, baseAcc.description);
        baseAccountSnapshotCache.set(cacheKey, {
          bundle,
          summary,
          cached_at: Date.now(),
        });

        try {
          if (!fs.existsSync(BASE_ACCOUNT_SNAPSHOTS_DIR)) {
            fs.mkdirSync(BASE_ACCOUNT_SNAPSHOTS_DIR, { recursive: true });
          }
          fs.writeFileSync(getSafeBaseAccountSnapshotFile(cacheKey), JSON.stringify(bundle), "utf-8");
        } catch (_) {}

        baseAcc.vehicle_count = summary.vehicle_count;
        baseAcc.featured_models = summary.featured_models;
        return bundle;
      }
    } catch (err: any) {
      console.warn(`[BaseAccountSnapshot] Could not fetch live snapshot for ${baseAcc.label}:`, err?.message);
    }
  }

  // Fallback to cached memory or disk if live login failed
  const memFallback = baseAccountSnapshotCache.get(cacheKey);
  if (memFallback) return memFallback.bundle;
  try {
    const diskFile = getSafeBaseAccountSnapshotFile(cacheKey);
    if (fs.existsSync(diskFile)) {
      return JSON.parse(fs.readFileSync(diskFile, "utf-8"));
    }
  } catch (_) {}
  return null;
}

async function getBaseAccountSummary(baseAcc: any): Promise<{
  vehicle_count: number;
  featured_models: string[];
}> {
  const cacheKey = String(baseAcc?.id || baseAcc?.label || "");
  const mem = baseAccountSnapshotCache.get(cacheKey);
  if (mem) return mem.summary;

  try {
    const diskFile = getSafeBaseAccountSnapshotFile(cacheKey);
    if (fs.existsSync(diskFile)) {
      const parsed = JSON.parse(fs.readFileSync(diskFile, "utf-8"));
      const summary = extractVehicleSummaryFromSourceProfile(parsed, baseAcc?.description);
      baseAccountSnapshotCache.set(cacheKey, {
        bundle: parsed,
        summary,
        cached_at: Date.now(),
      });
      return summary;
    }
  } catch (_) {}

  if (typeof baseAcc?.vehicle_count === "number" && baseAcc.vehicle_count > 0) {
    // Trigger background refresh without blocking response
    loadBaseAccountSnapshot(baseAcc, false).catch(() => {});
    return {
      vehicle_count: baseAcc.vehicle_count,
      featured_models: Array.isArray(baseAcc.featured_models) ? baseAcc.featured_models : [],
    };
  }

  // Try quick live snapshot fetch (up to 3.5s) so newly added base accounts populate immediately
  try {
    const bundle = await Promise.race([
      loadBaseAccountSnapshot(baseAcc, false),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
    ]);
    if (bundle) {
      return extractVehicleSummaryFromSourceProfile(bundle, baseAcc?.description);
    }
  } catch (_) {}

  return extractVehicleSummaryFromSourceProfile(null, baseAcc?.description);
}

async function getProfileSetSummary(setRow: { label: string; storage_path: string; description?: string }): Promise<{
  vehicle_count: number;
  featured_models: string[];
}> {
  const cached = profileSetPreviewCache.get(setRow.label);
  if (cached && Date.now() - cached.cached_at < 5 * 60 * 1000) {
    return { vehicle_count: cached.vehicle_count, featured_models: cached.featured_models };
  }

  let sourceProfile: any = loadDefaultProfileSetAsset(setRow.label);
  if (!sourceProfile && setRow.storage_path) {
    try {
      const { data: fileData, error } = await supabaseAdmin.storage
        .from("profile-sets")
        .download(setRow.storage_path);
      if (!error && fileData) {
        sourceProfile = JSON.parse(await fileData.text());
      }
    } catch (_) {}
  }

  const summary = extractVehicleSummaryFromSourceProfile(sourceProfile, setRow.description);

  profileSetPreviewCache.set(setRow.label, {
    vehicle_count: summary.vehicle_count,
    featured_models: summary.featured_models,
    cached_at: Date.now(),
  });
  return summary;
}

async function loadStoreReceipts(force = false): Promise<PaymentReceiptRecord[]> {
  if (storeReceiptsLoaded && !force) return storeReceipts;
  let merged: PaymentReceiptRecord[] = [];
  try {
    if (fs.existsSync(STORE_RECEIPTS_LOCAL_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_RECEIPTS_LOCAL_FILE, "utf-8"));
      if (Array.isArray(parsed)) merged = parsed;
    }
  } catch (_) {}

  try {
    const { data, error } = await supabaseAdmin.storage
      .from("profile-sets")
      .download("system/store_receipts.json");
    if (!error && data) {
      const parsed = JSON.parse(await data.text());
      if (Array.isArray(parsed)) merged = parsed;
    }
  } catch (_) {}

  storeReceipts = merged;
  storeReceiptsLoaded = true;
  return storeReceipts;
}

async function saveStoreReceipts(): Promise<void> {
  try {
    const dir = path.dirname(STORE_RECEIPTS_LOCAL_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(STORE_RECEIPTS_LOCAL_FILE, JSON.stringify(storeReceipts, null, 2), "utf-8");
  } catch (_) {}

  try {
    await supabaseAdmin.storage
      .from("profile-sets")
      .upload("system/store_receipts.json", Buffer.from(JSON.stringify(storeReceipts, null, 2)), {
        contentType: "application/json",
        cacheControl: "0",
        upsert: true,
      });
  } catch (err: any) {
    console.warn("[StoreReceipts] Storage sync note:", err?.message);
  }
}

function getSafeLocalReceiptPath(storagePath: string): string | null {
  const filename = path.basename(String(storagePath || ""));
  if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
  const resolved = path.resolve(RECEIPTS_LOCAL_DIR, filename);
  if (!resolved.startsWith(RECEIPTS_LOCAL_DIR + path.sep)) return null;
  return resolved;
}

async function storeReceiptImageFile(
  receipt: PaymentReceiptRecord,
  imageBuffer: Buffer
): Promise<void> {
  try {
    if (!fs.existsSync(RECEIPTS_LOCAL_DIR)) fs.mkdirSync(RECEIPTS_LOCAL_DIR, { recursive: true });
    const localPath = getSafeLocalReceiptPath(receipt.storage_path);
    if (localPath) fs.writeFileSync(localPath, imageBuffer);
  } catch (_) {}

  try {
    await supabaseAdmin.storage
      .from("profile-sets")
      .upload(receipt.storage_path, imageBuffer, {
        contentType: receipt.mime_type,
        cacheControl: "0",
        upsert: true,
      });
  } catch (err: any) {
    console.warn("[StoreReceipts] Image upload note:", err?.message);
  }

  // Optional DB table mirror if payment_receipts table exists in Supabase Postgres
  try {
    await supabaseAdmin.from("payment_receipts").insert([
      {
        id: receipt.id,
        order_id: receipt.order_id,
        order_reference: receipt.order_reference,
        storage_path: receipt.storage_path,
        mime_type: receipt.mime_type,
        sha256: receipt.sha256,
        reference_number: receipt.reference_number,
        expected_amount: receipt.expected_amount,
        detected_amount: receipt.detected_amount,
        ai_status: receipt.ai_status,
        created_at: receipt.created_at,
      },
    ]);
  } catch (_) {}
}

async function readReceiptImageFile(
  receipt: PaymentReceiptRecord
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  try {
    const { data, error } = await supabaseAdmin.storage
      .from("profile-sets")
      .download(receipt.storage_path);
    if (!error && data) {
      const ab = await data.arrayBuffer();
      return { buffer: Buffer.from(ab), mimeType: receipt.mime_type };
    }
  } catch (_) {}

  const localPath = getSafeLocalReceiptPath(receipt.storage_path);
  if (localPath && fs.existsSync(localPath)) {
    return { buffer: fs.readFileSync(localPath), mimeType: receipt.mime_type };
  }
  return null;
}

function decodeAndValidateReceiptImage(rawDataUrl: string): {
  buffer: Buffer;
  mimeType: string;
  ext: string;
  sha256: string;
} {
  const str = String(rawDataUrl || "").trim();
  const match = str.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new Error("Please upload a valid payment receipt image (PNG, JPG, or WEBP).");
  }
  const normalizedMime = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const base64Clean = match[2].replace(/\s+/g, "");
  const buffer = Buffer.from(base64Clean, "base64");

  if (buffer.length < 100) {
    throw new Error("Uploaded receipt image is empty or corrupted.");
  }
  const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
  if (buffer.length > MAX_RECEIPT_BYTES) {
    throw new Error("Payment receipt image must be under 5 MB.");
  }

  // Verify actual file magic bytes match claimed image type
  const isPng =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isWebp =
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP";

  if (!isPng && !isJpeg && !isWebp) {
    throw new Error("Unsupported image file signature. Please upload a genuine PNG, JPG, or WEBP screenshot.");
  }

  const detectedMime = isPng ? "image/png" : isJpeg ? "image/jpeg" : "image/webp";
  const ext = isPng ? "png" : isJpeg ? "jpg" : "webp";
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");

  return {
    buffer,
    mimeType: detectedMime || normalizedMime,
    ext,
    sha256,
  };
}

async function purgePaymentReceipts(options: {
  mode: "midnight" | "all";
  reason: string;
}): Promise<{ deletedCount: number; remainingCount: number; purgedAt: string }> {
  const cfg = await loadStoreConfig();
  await loadStoreReceipts(true);
  await loadStoreOrders();

  const tz = cfg.receipt_purge_timezone || "Asia/Manila";
  const todayKey = getCalendarDateKey(new Date(), tz);
  const nowIso = new Date().toISOString();

  const toDelete =
    options.mode === "all"
      ? [...storeReceipts]
      : storeReceipts.filter((r) => {
          const recKey = r.created_day_key || getCalendarDateKey(new Date(r.created_at), tz);
          return recKey < todayKey;
        });

  if (toDelete.length === 0) {
    if (options.mode === "midnight") {
      lastPurgeDayKey = todayKey;
    }
    return { deletedCount: 0, remainingCount: storeReceipts.length, purgedAt: nowIso };
  }

  const deleteIds = new Set(toDelete.map((r) => r.id));
  const storagePaths = toDelete.map((r) => r.storage_path).filter(Boolean);

  // 1. Delete from Supabase Storage
  if (storagePaths.length > 0) {
    try {
      await supabaseAdmin.storage.from("profile-sets").remove(storagePaths);
    } catch (err: any) {
      console.warn("[ReceiptPurge] Supabase Storage delete note:", err?.message);
    }
  }

  // 2. Delete local fallback receipt files (with path confinement check)
  for (const r of toDelete) {
    const localPath = getSafeLocalReceiptPath(r.storage_path);
    if (localPath && fs.existsSync(localPath)) {
      try {
        fs.unlinkSync(localPath);
      } catch (_) {}
    }
  }

  // 3. Delete rows from optional Supabase payment_receipts table
  try {
    if (options.mode === "all") {
      await supabaseAdmin.from("payment_receipts").delete().neq("id", "");
    } else {
      await supabaseAdmin.from("payment_receipts").delete().in("id", Array.from(deleteIds));
    }
  } catch (_) {}

  // 4. Update in-memory & persisted receipt registry and mark orders as purged
  storeReceipts = storeReceipts.filter((r) => !deleteIds.has(r.id));
  await saveStoreReceipts();

  let ordersTouched = false;
  for (const order of storeOrders) {
    if (order.receipt_id && deleteIds.has(order.receipt_id)) {
      order.receipt_id = null;
      order.receipt_purged_at = nowIso;
      ordersTouched = true;
    }
  }
  if (ordersTouched) {
    await saveStoreOrders();
  }

  lastReceiptPurgeAt = nowIso;
  lastReceiptPurgeCount = toDelete.length;
  if (options.mode === "midnight") {
    lastPurgeDayKey = todayKey;
  }

  console.log(
    `[ReceiptPurge] Deleted ${toDelete.length} payment receipt(s) (${options.reason}, tz=${tz}). Remaining: ${storeReceipts.length}`
  );

  await notifyAdmin(
    `<b>Daily Receipt Cleanup</b>\nDeleted <b>${toDelete.length}</b> payment receipt(s) from database & storage (${escapeHtml(options.reason)}).\nTimezone: ${escapeHtml(tz)}`
  );

  return { deletedCount: toDelete.length, remainingCount: storeReceipts.length, purgedAt: nowIso };
}

function startMidnightReceiptPurgeScheduler() {
  const checkMidnight = async () => {
    try {
      const cfg = await loadStoreConfig();
      const tz = cfg.receipt_purge_timezone || "Asia/Manila";
      const now = new Date();
      const todayKey = getCalendarDateKey(now, tz);
      const { hour } = getClockTimeInZone(now, tz);

      // Run automatically whenever a new calendar day starts (12:00 AM) or on first startup if older receipts exist
      if (lastPurgeDayKey !== todayKey) {
        const res = await purgePaymentReceipts({
          mode: "midnight",
          reason: hour === 0 ? "Scheduled 12:00 AM Daily Purge" : "Catch-up Post-Midnight Purge",
        });
        if (res.deletedCount === 0) {
          lastPurgeDayKey = todayKey;
        }
      }
    } catch (err: any) {
      console.warn("[ReceiptPurge] Scheduler tick notice:", err?.message);
    }
  };

  setTimeout(() => {
    checkMidnight().catch(() => {});
  }, 5000);
  setInterval(() => {
    checkMidnight().catch(() => {});
  }, 60 * 1000);
}

loadStoreConfig().catch(() => {});
loadStoreOrders().catch(() => {});
loadStoreReceipts().catch(() => {});
loadBaseAccountsFromSupabase().catch(() => {});
startMidnightReceiptPurgeScheduler();

async function getAvailableProfileSetRows(): Promise<
  Array<{ id: string; label: string; storage_path: string; description?: string; created_at?: string }>
> {
  try {
    await ensureCatalogSynced();
    const { data, error } = await supabaseAdmin
      .from("profile_sets")
      .select("id, label, storage_path, description, created_at")
      .order("created_at", { ascending: true });
    if (!error && Array.isArray(data) && data.length > 0) {
      return data;
    }
  } catch (_) {}

  const deletedLabels = await loadDeletedDefaultSetLabels().catch(() => new Set<string>());
  return DEFAULT_PROFILE_SET_ASSETS.filter(
    (item) => !deletedLabels.has(item.label) && fs.existsSync(item.assetPath)
  ).map((item, idx) => ({
    id: `default-${idx + 1}`,
    label: item.label,
    storage_path: item.storagePath,
    description: DEFAULT_STORE_PROFILE_SET_META[item.label]?.description || "",
    created_at: new Date().toISOString(),
  }));
}

// Public Client Storefront Catalog (returns ONLY admin-enabled Base Accounts & Tools, zero internal paths or source emails)
app.get("/api/store/catalog", async (req, res) => {
  try {
    const cfg = await loadStoreConfig();
    const baseAccounts = await loadBaseAccountsFromSupabase();

    const visibleSets = [];
    for (let i = 0; i < baseAccounts.length; i++) {
      const acc = baseAccounts[i];
      if (acc.is_active === false) continue;
      const ctrl = getBaseAccountStoreControl(acc, i);
      if (!ctrl.store_visible) continue;
      const summary = await getBaseAccountSummary(acc);
      visibleSets.push({
        id: acc.id,
        label: acc.label,
        display_name: ctrl.display_name,
        description: ctrl.description,
        price: ctrl.price,
        cover_image: ctrl.cover_image,
        gallery_images: ctrl.gallery_images || [],
        vehicle_count: summary.vehicle_count,
        featured_models: summary.featured_models,
      });
    }

    const visibleTools = Object.values(cfg.tools)
      .filter((t) => t.store_visible)
      .map((t) => ({
        id: t.id,
        name: t.name,
        category: t.category,
        description: t.description,
        price: t.price,
      }));

    res.json({
      store: {
        store_name: cfg.store_name,
        hero_headline: cfg.hero_headline,
        hero_subheadline: cfg.hero_subheadline,
        currency_symbol: cfg.currency_symbol,
        contact_label: cfg.contact_label,
        contact_url: cfg.contact_url,
        store_enabled: cfg.store_enabled,
        gcash_number: cfg.gcash_number,
        gcash_name: cfg.gcash_name,
        gcash_qr_url: cfg.gcash_qr_url,
        payment_instructions: cfg.payment_instructions,
        ai_verification_enabled: cfg.ai_verification_enabled,
        auto_fulfill_enabled: cfg.auto_fulfill_enabled,
        receipt_purge_timezone: cfg.receipt_purge_timezone,
        currency_pricing: {
          silver_price_per_million: cfg.silver_price_per_million,
          gold_price_per_thousand: cfg.gold_price_per_thousand,
          min_price: cfg.currency_min_price,
          max_silver: cfg.currency_max_silver,
          max_gold: cfg.currency_max_gold,
        },
        currency_packages: (cfg.currency_packages || [])
          .filter((p) => p.enabled !== false)
          .sort((a, b) => a.price - b.price),
      },
      profile_sets: cfg.store_enabled ? visibleSets : [],
      tools: cfg.store_enabled ? visibleTools : [],
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to load store catalog" });
  }
});

// Public Storefront: Inspect cars inside a VISIBLE Base Account (or fallback Profile Set)
app.get("/api/store/profile-sets/:label/cars", async (req, res) => {
  try {
    const cfg = await loadStoreConfig();
    if (!cfg.store_enabled) {
      return res.status(403).json({ error: "Storefront is currently closed" });
    }

    const label = String(req.params.label || "").trim();
    const baseAccounts = await loadBaseAccountsFromSupabase();
    const baseIdx = baseAccounts.findIndex((a) => a.label === label || a.id === label);

    let sourceProfile: any = null;
    let resolvedLabel = label;
    let resolvedDisplayName = label;

    if (baseIdx >= 0) {
      const baseAcc = baseAccounts[baseIdx];
      const ctrl = getBaseAccountStoreControl(baseAcc, baseIdx);
      if (baseAcc.is_active === false || !ctrl.store_visible) {
        return res.status(404).json({ error: "Account is not available in the store" });
      }
      resolvedLabel = baseAcc.label;
      resolvedDisplayName = ctrl.display_name;
      sourceProfile = await loadBaseAccountSnapshot(baseAcc, false);
      if (!sourceProfile) {
        return res.status(400).json({ error: "Unable to load vehicles for this base account" });
      }
    } else {
      const setRows = await getAvailableProfileSetRows();
      const idx = setRows.findIndex((r) => r.label === label);
      if (idx < 0) return res.status(404).json({ error: "Account not found" });

      const setRow = setRows[idx];
      const ctrl = getProfileSetControl(setRow.label, idx, setRow.description);
      if (!ctrl.store_visible) {
        return res.status(404).json({ error: "Account is not available in the store" });
      }
      resolvedLabel = setRow.label;
      resolvedDisplayName = ctrl.display_name;

      try {
        const { data: fileData, error: fileError } = await supabaseAdmin.storage
          .from("profile-sets")
          .download(setRow.storage_path);
        if (!fileError && fileData) {
          sourceProfile = JSON.parse(await fileData.text());
        }
      } catch (_) {}
      if (!sourceProfile) {
        sourceProfile = loadDefaultProfileSetAsset(label);
      }
      if (!sourceProfile) {
        return res.status(400).json({ error: "Unable to load vehicles for this pack" });
      }
    }

    const thumbMap: Record<string, string> = {};
    const suffixThumbMap: Record<string, string> = {};
    const recordThumb = (descIdStr?: string | null, url?: string | null) => {
      if (!descIdStr || !url) return;
      const norm = descIdStr.toLowerCase().trim();
      thumbMap[norm] = url;
      if (norm.includes(":")) {
        const suffix = norm.split(":").slice(1).join(":").trim();
        if (suffix && !suffixThumbMap[suffix]) suffixThumbMap[suffix] = url;
      }
    };
    Object.values(localVehicleMetadata).forEach((m) => recordThumb(m.desc_id, m.thumbnail_url));
    try {
      const { data: metaList } = await supabaseAdmin.from("vehicle_metadata").select("desc_id, thumbnail_url");
      (metaList || []).forEach((m) => recordThumb(m.desc_id, m.thumbnail_url));
    } catch (_) {}

    const resolveThumb = (keys: string[]) => {
      for (const k of keys) {
        const norm = k.toLowerCase();
        if (thumbMap[norm]) return thumbMap[norm];
      }
      for (const k of keys) {
        const norm = k.toLowerCase();
        if (!norm.includes(":") && suffixThumbMap[norm]) return suffixThumbMap[norm];
      }
      return null;
    };

    const getStage = (tuning: Record<string, any>, cellIdx: string, partPrefix: string) => {
      const cell = tuning[cellIdx];
      const parts = cell?.stack?._lv?.value?.cells || cell?.stack?.lv?.value?.cells || cell?.stack?.value?.cells;
      if (!parts) return "Stock";
      let maxStage = 0;
      Object.values(parts).forEach((p: any) => {
        const id = p.stack?.id || "";
        const match = id.match(new RegExp(`${partPrefix}_(\\d+)`));
        if (match) maxStage = Math.max(maxStage, parseInt(match[1], 10));
      });
      return maxStage > 0 ? `Stage ${maxStage}` : "Stock";
    };

    const unwrapped = modifiers.unwrapProfilePayload(sourceProfile);
    const resolvedSource = unwrapped.profile;
    const bundledCarsMap = unwrapped.bundledCars;

    let carsList: any[] = [];
    if (resolvedSource?.format === 2 && resolvedSource?.cars && !resolvedSource.cars.items) {
      carsList = Object.entries<any>(resolvedSource.cars).map(([key, entry]) => {
        const carBody = entry?.body || entry || {};
        const descId = String(entry?.model || carBody.__desc_id || key);
        const mappedName = carNamesMap[descId.toLowerCase()] || "";
        const displayName =
          carBody.name ||
          carBody.custom_name ||
          mappedName ||
          descId.replace(/^car_/, "").replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase());
        const tuning = carBody.tuning?.cells || {};
        return {
          key,
          name: displayName,
          descId,
          thumbnail: resolveThumb([`${resolvedLabel}:${key}`, `${resolvedLabel}:${descId}`, descId, key]),
          specs: {
            engine: getStage(tuning, "0", "engine"),
            body: getStage(tuning, "1", "body"),
            transmission: getStage(tuning, "2", "transmission"),
            suspension: getStage(tuning, "3", "suspension"),
          },
        };
      });
    } else {
      const carsDict = resolvedSource?.cars?.items || {};
      carsList = Object.keys(carsDict).map((key) => {
        const car = carsDict[key] || {};
        let externalBody: any = null;
        if (bundledCarsMap[key]) {
          try {
            externalBody = JSON.parse(bundledCarsMap[key]);
          } catch (_) {}
        }
        const fullCar = externalBody || car;
        const descId = String(fullCar.__desc_id || car.__desc_id || key);
        const mappedName = carNamesMap[descId.toLowerCase()] || "";
        const displayName =
          fullCar.name ||
          fullCar.custom_name ||
          car.name ||
          mappedName ||
          descId.replace(/^car_/, "").replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase());
        const tuning = fullCar.tuning?.cells || {};
        return {
          key,
          name: displayName,
          descId,
          thumbnail: resolveThumb([`${resolvedLabel}:${key}`, `${resolvedLabel}:${descId}`, descId, key]),
          specs: {
            engine: getStage(tuning, "0", "engine"),
            body: getStage(tuning, "1", "body"),
            transmission: getStage(tuning, "2", "transmission"),
            suspension: getStage(tuning, "3", "suspension"),
          },
        };
      });
    }

    res.json({
      label: resolvedLabel,
      display_name: resolvedDisplayName,
      cars: carsList,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to load vehicle list" });
  }
});

// Public Storefront: Load all curated injectable vehicles across Profile Sets for Custom Car Injection
app.get("/api/store/car-injection/catalog", async (req, res) => {
  try {
    const cfg = await loadStoreConfig();
    if (!cfg.store_enabled) {
      return res.status(403).json({ error: "Storefront is currently closed" });
    }

    const thumbMap: Record<string, string> = {};
    const suffixThumbMap: Record<string, string> = {};
    const recordThumb = (descIdStr?: string | null, url?: string | null) => {
      if (!descIdStr || !url) return;
      const norm = descIdStr.toLowerCase().trim();
      thumbMap[norm] = url;
      if (norm.includes(":")) {
        const suffix = norm.split(":").slice(1).join(":").trim();
        if (suffix && !suffixThumbMap[suffix]) suffixThumbMap[suffix] = url;
      }
    };
    Object.values(localVehicleMetadata).forEach((m) => recordThumb(m.desc_id, m.thumbnail_url));
    try {
      const { data: metaList } = await supabaseAdmin.from("vehicle_metadata").select("desc_id, thumbnail_url");
      (metaList || []).forEach((m) => recordThumb(m.desc_id, m.thumbnail_url));
    } catch (_) {}

    const resolveThumb = (keys: string[]) => {
      for (const k of keys) {
        const norm = k.toLowerCase();
        if (thumbMap[norm]) return thumbMap[norm];
      }
      for (const k of keys) {
        const norm = k.toLowerCase();
        if (!norm.includes(":") && suffixThumbMap[norm]) return suffixThumbMap[norm];
      }
      return null;
    };

    const getStage = (tuning: Record<string, any>, cellIdx: string, partPrefix: string) => {
      const cell = tuning[cellIdx];
      const parts = cell?.stack?._lv?.value?.cells || cell?.stack?.lv?.value?.cells || cell?.stack?.value?.cells;
      if (!parts) return "Stock";
      let maxStage = 0;
      Object.values(parts).forEach((p: any) => {
        const id = p.stack?.id || "";
        const match = id.match(new RegExp(`${partPrefix}_(\\d+)`));
        if (match) maxStage = Math.max(maxStage, parseInt(match[1], 10));
      });
      return maxStage > 0 ? `Stage ${maxStage}` : "Stock";
    };

    const setRows = await getAvailableProfileSetRows();
    const sources: Array<{ label: string; display_name: string; car_count: number }> = [];
    const allCars: Array<{
      uid: string;
      source_label: string;
      source_name: string;
      key: string;
      name: string;
      descId: string;
      thumbnail: string | null;
      specs: { engine: string; body: string; transmission: string; suspension: string };
    }> = [];

    for (let idx = 0; idx < setRows.length; idx++) {
      const setRow = setRows[idx];
      const ctrl = getProfileSetControl(setRow.label, idx, setRow.description);
      let sourceProfile = loadDefaultProfileSetAsset(setRow.label);
      if (!sourceProfile && setRow.storage_path) {
        try {
          const { data: fileData, error: fileError } = await supabaseAdmin.storage
            .from("profile-sets")
            .download(setRow.storage_path);
          if (!fileError && fileData) {
            sourceProfile = JSON.parse(await fileData.text());
          }
        } catch (_) {}
      }
      if (!sourceProfile) continue;

      const unwrapped = modifiers.unwrapProfilePayload(sourceProfile);
      const resolvedSource = unwrapped.profile;
      const bundledCarsMap = unwrapped.bundledCars;
      let packCars: typeof allCars = [];

      if (resolvedSource?.format === 2 && resolvedSource?.cars && !resolvedSource.cars.items) {
        packCars = Object.entries<any>(resolvedSource.cars).map(([key, entry]) => {
          const carBody = entry?.body || entry || {};
          const descId = String(entry?.model || carBody.__desc_id || key);
          const mappedName = carNamesMap[descId.toLowerCase()] || "";
          const displayName =
            carBody.name ||
            carBody.custom_name ||
            mappedName ||
            descId.replace(/^car_/, "").replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase());
          const tuning = carBody.tuning?.cells || {};
          return {
            uid: `${setRow.label}::${key}`,
            source_label: setRow.label,
            source_name: ctrl.display_name,
            key,
            name: displayName,
            descId,
            thumbnail: resolveThumb([`${setRow.label}:${key}`, `${setRow.label}:${descId}`, descId, key]),
            specs: {
              engine: getStage(tuning, "0", "engine"),
              body: getStage(tuning, "1", "body"),
              transmission: getStage(tuning, "2", "transmission"),
              suspension: getStage(tuning, "3", "suspension"),
            },
          };
        });
      } else {
        const carsDict = resolvedSource?.cars?.items || {};
        packCars = Object.keys(carsDict).map((key) => {
          const car = carsDict[key] || {};
          let externalBody: any = null;
          if (bundledCarsMap[key]) {
            try {
              externalBody = JSON.parse(bundledCarsMap[key]);
            } catch (_) {}
          }
          const fullCar = externalBody || car;
          const descId = String(fullCar.__desc_id || car.__desc_id || key);
          const mappedName = carNamesMap[descId.toLowerCase()] || "";
          const displayName =
            fullCar.name ||
            fullCar.custom_name ||
            car.name ||
            mappedName ||
            descId.replace(/^car_/, "").replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase());
          const tuning = fullCar.tuning?.cells || {};
          return {
            uid: `${setRow.label}::${key}`,
            source_label: setRow.label,
            source_name: ctrl.display_name,
            key,
            name: displayName,
            descId,
            thumbnail: resolveThumb([`${setRow.label}:${key}`, `${setRow.label}:${descId}`, descId, key]),
            specs: {
              engine: getStage(tuning, "0", "engine"),
              body: getStage(tuning, "1", "body"),
              transmission: getStage(tuning, "2", "transmission"),
              suspension: getStage(tuning, "3", "suspension"),
            },
          };
        });
      }

      if (packCars.length > 0) {
        sources.push({
          label: setRow.label,
          display_name: ctrl.display_name,
          car_count: packCars.length,
        });
        allCars.push(...packCars);
      }
    }

    res.json({
      sources,
      cars: allCars,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to load injectable vehicle catalog" });
  }
});

async function loadSourceProfileForLabel(label: string): Promise<any | null> {
  const baseAccounts = await loadBaseAccountsFromSupabase();
  const baseAcc = baseAccounts.find((a) => a.label === label || a.id === label);
  if (baseAcc) {
    const bundle = await loadBaseAccountSnapshot(baseAcc, true);
    if (bundle) return bundle;
  }

  const setRows = await getAvailableProfileSetRows();
  const match = setRows.find((r) => r.label === label);
  if (match?.storage_path) {
    try {
      const { data: fileData, error } = await supabaseAdmin.storage
        .from("profile-sets")
        .download(match.storage_path);
      if (!error && fileData) {
        return JSON.parse(await fileData.text());
      }
    } catch (_) {}
  }
  return loadDefaultProfileSetAsset(label);
}

async function fulfillStoreOrderOnCarXAccount(
  order: StoreOrder,
  carxEmail: string,
  carxPassword: string,
  cfg: StoreConfig
): Promise<StoreOrderFulfillment> {
  const steps: StoreOrderFulfillmentStep[] = [];
  const hasWipeClone = order.items.some(
    (i) =>
      (i.type === "tool" && i.id === "wipe_and_clone") ||
      (i.type === "profile_set" && i.clone_mode !== "inject_only")
  );

  let targetProfile: any;
  let headers: Record<string, string>;
  let revision: string | null = null;

  try {
    const session = await getAccountSession(carxEmail, carxPassword, hasWipeClone);
    targetProfile = session.profile;
    headers = session.headers;
    revision = session.revision ?? null;
  } catch (err: any) {
    return {
      status: "failed",
      steps: [
        {
          item: "CarX Account Login",
          ok: false,
          message: err?.message || "Failed to authenticate with CarX Street cloud servers.",
        },
      ],
    };
  }

  const pushProfileSafely = async (prof: any): Promise<string> => {
    if (modifiers.hasInlineCarBodies(prof) && (Number(prof?.data_version) || 0) >= 77) {
      const existingExt = await fetchCarsStorage(headers);
      const migrated = modifiers.migrateInlineCarsToExternal(prof, existingExt);
      modifiers.statisticalAlignSoft(migrated.profile);
      modifiers.pruneCarLinks(migrated.profile);
      modifiers.normalizeTimestamps(migrated.profile);
      const pushRes = await pushAccountCars(
        headers,
        migrated.profile,
        migrated.carsStorage,
        revision,
        migrated.migrated
      );
      targetProfile = migrated.profile;
      revision = pushRes.revision;
      return pushRes.revision;
    }
    modifiers.statisticalAlignSoft(prof);
    modifiers.pruneCarLinks(prof);
    modifiers.normalizeTimestamps(prof);
    const newRev = await pushPartUpdate(headers, prof, null, revision);
    revision = newRev;
    return newRev;
  };

  // Run wipe_and_clone first if included, then profile sets, then individual tools
  const orderedItems = [...order.items].sort((a, b) => {
    const rank = (it: StoreOrderItem) =>
      it.type === "tool" && it.id === "wipe_and_clone" ? 0 : it.type === "profile_set" ? 1 : 2;
    return rank(a) - rank(b);
  });

  const firstOrderedSetItem = orderedItems.find((i) => i.type === "profile_set");
  let fullClonePerformed = false;

  for (const item of orderedItems) {
    try {
      if (item.type === "profile_set") {
        const sourceProfile = await loadSourceProfileForLabel(item.id);
        if (!sourceProfile) {
          throw new Error(`Profile set '${item.id}' data could not be loaded.`);
        }

        const shouldFullClone = item.clone_mode !== "inject_only" && !fullClonePerformed;
        if (shouldFullClone) {
          const targetExistingCars = await fetchCarsStorage(headers, true);
          const cloned = modifiers.prepareWipeAndCloneData(
            sourceProfile,
            targetProfile,
            null,
            targetExistingCars,
            getFallbackCatalogCars()
          );
          const pushRes = await pushAccountCars(
            headers,
            cloned.profile,
            cloned.carsStorage,
            revision,
            cloned.added
          );
          targetProfile = cloned.profile;
          revision = pushRes.revision;
          fullClonePerformed = true;

          await saveWipeCloneHistoryEntry({
            id: crypto.randomUUID(),
            user_id: "storefront",
            user_email: order.customer_name || "Store Client",
            email: carxEmail,
            password: "",
            source_identifier: `Store Clone: ${item.id} (${order.reference})`,
            status: "success",
            message: `Cloned full profile & ${cloned.added.length} vehicle(s) onto ${carxEmail}.`,
            created_at: new Date().toISOString(),
          });

          steps.push({
            item: item.name,
            ok: true,
            message: `Cloned full profile set & synced ${cloned.added.length} vehicle(s) to ${carxEmail}.`,
          });
          continue;
        }

        const unwrappedSrc = modifiers.unwrapProfilePayload(sourceProfile);
        const resolvedSrc = unwrappedSrc.profile;
        const bundledCarsMap = unwrappedSrc.bundledCars;
        const fallbackCatalogCars = getFallbackCatalogCars();
        const entries: modifiers.CarEntryInput[] = [];

        if (resolvedSrc?.format === 2 && resolvedSrc?.cars && !resolvedSrc.cars.items) {
          for (const [key, entry] of Object.entries<any>(resolvedSrc.cars)) {
            if (!entry || typeof entry !== "object") continue;
            const model = String(entry.model || entry.body?.__desc_id || key);
            entries.push({ model, body: entry.body || entry });
          }
        } else if (resolvedSrc?.cars?.items) {
          for (const [key, carObj] of Object.entries<any>(resolvedSrc.cars.items)) {
            if (!carObj || typeof carObj !== "object") continue;
            let body: any = carObj;
            if (bundledCarsMap[key]) {
              try {
                body = JSON.parse(bundledCarsMap[key]);
              } catch (_) {}
            }
            const model = String(carObj.__desc_id || body?.__desc_id || key);
            const isStubOnly = !body || Object.keys(body).every((k) => k === "__desc_id" || k === "id");
            if (isStubOnly && fallbackCatalogCars?.[model]) {
              body = fallbackCatalogCars[model].body || fallbackCatalogCars[model];
            }
            entries.push({ model, body });
          }
        }

        const existingStorage = await fetchCarsStorage(headers);
        const resInject = modifiers.addCarsToExternalStorage(targetProfile, existingStorage, entries, {
          skipOwned: true,
          maxOut: false,
        });
        if (resInject.added.length > 0) {
          const carsToPush = [...resInject.migrated, ...resInject.added];
          const pushRes = await pushAccountCars(
            headers,
            resInject.profile,
            resInject.carsStorage,
            revision,
            carsToPush
          );
          targetProfile = resInject.profile;
          revision = pushRes.revision;
          steps.push({
            item: item.name,
            ok: true,
            message: `Injected ${resInject.added.length} vehicle(s) to cloud garage.`,
          });
        } else {
          steps.push({
            item: item.name,
            ok: true,
            message: "Account already owned all vehicles in this pack.",
          });
        }
        continue;
      }

      // Tool / Account Services
      switch (item.id) {
        case "wipe_and_clone": {
          if (fullClonePerformed) {
            steps.push({
              item: item.name,
              ok: true,
              message: "Full profile clone already completed with selected profile set.",
            });
            break;
          }
          const setLabel = firstOrderedSetItem?.id || "fb_firstsetsp1";
          const sourceProfile = await loadSourceProfileForLabel(setLabel);
          if (!sourceProfile) throw new Error(`Base set '${setLabel}' unavailable for clone.`);
          const targetExistingCars = await fetchCarsStorage(headers, true);
          const cloned = modifiers.prepareWipeAndCloneData(
            sourceProfile,
            targetProfile,
            null,
            targetExistingCars,
            getFallbackCatalogCars()
          );
          const pushRes = await pushAccountCars(
            headers,
            cloned.profile,
            cloned.carsStorage,
            revision,
            cloned.added
          );
          targetProfile = cloned.profile;
          revision = pushRes.revision;
          steps.push({
            item: item.name,
            ok: true,
            message: `Cloned full profile & ${cloned.added.length} vehicle(s).`,
          });
          break;
        }
        case "car_injector": {
          const selectedList = Array.isArray(item.selected_cars) ? item.selected_cars : [];
          if (selectedList.length === 0) {
            throw new Error("No vehicles were specified for Custom Car Injection.");
          }

          const bySource = new Map<string, string[]>();
          for (const sel of selectedList) {
            const srcLabel = String(sel.source_label || "fb_firstsetsp1").trim();
            const carKey = String(sel.key || "").trim();
            if (!srcLabel || !carKey) continue;
            const list = bySource.get(srcLabel) || [];
            list.push(carKey);
            bySource.set(srcLabel, list);
          }

          const fallbackCatalogCars = getFallbackCatalogCars();
          const entriesToInject: modifiers.CarEntryInput[] = [];

          for (const [srcLabel, carKeys] of bySource.entries()) {
            const sourceProfile = await loadSourceProfileForLabel(srcLabel);
            if (!sourceProfile) continue;
            const unwrappedSrc = modifiers.unwrapProfilePayload(sourceProfile);
            const resolvedSrc = unwrappedSrc.profile;
            const bundledCarsMap = unwrappedSrc.bundledCars;
            const lookupByKey = new Map<string, modifiers.CarEntryInput>();

            if (resolvedSrc?.format === 2 && resolvedSrc?.cars && !resolvedSrc.cars.items) {
              for (const [key, entry] of Object.entries<any>(resolvedSrc.cars)) {
                if (!entry || typeof entry !== "object") continue;
                const model = String(entry.model || entry.body?.__desc_id || key);
                const body = entry.body || entry;
                const carEntry: modifiers.CarEntryInput = { model, body };
                lookupByKey.set(key.toLowerCase(), carEntry);
                lookupByKey.set(model.toLowerCase(), carEntry);
                if (entry.source_car_id) lookupByKey.set(String(entry.source_car_id).toLowerCase(), carEntry);
              }
            } else if (resolvedSrc?.cars?.items) {
              for (const [key, carObj] of Object.entries<any>(resolvedSrc.cars.items)) {
                if (!carObj || typeof carObj !== "object") continue;
                let body: any = carObj;
                if (bundledCarsMap[key]) {
                  try {
                    body = JSON.parse(bundledCarsMap[key]);
                  } catch (_) {}
                }
                const model = String(carObj.__desc_id || body?.__desc_id || key);
                const isStubOnly = !body || Object.keys(body).every((k) => k === "__desc_id" || k === "id");
                if (isStubOnly && fallbackCatalogCars?.[model]) {
                  body = fallbackCatalogCars[model].body || fallbackCatalogCars[model];
                }
                const carEntry: modifiers.CarEntryInput = { model, body };
                lookupByKey.set(key.toLowerCase(), carEntry);
                lookupByKey.set(model.toLowerCase(), carEntry);
                if (carObj.id) lookupByKey.set(String(carObj.id).toLowerCase(), carEntry);
              }
            }

            for (const rawKey of carKeys) {
              const matched = lookupByKey.get(rawKey.toLowerCase());
              if (matched) entriesToInject.push(matched);
            }
          }

          if (entriesToInject.length === 0) {
            throw new Error("Could not resolve selected vehicle data from catalog.");
          }

          const existingStorage = await fetchCarsStorage(headers);
          const resInject = modifiers.addCarsToExternalStorage(targetProfile, existingStorage, entriesToInject, {
            skipOwned: false,
            maxOut: Boolean(item.max_out),
          });
          if (resInject.added.length > 0) {
            const carsToPush = [...resInject.migrated, ...resInject.added];
            const pushRes = await pushAccountCars(
              headers,
              resInject.profile,
              resInject.carsStorage,
              revision,
              carsToPush
            );
            targetProfile = resInject.profile;
            revision = pushRes.revision;
          }
          steps.push({
            item: item.name,
            ok: true,
            message: `Injected ${resInject.added.length} selected vehicle(s) to cloud garage.`,
          });
          break;
        }
        case "currency_edit": {
          const perUnitSilver =
            item.custom_silver !== undefined ? Math.max(0, Math.trunc(item.custom_silver)) : (cfg.currency_pack_silver || 50000000);
          const perUnitGold =
            item.custom_gold !== undefined ? Math.max(0, Math.trunc(item.custom_gold)) : (cfg.currency_pack_gold || 50000);
          const silverAdd = Math.min(modifiers.SOFT_TARGET_CAP, perUnitSilver * item.quantity);
          const goldAdd = Math.min(modifiers.HARD_TARGET_CAP, perUnitGold * item.quantity);
          const xpAdd = Math.max(0, (cfg.currency_pack_xp || 0) * item.quantity);
          const firstSave = !revision;
          const curSoft = Math.trunc(Number(targetProfile?.resources?.soft?.amount) || 0);
          const curHard = Math.trunc(Number(targetProfile?.resources?.hard?.amount) || 0);
          const targetSoft = Math.min(curSoft + silverAdd, modifiers.SOFT_TARGET_CAP);
          const targetHard = Math.min(curHard + goldAdd, modifiers.HARD_TARGET_CAP);

          if (firstSave && (targetSoft > modifiers.SOFT_CAP || targetHard > modifiers.HARD_CAP)) {
            let currentProf = modifiers.setMoney(
              targetProfile,
              Math.min(targetSoft, modifiers.SOFT_MAX),
              Math.min(targetHard, modifiers.HARD_MAX),
              xpAdd > 0 ? xpAdd : null,
              true
            );
            modifiers.statisticalAlignSoft(currentProf);
            modifiers.normalizeTimestamps(currentProf);
            revision = await pushPartUpdate(headers, currentProf, null, revision);
            await new Promise((resolve) => setTimeout(resolve, 25000));
            currentProf = modifiers.setMoney(currentProf, targetSoft, targetHard, xpAdd > 0 ? xpAdd : null, false);
            modifiers.statisticalAlignSoft(currentProf);
            modifiers.normalizeTimestamps(currentProf);
            revision = await pushPartUpdate(headers, currentProf, null, revision);
            targetProfile = currentProf;
          } else {
            targetProfile = modifiers.addMoney(targetProfile, silverAdd, goldAdd, xpAdd, firstSave);
            await pushProfileSafely(targetProfile);
          }

          steps.push({
            item: item.name,
            ok: true,
            message: `Added ${silverAdd.toLocaleString()} Silver & ${goldAdd.toLocaleString()} Gold.`,
          });
          break;
        }
        case "max_xp_boost": {
          targetProfile = modifiers.setMoney(targetProfile, null, null, 93_000, false);
          if (
            targetProfile?.resources?.experience &&
            typeof targetProfile.resources.experience === "object"
          ) {
            targetProfile.resources.experience.award_index = 49;
          }
          await pushProfileSafely(targetProfile);
          steps.push({
            item: item.name,
            ok: true,
            message: "Set driver experience to 93,000 XP (Max Level).",
          });
          break;
        }
        case "map_unlocker": {
          modifiers.unlockMaps(targetProfile);
          modifiers.unlockApartments(targetProfile);
          modifiers.unlockLocations(targetProfile);
          await pushProfileSafely(targetProfile);
          steps.push({
            item: item.name,
            ok: true,
            message: "Unlocked all maps, locations, and apartments.",
          });
          break;
        }
        case "battle_pass": {
          const bpRes = await autocompleteBattlePass(headers);
          steps.push({
            item: item.name,
            ok: true,
            message: bpRes.message || "Completed Street Pass & EP tasks.",
          });
          break;
        }
        case "inventory_injector": {
          modifiers.injectEliteInventory(targetProfile);
          await pushProfileSafely(targetProfile);
          steps.push({
            item: item.name,
            ok: true,
            message: "Injected elite tuning & styling inventory.",
          });
          break;
        }
        case "cooldown_bypass": {
          modifiers.resetDeliveryCooldowns(targetProfile);
          await pushProfileSafely(targetProfile);
          steps.push({
            item: item.name,
            ok: true,
            message: "Reset all delivery cooldown timers.",
          });
          break;
        }
        case "nomaps_bug_fixer": {
          const existingStorage = await fetchCarsStorage(headers);
          const repairRes = modifiers.repairProfileAndNoMapsBug(targetProfile, existingStorage);
          modifiers.statisticalAlignSoft(targetProfile);
          modifiers.pruneCarLinks(targetProfile);
          modifiers.normalizeTimestamps(targetProfile);
          const pushEntries =
            repairRes.carsToPush.length > 0
              ? repairRes.carsToPush
              : targetProfile.cars?.external
              ? Object.keys(repairRes.carsStorage.cars).map((cid) => ({
                  cid,
                  model: String(targetProfile.cars?.items?.[cid]?.__desc_id || ""),
                }))
              : [];
          const pushRes = await pushAccountCars(
            headers,
            targetProfile,
            repairRes.carsStorage,
            revision,
            pushEntries
          );
          revision = pushRes.revision;
          steps.push({
            item: item.name,
            ok: true,
            message: "Profile & no-maps repair completed.",
          });
          break;
        }
        case "plate_unlocker":
        case "avatar_banner_frame_unlocker":
        case "emoji_unlocker": {
          const { data: rows } = await supabaseAdmin.from("cosmetics").select("key, category, is_active");
          const keys = (rows || [])
            .filter((r: any) => {
              if (!r?.key || r.is_active === false) return false;
              const cat = String(r.category || "").trim().toLowerCase();
              const k = String(r.key).trim().toLowerCase();
              const base = k.startsWith("unlock_") ? k.slice(7) : k;
              if (item.id === "plate_unlocker") {
                return (
                  ["plate", "plates", "numberplate", "number_plate"].includes(cat) ||
                  base.startsWith("plate_") ||
                  base.startsWith("numberplate")
                );
              }
              if (item.id === "emoji_unlocker") {
                return ["emoji", "emojis"].includes(cat) || base.startsWith("emoji_");
              }
              const isOther = ["plate", "plates", "numberplate", "number_plate", "emoji", "emojis", "rim", "rims"].includes(cat);
              return (
                ["avatar", "avatars", "banner", "banners", "frame", "frames", "profile", "profile_cosmetics", "cosmetic"].includes(cat) ||
                (!isOther && (base.startsWith("avatar_") || base.startsWith("banner_") || base.startsWith("frame_")))
              );
            })
            .map((r: any) => String(r.key).trim());
          const uniqueKeys = Array.from(new Set(keys));
          const cosType =
            item.id === "plate_unlocker"
              ? "plate"
              : item.id === "emoji_unlocker"
              ? "emoji"
              : "profile_cosmetics";
          modifiers.unlockCosmetics(targetProfile, uniqueKeys, cosType);
          await pushProfileSafely(targetProfile);
          steps.push({
            item: item.name,
            ok: true,
            message: `Unlocked ${uniqueKeys.length} cosmetic item(s).`,
          });
          break;
        }
        default: {
          steps.push({
            item: item.name,
            ok: false,
            message: "Queued for manual specialist completion.",
          });
          break;
        }
      }
    } catch (err: any) {
      steps.push({
        item: item.name,
        ok: false,
        message: err?.message || "Failed to execute this service.",
      });
    }
  }

  const okCount = steps.filter((s) => s.ok).length;
  const status: StoreOrderFulfillment["status"] =
    okCount === steps.length ? "completed" : okCount > 0 ? "partial" : "failed";

  return {
    status,
    steps,
    completed_at: new Date().toISOString(),
  };
}

// Public Storefront: Step 1 — Pre-verify Client CarX Street Account before Payment
app.post("/api/store/verify-account", async (req, res) => {
  try {
    const cfg = await loadStoreConfig();
    if (!cfg.store_enabled) {
      return res.status(403).json({ error: "Storefront is currently paused." });
    }

    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim();
    const now = Date.now();
    const recent = (storeVerifyRateLimit.get(ip) || []).filter((ts) => now - ts < 15 * 60 * 1000);
    if (recent.length >= 15) {
      return res.status(429).json({ error: "Too many account verification attempts. Please wait a few minutes." });
    }
    recent.push(now);
    storeVerifyRateLimit.set(ip, recent);

    const carxEmail = String(req.body?.carx_email || "").trim().slice(0, 120);
    const carxPassword = String(req.body?.carx_password || "").trim().slice(0, 120);
    if (!carxEmail || !carxPassword) {
      return res.status(400).json({ error: "CarX Street email and password are required." });
    }

    const session = await getAccountSession(carxEmail, carxPassword, false);
    const stats = extractProfileStats(session.profile);
    const nickname =
      session.profile?.player_info?.nickname ||
      session.profile?.nickname ||
      session.profile?.name ||
      carxEmail.split("@")[0];

    res.json({
      valid: true,
      account: {
        email: carxEmail,
        nickname,
        silver: Number(stats.silver) || 0,
        gold: Number(stats.gold) || 0,
        car_count: Number(stats.cars_count) || 0,
        level: Number(stats.level) || 1,
      },
    });
  } catch (err: any) {
    res.status(400).json({
      valid: false,
      error: err?.message || "Could not sign in to that CarX Street account. Check your email and password.",
    });
  }
});

// Public Storefront: Step 2 & 3 — Submit Client Order + Payment Receipt -> OpenRouter AI Check -> Telegram Forward -> Auto-Fulfill Account
app.post("/api/store/orders", async (req, res) => {
  try {
    const cfg = await loadStoreConfig();
    if (!cfg.store_enabled) {
      return res.status(403).json({ error: "The store is currently not accepting new orders." });
    }

    // Simple IP rate limiting (max 10 orders / 15 min per IP)
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim();
    const now = Date.now();
    const recent = (storeOrderRateLimit.get(ip) || []).filter((ts) => now - ts < 15 * 60 * 1000);
    if (recent.length >= 10) {
      return res.status(429).json({ error: "Too many order requests. Please wait a few minutes and try again." });
    }
    recent.push(now);
    storeOrderRateLimit.set(ip, recent);

    const customerName = String(req.body?.customer_name || "").trim().slice(0, 80);
    const contactHandle = String(req.body?.contact_handle || "").trim().slice(0, 100);
    const carxEmail = String(req.body?.carx_email || "").trim().slice(0, 120);
    // Client CarX password is kept strictly in memory for automated fulfillment and NEVER persisted
    const carxPassword = String(req.body?.carx_password || "").trim().slice(0, 120);
    const paymentMethod = String(req.body?.payment_method || "Direct Transfer").trim().slice(0, 60);
    const notes = String(req.body?.notes || "").trim().slice(0, 400);
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const receiptImageRaw = typeof req.body?.receipt_image === "string" ? req.body.receipt_image.trim() : "";

    if (!customerName) {
      return res.status(400).json({ error: "Your name is required." });
    }
    if (!carxEmail) {
      return res.status(400).json({ error: "Your CarX Street account email is required." });
    }
    if (rawItems.length === 0 || rawItems.length > 25) {
      return res.status(400).json({ error: "Please add at least one item to your order." });
    }

    const setRows = await getAvailableProfileSetRows();
    const baseAccounts = await loadBaseAccountsFromSupabase();
    const visibleSetsByLabel = new Map<string, StoreProfileSetControl>();
    setRows.forEach((row, idx) => {
      const ctrl = getProfileSetControl(row.label, idx, row.description);
      if (ctrl.store_visible) visibleSetsByLabel.set(row.label, ctrl);
    });
    baseAccounts.forEach((acc, idx) => {
      if (acc.is_active === false) return;
      const ctrl = getBaseAccountStoreControl(acc, idx);
      if (ctrl.store_visible) {
        visibleSetsByLabel.set(acc.label, ctrl);
        visibleSetsByLabel.set(acc.id, ctrl);
      }
    });

    const verifiedItems: StoreOrderItem[] = [];
    for (const rawItem of rawItems) {
      const itemType = rawItem?.type === "profile_set" ? "profile_set" : rawItem?.type === "tool" ? "tool" : null;
      const itemId = String(rawItem?.id || "").trim();
      const qty = Math.max(1, Math.min(10, Math.trunc(Number(rawItem?.quantity) || 1)));
      if (!itemType || !itemId) continue;

      if (itemType === "profile_set") {
        const setCtrl = visibleSetsByLabel.get(itemId);
        if (!setCtrl) {
          return res.status(400).json({ error: `Profile set '${itemId}' is no longer available.` });
        }
        const cloneMode: "wipe_and_clone" | "inject_only" =
          rawItem?.clone_mode === "inject_only" ? "inject_only" : "wipe_and_clone";
        const modeSuffix = cloneMode === "inject_only" ? "Inject Cars Only" : "Full Account Clone";
        verifiedItems.push({
          type: "profile_set",
          id: setCtrl.label,
          name: `${setCtrl.display_name} (${modeSuffix})`,
          price: setCtrl.price,
          quantity: 1,
          clone_mode: cloneMode,
        });
      } else {
        const toolCtrl = cfg.tools[itemId];
        if (!toolCtrl || !toolCtrl.store_visible) {
          return res.status(400).json({ error: `Service '${itemId}' is no longer available.` });
        }
        if (toolCtrl.id === "currency_edit") {
          const pkgId = String(rawItem?.currency_package_id || "").trim();
          const enabledPkgs = (cfg.currency_packages || []).filter((p) => p.enabled !== false);
          let matchedPkg = pkgId ? enabledPkgs.find((p) => p.id === pkgId) : undefined;
          if (!matchedPkg && (rawItem?.custom_silver !== undefined || rawItem?.custom_gold !== undefined)) {
            const reqSilver = Math.trunc(Number(rawItem?.custom_silver) || 0);
            const reqGold = Math.trunc(Number(rawItem?.custom_gold) || 0);
            matchedPkg = enabledPkgs.find((p) => p.silver === reqSilver && p.gold === reqGold);
          }
          if (!matchedPkg) {
            return res.status(400).json({ error: "Please select a valid Silver & Gold package." });
          }
          verifiedItems.push({
            type: "tool",
            id: toolCtrl.id,
            name: `${toolCtrl.name} (${formatCurrencyPackageLabel(matchedPkg)})`,
            price: matchedPkg.price,
            quantity: qty,
            currency_package_id: matchedPkg.id,
            custom_silver: matchedPkg.silver,
            custom_gold: matchedPkg.gold,
          });
        } else if (toolCtrl.id === "car_injector") {
          const rawSelected = Array.isArray(rawItem?.selected_cars) ? rawItem.selected_cars : [];
          const selectedCars: SelectedInjectionCar[] = rawSelected
            .map((c: any) => ({
              source_label: String(c?.source_label || "fb_firstsetsp1").trim(),
              key: String(c?.key || "").trim(),
              name: String(c?.name || "").trim().slice(0, 80),
            }))
            .filter((c: SelectedInjectionCar) => Boolean(c.source_label && c.key))
            .slice(0, 120);
          if (selectedCars.length === 0) {
            return res.status(400).json({ error: "Please choose at least one vehicle for Custom Car Injection." });
          }
          const maxOut = Boolean(rawItem?.max_out);
          const carPreview = selectedCars
            .slice(0, 3)
            .map((c) => c.name || c.key)
            .join(", ");
          const countLabel = `${selectedCars.length} Vehicle${selectedCars.length === 1 ? "" : "s"}${
            carPreview ? `: ${carPreview}${selectedCars.length > 3 ? ` +${selectedCars.length - 3} more` : ""}` : ""
          }${maxOut ? " · Maxed" : ""}`;
          verifiedItems.push({
            type: "tool",
            id: toolCtrl.id,
            name: `${toolCtrl.name} (${countLabel})`,
            price: toolCtrl.price,
            quantity: 1,
            selected_cars: selectedCars,
            max_out: maxOut,
          });
        } else {
          verifiedItems.push({
            type: "tool",
            id: toolCtrl.id,
            name: toolCtrl.name,
            price: toolCtrl.price,
            quantity: qty,
          });
        }
      }
    }

    if (verifiedItems.length === 0) {
      return res.status(400).json({ error: "No valid catalog items found in order." });
    }

    const total = Math.round(verifiedItems.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;
    const refNum = Math.floor(1000 + Math.random() * 9000);
    const orderId = crypto.randomUUID();
    const orderRef = `CX-${refNum}`;
    const createdAt = new Date().toISOString();

    let decodedReceipt: ReturnType<typeof decodeAndValidateReceiptImage> | null = null;
    if (receiptImageRaw) {
      try {
        decodedReceipt = decodeAndValidateReceiptImage(receiptImageRaw);
      } catch (imgErr: any) {
        return res.status(400).json({ error: imgErr?.message || "Invalid payment receipt image." });
      }

      // Layer 1: Prevent reusing the exact same receipt screenshot on multiple orders (even after 12:00 AM image purge)
      await loadStoreReceipts();
      await loadStoreOrders();
      const duplicateByHash =
        storeReceipts.find((r) => r.sha256 === decodedReceipt!.sha256) ||
        storeOrders.find((o) => o.receipt_sha256 === decodedReceipt!.sha256);
      if (duplicateByHash) {
        const prevRef = "order_reference" in duplicateByHash ? duplicateByHash.order_reference : duplicateByHash.reference;
        return res.status(409).json({
          error: `This payment receipt was already submitted on order ${prevRef}. Please upload a new payment receipt.`,
        });
      }
    }

    let aiVerification: StoreOrderAiVerification | undefined;
    let receiptRecord: PaymentReceiptRecord | null = null;

    if (decodedReceipt) {
      if (cfg.ai_verification_enabled) {
        const aiRes: ReceiptVerificationResult = await verifyPaymentReceiptWithOpenRouter({
          imageBuffer: decodedReceipt.buffer,
          mimeType: decodedReceipt.mimeType,
          expectedAmount: total,
          currencySymbol: cfg.currency_symbol,
          paymentMethod,
          paymentInstructions: cfg.payment_instructions,
          expectedGcashNumber: cfg.gcash_number,
          expectedGcashName: cfg.gcash_name,
          model: cfg.openrouter_model,
          fallbackModels: cfg.openrouter_fallback_models,
        });

        // Layer 2: Guard against duplicate payment transaction reference numbers (even if screenshot is cropped/re-taken or past 12:00 AM purge)
        if (aiRes.reference_number) {
          const normRef = aiRes.reference_number.trim().toLowerCase();
          const duplicateReceiptRef = storeReceipts.find(
            (r) => r.reference_number && r.reference_number.trim().toLowerCase() === normRef
          );
          const duplicateOrderRef = storeOrders.find(
            (o) =>
              o.ai_verification?.reference_number &&
              o.ai_verification.reference_number.trim().toLowerCase() === normRef &&
              o.status !== "cancelled"
          );
          const matchedPrevRef = duplicateReceiptRef?.order_reference || duplicateOrderRef?.reference;
          if (matchedPrevRef) {
            aiRes.status = "rejected";
            aiRes.reason = `Duplicate payment reference (${aiRes.reference_number}) was already used on order ${matchedPrevRef}. Auto-delivery blocked.`;
          }
        }

        aiVerification = {
          status: aiRes.status,
          detected_amount: aiRes.detected_amount,
          detected_currency: aiRes.detected_currency,
          reference_number: aiRes.reference_number,
          payment_provider: aiRes.payment_provider,
          recipient_name: aiRes.recipient_name,
          recipient_number: aiRes.recipient_number,
          confidence: aiRes.confidence,
          reason: aiRes.reason,
          model_used: aiRes.model_used,
          checked_at: new Date().toISOString(),
        };
      } else {
        aiVerification = {
          status: "skipped",
          detected_amount: null,
          detected_currency: "",
          reference_number: "",
          payment_provider: paymentMethod,
          confidence: 0,
          reason: "AI receipt verification is disabled by admin. Sent to Telegram for manual review.",
          model_used: cfg.openrouter_model,
          checked_at: new Date().toISOString(),
        };
      }

      const receiptId = crypto.randomUUID();
      const tz = cfg.receipt_purge_timezone || "Asia/Manila";
      receiptRecord = {
        id: receiptId,
        order_id: orderId,
        order_reference: orderRef,
        storage_path: `receipts/${receiptId}.${decodedReceipt.ext}`,
        mime_type: decodedReceipt.mimeType,
        sha256: decodedReceipt.sha256,
        reference_number: aiVerification.reference_number || "",
        expected_amount: total,
        detected_amount: aiVerification.detected_amount,
        ai_status: aiVerification.status,
        created_at: createdAt,
        created_day_key: getCalendarDateKey(new Date(createdAt), tz),
      };

      await storeReceiptImageFile(receiptRecord, decodedReceipt.buffer);
      storeReceipts.unshift(receiptRecord);
      await saveStoreReceipts();
    }

    const newOrder: StoreOrder = {
      id: orderId,
      reference: orderRef,
      customer_name: customerName,
      contact_handle: contactHandle,
      carx_email: carxEmail,
      payment_method: paymentMethod,
      notes,
      items: verifiedItems,
      total,
      currency_symbol: cfg.currency_symbol,
      status: "pending",
      created_at: createdAt,
      receipt_id: receiptRecord?.id || null,
      receipt_sha256: decodedReceipt?.sha256 || null,
      receipt_purged_at: null,
      telegram_forwarded: false,
      ai_verification: aiVerification,
      fulfillment: {
        status: "not_started",
        steps: [],
      },
    };

    const itemsSummary = verifiedItems
      .map((i) => `• ${escapeHtml(i.name)} x${i.quantity} (${escapeHtml(cfg.currency_symbol)}${i.price * i.quantity})`)
      .join("\n");

    const aiStatusLabel = aiVerification
      ? `${aiVerification.status.toUpperCase()} (${aiVerification.confidence}%)${
          aiVerification.detected_amount !== null
            ? ` — Detected: ${escapeHtml(aiVerification.detected_currency || cfg.currency_symbol)}${aiVerification.detected_amount}`
            : ""
        }${aiVerification.reference_number ? `\nReceipt Ref: ${escapeHtml(aiVerification.reference_number)}` : ""}\nAI Note: ${escapeHtml(aiVerification.reason)}`
      : "No receipt image attached";

    const telegramCaption =
      `<b>New Store Order ${escapeHtml(newOrder.reference)}</b>\n` +
      `Client: ${escapeHtml(customerName)}\n` +
      (contactHandle ? `Contact: ${escapeHtml(contactHandle)}\n` : "") +
      `CarX Email: ${escapeHtml(carxEmail)}\n` +
      `Payment: ${escapeHtml(paymentMethod)}\n` +
      `Items:\n${itemsSummary}\n` +
      `Expected Total: <b>${escapeHtml(cfg.currency_symbol)}${total}</b>\n` +
      `AI Receipt Check: <b>${aiStatusLabel}</b>` +
      (notes ? `\nNotes: ${escapeHtml(notes)}` : "") +
      `\n<i>Receipt auto-deletes at 12:00 AM (${escapeHtml(cfg.receipt_purge_timezone)})</i>`;

    // Forward receipt image directly to Telegram Admin chat
    if (decodedReceipt && receiptRecord) {
      newOrder.telegram_forwarded = await notifyAdminPhoto(
        decodedReceipt.buffer,
        `${newOrder.reference}.${decodedReceipt.ext}`,
        telegramCaption
      );
    } else {
      await notifyAdmin(telegramCaption);
    }

    // If OpenRouter AI validated the payment AND auto-fulfill is enabled AND client gave CarX password -> process account now!
    if (aiVerification?.status === "validated" && cfg.auto_fulfill_enabled && carxEmail && carxPassword) {
      newOrder.status = "processing";
      const fulfillment = await fulfillStoreOrderOnCarXAccount(newOrder, carxEmail, carxPassword, cfg);
      newOrder.fulfillment = fulfillment;
      if (fulfillment.status === "completed") {
        newOrder.status = "completed";
      } else {
        newOrder.status = "processing";
      }

      const stepLines = fulfillment.steps
        .map((s) => `${s.ok ? "✅" : "⚠️"} ${escapeHtml(s.item)}: ${escapeHtml(s.message)}`)
        .join("\n");
      await notifyAdmin(
        `<b>Auto-Fulfillment ${fulfillment.status.toUpperCase()} — ${escapeHtml(newOrder.reference)}</b>\n` +
          `Account: ${escapeHtml(carxEmail)}\n${stepLines}`
      );
    }

    await loadStoreOrders();
    storeOrders.unshift(newOrder);
    if (storeOrders.length > 500) storeOrders = storeOrders.slice(0, 500);
    await saveStoreOrders();

    res.status(201).json({
      success: true,
      order: newOrder,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to place order" });
  }
});

// Public & Admin: Interactive Payment & Auto-Delivery Workflow Simulator
app.post("/api/store/simulate-workflow", async (req, res) => {
  try {
    const cfg = await loadStoreConfig();
    const scenarioRaw = String(req.body?.scenario || "valid").trim().toLowerCase();
    const scenario: "valid" | "underpaid" | "wrong_number" | "duplicate" =
      scenarioRaw === "underpaid"
        ? "underpaid"
        : scenarioRaw === "wrong_number"
        ? "wrong_number"
        : scenarioRaw === "duplicate"
        ? "duplicate"
        : "valid";

    const customerName = String(req.body?.customer_name || "Alex Rivera (Demo)").trim().slice(0, 80);
    const carxEmail = String(req.body?.carx_email || "demo.driver@carxstreet.test").trim().slice(0, 120);
    const paymentMethod = String(req.body?.payment_method || "GCash / Local Transfer").trim().slice(0, 60);
    const runLiveAi = Boolean(req.body?.run_live_ai);
    const recordTestOrder = Boolean(req.body?.record_test_order);
    const receiptImageRaw = typeof req.body?.receipt_image === "string" ? req.body.receipt_image.trim() : "";

    const rawItems = Array.isArray(req.body?.items) && req.body.items.length > 0
      ? req.body.items
      : [
          {
            type: "tool",
            id: "currency_edit",
            name: "Silver, Gold & XP Top-Up (2.5M Silver + 2.9K Gold)",
            price: 50,
            quantity: 1,
            currency_package_id: "tier_50",
            custom_silver: 2_500_000,
            custom_gold: 2_900,
          },
        ];

    const simulatedItems: StoreOrderItem[] = rawItems.slice(0, 10).map((it: any) => ({
      type: it?.type === "profile_set" ? "profile_set" : "tool",
      id: String(it?.id || "currency_edit"),
      name: String(it?.name || "Silver, Gold & XP Top-Up"),
      price: Math.max(1, Number(it?.price) || 50),
      quantity: Math.max(1, Math.min(10, Math.trunc(Number(it?.quantity) || 1))),
      ...(it?.clone_mode ? { clone_mode: it.clone_mode } : {}),
      ...(it?.currency_package_id ? { currency_package_id: String(it.currency_package_id) } : {}),
      ...(it?.custom_silver !== undefined ? { custom_silver: Number(it.custom_silver) } : {}),
      ...(it?.custom_gold !== undefined ? { custom_gold: Number(it.custom_gold) } : {}),
    }));

    const expectedTotal =
      Math.round(simulatedItems.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;
    const simulatedSentAmount =
      scenario === "underpaid" ? Math.max(1, Math.round(expectedTotal * 0.4 * 100) / 100) : expectedTotal;

    const orderRef = `SIM-${Math.floor(1000 + Math.random() * 9000)}`;
    const receiptRefNumber =
      scenario === "duplicate"
        ? "GC-9081726354"
        : `GC-${Math.floor(1000000000 + Math.random() * 9000000000)}`;
    const nowIso = new Date().toISOString();

    let decodedReceipt: ReturnType<typeof decodeAndValidateReceiptImage> | null = null;
    if (receiptImageRaw) {
      try {
        decodedReceipt = decodeAndValidateReceiptImage(receiptImageRaw);
      } catch (_) {}
    }

    // Stage 3: OpenRouter AI Verification (either live or simulated)
    let aiVerification: StoreOrderAiVerification;
    if (runLiveAi && decodedReceipt && String(process.env.OPENROUTER_API_KEY || "").trim()) {
      const liveRes = await verifyPaymentReceiptWithOpenRouter({
        imageBuffer: decodedReceipt.buffer,
        mimeType: decodedReceipt.mimeType,
        expectedAmount: expectedTotal,
        currencySymbol: cfg.currency_symbol,
        paymentMethod,
        paymentInstructions: cfg.payment_instructions,
        expectedGcashNumber: cfg.gcash_number,
        expectedGcashName: cfg.gcash_name,
        model: cfg.openrouter_model,
        fallbackModels: cfg.openrouter_fallback_models,
      });
      if (scenario === "duplicate" && liveRes.status === "validated") {
        liveRes.status = "rejected";
        liveRes.reason = `Simulated Duplicate Check: Reference (${liveRes.reference_number || receiptRefNumber}) was already redeemed on a previous order.`;
      }
      if (scenario === "wrong_number" && liveRes.status === "validated") {
        liveRes.status = "rejected";
        liveRes.reason = `Recipient number mismatch: receipt was sent to '+63 917 555 0199' (JU•N D.), but must be sent to ${cfg.gcash_number} (${cfg.gcash_name}).`;
      }
      aiVerification = {
        status: liveRes.status,
        detected_amount: liveRes.detected_amount,
        detected_currency: liveRes.detected_currency || cfg.currency_symbol,
        reference_number: liveRes.reference_number || receiptRefNumber,
        payment_provider: liveRes.payment_provider || paymentMethod,
        recipient_name: liveRes.recipient_name,
        recipient_number: liveRes.recipient_number,
        confidence: liveRes.confidence,
        reason: liveRes.reason,
        model_used: `${liveRes.model_used} (Live OpenRouter)`,
        checked_at: nowIso,
      };
    } else if (scenario === "valid") {
      aiVerification = {
        status: "validated",
        detected_amount: expectedTotal,
        detected_currency: cfg.currency_symbol,
        reference_number: receiptRefNumber,
        payment_provider: paymentMethod,
        recipient_name: "KA•L A.",
        recipient_number: cfg.gcash_number || "+63 912 396 3204",
        confidence: 98,
        reason: `Receipt screenshot shows a completed ${paymentMethod} transfer of ${cfg.currency_symbol}${expectedTotal} sent to ${cfg.gcash_number || "+63 912 396 3204"} (KA•L A.) matching the exact order total (${cfg.currency_symbol}${expectedTotal}). Reference ${receiptRefNumber} is unique.`,
        model_used: `${cfg.openrouter_model} (Simulation Engine)`,
        checked_at: nowIso,
      };
    } else if (scenario === "underpaid") {
      aiVerification = {
        status: "rejected",
        detected_amount: simulatedSentAmount,
        detected_currency: cfg.currency_symbol,
        reference_number: receiptRefNumber,
        payment_provider: paymentMethod,
        recipient_name: "KA•L A.",
        recipient_number: cfg.gcash_number || "+63 912 396 3204",
        confidence: 96,
        reason: `Amount mismatch detected: receipt shows ${cfg.currency_symbol}${simulatedSentAmount} sent to ${cfg.gcash_number || "+63 912 396 3204"}, which is less than the required order total of ${cfg.currency_symbol}${expectedTotal}. Auto-delivery blocked.`,
        model_used: `${cfg.openrouter_model} (Simulation Engine)`,
        checked_at: nowIso,
      };
    } else if (scenario === "wrong_number") {
      aiVerification = {
        status: "rejected",
        detected_amount: expectedTotal,
        detected_currency: cfg.currency_symbol,
        reference_number: receiptRefNumber,
        payment_provider: paymentMethod,
        recipient_name: "JU•N D.",
        recipient_number: "+63 917 555 0199",
        confidence: 97,
        reason: `Recipient number mismatch: receipt shows ${cfg.currency_symbol}${expectedTotal} was sent to '+63 917 555 0199' (JU•N D.), but store requires GCash number ${cfg.gcash_number || "+63 912 396 3204"} (${cfg.gcash_name || "Karl Abalunan — KA•L A."}). Auto-delivery blocked.`,
        model_used: `${cfg.openrouter_model} (Simulation Engine)`,
        checked_at: nowIso,
      };
    } else {
      aiVerification = {
        status: "rejected",
        detected_amount: expectedTotal,
        detected_currency: cfg.currency_symbol,
        reference_number: receiptRefNumber,
        payment_provider: paymentMethod,
        recipient_name: "KA•L A.",
        recipient_number: cfg.gcash_number || "+63 912 396 3204",
        confidence: 99,
        reason: `Anti-Replay Alert: Payment reference number ${receiptRefNumber} was already used on an earlier order. Auto-delivery blocked and flagged for admin review.`,
        model_used: `${cfg.openrouter_model} (Simulation Engine)`,
        checked_at: nowIso,
      };
    }

    // Stage 5: Simulated CarX 1.25.0 Cloud Account Delivery Steps
    const fulfillmentSteps: StoreOrderFulfillmentStep[] = [];
    if (aiVerification.status === "validated") {
      fulfillmentSteps.push({
        item: "CarX Street 1.25.0 Cloud Session",
        ok: true,
        message: `Authenticated ${carxEmail} and fetched live profile revision & external cars storage.`,
      });
      for (const it of simulatedItems) {
        if (it.type === "profile_set") {
          fulfillmentSteps.push({
            item: it.name,
            ok: true,
            message: `Executed Clone Manager full account transfer onto ${carxEmail} with statistical alignment and timestamp normalization.`,
          });
        } else if (it.id === "currency_edit") {
          const s = Number(it.custom_silver || 2_500_000) * it.quantity;
          const g = Number(it.custom_gold || 2_900) * it.quantity;
          fulfillmentSteps.push({
            item: it.name,
            ok: true,
            message: `Added +${s.toLocaleString()} Silver and +${g.toLocaleString()} Gold within CarX 1.25.0 safe caps.`,
          });
        } else if (it.id === "max_xp_boost") {
          fulfillmentSteps.push({
            item: it.name,
            ok: true,
            message: `Set driver experience to 93,000 XP (Max Level) on ${carxEmail} and pushed updated revision to CarX cloud.`,
          });
        } else if (it.id === "map_unlocker") {
          fulfillmentSteps.push({
            item: it.name,
            ok: true,
            message: `Unlocked all Sunset City map zones, club hubs, and apartments on ${carxEmail}.`,
          });
        } else {
          fulfillmentSteps.push({
            item: it.name,
            ok: true,
            message: `Applied ${it.name} modification and pushed updated revision to CarX cloud.`,
          });
        }
      }
    } else {
      fulfillmentSteps.push({
        item: "Auto-Delivery Gate",
        ok: false,
        message: `Skipped automatic CarX account sync because AI receipt status is '${aiVerification.status.toUpperCase()}'. Held for manual admin review.`,
      });
    }

    const fulfillment: StoreOrderFulfillment = {
      status: aiVerification.status === "validated" ? "completed" : "not_started",
      steps: fulfillmentSteps,
      ...(aiVerification.status === "validated" ? { completed_at: nowIso } : {}),
    };

    const telegramPreview =
      `New Store Order ${orderRef}\n` +
      `Client: ${customerName}\n` +
      `CarX Email: ${carxEmail}\n` +
      `Payment: ${paymentMethod}\n` +
      `Expected Total: ${cfg.currency_symbol}${expectedTotal}\n` +
      `AI Receipt Check: ${aiVerification.status.toUpperCase()} (${aiVerification.confidence}%) — Detected: ${aiVerification.detected_currency}${aiVerification.detected_amount}\n` +
      `Receipt Ref: ${aiVerification.reference_number}\n` +
      `AI Note: ${aiVerification.reason}\n` +
      `Receipt auto-deletes at 12:00 AM (${cfg.receipt_purge_timezone})`;

    const simulatedOrder: StoreOrder = {
      id: crypto.randomUUID(),
      reference: orderRef,
      customer_name: customerName,
      contact_handle: "Simulated Workflow",
      carx_email: carxEmail,
      payment_method: paymentMethod,
      notes: `Simulated (${scenario.toUpperCase()}) workflow test`,
      items: simulatedItems,
      total: expectedTotal,
      currency_symbol: cfg.currency_symbol,
      status: aiVerification.status === "validated" ? "completed" : "pending",
      created_at: nowIso,
      receipt_id: null,
      receipt_purged_at: null,
      telegram_forwarded: false,
      ai_verification: aiVerification,
      fulfillment,
    };

    if (recordTestOrder) {
      if (decodedReceipt) {
        const receiptId = crypto.randomUUID();
        const tz = cfg.receipt_purge_timezone || "Asia/Manila";
        const receiptRecord: PaymentReceiptRecord = {
          id: receiptId,
          order_id: simulatedOrder.id,
          order_reference: simulatedOrder.reference,
          storage_path: `receipts/${receiptId}.${decodedReceipt.ext}`,
          mime_type: decodedReceipt.mimeType,
          sha256: `${decodedReceipt.sha256}_sim_${Date.now()}`,
          reference_number: aiVerification.reference_number || "",
          expected_amount: expectedTotal,
          detected_amount: aiVerification.detected_amount,
          ai_status: aiVerification.status,
          created_at: nowIso,
          created_day_key: getCalendarDateKey(new Date(nowIso), tz),
        };
        await storeReceiptImageFile(receiptRecord, decodedReceipt.buffer);
        await loadStoreReceipts();
        storeReceipts.unshift(receiptRecord);
        await saveStoreReceipts();
        simulatedOrder.receipt_id = receiptId;
      }
      await loadStoreOrders();
      storeOrders.unshift(simulatedOrder);
      if (storeOrders.length > 500) storeOrders = storeOrders.slice(0, 500);
      await saveStoreOrders();
    }

    const stages = [
      {
        step: "01",
        title: "Step 1 · Target CarX Account Pre-Check",
        status: "passed" as const,
        detail: `Verified target CarX Street account (${carxEmail}) before payment.`,
      },
      {
        step: "02",
        title: "Step 2 · Receipt Upload & SHA-256 Anti-Replay Guard",
        status: scenario === "duplicate" ? ("failed" as const) : ("passed" as const),
        detail:
          scenario === "duplicate"
            ? `Receipt image decoded, but reference ${receiptRefNumber} matched an existing order in today's ledger.`
            : `Receipt screenshot validated (${decodedReceipt ? `${Math.round(decodedReceipt.buffer.length / 1024)} KB PNG` : "Synthetic Receipt"}) with unique SHA-256 hash.`,
      },
      {
        step: "03",
        title: "Step 3 · OpenRouter Vision AI Amount & Reference Check",
        status: aiVerification.status === "validated" ? ("passed" as const) : ("failed" as const),
        detail: aiVerification.reason,
      },
      {
        step: "04",
        title: "Step 4 · Telegram Photo Forward & 12:00 AM Purge Queue",
        status: "passed" as const,
        detail: `Receipt photo & AI verdict formatted for Telegram admin chat and scheduled for 12:00 AM (${cfg.receipt_purge_timezone}) auto-deletion.`,
      },
      {
        step: "05",
        title: "Step 5 · Automated CarX 1.25.0 Cloud Delivery",
        status: aiVerification.status === "validated" ? ("passed" as const) : ("blocked" as const),
        detail:
          aiVerification.status === "validated"
            ? `All ${simulatedItems.length} item(s) automatically synced to CarX Street cloud for ${carxEmail}.`
            : "Automatic account delivery blocked because payment verification did not pass.",
      },
    ];

    res.json({
      success: true,
      scenario,
      expected_total: expectedTotal,
      simulated_sent_amount: simulatedSentAmount,
      order: simulatedOrder,
      stages,
      telegram_preview: telegramPreview,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to run payment workflow simulation" });
  }
});

// Admin: Get Receipt Storage & 12:00 AM Auto-Purge Status
app.get("/api/admin/receipts/status", authenticate, isAdmin, async (req, res) => {
  const cfg = await loadStoreConfig();
  await loadStoreReceipts(true);
  res.json({
    stored_count: storeReceipts.length,
    timezone: cfg.receipt_purge_timezone,
    last_purge_at: lastReceiptPurgeAt,
    last_purge_count: lastReceiptPurgeCount,
    openrouter_configured: Boolean(String(process.env.OPENROUTER_API_KEY || "").trim()),
    telegram_configured: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.ADMIN_CHAT_ID),
  });
});

// Admin: Manually Purge All Stored Payment Receipts Immediately
app.post("/api/admin/receipts/purge", authenticate, isAdmin, async (req, res) => {
  try {
    const result = await purgePaymentReceipts({
      mode: "all",
      reason: `Manual Admin Purge by ${req.user?.email || "Admin"}`,
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to purge receipts" });
  }
});

// Admin: View Stored Payment Receipt Image for an Order (authenticated admin only, before 12:00 AM purge)
app.get("/api/admin/store-orders/:id/receipt", authenticate, isAdmin, async (req, res) => {
  await loadStoreOrders();
  await loadStoreReceipts();
  const order = storeOrders.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (!order.receipt_id) {
    return res.status(404).json({ error: "Receipt has been deleted or was not attached." });
  }
  const receipt = storeReceipts.find((r) => r.id === order.receipt_id);
  if (!receipt) {
    return res.status(404).json({ error: "Receipt has already been purged." });
  }
  const file = await readReceiptImageFile(receipt);
  if (!file) {
    return res.status(404).json({ error: "Receipt image file is no longer available." });
  }
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("Cache-Control", "no-store");
  res.send(file.buffer);
});

// Admin: Get Complete Store Configuration (all Base Accounts + all tools + store branding + payment/AI settings)
app.get("/api/admin/store-config", authenticate, isAdmin, async (req, res) => {
  try {
    const cfg = await loadStoreConfig(true);
    const baseAccounts = await loadBaseAccountsFromSupabase(true);

    const profileSets = [];
    for (let i = 0; i < baseAccounts.length; i++) {
      const acc = baseAccounts[i];
      const ctrl = getBaseAccountStoreControl(acc, i);
      const summary = await getBaseAccountSummary(acc);
      profileSets.push({
        id: acc.id,
        ...ctrl,
        vehicle_count: summary.vehicle_count,
        created_at: acc.created_at,
      });
    }

    res.json({
      store_name: cfg.store_name,
      hero_headline: cfg.hero_headline,
      hero_subheadline: cfg.hero_subheadline,
      currency_symbol: cfg.currency_symbol,
      contact_label: cfg.contact_label,
      contact_url: cfg.contact_url,
      store_enabled: cfg.store_enabled,
      gcash_number: cfg.gcash_number,
      gcash_name: cfg.gcash_name,
      gcash_qr_url: cfg.gcash_qr_url,
      payment_instructions: cfg.payment_instructions,
      ai_verification_enabled: cfg.ai_verification_enabled,
      auto_fulfill_enabled: cfg.auto_fulfill_enabled,
      openrouter_model: cfg.openrouter_model,
      openrouter_fallback_models: cfg.openrouter_fallback_models,
      receipt_purge_timezone: cfg.receipt_purge_timezone,
      currency_pack_silver: cfg.currency_pack_silver,
      currency_pack_gold: cfg.currency_pack_gold,
      currency_pack_xp: cfg.currency_pack_xp,
      silver_price_per_million: cfg.silver_price_per_million,
      gold_price_per_thousand: cfg.gold_price_per_thousand,
      currency_min_price: cfg.currency_min_price,
      currency_max_silver: cfg.currency_max_silver,
      currency_max_gold: cfg.currency_max_gold,
      currency_packages: cfg.currency_packages,
      openrouter_configured: Boolean(String(process.env.OPENROUTER_API_KEY || "").trim()),
      telegram_configured: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.ADMIN_CHAT_ID),
      tools: Object.values(cfg.tools),
      profile_sets: profileSets,
      cover_presets: DEFAULT_STORE_PACK_COVERS,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to load store config" });
  }
});

// Admin: Update Store Configuration (base account visibility/pricing/cover, tool visibility/reseller access, branding, payment/AI)
app.put("/api/admin/store-config", authenticate, isAdmin, async (req, res) => {
  try {
    await loadStoreConfig();
    const body = req.body || {};

    const nextRaw: any = {
      store_name: body.store_name ?? storeConfig.store_name,
      hero_headline: body.hero_headline ?? storeConfig.hero_headline,
      hero_subheadline: body.hero_subheadline ?? storeConfig.hero_subheadline,
      currency_symbol: body.currency_symbol ?? storeConfig.currency_symbol,
      contact_label: body.contact_label ?? storeConfig.contact_label,
      contact_url: body.contact_url !== undefined ? body.contact_url : storeConfig.contact_url,
      store_enabled: body.store_enabled !== undefined ? Boolean(body.store_enabled) : storeConfig.store_enabled,
      gcash_number: body.gcash_number !== undefined ? body.gcash_number : storeConfig.gcash_number,
      gcash_name: body.gcash_name !== undefined ? body.gcash_name : storeConfig.gcash_name,
      gcash_qr_url: body.gcash_qr_url !== undefined ? body.gcash_qr_url : storeConfig.gcash_qr_url,
      payment_instructions:
        body.payment_instructions !== undefined ? body.payment_instructions : storeConfig.payment_instructions,
      ai_verification_enabled:
        body.ai_verification_enabled !== undefined
          ? Boolean(body.ai_verification_enabled)
          : storeConfig.ai_verification_enabled,
      auto_fulfill_enabled:
        body.auto_fulfill_enabled !== undefined
          ? Boolean(body.auto_fulfill_enabled)
          : storeConfig.auto_fulfill_enabled,
      openrouter_model: body.openrouter_model ?? storeConfig.openrouter_model,
      openrouter_fallback_models: Array.isArray(body.openrouter_fallback_models)
        ? body.openrouter_fallback_models
        : storeConfig.openrouter_fallback_models,
      receipt_purge_timezone: body.receipt_purge_timezone ?? storeConfig.receipt_purge_timezone,
      currency_pack_silver: body.currency_pack_silver ?? storeConfig.currency_pack_silver,
      currency_pack_gold: body.currency_pack_gold ?? storeConfig.currency_pack_gold,
      currency_pack_xp: body.currency_pack_xp ?? storeConfig.currency_pack_xp,
      silver_price_per_million: body.silver_price_per_million ?? storeConfig.silver_price_per_million,
      gold_price_per_thousand: body.gold_price_per_thousand ?? storeConfig.gold_price_per_thousand,
      currency_min_price: body.currency_min_price ?? storeConfig.currency_min_price,
      currency_max_silver: body.currency_max_silver ?? storeConfig.currency_max_silver,
      currency_max_gold: body.currency_max_gold ?? storeConfig.currency_max_gold,
      currency_packages: Array.isArray(body.currency_packages) ? body.currency_packages : storeConfig.currency_packages,
      tools: { ...storeConfig.tools },
      profile_sets: { ...storeConfig.profile_sets },
    };

    if (Array.isArray(body.tools)) {
      for (const t of body.tools) {
        if (t?.id && nextRaw.tools[t.id]) {
          nextRaw.tools[t.id] = { ...nextRaw.tools[t.id], ...t };
        }
      }
    } else if (body.tools && typeof body.tools === "object") {
      for (const [id, t] of Object.entries<any>(body.tools)) {
        if (nextRaw.tools[id] && t && typeof t === "object") {
          nextRaw.tools[id] = { ...nextRaw.tools[id], ...t };
        }
      }
    }

    let baseAccountsTouched = false;
    if (Array.isArray(body.profile_sets)) {
      for (const ps of body.profile_sets) {
        if (ps?.label) {
          nextRaw.profile_sets[ps.label] = {
            ...(nextRaw.profile_sets[ps.label] || {}),
            ...ps,
          };
          const baseIdx = localBaseAccounts.findIndex((a) => a.label === ps.label || a.id === ps.id);
          if (baseIdx !== -1) {
            localBaseAccounts[baseIdx] = {
              ...localBaseAccounts[baseIdx],
              display_name: ps.display_name,
              description: ps.description,
              price: ps.price,
              cover_image: ps.cover_image,
              gallery_images: Array.isArray(ps.gallery_images)
                ? sanitizeGalleryImages(ps.gallery_images)
                : localBaseAccounts[baseIdx].gallery_images || [],
              store_visible: ps.store_visible,
              is_active: ps.reseller_enabled !== false,
            };
            baseAccountsTouched = true;
          }
        }
      }
    } else if (body.profile_sets && typeof body.profile_sets === "object") {
      for (const [label, ps] of Object.entries<any>(body.profile_sets)) {
        if (ps && typeof ps === "object") {
          nextRaw.profile_sets[label] = {
            ...(nextRaw.profile_sets[label] || {}),
            ...ps,
            label,
          };
        }
      }
    }

    storeConfig = mergeStoreConfig(nextRaw);

    if (baseAccountsTouched) {
      await syncBaseAccountsToSupabaseStorage(localBaseAccounts);
    }

    // Keep Backup & Restore tool toggle synchronized with Tool Admin
    if (storeConfig.tools.backup_and_restore) {
      toolSettings.backup_restore_enabled = storeConfig.tools.backup_and_restore.reseller_enabled;
      await saveToolSettings();
    }

    await saveStoreConfig();
    res.json({ success: true, config: storeConfig });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to save store configuration" });
  }
});

// Admin: Manage Client Store Orders
app.get("/api/admin/store-orders", authenticate, isAdmin, async (req, res) => {
  const orders = await loadStoreOrders(true);
  res.json(orders);
});

app.patch("/api/admin/store-orders/:id", authenticate, isAdmin, async (req, res) => {
  await loadStoreOrders();
  const status = String(req.body?.status || "").trim().toLowerCase();
  if (!["pending", "processing", "completed", "cancelled"].includes(status)) {
    return res.status(400).json({ error: "Invalid order status" });
  }
  const idx = storeOrders.findIndex((o) => o.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: "Order not found" });
  storeOrders[idx].status = status as StoreOrder["status"];
  await saveStoreOrders();
  res.json(storeOrders[idx]);
});

app.delete("/api/admin/store-orders/:id", authenticate, isAdmin, async (req, res) => {
  await loadStoreOrders();
  const prevLen = storeOrders.length;
  storeOrders = storeOrders.filter((o) => o.id !== req.params.id);
  if (storeOrders.length === prevLen) return res.status(404).json({ error: "Order not found" });
  await saveStoreOrders();
  res.json({ success: true });
});

// Admin: Get Tool Global Statistics
app.get("/api/admin/tool-stats", authenticate, isAdmin, async (req, res) => {
  await loadWipeCloneHistoryFromSupabase();
  const totalExecutions = localWipeCloneHistory.length;
  const successfulExecutions = localWipeCloneHistory.filter(h => h.status === 'success').length;
  const errorExecutions = localWipeCloneHistory.filter(h => h.status === 'error').length;
  const successRate = totalExecutions > 0 ? Math.round((successfulExecutions / totalExecutions) * 100) : 100;

  const recreateExecutions = localWipeCloneHistory.filter(h => h.action === 'recreate_and_restore').length;
  const wipeCloneExecutions = totalExecutions - recreateExecutions;
  
  // Reseller aggregation
  const resellerMap: Record<string, number> = {};
  for (const h of localWipeCloneHistory) {
    const userKey = h.user_email || 'System';
    resellerMap[userKey] = (resellerMap[userKey] || 0) + 1;
  }

  res.json({
    totalExecutions,
    successfulExecutions,
    errorExecutions,
    successRate,
    recreateExecutions,
    wipeCloneExecutions,
    resellerCounts: resellerMap,
    settings: toolSettings
  });
});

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
  await loadStoreConfig();
  if (localBaseAccounts.length === 0 || req.query.refresh === "true") {
    await loadBaseAccountsFromSupabase(req.query.refresh === "true");
  }
  const enriched = localBaseAccounts.map((acc, idx) => {
    const ctrl = getBaseAccountStoreControl(acc, idx);
    return {
      ...acc,
      cover_image: ctrl.cover_image,
      gallery_images: ctrl.gallery_images || [],
      price: ctrl.price,
      store_visible: ctrl.store_visible,
    };
  });
  res.json(enriched);
});

// Reseller Get Active Base Accounts
app.get("/api/reseller/base-accounts", authenticate, async (req, res) => {
  if (localBaseAccounts.length === 0 || req.query.refresh === "true") {
    await loadBaseAccountsFromSupabase(req.query.refresh === "true");
  }
  const activeOnly = localBaseAccounts.filter(a => a.is_active !== false);
  res.json(activeOnly);
});

// Admin Create Base Account
app.post("/api/admin/base-accounts", authenticate, isAdmin, async (req, res) => {
  const { label, email, password, description, is_active, cover_image, gallery_images, price } = req.body;
  if (!label || !email || !password) {
    return res.status(400).json({ error: "Label, email, and password are required" });
  }

  await loadStoreConfig();

  const cleanLabel = String(label).trim();
  const payload: any = {
    label: cleanLabel,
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

  const sanitizedGallery = sanitizeGalleryImages(gallery_images);
  if (sanitizedGallery.length > 0) {
    savedRecord.gallery_images = sanitizedGallery;
  }
  if (cover_image || sanitizedGallery[0]) {
    savedRecord.cover_image = sanitizeCoverImage(
      cover_image || sanitizedGallery[0],
      DEFAULT_STORE_PACK_COVERS[0]
    );
  }
  if (price !== undefined && Number.isFinite(Number(price)) && Number(price) >= 0) {
    savedRecord.price = Number(price);
  }

  // Sync storeConfig entry for this base account
  const existingCtrl: Partial<StoreProfileSetControl> = storeConfig.profile_sets[cleanLabel] || {};
  storeConfig.profile_sets[cleanLabel] = {
    label: cleanLabel,
    display_name: existingCtrl.display_name || cleanLabel.replace(/[_-]+/g, " "),
    description: savedRecord.description || existingCtrl.description || "Ready-to-play CarX Street 1.25.0 source base account.",
    price: savedRecord.price ?? existingCtrl.price ?? 150,
    cover_image: sanitizeCoverImage(
      savedRecord.cover_image || existingCtrl.cover_image,
      DEFAULT_STORE_PACK_COVERS[0]
    ),
    gallery_images:
      sanitizedGallery.length > 0 ? sanitizedGallery : sanitizeGalleryImages(existingCtrl.gallery_images),
    store_visible: existingCtrl.store_visible !== undefined ? existingCtrl.store_visible : true,
    reseller_enabled: savedRecord.is_active !== false,
  };
  await saveStoreConfig();

  // Update memory store
  localBaseAccounts = localBaseAccounts.filter(a => a.id !== savedRecord.id && a.email !== savedRecord.email);
  localBaseAccounts.unshift(savedRecord);

  // 2. Persist to Supabase Storage & local file
  await syncBaseAccountsToSupabaseStorage(localBaseAccounts);

  // 3. Warm live snapshot in background so vehicle count & View Cars are ready
  loadBaseAccountSnapshot(savedRecord, true).catch(() => {});

  res.json(savedRecord);
});

// Admin Update Base Account
app.put("/api/admin/base-accounts/:id", authenticate, isAdmin, async (req, res) => {
  const { label, email, password, description, is_active, cover_image, gallery_images, price, store_visible } = req.body;
  const id = req.params.id;
  await loadStoreConfig();

  const updatePayload: any = {};
  if (label !== undefined) updatePayload.label = String(label).trim();
  if (email !== undefined) updatePayload.email = String(email).trim();
  if (password !== undefined) updatePayload.password = String(password).trim();
  if (description !== undefined) updatePayload.description = String(description).trim();
  if (is_active !== undefined) updatePayload.is_active = Boolean(is_active);

  const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id);

  let updatedRecord: any = null;

  if (isUuid && Object.keys(updatePayload).length > 0) {
    try {
      const { data, error } = await supabaseAdmin.from("base_accounts").update(updatePayload).eq("id", id).select().single();
      if (!error && data) {
        updatedRecord = data;
      }
    } catch (e: any) {
      console.warn("[Supabase] Update base_accounts exception:", e.message);
    }
  }

  const sanitizedGallery = gallery_images !== undefined ? sanitizeGalleryImages(gallery_images) : undefined;

  const idx = localBaseAccounts.findIndex(a => a.id === id);
  if (idx !== -1) {
    localBaseAccounts[idx] = {
      ...localBaseAccounts[idx],
      ...updatePayload,
      ...(updatedRecord || {}),
      ...(cover_image !== undefined ? { cover_image } : {}),
      ...(sanitizedGallery !== undefined ? { gallery_images: sanitizedGallery } : {}),
      ...(price !== undefined ? { price: Number(price) } : {}),
      ...(store_visible !== undefined ? { store_visible: Boolean(store_visible) } : {}),
    };
    updatedRecord = localBaseAccounts[idx];
  } else if (!updatedRecord) {
    return res.status(404).json({ error: "Base account not found" });
  }

  const targetLabel = updatedRecord.label;
  if (targetLabel) {
    const existingCtrl = getBaseAccountStoreControl(updatedRecord, idx >= 0 ? idx : 0);
    storeConfig.profile_sets[targetLabel] = {
      ...existingCtrl,
      label: targetLabel,
      ...(description !== undefined ? { description: String(description).trim() } : {}),
      ...(cover_image !== undefined ? { cover_image: sanitizeCoverImage(cover_image, existingCtrl.cover_image) } : {}),
      ...(sanitizedGallery !== undefined ? { gallery_images: sanitizedGallery } : {}),
      ...(price !== undefined && Number.isFinite(Number(price)) ? { price: Number(price) } : {}),
      ...(store_visible !== undefined ? { store_visible: Boolean(store_visible) } : {}),
      ...(is_active !== undefined ? { reseller_enabled: Boolean(is_active) } : {}),
    };
    await saveStoreConfig();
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

// Admin Test Base Account Connection (Verifies login against CarX server & caches snapshot for Store)
app.post("/api/admin/base-accounts/test", authenticate, isAdmin, async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: "Email and password are required" });

  try {
    const session = await getAccountSession(email, password, false);
    const prof = session.profile || {};
    const nickname = prof.profile?.nickname || prof.profile?.name || "Player";
    const soft = prof.resources?.soft?.amount || 0;
    const gold = prof.resources?.hard?.amount ?? prof.resources?.gold?.amount ?? 0;
    const carCount = prof.cars?.items ? Object.keys(prof.cars.items).length : 0;

    // Also cache snapshot for any matching Base Account so Client Store vehicle inspector is instant
    const matchingAcc = localBaseAccounts.find(
      (a) => String(a.email || "").toLowerCase() === String(email).trim().toLowerCase()
    );
    if (matchingAcc) {
      loadBaseAccountSnapshot(matchingAcc, true).catch(() => {});
    }

    res.json({
      status: "success",
      message: `CarX Login Verified! Profile: "${nickname}", Soft: ${soft.toLocaleString()}, Gold: ${gold.toLocaleString()}, Vehicles: ${carCount}`,
      details: { nickname, soft, gold, carCount }
    });
  } catch (err: any) {
    res.status(400).json({ error: `Connection Test Failed: ${err.message}` });
  }
});




// --- Image Upload to Supabase Storage 'images' bucket (with local fallback for store covers) ---
app.post("/api/admin/upload-image", authenticate, isAdmin, async (req, res) => {
  try {
    const { fileName, fileData, mimeType, folder } = req.body;
    if (!fileData || typeof fileData !== "string") {
      return res.status(400).json({ error: "No file data provided." });
    }

    let buffer: Buffer;
    let contentType = typeof mimeType === "string" && mimeType.trim() ? mimeType.trim() : "image/jpeg";

    const matches = fileData.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (matches) {
      contentType = matches[1].toLowerCase() === "image/jpg" ? "image/jpeg" : matches[1].toLowerCase();
      buffer = Buffer.from(matches[2], "base64");
    } else {
      buffer = Buffer.from(fileData, "base64");
    }

    if (!buffer.length) {
      return res.status(400).json({ error: "Uploaded image is empty." });
    }
    if (buffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: "Image must be 5 MB or smaller." });
    }

    const allowedFolder = folder === "covers" ? "covers" : "vehicles";
    const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
    const baseClean = (typeof fileName === "string" && fileName.trim() ? fileName.trim() : `image_${Date.now()}.${ext}`)
      .replace(/[^a-zA-Z0-9_.-]/g, "_")
      .slice(0, 80);
    const uniqueName = `${Date.now()}_${baseClean}`;
    const storagePath = `${allowedFolder}/${uniqueName}`;

    const { error: uploadError } = await supabaseAdmin.storage
      .from("images")
      .upload(storagePath, buffer, {
        contentType,
        upsert: true,
      });

    if (!uploadError) {
      const { data: publicUrlData } = supabaseAdmin.storage
        .from("images")
        .getPublicUrl(storagePath);

      const publicUrl = publicUrlData?.publicUrl || "";
      if (publicUrl) {
        return res.json({ url: publicUrl, path: storagePath });
      }
    }

    // Fallback: save locally under public/assets/store/uploads so uploads always work
    console.warn("Supabase images storage upload fallback:", uploadError?.message || "No public URL");
    const uploadsDir = path.join(process.cwd(), "public", "assets", "store", "uploads");
    fs.mkdirSync(uploadsDir, { recursive: true });
    const localFilePath = path.join(uploadsDir, uniqueName);
    fs.writeFileSync(localFilePath, buffer);
    return res.json({
      url: `/assets/store/uploads/${uniqueName}`,
      path: `local:${uniqueName}`,
    });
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
  "acuransx": "Acura NSX",
  "ae86": "Toyota Sprinter Trueno AE86",
  "alfaromeogiuliagtam": "Alfa Romeo Giulia GTAm",
  "audir8": "Audi R8",
  "audirs6avantc7": "Audi RS6 Avant (C7)",
  "audirs7": "Audi RS7",
  "auditt": "Audi TT",
  "bmw_i8": "BMW i8",
  "bmw_m3_e36": "BMW M3 (E36)",
  "bmw_m3_e92_cabrio": "BMW M3 Cabrio (E92)",
  "bmw_m3_e92_gts": "BMW M3 GTS (E92)",
  "bmw_z4_e86": "BMW Z4 (E86)",
  "bmwe30m3": "BMW M3 (E30)",
  "bmwe31": "BMW 850CSi (E31)",
  "bmwe46m3": "BMW M3 (E46)",
  "bmwm2": "BMW M2 (F87)",
  "bmwm2g87": "BMW M2 (G87)",
  "bmwm3g81_touring": "BMW M3 Touring (G81)",
  "bmwm4": "BMW M4 (F82)",
  "bmwm4g82": "BMW M4 (G82)",
  "bmwm5e34": "BMW M5 (E34)",
  "bmwm5e39_vagon": "BMW M5 Touring (E39)",
  "bmwm5e60": "BMW M5 (E60)",
  "bmwm5f90": "BMW M5 (F90)",
  "bmwm5x5": "BMW X5 M",
  "bmwm6e24": "BMW M6 (E24)",
  "buickgnx": "Buick GNX",
  "celica": "Toyota Celica GT-Four",
  "charger": "Dodge Charger R/T",
  "chevroletcamaro2016": "Chevrolet Camaro (2016)",
  "chevroletchevelless1970": "Chevrolet Chevelle SS (1970)",
  "chevycamaro70": "Chevrolet Camaro Z28 (1970)",
  "civic": "Honda Civic",
  "civicek9": "Honda Civic Type R (EK9)",
  "corvettec3": "Chevrolet Corvette C3",
  "corvettec5": "Chevrolet Corvette C5",
  "corvettec6": "Chevrolet Corvette C6",
  "corvettec7": "Chevrolet Corvette C7",
  "corvettec8": "Chevrolet Corvette C8",
  "datsun620": "Datsun 620",
  "dodgechallengerrt": "Dodge Challenger R/T",
  "dodgecharger2020": "Dodge Charger (2020)",
  "ferrarif40": "Ferrari F40",
  "fordfocusst2017": "Ford Focus ST (2017)",
  "fordfocusst2019": "Ford Focus ST (2019)",
  "fordgt_mk2": "Ford GT Mk II",
  "golfgti": "Volkswagen Golf GTI",
  "hondacivictr2020": "Honda Civic Type R (2020)",
  "hondas2000": "Honda S2000",
  "hotrod": "Ford Hot Rod",
  "infinity_q60": "Infiniti Q60",
  "jaguar_ftype": "Jaguar F-Type",
  "lamborghiniaventadors": "Lamborghini Aventador S",
  "lamborghinidiablo": "Lamborghini Diablo",
  "lamborghinievo": "Lamborghini Huracán Evo",
  "lexuslfa": "Lexus LFA",
  "lexusrcf": "Lexus RC F",
  "lotuselise": "Lotus Elise",
  "maloor82015": "HSV Maloo R8 (2015)",
  "mazdamx5": "Mazda MX-5 Miata",
  "mazdarx7": "Mazda RX-7 (FD3S)",
  "mazdarx7_fc": "Mazda RX-7 (FC3S)",
  "mazdarx8": "Mazda RX-8",
  "mbgelandewagenw463": "Mercedes-Benz G-Class (W463)",
  "mclaren720s": "McLaren 720S",
  "mclarenf1": "McLaren F1",
  "mercedesbenz190evo2": "Mercedes-Benz 190E Evo II",
  "mercedesbenzamggt2019": "Mercedes-AMG GT (2019)",
  "mitsubishievo6": "Mitsubishi Lancer Evolution VI",
  "mitsubishievo9": "Mitsubishi Lancer Evolution IX",
  "mitsubishievox": "Mitsubishi Lancer Evolution X",
  "mustang350": "Ford Mustang Shelby GT350",
  "mustang650": "Ford Mustang (S650)",
  "mustang_hoonigan": "Ford Mustang Hoonicorn",
  "mustangs197": "Ford Mustang (S197)",
  "nissan180sx": "Nissan 180SX",
  "nissan300zx": "Nissan 300ZX (Z32)",
  "nissan350z": "Nissan 350Z",
  "nissan400z": "Nissan Z (RZ34)",
  "nissansilvias13": "Nissan Silvia S13",
  "nissansilvias14": "Nissan Silvia S14",
  "nissans30z": "Nissan Fairlady Z S30",
  "nissanskyline2000gtx": "Nissan Skyline 2000GT-X",
  "nissanskyliner33vspec": "Nissan Skyline R33 GT-R V-Spec",
  "nissanz31": "Nissan 300ZX (Z31)",
  "porsche911": "Porsche 911",
  "porsche911gt3": "Porsche 911 GT3",
  "porschesinger": "Porsche 911 Singer",
  "silvias15": "Nissan Silvia S15",
  "skyliner32": "Nissan Skyline R32 GT-R",
  "skyliner34": "Nissan Skyline R34 GT-R",
  "skyliner35": "Nissan GT-R R35",
  "subaruwrxsti": "Subaru WRX STI",
  "tesla_s_plaid": "Tesla Model S Plaid",
  "toyotachaserv": "Toyota Chaser Tourer V",
  "toyotacresta100": "Toyota Cresta JZX100",
  "toyotagr86": "Toyota GR86",
  "toyotagt86": "Toyota GT86",
  "toyotamark2_100": "Toyota Mark II JZX100",
  "toyotasupra2020": "Toyota Supra (2020)",
  "toyotasupraa70": "Toyota Supra (A70)",
  "toyotasuprarz": "Toyota Supra RZ (A80)",
  "toyotayarisgr2020": "Toyota GR Yaris (2020)",
  "van": "Ford Transit Van",
  "vantage": "Aston Martin Vantage",
  "viper": "Dodge Viper",
  "vipersrt10": "Dodge Viper SRT-10",
  "mitsubishieclipse99": "Mitsubishi Eclipse (1999)",
  "mustangrtx": "Ford Mustang RTX",
  "lamborghinimurcielago": "Lamborghini Murciélago",
  "nissan370z": "Nissan 370Z"
};

app.get("/api/reseller/profile-sets/:label/cars", authenticate, async (req, res) => {
  await ensureCatalogSynced();
  await loadStoreConfig();
  await loadBaseAccountsFromSupabase();
  const label = req.params.label;
  if (req.user?.role !== "admin" && !isProfileSetEnabledForReseller(label)) {
    return res.status(403).json({ error: "This account or profile set has been hidden by an administrator." });
  }
  try {
    let sourceProfile: any = null;
    const matchingBaseAcc = localBaseAccounts.find((a) => a.label === label || a.id === label);

    if (matchingBaseAcc) {
      sourceProfile = await loadBaseAccountSnapshot(matchingBaseAcc, false);
      if (!sourceProfile) {
        return res.status(400).json({ error: "Failed to load vehicle data from base account" });
      }
    } else {
      const { data: set } = await supabaseAdmin.from("profile_sets").select("*").eq("label", label).single();
      if (!set) return res.status(404).json({ error: "Profile set not found" });

      const { data: fileData, error: fileError } = await supabaseAdmin.storage.from("profile-sets").download(set.storage_path);
      if (!fileError && fileData) {
        sourceProfile = JSON.parse(await fileData.text());
      } else {
        sourceProfile = loadDefaultProfileSetAsset(label);
        if (!sourceProfile) {
          return res.status(400).json({ error: "Failed to download profile set" });
        }
      }
    }

    // Fetch all vehicle metadata and build both direct and suffix (post-colon) lookup maps
    const thumbMap: Record<string, string> = {};
    const suffixThumbMap: Record<string, string> = {};
    const recordThumb = (descIdStr?: string | null, url?: string | null) => {
      if (!descIdStr || !url) return;
      const norm = descIdStr.toLowerCase().trim();
      thumbMap[norm] = url;
      if (norm.includes(":")) {
        const suffix = norm.split(":").slice(1).join(":").trim();
        if (suffix && !suffixThumbMap[suffix]) {
          suffixThumbMap[suffix] = url;
        }
      }
    };

    Object.values(localVehicleMetadata).forEach((m) => recordThumb(m.desc_id, m.thumbnail_url));

    try {
      const { data: metaList, error: metaError } = await supabaseAdmin.from("vehicle_metadata").select("*");
      if (!metaError && metaList) {
        metaList.forEach((m) => {
          if (m.desc_id && m.thumbnail_url) {
            recordThumb(m.desc_id, m.thumbnail_url);
            localVehicleMetadata[m.desc_id.toLowerCase()] = m;
          }
        });
      }
    } catch (e) {
      // Ignore DB schema error gracefully
    }

    const resolveThumb = (keysToCheck: string[]) => {
      for (const k of keysToCheck) {
        const norm = k.toLowerCase();
        if (thumbMap[norm]) return thumbMap[norm];
      }
      for (const k of keysToCheck) {
        const norm = k.toLowerCase();
        if (!norm.includes(":") && suffixThumbMap[norm]) return suffixThumbMap[norm];
      }
      return null;
    };

    const getStage = (tuning: Record<string, any>, cellIdx: string, partPrefix: string) => {
      const cell = tuning[cellIdx];
      const parts = cell?.stack?._lv?.value?.cells || cell?.stack?.lv?.value?.cells || cell?.stack?.value?.cells;
      if (!parts) return "Stock";
      let maxStage = 0;
      Object.values(parts).forEach((p: any) => {
        const id = p.stack?.id || "";
        const match = id.match(new RegExp(`${partPrefix}_(\\d+)`));
        if (match) maxStage = Math.max(maxStage, parseInt(match[1], 10));
      });
      return maxStage > 0 ? `Stage ${maxStage}` : "Stock";
    };

    const unwrappedSource = modifiers.unwrapProfilePayload(sourceProfile);
    const resolvedSource = unwrappedSource.profile;
    const bundledCarsMap = unwrappedSource.bundledCars;

    let carsList: any[] = [];
    if (resolvedSource?.format === 2 && resolvedSource?.cars && !resolvedSource.cars.items) {
      carsList = Object.entries<any>(resolvedSource.cars).map(([key, entry]) => {
        const carBody = entry?.body || entry || {};
        const descId = String(entry?.model || carBody.__desc_id || key);
        const sourceCarId = entry?.source_car_id ? String(entry.source_car_id) : "";
        const mappedName = carNamesMap[descId.toLowerCase()] || "";
        let displayName = carBody.name || carBody.custom_name || mappedName;
        if (!displayName) {
          const base = descId || key;
          displayName = base.replace(/^car_/, "").replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase());
        }
        const tuning = carBody.tuning?.cells || {};
        const candidates = [
          `${label}:${key}`,
          `${label}:${descId}`,
          sourceCarId ? `${label}:${sourceCarId}` : "",
          descId,
          key,
          sourceCarId,
        ].filter(Boolean);

        return {
          key,
          id: sourceCarId || key,
          sourceCarId: sourceCarId || null,
          name: displayName,
          descId,
          kit: entry?.kit || null,
          parts: entry?.parts ?? null,
          thumbnail: resolveThumb(candidates),
          specs: {
            engine: getStage(tuning, "0", "engine"),
            body: getStage(tuning, "1", "body"),
            transmission: getStage(tuning, "2", "transmission"),
            suspension: getStage(tuning, "3", "suspension"),
          },
        };
      });
    } else {
      const carsDict = resolvedSource?.cars?.items || {};
      carsList = Object.keys(carsDict).map((key) => {
        const car = carsDict[key] || {};
        let externalBody: any = null;
        if (bundledCarsMap[key]) {
          try {
            externalBody = JSON.parse(bundledCarsMap[key]);
          } catch (_) {}
        }
        const fullCar = externalBody || car;
        const descId = fullCar.__desc_id || car.__desc_id || "";
        const mappedName = carNamesMap[descId.toLowerCase()] || "";
        let displayName = fullCar.name || fullCar.custom_name || car.name || mappedName;
        if (!displayName) {
          const base = descId || key;
          displayName = base.replace("car_", "").replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase());
        }
        const tuning = fullCar.tuning?.cells || {};
        const candidates = [
          `${label}:${key}`,
          `${label}:${descId}`,
          car.id ? `${label}:${car.id}` : "",
          key,
          descId,
          car.id ? String(car.id) : "",
        ].filter(Boolean);

        return {
          key,
          id: car.id || key,
          sourceCarId: car.id ? String(car.id) : null,
          name: displayName,
          descId,
          thumbnail: resolveThumb(candidates),
          specs: {
            engine: getStage(tuning, "0", "engine"),
            body: getStage(tuning, "1", "body"),
            transmission: getStage(tuning, "2", "transmission"),
            suspension: getStage(tuning, "3", "suspension"),
          },
        };
      });
    }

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
  await loadStoreConfig();

  if (req.user?.role !== "admin") {
    if (!isToolEnabledForReseller(String(action || ""))) {
      return res.status(403).json({ error: "This tool is currently disabled by an administrator." });
    }
    if (profile_set_label && !isProfileSetEnabledForReseller(String(profile_set_label))) {
      return res.status(403).json({ error: "This profile set is currently disabled by an administrator." });
    }
  }
  
  // 1. Log Start
  const { data: log, error: logError } = await supabaseAdmin.from("tool_logs").insert([
    { user_id: req.user.id, action, profile_set_label, target_type: target.type, target_identifier: target.email || "local", status: "started" }
  ]).select().single();

  try {
    // 2. Load Profile Set (only required for actions that consume a profile set)
    const requiresProfileSet = action === "car_injector" || action === "wipe_and_clone" || action === "total_wipe_clone";
    let sourceProfile: any = null;
    if (profile_set_label) {
      await ensureCatalogSynced();
      const { data: set } = await supabaseAdmin.from("profile_sets").select("*").eq("label", profile_set_label).single();
      if (set) {
        const { data: fileData, error: fileError } = await supabaseAdmin.storage.from("profile-sets").download(set.storage_path);
        if (!fileError && fileData) {
          sourceProfile = JSON.parse(await fileData.text());
        } else {
          sourceProfile = loadDefaultProfileSetAsset(profile_set_label);
          if (!sourceProfile) {
            throw new Error("Failed to download profile set");
          }
        }
      } else if (requiresProfileSet) {
        throw new Error("Profile set not found");
      }
    } else if (requiresProfileSet) {
      throw new Error("Profile set not found");
    }

    // 3. Prepare Target
    let targetProfile: any, container: any, headers: Record<string, string>, revision: string | null = null;
    if (target.type === "cloud") {
      const autoRegister = (action === "wipe_and_clone" || action === "total_wipe_clone");
      const session = await getAccountSession(target.email, target.password, autoRegister);
      targetProfile = session.profile;
      container = session.container;
      headers = session.headers;
      revision = session.revision ?? null;
    } else {
      throw new Error("Local file injection not implemented in web version");
    }

    // 4. Optional Pre-Edit Backup (captures both profile + external /profiles/cars for v77 accounts)
    let createdBackup: AccountBackup | null = null;
    if (Boolean(parameters?.save_backup)) {
      if (req.user?.role !== "admin" && toolSettings.backup_restore_enabled === false) {
        throw new Error("Backup & Restore is currently disabled by an administrator.");
      }
      const cleanEmail = String(target.email || "").trim();
      const cleanPass = String(target.password || "").trim();
      const backupCarsStorage = await fetchCarsStorage(headers, true);
      const backupPayload = { profile: targetProfile, cars: backupCarsStorage };
      const stats = extractProfileStats(backupPayload);
      const backupId = crypto.randomUUID();
      const storagePath = `backups/${backupId}.json`;
      const backupLabel = `Pre_${action}_${cleanEmail.split("@")[0]}_${new Date().toISOString().slice(11, 19).replace(/:/g, "")}`;

      const { error: uploadError } = await supabaseAdmin.storage
        .from("profile-sets")
        .upload(storagePath, Buffer.from(JSON.stringify(backupPayload, null, 2)), {
          contentType: "application/json",
          upsert: true,
        });

      if (uploadError) {
        throw new Error(`Failed to store optional backup snapshot: ${uploadError.message}`);
      }

      createdBackup = {
        id: backupId,
        user_id: req.user.id,
        user_email: req.user.email,
        target_email: cleanEmail,
        target_password: cleanPass,
        label: backupLabel,
        note: `Optional backup saved before ${action}`,
        stats,
        storage_path: storagePath,
        created_at: new Date().toISOString(),
      };

      try {
        await supabaseAdmin.from("account_backups").insert([createdBackup]);
      } catch (_) {}

      localBackups = localBackups.filter((b) => b.id !== backupId);
      localBackups.unshift(createdBackup);
      await syncBackupsToSupabaseStorage(localBackups);
    }

    // Helper: if target still has legacy inline cars while updating to v77, migrate inline bodies to /profiles/cars safely
    const pushProfileSafely = async (prof: any): Promise<string> => {
      if (modifiers.hasInlineCarBodies(prof) && (Number(prof?.data_version) || 0) >= 77) {
        const existingExt = await fetchCarsStorage(headers);
        const migrated = modifiers.migrateInlineCarsToExternal(prof, existingExt);
        modifiers.statisticalAlignSoft(migrated.profile);
        modifiers.pruneCarLinks(migrated.profile);
        modifiers.normalizeTimestamps(migrated.profile);
        const pushRes = await pushAccountCars(headers, migrated.profile, migrated.carsStorage, revision, migrated.migrated);
        targetProfile = migrated.profile;
        return pushRes.revision;
      }
      modifiers.statisticalAlignSoft(prof);
      modifiers.pruneCarLinks(prof);
      modifiers.normalizeTimestamps(prof);
      return await pushPartUpdate(headers, prof, null, revision);
    };

    // 5. Execute Action
    let message = "Action completed";
    let alreadyUploaded = false;
    switch (action) {
      case "wipe_and_clone":
      case "total_wipe_clone": {
        const targetExistingCars = await fetchCarsStorage(headers, true);
        const cloned = modifiers.prepareWipeAndCloneData(sourceProfile, targetProfile, null, targetExistingCars, getFallbackCatalogCars());
        const pushRes = await pushAccountCars(headers, cloned.profile, cloned.carsStorage, revision, cloned.added);
        targetProfile = cloned.profile;
        targetProfile.save_revision = pushRes.revision;
        alreadyUploaded = true;
        message = `Total wipe & clone complete! Synced "${profile_set_label}" profile and ${cloned.added.length} vehicle(s) via CarX 1.25.0 sync.`;
        break;
      }
      case "car_injector": {
        const unwrappedSrc = modifiers.unwrapProfilePayload(sourceProfile);
        const resolvedSrc = unwrappedSrc.profile;
        const bundledCarsMap = unwrappedSrc.bundledCars;

        const fallbackCatalogCars = getFallbackCatalogCars();
        const getCatalogFallbackBody = (model: string) => {
          const entry = fallbackCatalogCars?.[model];
          return entry ? (entry.body || entry) : null;
        };

        const allSourceEntries: modifiers.CarEntryInput[] = [];
        const lookupByKey = new Map<string, modifiers.CarEntryInput>();

        if (resolvedSrc?.format === 2 && resolvedSrc?.cars && !resolvedSrc.cars.items) {
          for (const [key, entry] of Object.entries<any>(resolvedSrc.cars)) {
            if (!entry || typeof entry !== "object") continue;
            const model = String(entry.model || entry.body?.__desc_id || key);
            const body = entry.body || entry;
            const item: modifiers.CarEntryInput = { model, body };
            allSourceEntries.push(item);
            lookupByKey.set(key.toLowerCase(), item);
            lookupByKey.set(model.toLowerCase(), item);
            if (entry.source_car_id) lookupByKey.set(String(entry.source_car_id).toLowerCase(), item);
          }
        } else if (resolvedSrc?.cars?.items) {
          for (const [key, carObj] of Object.entries<any>(resolvedSrc.cars.items)) {
            if (!carObj || typeof carObj !== "object") continue;
            let body: any = carObj;
            if (bundledCarsMap[key]) {
              try {
                body = JSON.parse(bundledCarsMap[key]);
              } catch (_) {}
            }
            const model = String(carObj.__desc_id || body?.__desc_id || key);
            const isStubOnly = !body || Object.keys(body).every((k) => k === "__desc_id" || k === "id");
            if (isStubOnly) {
              const fallback = getCatalogFallbackBody(model);
              if (fallback) body = fallback;
            }
            const item: modifiers.CarEntryInput = { model, body };
            allSourceEntries.push(item);
            lookupByKey.set(key.toLowerCase(), item);
            lookupByKey.set(model.toLowerCase(), item);
            if (carObj.id) lookupByKey.set(String(carObj.id).toLowerCase(), item);
          }
        }

        let entriesToInject: modifiers.CarEntryInput[] = [];
        if (parameters?.inject_all) {
          entriesToInject = allSourceEntries;
        } else if (Array.isArray(parameters?.selected_cars)) {
          for (const rawSel of parameters.selected_cars) {
            const match = lookupByKey.get(String(rawSel).toLowerCase());
            if (match) entriesToInject.push(match);
          }
        }

        if (entriesToInject.length === 0) {
          throw new Error("No valid vehicles selected for injection.");
        }

        const existingStorage = await fetchCarsStorage(headers);
        const resInject = modifiers.addCarsToExternalStorage(targetProfile, existingStorage, entriesToInject, {
          skipOwned: Boolean(parameters?.inject_all),
          maxOut: Boolean(parameters?.max_out),
        });

        if (resInject.added.length === 0) {
          alreadyUploaded = true;
          message = "Target account already owns all selected vehicles.";
          break;
        }

        const carsToPush = [...resInject.migrated, ...resInject.added];
        await pushAccountCars(headers, resInject.profile, resInject.carsStorage, revision, carsToPush);
        targetProfile = resInject.profile;
        alreadyUploaded = true;
        message = `Successfully injected ${resInject.added.length} vehicle(s) via CarX 1.25.0 sync!`;
        break;
      }
      case "max_xp_boost": {
        targetProfile = modifiers.setMoney(targetProfile, null, null, 93_000, false);
        if (
          targetProfile?.resources?.experience &&
          typeof targetProfile.resources.experience === "object"
        ) {
          targetProfile.resources.experience.award_index = 49;
        }
        modifiers.statisticalAlignSoft(targetProfile);
        modifiers.normalizeTimestamps(targetProfile);
        await pushPartUpdate(headers, targetProfile, null, revision);
        alreadyUploaded = true;
        message = "Driver experience set to 93,000 XP (Max Level) via CarX 1.25.0 sync!";
        break;
      }
      case "currency_edit": {
        const silverAdd = Number(parameters?.silver ?? 0);
        const goldAdd = Number(parameters?.gold ?? 0);
        const xpAdd = Number(parameters?.xp ?? 0);

        if (!Number.isFinite(silverAdd) || silverAdd < 0 || !Number.isFinite(goldAdd) || goldAdd < 0 || !Number.isFinite(xpAdd) || xpAdd < 0) {
          throw new Error("Currency values must be valid non-negative numbers.");
        }

        const firstSave = !revision;
        const curSoft = Math.trunc(Number(targetProfile?.resources?.soft?.amount) || 0);
        const curHard = Math.trunc(Number(targetProfile?.resources?.hard?.amount) || 0);
        const curXp = Math.trunc(Number(targetProfile?.resources?.experience?.amount) || 0);

        const targetSoft = Math.min(curSoft + Math.trunc(silverAdd), modifiers.SOFT_TARGET_CAP);
        const targetHard = Math.min(curHard + Math.trunc(goldAdd), modifiers.HARD_TARGET_CAP);
        const targetXp = xpAdd > 0 ? Math.min(curXp + Math.trunc(xpAdd), modifiers.XP_CAP) : null;

        if (firstSave && (targetSoft > modifiers.SOFT_CAP || targetHard > modifiers.HARD_CAP)) {
          // First save on an unseeded account: seed under safe limits first, wait, then write target
          let currentProf = modifiers.setMoney(
            targetProfile,
            Math.min(targetSoft, modifiers.SOFT_MAX),
            Math.min(targetHard, modifiers.HARD_MAX),
            targetXp,
            true
          );
          modifiers.statisticalAlignSoft(currentProf);
          modifiers.normalizeTimestamps(currentProf);
          let currentRev = await pushPartUpdate(headers, currentProf, null, revision);
          await new Promise((resolve) => setTimeout(resolve, 25000));

          let cSoft = Math.trunc(Number(currentProf?.resources?.soft?.amount) || 0);
          let cHard = Math.trunc(Number(currentProf?.resources?.hard?.amount) || 0);
          let steps = 0;
          while (cSoft < targetSoft || cHard < targetHard) {
            steps++;
            let nxtSoft = (targetSoft - cSoft) > modifiers.SOFT_STEP ? targetSoft : Math.min(targetSoft, cSoft + modifiers.SOFT_STEP);
            let nxtHard = (targetHard - cHard) > modifiers.HARD_STEP ? targetHard : Math.min(targetHard, cHard + modifiers.HARD_STEP);
            if (steps > 1) {
              nxtSoft = Math.min(targetSoft, cSoft + modifiers.SOFT_STEP);
              nxtHard = Math.min(targetHard, cHard + modifiers.HARD_STEP);
            }
            currentProf = modifiers.setMoney(currentProf, nxtSoft, nxtHard, targetXp, false);
            modifiers.statisticalAlignSoft(currentProf);
            modifiers.normalizeTimestamps(currentProf);
            currentRev = await pushPartUpdate(headers, currentProf, null, currentRev);
            cSoft = nxtSoft;
            cHard = nxtHard;
            if (cSoft < targetSoft || cHard < targetHard) {
              await new Promise((resolve) => setTimeout(resolve, 25000));
            }
          }
          targetProfile = currentProf;
        } else {
          targetProfile = modifiers.addMoney(
            targetProfile,
            Math.trunc(silverAdd),
            Math.trunc(goldAdd),
            Math.trunc(xpAdd),
            firstSave
          );
          modifiers.statisticalAlignSoft(targetProfile);
          modifiers.normalizeTimestamps(targetProfile);
          await pushPartUpdate(headers, targetProfile, null, revision);
        }

        alreadyUploaded = true;
        message = "Resources updated successfully via CarX 1.25.0 sync";
        break;
      }
      case "plate_unlocker": {
        const { data: rows, error: cosErr } = await supabaseAdmin.from("cosmetics").select("key, category, is_active");
        if (cosErr) throw new Error(`Failed to read Cosmetic Vault: ${cosErr.message}`);
        const plates = (rows || []).filter((r: any) => {
          if (!r?.key || r.is_active === false) return false;
          const cat = String(r.category || "").trim().toLowerCase();
          const k = String(r.key).trim().toLowerCase();
          const base = k.startsWith("unlock_") ? k.slice(7) : k;
          return ["plate", "plates", "numberplate", "number_plate"].includes(cat) ||
            base.startsWith("plate_") || base.startsWith("numberplate") || base.startsWith("number_plate");
        }).map((r: any) => String(r.key).trim());
        const uniquePlates = Array.from(new Set(plates));
        if (uniquePlates.length === 0) {
          throw new Error("No active license plate key identifiers found in Admin Cosmetics Protocol.");
        }
        modifiers.unlockCosmetics(targetProfile, uniquePlates, "plate");
        targetProfile.save_revision = await pushProfileSafely(targetProfile);
        alreadyUploaded = true;
        message = `Unlocked ${uniquePlates.length} Number Plate key(s) into Battle Pass rewards via CarX 1.25.0 sync`;
        break;
      }
      case "avatar_banner_frame_unlocker": {
        const { data: rows, error: cosErr } = await supabaseAdmin.from("cosmetics").select("key, category, is_active");
        if (cosErr) throw new Error(`Failed to read Cosmetic Vault: ${cosErr.message}`);
        const items = (rows || []).filter((r: any) => {
          if (!r?.key || r.is_active === false) return false;
          const cat = String(r.category || "").trim().toLowerCase();
          const k = String(r.key).trim().toLowerCase();
          const base = k.startsWith("unlock_") ? k.slice(7) : k;
          const isProfileCat = ["avatar", "avatars", "banner", "banners", "frame", "frames", "profile", "profile_cosmetics", "cosmetic"].includes(cat);
          const isOtherCat = ["plate", "plates", "numberplate", "number_plate", "emoji", "emojis", "rim", "rims"].includes(cat);
          const isProfilePrefix = base.startsWith("avatar_") || base.startsWith("banner_") || base.startsWith("frame_");
          return isProfileCat || (!isOtherCat && isProfilePrefix);
        }).map((r: any) => String(r.key).trim());
        const uniqueItems = Array.from(new Set(items));
        if (uniqueItems.length === 0) {
          throw new Error("No active avatar, banner, or frame key identifiers found in Admin Cosmetics Protocol.");
        }
        modifiers.unlockCosmetics(targetProfile, uniqueItems, "profile_cosmetics");
        targetProfile.save_revision = await pushProfileSafely(targetProfile);
        alreadyUploaded = true;
        message = `Unlocked ${uniqueItems.length} Profile Cosmetic key(s) (Avatars, Banners & Frames) into Battle Pass rewards via CarX 1.25.0 sync`;
        break;
      }
      case "emoji_unlocker": {
        const { data: rows, error: cosErr } = await supabaseAdmin.from("cosmetics").select("key, category, is_active");
        if (cosErr) throw new Error(`Failed to read Cosmetic Vault: ${cosErr.message}`);
        const emojis = (rows || []).filter((r: any) => {
          if (!r?.key || r.is_active === false) return false;
          const cat = String(r.category || "").trim().toLowerCase();
          const k = String(r.key).trim().toLowerCase();
          const base = k.startsWith("unlock_") ? k.slice(7) : k;
          return ["emoji", "emojis"].includes(cat) || base.startsWith("emoji_");
        }).map((r: any) => String(r.key).trim());
        const uniqueEmojis = Array.from(new Set(emojis));
        modifiers.unlockCosmetics(targetProfile, uniqueEmojis, "emoji");
        targetProfile.save_revision = await pushProfileSafely(targetProfile);
        alreadyUploaded = true;
        message = `Emojis unlocked successfully (${uniqueEmojis.length} vault key(s) + 4 standard slots) via CarX 1.25.0 sync`;
        break;
      }
      case "map_unlocker": {
        modifiers.unlockMaps(targetProfile);
        modifiers.unlockApartments(targetProfile);
        modifiers.unlockLocations(targetProfile);
        targetProfile.save_revision = await pushProfileSafely(targetProfile);
        alreadyUploaded = true;
        message = "All maps, locations and apartments unlocked successfully via CarX 1.25.0 sync";
        break;
      }
      case "inventory_injector": {
        modifiers.injectEliteInventory(targetProfile);
        targetProfile.save_revision = await pushProfileSafely(targetProfile);
        alreadyUploaded = true;
        message = "Inventory items injected successfully via CarX 1.25.0 sync";
        break;
      }
      case "cooldown_bypass": {
        modifiers.resetDeliveryCooldowns(targetProfile);
        targetProfile.save_revision = await pushProfileSafely(targetProfile);
        alreadyUploaded = true;
        message = "Cooldowns bypassed successfully via CarX 1.25.0 sync";
        break;
      }
      case "statistics_edit": {
        modifiers.editStatistics(targetProfile, parameters.distance, parameters.max_speed, parameters.playing_time);
        targetProfile.save_revision = await pushProfileSafely(targetProfile);
        alreadyUploaded = true;
        message = "Statistics updated successfully via CarX 1.25.0 sync";
        break;
      }
      case "battle_pass": {
        const bpRes = await autocompleteBattlePass(headers);
        alreadyUploaded = true;
        message = bpRes.message;
        break;
      }
      case "nomaps_bug_fixer":
      case "profile_nomaps_fixer":
      case "ProfileNomapsBugFixerTool":
      case "profile_repair": {
        const existingStorage = await fetchCarsStorage(headers);
        const repairRes = modifiers.repairProfileAndNoMapsBug(targetProfile, existingStorage);
        modifiers.statisticalAlignSoft(targetProfile);
        modifiers.pruneCarLinks(targetProfile);
        modifiers.normalizeTimestamps(targetProfile);

        const pushEntries = repairRes.carsToPush.length > 0
          ? repairRes.carsToPush
          : (targetProfile.cars?.external
            ? Object.keys(repairRes.carsStorage.cars).map((cid) => ({
                cid,
                model: String(targetProfile.cars?.items?.[cid]?.__desc_id || ""),
              }))
            : []);

        const pushRes = await pushAccountCars(headers, targetProfile, repairRes.carsStorage, revision, pushEntries);
        targetProfile.save_revision = pushRes.revision;
        alreadyUploaded = true;

        if (!repairRes.wasRepaired || repairRes.actionsTaken.length === 0) {
          message = "Re-synced profile container & car links via CarX 1.25.0 part-update. Profile is healthy!";
        } else {
          const actionSummary = repairRes.actionsTaken.slice(0, 8).join("; ");
          const moreText = repairRes.actionsTaken.length > 8 ? ` (+${repairRes.actionsTaken.length - 8} more repairs)` : "";
          message = `Full profile & no-maps bug repair completed via CarX 1.25.0 sync! Actions: [${actionSummary}${moreText}]`;
        }
        break;
      }
      case "part_remover":
      case "car_part_remover": {
        const { car_id, part_keys } = parameters || {};
        const existingStorage = await fetchCarsStorage(headers);
        const removeRes = modifiers.removeCarStylingParts(targetProfile, car_id, part_keys, existingStorage);
        if (removeRes.removedCount === 0) {
          alreadyUploaded = true;
          message = "No custom styling parts were found to remove.";
        } else {
          if (removeRes.modifiedExternalIds.length > 0) {
            const modifiedEntries = removeRes.modifiedExternalIds.map((cid) => ({
              cid,
              model: String(targetProfile.cars?.items?.[cid]?.__desc_id || ""),
            }));
            modifiers.statisticalAlignSoft(targetProfile);
            modifiers.pruneCarLinks(targetProfile);
            modifiers.normalizeTimestamps(targetProfile);
            const pushRes = await pushAccountCars(headers, targetProfile, removeRes.carsStorage, revision, modifiedEntries);
            targetProfile.save_revision = pushRes.revision;
          } else {
            targetProfile.save_revision = await pushProfileSafely(targetProfile);
          }
          alreadyUploaded = true;
          message = `Successfully stripped ${removeRes.removedCount} styling part(s) across ${removeRes.carsModifiedCount} vehicle(s) via CarX 1.25.0 sync!`;
        }
        break;
      }
      default:
        throw new Error("Unknown tool action");
    }

    // 5. Upload Modified Profile (skipped for actions that already pushed via part-update)
    if (!alreadyUploaded) {
      console.log(`Cars before upload: ${Object.keys(targetProfile.cars?.items || {}).length}`);
      await uploadProfile(targetProfile, container, headers);
    }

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

    res.json({
      status: "success",
      message,
      ...(createdBackup ? { backup: createdBackup, backup_label: createdBackup.label } : {})
    });
  } catch (err: any) {
    await supabaseAdmin.from("tool_logs").update({ status: "error", message: err.message }).eq("id", log.id);
    await notifyAdmin(`<b>Tool Failed</b>\nUser: ${req.user.email}\nAction: ${action}\nError: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/reseller/wipe-clone", authenticate, async (req, res) => {
  const { base_account_id, source_email, source_password, profile_set_label, email, password } = req.body;
  await loadStoreConfig();
  if (req.user?.role !== "admin") {
    if (!isToolEnabledForReseller("wipe_and_clone")) {
      return res.status(403).json({ error: "Total Wipe & Clone is currently disabled by an administrator." });
    }
    if (profile_set_label && !isProfileSetEnabledForReseller(String(profile_set_label))) {
      return res.status(403).json({ error: "This profile set is currently disabled by an administrator." });
    }
  }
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
    let sourceCarsStorage: modifiers.CarsStorage | null = null;
    if (srcEmailToUse && srcPasswordToUse) {
      console.log(`[Wipe & Clone] Option 3 Direct Clone from Source Base Account ${srcEmailToUse}...`);
      const srcSession = await getAccountSession(srcEmailToUse, srcPasswordToUse, false);
      if (!srcSession.profile) throw new Error("Could not retrieve profile from Source Base Account.");
      sourceProfile = srcSession.profile;
      sourceCarsStorage = await fetchCarsStorage(srcSession.headers, true);
    } else {
      console.log(`[Wipe & Clone] Option 2 File Set Clone from Profile Set ${profile_set_label}...`);
      await ensureCatalogSynced();
      const { data: set } = await supabaseAdmin.from("profile_sets").select("*").eq("label", profile_set_label).single();
      if (!set) throw new Error("Profile set not found in vault");

      const { data: fileData, error: fileError } = await supabaseAdmin.storage.from("profile-sets").download(set.storage_path);
      if (!fileError && fileData) {
        sourceProfile = JSON.parse(await fileData.text());
      } else {
        sourceProfile = loadDefaultProfileSetAsset(profile_set_label);
        if (!sourceProfile) {
          throw new Error("Failed to download profile set from storage");
        }
      }
    }

    // Fetch target session + existing external cars (auto-registering on CarX server if not registered)
    console.log(`[Wipe & Clone] Logging into/registering Target Client Account ${email}...`);
    const session = await getAccountSession(email, password, true);
    const targetCarsStorage = await fetchCarsStorage(session.headers, true);
    const cloned = modifiers.prepareWipeAndCloneData(sourceProfile, session.profile, sourceCarsStorage, targetCarsStorage, getFallbackCatalogCars());

    console.log(`[Wipe & Clone] Pushing cloned profile + ${cloned.added.length} car(s) via CarX 1.25.0 /profiles/part-update...`);
    await pushAccountCars(session.headers, cloned.profile, cloned.carsStorage, session.revision ?? null, cloned.added);

    const message = `Total wipe & clone complete! Replaced target account profile and synced ${cloned.added.length} vehicle(s) using [${sourceIdentifier}] via CarX 1.25.0 sync.`;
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

// --- Re-Create & Restore Account Protocol Endpoint ---
app.post("/api/tools/recreate-restore", authenticate, async (req, res) => {
  if (req.user?.role !== 'admin' && !toolSettings.recreate_restore_enabled) {
    return res.status(403).json({ error: "The Re-Create & Restore tool is currently temporarily disabled by an administrator." });
  }

  const { 
    base_account_id, 
    source_email, 
    source_password, 
    profile_set_label, 
    email, 
    password, 
    cooldown_seconds, 
    max_retries, 
    wipe_cloud_first = true 
  } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: "Target account email and password are required" });
  }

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
    action: "recreate_and_restore",
    status: "started",
    created_at: new Date().toISOString()
  };

  const { data: log } = await supabaseAdmin.from("tool_logs").insert([
    { 
      user_id: req.user.id, 
      action: "recreate_and_restore", 
      profile_set_label: sourceIdentifier, 
      target_type: "cloud", 
      target_identifier: email, 
      status: "started" 
    }
  ]).select().single();

  try {
    // 2. Fetch Source Profile (+ external cars if Base Account)
    let sourceCarsStorage: modifiers.CarsStorage | null = null;
    if (srcEmailToUse && srcPasswordToUse) {
      console.log(`[Re-Create & Restore] Loading source from Base Account ${srcEmailToUse}...`);
      const srcSession = await getAccountSession(srcEmailToUse, srcPasswordToUse, false);
      if (!srcSession.profile) throw new Error("Could not retrieve profile from Source Base Account.");
      sourceProfile = srcSession.profile;
      sourceCarsStorage = await fetchCarsStorage(srcSession.headers, true);
    } else {
      console.log(`[Re-Create & Restore] Loading source from Profile Set ${profile_set_label}...`);
      await ensureCatalogSynced();
      const { data: set } = await supabaseAdmin.from("profile_sets").select("*").eq("label", profile_set_label).single();
      if (!set) throw new Error("Profile set not found in vault");

      const { data: fileData, error: fileError } = await supabaseAdmin.storage.from("profile-sets").download(set.storage_path);
      if (!fileError && fileData) {
        sourceProfile = JSON.parse(await fileData.text());
      } else {
        sourceProfile = loadDefaultProfileSetAsset(profile_set_label);
        if (!sourceProfile) {
          throw new Error("Failed to download profile set from storage");
        }
      }
    }

    // 3. Execute Re-Create & Restore protocol
    const execResult = await recreateAndRestoreAccount({
      email: String(email).trim(),
      password: String(password).trim(),
      sourceProfile,
      sourceCarsStorage,
      sourceIdentifier,
      cooldownSeconds: cooldown_seconds !== undefined ? Number(cooldown_seconds) : toolSettings.default_cooldown,
      maxRetries: max_retries !== undefined ? Number(max_retries) : toolSettings.max_retries,
      wipeCloudFirst: Boolean(wipe_cloud_first),
      fallbackCatalogCars: getFallbackCatalogCars()
    });

    const message = `Account Re-Created & Restored successfully! Synced [${sourceIdentifier}] (${execResult.carsSynced ?? 0} vehicle(s)) via CarX 1.25.0 part-update.`;
    
    if (log?.id) {
      await supabaseAdmin.from("tool_logs").update({ status: "success", message }).eq("id", log.id);
    }

    historyRecord.status = "success";
    historyRecord.message = message;
    await saveWipeCloneHistoryEntry(historyRecord);

    const notifyMsg = `<b>Re-Create & Restore Executed</b>\nUser: ${req.user.email}\nTarget Email: ${email}\nSource: ${sourceIdentifier}\nStatus: Success`;
    await notifyAdmin(notifyMsg);
    
    const { data: user } = await supabaseAdmin.from("users").select("telegram_id").eq("id", req.user.id).single();
    if (user?.telegram_id) await notifyReseller(user.telegram_id, notifyMsg);

    res.json({
      status: "success",
      message,
      logs: execResult.logs,
      history_entry: historyRecord
    });
  } catch (err: any) {
    if (log?.id) {
      await supabaseAdmin.from("tool_logs").update({ status: "error", message: err.message }).eq("id", log.id);
    }

    historyRecord.status = "error";
    historyRecord.message = err.message;
    await saveWipeCloneHistoryEntry(historyRecord);

    await notifyAdmin(`<b>Re-Create & Restore Failed</b>\nUser: ${req.user.email}\nTarget: ${email}\nError: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

// Aliases for convenience
app.post("/api/reseller/recreate-restore", authenticate, (req, res, next) => {
  req.url = "/api/tools/recreate-restore";
  app._router.handle(req, res, next);
});

app.post("/api/admin/recreate-restore", authenticate, isAdmin, (req, res, next) => {
  req.url = "/api/tools/recreate-restore";
  app._router.handle(req, res, next);
});

// --- CARX STREET - BACKUP & RESTORE API SUITE ---

// 1. Create Cloud Account Backup Snapshot
app.post("/api/tools/backup", authenticate, async (req, res) => {
  if (req.user?.role !== 'admin' && toolSettings.backup_restore_enabled === false) {
    return res.status(403).json({ error: "The Backup & Restore tool is currently temporarily disabled by an administrator." });
  }

  const { email, password, label, note } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: "Account email and password are required to create a backup." });
  }

  const cleanEmail = String(email).trim();
  const cleanPass = String(password).trim();
  const cleanLabel = label ? String(label).trim() : `Backup_${cleanEmail.split('@')[0]}_${new Date().toISOString().slice(0, 10)}`;

  try {
    console.log(`[Account Backup] Connecting and fetching session for ${cleanEmail}...`);
    const session = await getAccountSession(cleanEmail, cleanPass, false);
    if (!session?.profile) {
      throw new Error("Unable to retrieve account profile from CarX cloud server.");
    }

    const carsStorage = await fetchCarsStorage(session.headers, true);
    const backupPayload = { profile: session.profile, cars: carsStorage };
    const stats = extractProfileStats(backupPayload);
    const backupId = crypto.randomUUID();
    const storagePath = `backups/${backupId}.json`;

    // Upload raw profile + external /profiles/cars bundle JSON to Supabase storage
    const { error: uploadError } = await supabaseAdmin.storage
      .from("profile-sets")
      .upload(storagePath, Buffer.from(JSON.stringify(backupPayload, null, 2)), {
        contentType: "application/json",
        upsert: true
      });

    if (uploadError) {
      throw new Error(`Failed to store backup snapshot: ${uploadError.message}`);
    }

    const backupRecord: AccountBackup = {
      id: backupId,
      user_id: req.user.id,
      user_email: req.user.email,
      target_email: cleanEmail,
      target_password: cleanPass,
      label: cleanLabel,
      note: note ? String(note).trim() : "",
      stats,
      storage_path: storagePath,
      created_at: new Date().toISOString()
    };

    try {
      await supabaseAdmin.from("account_backups").insert([backupRecord]);
    } catch (_) {}

    localBackups = localBackups.filter(b => b.id !== backupId);
    localBackups.unshift(backupRecord);
    await syncBackupsToSupabaseStorage(localBackups);

    await supabaseAdmin.from("tool_logs").insert([
      {
        user_id: req.user.id,
        action: "account_backup",
        profile_set_label: cleanLabel,
        target_type: "cloud",
        target_identifier: cleanEmail,
        status: "success",
        message: `Created snapshot "${cleanLabel}" (${stats.cars_count} cars, ${stats.silver.toLocaleString()} Silver, ${stats.gold.toLocaleString()} Gold).`
      }
    ]);

    const notifyMsg = `<b>Cloud Account Backup Created</b>\nOperator: ${req.user.email}\nAccount: ${cleanEmail}\nLabel: ${cleanLabel}\nCars: ${stats.cars_count} | Silver: ${stats.silver.toLocaleString()}`;
    await notifyAdmin(notifyMsg);

    res.json({
      status: "success",
      message: `Account backup "${cleanLabel}" created successfully! Captured ${stats.cars_count} cars and ${stats.silver.toLocaleString()} Silver.`,
      backup: backupRecord
    });
  } catch (err: any) {
    console.error("[Account Backup Error]:", err?.message);
    res.status(500).json({ error: err.message || "Failed to create account backup" });
  }
});

// Alias for Resellers
app.post("/api/reseller/backup", authenticate, (req, res, next) => {
  req.url = "/api/tools/backup";
  app._router.handle(req, res, next);
});

// 2. Restore Account from Backup
app.post("/api/tools/restore", authenticate, async (req, res) => {
  if (req.user?.role !== 'admin' && toolSettings.backup_restore_enabled === false) {
    return res.status(403).json({ error: "The Backup & Restore tool is currently temporarily disabled by an administrator." });
  }

  const { backup_id, target_email, target_password } = req.body;
  if (!backup_id) {
    return res.status(400).json({ error: "Backup ID is required to restore." });
  }

  await loadBackupsFromSupabase();
  const backup = localBackups.find(b => b.id === backup_id);
  if (!backup) {
    return res.status(404).json({ error: "Backup snapshot not found in vault." });
  }

  const reqEmail = (req.user?.email || '').toLowerCase().trim();
  const bEmail = (backup.user_email || '').toLowerCase().trim();
  if (req.user?.role !== 'admin' && backup.user_id !== req.user?.id && bEmail !== reqEmail) {
    return res.status(403).json({ error: "Unauthorized to restore this backup." });
  }

  const emailToUse = target_email ? String(target_email).trim() : backup.target_email;
  const passToUse = target_password ? String(target_password).trim() : backup.target_password;

  if (!emailToUse || !passToUse) {
    return res.status(400).json({ error: "Target account credentials (email and password) are required." });
  }

  try {
    console.log(`[Account Restore] Downloading backup dataset from ${backup.storage_path}...`);
    const { data: fileData, error: fileError } = await supabaseAdmin.storage
      .from("profile-sets")
      .download(backup.storage_path);

    if (fileError || !fileData) {
      throw new Error(`Failed to load backup file from storage: ${fileError?.message || 'Empty file'}`);
    }

    const backupRaw = JSON.parse(await fileData.text());

    console.log(`[Account Restore] Connecting to target account ${emailToUse}...`);
    const session = await getAccountSession(emailToUse, passToUse, true);
    if (!session?.headers) {
      throw new Error("Unable to establish authenticated session with target account.");
    }

    const targetExistingCars = await fetchCarsStorage(session.headers, true);
    const restored = modifiers.prepareWipeAndCloneData(backupRaw, session.profile, null, targetExistingCars, getFallbackCatalogCars());

    console.log(`[Account Restore] Syncing restored profile + ${restored.added.length} car(s) via CarX 1.25.0 /profiles/part-update...`);
    await pushAccountCars(session.headers, restored.profile, restored.carsStorage, session.revision ?? null, restored.added);

    const restoredCarCount = Object.keys(restored.profile.cars?.items || {}).length || backup.stats?.cars_count || 0;
    const message = `Account ${emailToUse} successfully restored from backup "${backup.label}". Restored ${restoredCarCount} cars (${restored.added.length} bodies synced via CarX 1.25.0).`;

    await supabaseAdmin.from("tool_logs").insert([
      {
        user_id: req.user.id,
        action: "account_restore",
        profile_set_label: backup.label,
        target_type: "cloud",
        target_identifier: emailToUse,
        status: "success",
        message
      }
    ]);

    const notifyMsg = `<b>Cloud Account Restored</b>\nOperator: ${req.user.email}\nTarget Account: ${emailToUse}\nRestored From: ${backup.label}\nStatus: Success`;
    await notifyAdmin(notifyMsg);

    res.json({
      status: "success",
      message,
      backup
    });
  } catch (err: any) {
    console.error("[Account Restore Error]:", err?.message);
    res.status(500).json({ error: err.message || "Failed to restore account from backup" });
  }
});

// Alias for Resellers
app.post("/api/reseller/restore", authenticate, (req, res, next) => {
  req.url = "/api/tools/restore";
  app._router.handle(req, res, next);
});

// 3. Get Backups List
app.get("/api/tools/backups", authenticate, async (req, res) => {
  await loadBackupsFromSupabase();
  if (req.user?.role === 'admin') {
    return res.json(localBackups);
  }
  const reqEmail = (req.user?.email || '').toLowerCase().trim();
  const reqId = req.user?.id;
  const userBackups = localBackups.filter(b => {
    if (!b) return false;
    const bEmail = (b.user_email || '').toLowerCase().trim();
    return (reqId && b.user_id === reqId) || (reqEmail && bEmail === reqEmail);
  });
  res.json(userBackups);
});

// Alias for Resellers
app.get("/api/reseller/backups", authenticate, (req, res, next) => {
  req.url = "/api/tools/backups";
  app._router.handle(req, res, next);
});

// 4. Download Backup JSON
app.get("/api/tools/backups/:id/download", authenticate, async (req, res) => {
  await loadBackupsFromSupabase();
  const backup = localBackups.find(b => b.id === req.params.id);
  if (!backup) return res.status(404).json({ error: "Backup not found" });

  const reqEmail = (req.user?.email || '').toLowerCase().trim();
  const bEmail = (backup.user_email || '').toLowerCase().trim();
  if (req.user?.role !== 'admin' && backup.user_id !== req.user?.id && bEmail !== reqEmail) {
    return res.status(403).json({ error: "Unauthorized" });
  }

  try {
    const { data: fileData, error } = await supabaseAdmin.storage
      .from("profile-sets")
      .download(backup.storage_path);
    if (error || !fileData) throw new Error("Could not download backup file");

    const content = await fileData.text();
    res.setHeader("Content-Disposition", `attachment; filename="${backup.label.replace(/[^a-zA-Z0-9_-]/g, '_')}.json"`);
    res.setHeader("Content-Type", "application/json");
    res.send(content);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Delete Backup
app.delete("/api/tools/backups/:id", authenticate, async (req, res) => {
  const id = req.params.id;
  const backup = localBackups.find(b => b.id === id);
  if (!backup) return res.status(404).json({ error: "Backup not found" });

  const reqEmail = (req.user?.email || '').toLowerCase().trim();
  const bEmail = (backup.user_email || '').toLowerCase().trim();
  if (req.user?.role !== 'admin' && backup.user_id !== req.user?.id && bEmail !== reqEmail) {
    return res.status(403).json({ error: "Unauthorized" });
  }

  localBackups = localBackups.filter(b => b.id !== id);

  try {
    await supabaseAdmin.storage.from("profile-sets").remove([backup.storage_path]);
    await supabaseAdmin.from("account_backups").delete().eq("id", id);
  } catch (_) {}

  await syncBackupsToSupabaseStorage(localBackups);
  res.json({ success: true });
});

// 6. Clear All Backups
app.delete("/api/tools/backups", authenticate, async (req, res) => {
  if (req.user?.role === 'admin') {
    localBackups = [];
    try {
      await supabaseAdmin.from("account_backups").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    } catch (_) {}
  } else {
    const reqEmail = (req.user?.email || '').toLowerCase().trim();
    const reqId = req.user?.id;
    localBackups = localBackups.filter(b => {
      if (!b) return false;
      const bEmail = (b.user_email || '').toLowerCase().trim();
      const isMine = (reqId && b.user_id === reqId) || (reqEmail && bEmail === reqEmail);
      return !isMine;
    });
    try {
      await supabaseAdmin.from("account_backups").delete().eq("user_id", req.user?.id);
    } catch (_) {}
  }

  await syncBackupsToSupabaseStorage(localBackups);
  res.json({ success: true });
});

// 7. Admin Backups Stats
app.get("/api/admin/backups/stats", authenticate, isAdmin, async (req, res) => {
  await loadBackupsFromSupabase();
  const totalBackups = localBackups.length;
  const totalCarsPreserved = localBackups.reduce((acc, b) => acc + (b.stats?.cars_count || 0), 0);
  const uniqueAccounts = new Set(localBackups.map(b => b.target_email)).size;
  const uniqueOperators = new Set(localBackups.map(b => b.user_email)).size;

  res.json({
    totalBackups,
    totalCarsPreserved,
    uniqueAccounts,
    uniqueOperators
  });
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
    ensureCatalogSynced().catch(() => {});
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
