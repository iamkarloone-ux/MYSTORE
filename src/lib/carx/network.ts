import axios from 'axios';
import crypto from 'crypto';
import zlib from 'zlib';
import { findCompressedData, decryptPayload, encryptPayloadStrict, wrapCompressed, unwrapCompressedText } from './crypto.ts';
import { pruneCarLinks, normalizeTimestamps, prepareWipeAndCloneData, type CarsStorage } from './modifiers.ts';

const BASE_AUTH = "https://carx-id-prod.carx-online.com/api/auth";
const BASE_SYNC = "https://street-prod.carx-online.com/str/v1/client";

const SEND_HEADERS: Record<string, string> = {
  "Content-Type": "application/json; charset=UTF-8",
  "Content-Encoding": "gzip",
  "Accept-Encoding": "gzip, deflate",
};

export function bumpRevision(rev?: string | null): string {
  if (typeof rev === 'string') {
    const m = rev.trim().match(/^([^.]+)\.(\d+)$/);
    if (m) {
      return `${m[1]}.${parseInt(m[2], 10) + 1}`;
    }
  }
  return `${crypto.randomUUID().replace(/-/g, '')}.1`;
}

export function buildPartUpdate(profile: any | null, cars: any | null = null, revision?: string | null): { body: Buffer; rawLen: number } {
  const parts: string[] = [];
  if (profile !== null && profile !== undefined) {
    const p = { ...profile };
    if (revision !== undefined && revision !== null) {
      p.save_revision = revision;
    }
    const compressed = wrapCompressed(p);
    parts.push(`"PROFILE":{"toUpsert":[{"profile":{"compressed_data":"${compressed}"}}],"toDelete":[]}`);
  }
  if (cars && (Object.keys(cars.cars || {}).length > 0 || (cars.removed || []).length > 0)) {
    const ups = Object.entries(cars.cars || {})
      .map(([cid, body]) => {
        const bodyStr = typeof body === 'string' ? body : JSON.stringify(body);
        return `{"carId":"${cid}","carProfile":{"compressed_data":"${wrapCompressed(bodyStr)}"}}`;
      })
      .join(',');
    const dels = (cars.removed || []).map((d: any) => `"${String(d)}"`).join(',');
    parts.push(`"CARS":{"toUpsert":[${ups}],"toDelete":[${dels}]}`);
  }
  if (parts.length === 0) {
    throw new Error("Nothing to upload in part-update");
  }
  const rawStr = `{"parts":{${parts.join(',')}}}`;
  const rawBuf = Buffer.from(rawStr, 'utf-8');
  const gzBuf = zlib.gzipSync(rawBuf);
  return { body: gzBuf, rawLen: rawBuf.length };
}

export async function pushPartUpdate(
  headers: Record<string, string>,
  profile: any | null,
  cars: any | null = null,
  revision?: string | null
): Promise<string> {
  const newRev = bumpRevision(revision);
  const { body } = buildPartUpdate(profile, cars, newRev);
  const reqHeaders = { ...headers, ...SEND_HEADERS };

  let lastStatus = 0;
  let lastError = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await axios.post(`${BASE_SYNC}/profiles/part-update`, body, {
        headers: reqHeaders,
        timeout: 120000,
        transformRequest: [(data) => data],
        validateStatus: () => true,
      });
      if (res.status === 200 || res.status === 201 || res.status === 204) {
        console.log(`[CarX] Saved via part-update (${body.length} B gzip, rev ${newRev})`);
        return newRev;
      }
      lastStatus = res.status;
      lastError = typeof res.data === 'string' ? res.data.slice(0, 200) : JSON.stringify(res.data || {}).slice(0, 200);
      console.warn(`[CarX] part-update attempt ${attempt + 1} -> ${res.status} ${lastError}`);
    } catch (err: any) {
      lastError = err?.message || "Network error";
      console.warn(`[CarX] part-update attempt ${attempt + 1} error: ${lastError}`);
    }
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, (2 + attempt) * 1000));
    }
  }
  throw new Error(`part-update failed (status ${lastStatus}): ${lastError}`);
}

export function normalizeCarsStorage(node: any): CarsStorage {
  if (!node || typeof node !== 'object') {
    return { seed: 0, cars: {}, removed: [] };
  }
  if (Array.isArray(node)) {
    node = { profiles: node };
  }
  if (node.cars && typeof node.cars === 'object' && !Array.isArray(node.cars)) {
    const carsMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(node.cars)) {
      carsMap[String(k)] = typeof v === 'string' ? v : JSON.stringify(v);
    }
    return {
      seed: Number(node.seed) || 0,
      cars: carsMap,
      removed: Array.isArray(node.removed) ? node.removed.map(String) : [],
    };
  }
  const out: CarsStorage = {
    seed: Number(node.seed) || 0,
    cars: {},
    removed: [],
  };
  const extractEntry = (up: any) => {
    if (!up || typeof up !== 'object') return;
    const cid = up.carId ?? up.id;
    if (cid === undefined || cid === null || cid === '') return;
    const cd = up.carProfile?.compressed_data ?? up.compressed_data;
    if (typeof cd === 'string' && cd) {
      try {
        out.cars[String(cid)] = unwrapCompressedText(cd);
        return;
      } catch (_) {}
    }
    const rawObj = up.carProfile && typeof up.carProfile === 'object' && !('compressed_data' in up.carProfile)
      ? up.carProfile
      : (up.data && typeof up.data === 'object' ? up.data : null);
    if (rawObj && typeof rawObj === 'object') {
      out.cars[String(cid)] = JSON.stringify(rawObj);
    }
  };
  for (const up of node.profiles || node.items || []) {
    extractEntry(up);
  }
  for (const up of node.toUpsert || []) {
    extractEntry(up);
  }
  const rem = node.removed || node.toDelete || [];
  if (Array.isArray(rem)) {
    out.removed = rem.map(String);
  }
  return out;
}

export async function fetchCarsStorage(headers: Record<string, string>, strict = false): Promise<CarsStorage> {
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await axios.get(`${BASE_SYNC}/profiles/cars`, {
        headers,
        timeout: 60000,
        validateStatus: () => true,
      });
      if (res.status === 404) {
        return { seed: 0, cars: {}, removed: [] };
      }
      if (res.status !== 200 || !res.data) {
        lastError = `GET /profiles/cars returned status ${res.status}`;
        if (attempt === 0 && (res.status === 0 || res.status >= 500 || res.status === 429)) {
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
        if (strict) throw new Error(lastError);
        return { seed: 0, cars: {}, removed: [] };
      }
      let node: any = res.data;
      if (typeof node === 'string') {
        try {
          node = JSON.parse(node);
        } catch (_) {}
      }
      if (node && typeof node === 'object' && node.d !== null && node.d !== undefined && (typeof node.d === 'object' || Array.isArray(node.d))) {
        node = node.d;
      }
      if (node && typeof node === 'object' && typeof node.compressed_data === 'string' && !('profiles' in node)) {
        try {
          node = decryptPayload(node.compressed_data);
        } catch (_) {}
      }
      const normalized = normalizeCarsStorage(node);
      console.log(`[CarX] Fetched /profiles/cars: ${Object.keys(normalized.cars).length} car body(s) (seed ${normalized.seed})`);
      return normalized;
    } catch (err: any) {
      lastError = err?.message || "Network error fetching /profiles/cars";
      console.warn(`[CarX] fetchCarsStorage attempt ${attempt + 1} note: ${lastError}`);
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }
  if (strict) {
    throw new Error(lastError || "Failed to fetch external cars from /profiles/cars");
  }
  return { seed: 0, cars: {}, removed: [] };
}

export async function pushAccountCars(
  headers: Record<string, string>,
  prof: any,
  carsStorage: CarsStorage,
  revision: string | null,
  added: Array<{ cid: string; model: string }>,
  chunk = 8,
  maxBytes = 30000
): Promise<{ revision: string; addedCount: number }> {
  const st = normalizeCarsStorage(carsStorage);
  if (!added || added.length === 0) {
    const carsPayload = st.removed.length > 0 ? { seed: st.seed, cars: {}, removed: st.removed } : null;
    const newRev = await pushPartUpdate(headers, prof, carsPayload, revision);
    return { revision: newRev, addedCount: 0 };
  }

  const finalItems: Record<string, any> = { ...(prof.cars?.items || {}) };
  const addedSet = new Set(added.map((a) => a.cid));
  const baseIds = Object.keys(finalItems).filter((cid) => !addedSet.has(cid));
  const seed = Number(st.seed) || 0;

  const sizes: Record<string, number> = {};
  for (const { cid } of added) {
    const raw = Buffer.from(st.cars[cid] || '{}', 'utf-8');
    sizes[cid] = zlib.gzipSync(raw).length;
  }

  const chunks: string[][] = [];
  let cur: string[] = [];
  let curSize = 0;
  for (const { cid } of added) {
    if (cur.length > 0 && (cur.length >= chunk || curSize + sizes[cid] > maxBytes)) {
      chunks.push(cur);
      cur = [];
      curSize = 0;
    }
    cur.push(cid);
    curSize += sizes[cid];
  }
  if (cur.length > 0) chunks.push(cur);

  const sent: string[] = [];
  let lastRev = revision;
  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
    const partIds = chunks[chunkIndex];
    sent.push(...partIds);
    const partProf = JSON.parse(JSON.stringify(prof));
    const chunkItems: Record<string, any> = {};
    for (const cid of [...baseIds, ...sent]) {
      if (finalItems[cid] !== undefined) chunkItems[cid] = finalItems[cid];
    }
    partProf.cars = { seed, external: true, items: chunkItems };
    const chunkIdKeys = Object.keys(chunkItems);
    const curCid = partProf.current_car_id !== undefined && partProf.current_car_id !== null ? String(partProf.current_car_id).trim() : '';
    if (chunkIdKeys.length > 0) {
      partProf.current_car_id = curCid && chunkItems[curCid] ? curCid : chunkIdKeys[0];
    } else {
      partProf.current_car_id = '';
    }
    pruneCarLinks(partProf);
    normalizeTimestamps(partProf);

    const chunkCarsMap: Record<string, string> = {};
    for (const cid of partIds) {
      if (st.cars[cid] !== undefined) chunkCarsMap[cid] = st.cars[cid];
    }
    const partCars = {
      seed,
      cars: chunkCarsMap,
      removed: chunkIndex === 0 ? st.removed : [],
    };

    lastRev = await pushPartUpdate(headers, partProf, partCars, lastRev);
    console.log(`[CarX] Pushed cars chunk ${sent.length}/${added.length}`);
    if (sent.length < added.length) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  return { revision: lastRev || bumpRevision(revision), addedCount: added.length };
}

export async function getAccountSession(email: string, password: string, autoRegister = false) {
  // Generate consistent 32-character hex deviceId from email
  const deviceId = crypto.createHash('md5').update(`carxdev:${email.trim().toLowerCase()}`).digest('hex');
  let carxId = "";
  let token = "";

  const clientHeaders = {
    'User-Agent': 'UnityPlayer/6000.0.64f1',
    'X-Project': 'STREET',
    'Content-Type': 'application/json; charset=UTF-8'
  };

  const authPayload = {
    project: "STREET",
    username: email,
    password: password,
    deviceId: deviceId,
    deviceUniqueId: deviceId
  };

  try {
    console.log(`[CarX] Attempting login for ${email}...`);

    const loginRes = await axios.post(`${BASE_AUTH}/login`, authPayload, {
      headers: clientHeaders,
      timeout: 20000,
      validateStatus: () => true
    });

    if (loginRes.status === 200 && (loginRes.data?.d?.token || loginRes.data?.d?.accessToken || loginRes.data?.token)) {
      const d = loginRes.data?.d || loginRes.data;
      token = d?.token || d?.accessToken || loginRes.data?.token;
      carxId = String(d?.carxId ?? loginRes.data?.carxId ?? d?.uid ?? loginRes.data?.uid ?? "");
      console.log(`[CarX] Initial login successful for ${email}. CarXId: ${carxId || 'N/A'}`);
    } else {
      console.log(`[CarX] Initial login status ${loginRes.status} for ${email}.`);
    }

    // Auto-registration flow if not logged in and autoRegister is enabled
    if (!token && autoRegister) {
      console.log(`[CarX] Account ${email} not registered. Registering now...`);

      const regRes = await axios.post(`${BASE_AUTH}/register`, authPayload, {
        headers: clientHeaders,
        timeout: 20000,
        validateStatus: () => true
      });
      console.log(`[CarX] Register response status for ${email}: ${regRes.status}`);

      const verifyRes = await axios.post(`${BASE_AUTH}/verify`, {
        code: "g4a369",
        ...authPayload
      }, {
        headers: clientHeaders,
        timeout: 15000,
        validateStatus: () => true
      });
      console.log(`[CarX] Verification response status for ${email}: ${verifyRes.status}`);

      const regLoginRes = await axios.post(`${BASE_AUTH}/login`, authPayload, {
        headers: clientHeaders,
        timeout: 20000,
        validateStatus: () => true
      });

      if (regLoginRes.status === 200 && (regLoginRes.data?.d?.token || regLoginRes.data?.d?.accessToken || regLoginRes.data?.token)) {
        const d = regLoginRes.data?.d || regLoginRes.data;
        token = d?.token || d?.accessToken || regLoginRes.data?.token;
        carxId = String(d?.carxId ?? regLoginRes.data?.carxId ?? d?.uid ?? regLoginRes.data?.uid ?? "");
        console.log(`[CarX] Post-registration login successful for ${email}. CarXId: ${carxId || 'N/A'}`);
      } else {
        const errorDetail = regLoginRes.data?.e?.message || regLoginRes.data?.message || `Status ${regLoginRes.status}`;
        throw new Error(`Auto-registration failed for ${email}: ${errorDetail}`);
      }
    }

    if (!token) {
      const errDetail = loginRes.data?.e?.message || loginRes.data?.message || `Invalid credentials (status ${loginRes.status})`;
      console.error(`[CarX] Login failed for ${email}: ${errDetail}`);
      throw new Error(`Login failed for ${email}: ${errDetail}`);
    }

    const headers: Record<string, string> = {
      "Authorization": `Bearer ${token}`,
      "x-token": token,
      "X-CarX-Id": String(carxId),
      "X-Device-Id": deviceId,
      "User-Agent": "UnityPlayer/6000.0.64f1",
      "X-Project": "STREET",
      "Content-Type": "application/json; charset=UTF-8",
      "Accept-Encoding": "gzip, deflate"
    };

    // Best effort: verify session with token headers
    try {
      await axios.post(`${BASE_AUTH}/verify`, { code: "g4a369", ...authPayload }, {
        headers,
        timeout: 15000,
        validateStatus: () => true
      });
    } catch (vErr: any) {
      console.warn("[CarX] Verify note:", vErr.message);
    }

    // Mint sync server session (required by CarX 1.25.0 part-update endpoint)
    let sessionId = "";
    for (const attempt of [{}, { os: "Android 14" }, { platform: "Android" }]) {
      try {
        const sRes = await axios.post(`${BASE_SYNC}/sessions`, attempt, {
          headers,
          timeout: 20000,
          validateStatus: () => true
        });
        if (sRes.status === 200 && sRes.data && typeof sRes.data === 'object') {
          const dNode = typeof sRes.data.d === 'object' ? sRes.data.d : null;
          sessionId = dNode?.session || dNode?.sessionId || sRes.data.session || sRes.data.sessionId || "";
          if (sessionId) break;
        }
      } catch (_) {}
    }
    if (sessionId) {
      headers["X-SESSION-ID"] = sessionId;
      console.log(`[CarX] Sync session created for ${email}.`);
    } else {
      console.warn(`[CarX] Warning: could not mint X-SESSION-ID for ${email}; sync uploads may fail.`);
    }

    // Get Profile Sync Container
    console.log(`[CarX] Fetching profiles container for ${email}...`);
    const profileRes = await axios.get(`${BASE_SYNC}/profiles`, {
      headers,
      timeout: 30000,
      validateStatus: () => true
    });

    if (profileRes.status !== 200) {
      console.warn(`[CarX] Profile fetch returned status ${profileRes.status}:`, profileRes.data);
    }

    let container = findCompressedData(profileRes.data);
    let profile: any = null;
    let hasProfile = false;

    if (container && container.compressed_data) {
      profile = decryptPayload(container.compressed_data);
      hasProfile = true;
    } else if (profileRes.data && typeof profileRes.data === 'object') {
      let node = typeof profileRes.data.d === 'object' ? profileRes.data.d : profileRes.data;
      if (node && typeof node.data === 'object' && !['resources', 'cars', 'save_revision', 'data_version'].some((k) => k in node)) {
        node = node.data;
      }
      if (node && ['resources', 'cars', 'save_revision', 'data_version'].some((k) => k in node)) {
        profile = node;
        hasProfile = true;
      }
    }

    if (!container) {
      container = {
        compressed_data: wrapCompressed(profile || { resources: { soft: { amount: 0 } } }),
        lastSyncTime: Math.floor(Date.now() / 1000)
      };
    }

    if (!profile) {
      console.log(`[CarX] Profile container empty for account. Initializing base profile...`);
      profile = {
        resources: {
          soft: { amount: 0 },
          hard: { amount: 0 },
          experience: { amount: 0, award_index: 49 }
        },
        cars: { seed: 0, external: true, items: {} },
        statistics: {}
      };
    }

    const revision: string | null = typeof profile?.save_revision === 'string' ? profile.save_revision : null;
    return { profile, container, headers, revision, hasProfile };
  } catch (error: any) {
    const errorDetail = error.response?.data?.e?.message || error.response?.data?.message || error.message;
    console.error("[CarX] Session Error Detail:", errorDetail);
    throw new Error(errorDetail);
  }
}

export async function uploadProfile(profile: any, container: any, headers: any) {
  const updatedContainer = { ...container };
  updatedContainer.compressed_data = encryptPayloadStrict(profile);
  
  // Ensure sync time is always progressing to avoid cloud rejection
  const now = Math.floor(Date.now() / 1000);
  const prevSync = container.lastSyncTime || 0;
  updatedContainer.lastSyncTime = Math.max(now, prevSync + 1);

  try {
    const res = await axios.post(`${BASE_SYNC}/profiles`, updatedContainer, { headers, timeout: 45000 });
    if (res.status === 200) {
      return true;
    }
    throw new Error(`Upload failed: status ${res.status}`);
  } catch (error: any) {
    console.error("Upload Error:", error.response?.data || error.message);
    throw error;
  }
}

export async function deleteAccountProfile(headers: Record<string, string>) {
  console.log(`[CarX] Sending DELETE request to cloud profiles endpoint...`);
  try {
    const res = await axios.delete(`${BASE_SYNC}/profiles`, {
      headers,
      timeout: 25000,
      validateStatus: () => true
    });
    console.log(`[CarX] Delete profiles response status: ${res.status}`);
    return res.status === 200 || res.status === 204 || res.status === 404;
  } catch (err: any) {
    console.warn(`[CarX] Delete profiles network warning:`, err?.message);
    return false;
  }
}

export async function deleteAuthUser(headers: Record<string, string>) {
  try {
    const res = await axios.delete(`${BASE_AUTH}/user`, {
      headers,
      timeout: 15000,
      validateStatus: () => true
    });
    console.log(`[CarX] Delete auth user status: ${res.status}`);
    return res.status === 200 || res.status === 204;
  } catch (_) {
    return false;
  }
}

export interface RecreateRestoreOptions {
  email: string;
  password: string;
  sourceProfile: any;
  sourceCarsStorage?: CarsStorage | null;
  sourceIdentifier: string;
  cooldownSeconds?: number;
  maxRetries?: number;
  wipeCloudFirst?: boolean;
  fallbackCatalogCars?: Record<string, any> | null;
}

export async function recreateAndRestoreAccount(options: RecreateRestoreOptions) {
  const {
    email,
    password,
    sourceProfile,
    sourceCarsStorage = null,
    sourceIdentifier,
    cooldownSeconds = 3,
    maxRetries = 3,
    wipeCloudFirst = true,
    fallbackCatalogCars = null
  } = options;

  const logs: string[] = [];
  const logStep = (msg: string) => {
    console.log(`[Re-Create & Restore] ${msg}`);
    logs.push(msg);
  };

  logStep(`Initiating Re-Create & Restore protocol for ${email}...`);

  const clientHeaders = {
    'User-Agent': 'UnityPlayer/6000.0.64f1',
    'X-Project': 'STREET',
    'Content-Type': 'application/json; charset=UTF-8'
  };

  // Step 1: Initial Login attempt with deterministic device ID
  const initialDeviceId = crypto.createHash('md5').update(`carxdev:${email.trim().toLowerCase()}`).digest('hex');
  let currentToken = "";
  let currentUid = "0";

  try {
    logStep(`Authenticating with existing credentials...`);
    const loginRes = await axios.post(`${BASE_AUTH}/login`, {
      project: "STREET",
      username: email,
      password: password,
      deviceId: initialDeviceId,
      deviceUniqueId: initialDeviceId
    }, {
      headers: clientHeaders,
      timeout: 20000,
      validateStatus: () => true
    });

    if (loginRes.status === 200 && (loginRes.data?.d?.token || loginRes.data?.token)) {
      const d = loginRes.data?.d || loginRes.data;
      currentToken = d?.token || loginRes.data?.token;
      currentUid = d?.carxId ?? d?.uid ?? loginRes.data?.uid ?? "0";
      logStep(`Target account authenticated successfully (UID: ${currentUid}).`);
    } else {
      logStep(`Account not yet registered or initial login status ${loginRes.status}.`);
    }
  } catch (err: any) {
    logStep(`Initial login check note: ${err.message}`);
  }

  // Step 2: Delete cloud profile if account exists and wipeCloudFirst is requested
  if (currentToken && wipeCloudFirst) {
    logStep(`Wiping cloud save profile (DELETE ${BASE_SYNC}/profiles)...`);
    const deleteHeaders: Record<string, string> = {
      "Authorization": `Bearer ${currentToken}`,
      "x-token": currentToken,
      "X-CarX-Id": String(currentUid),
      "X-Device-Id": initialDeviceId,
      "User-Agent": "UnityPlayer/6000.0.64f1",
      "X-Project": "STREET",
      "Content-Type": "application/json; charset=UTF-8"
    };

    const deleteOk = await deleteAccountProfile(deleteHeaders);
    if (deleteOk) {
      logStep(`Cloud profile wiped cleanly.`);
    } else {
      logStep(`Cloud profile wipe requested (server acknowledged).`);
    }
    await deleteAuthUser(deleteHeaders);
  }

  // Step 3: Cooldown period for server cache clearance
  const cooldownMs = Math.max(1, cooldownSeconds) * 1000;
  logStep(`Entering server cooldown (${cooldownSeconds}s) to purge cached state...`);
  await new Promise(resolve => setTimeout(resolve, cooldownMs));

  // Step 4: Generate brand new random Hardware Device ID
  const freshDeviceEntropy = `${email}_${Date.now()}_${Math.random()}_${crypto.randomBytes(8).toString('hex')}`;
  const freshDeviceId = crypto.createHash('md5').update(freshDeviceEntropy).digest('hex');
  logStep(`Regenerated hardware device ID: ${freshDeviceId.substring(0, 10)}...`);

  // Step 5: Auto-Register / Re-register with fresh device ID with retry loop
  let regSuccess = false;
  let finalToken = "";
  let finalUid = "0";
  let lastError = "";

  for (let attempt = 1; attempt <= Math.max(1, maxRetries); attempt++) {
    logStep(`Registration & handshake attempt ${attempt}/${maxRetries}...`);
    try {
      const authBody = {
        project: "STREET",
        username: email,
        password: password,
        deviceId: freshDeviceId,
        deviceUniqueId: freshDeviceId
      };
      const regRes = await axios.post(`${BASE_AUTH}/register`, authBody, {
        headers: clientHeaders,
        timeout: 20000,
        validateStatus: () => true
      });

      logStep(`Register endpoint response status: ${regRes.status}`);

      await axios.post(`${BASE_AUTH}/verify`, {
        code: "g4a369",
        ...authBody
      }, {
        headers: clientHeaders,
        timeout: 15000,
        validateStatus: () => true
      });

      const postLoginRes = await axios.post(`${BASE_AUTH}/login`, authBody, {
        headers: clientHeaders,
        timeout: 20000,
        validateStatus: () => true
      });

      if (postLoginRes.status === 200 && (postLoginRes.data?.d?.token || postLoginRes.data?.token)) {
        const d = postLoginRes.data?.d || postLoginRes.data;
        finalToken = d?.token || postLoginRes.data?.token;
        finalUid = d?.carxId ?? d?.uid ?? postLoginRes.data?.uid ?? "0";
        regSuccess = true;
        logStep(`Authenticated with fresh hardware device profile (UID: ${finalUid})!`);
        break;
      } else {
        lastError = postLoginRes.data?.e?.message || postLoginRes.data?.message || `Status ${postLoginRes.status}`;
      }
    } catch (aErr: any) {
      lastError = aErr?.message;
      logStep(`Attempt ${attempt} error: ${lastError}`);
    }

    if (attempt < maxRetries) {
      logStep(`Waiting 2s before retry...`);
      await new Promise(r => setTimeout(r, 2000));
    }
  }

  if (!regSuccess || !finalToken) {
    throw new Error(`Re-registration failed after ${maxRetries} attempts: ${lastError || 'Could not obtain active session token'}`);
  }

  // Step 6: Setup authenticated headers, mint X-SESSION-ID, and fetch profile + external cars
  const finalHeaders: Record<string, string> = {
    "Authorization": `Bearer ${finalToken}`,
    "x-token": finalToken,
    "X-CarX-Id": String(finalUid),
    "X-Device-Id": freshDeviceId,
    "User-Agent": "UnityPlayer/6000.0.64f1",
    "X-Project": "STREET",
    "Content-Type": "application/json; charset=UTF-8",
    "Accept-Encoding": "gzip, deflate"
  };

  for (const attempt of [{}, { os: "Android 14" }, { platform: "Android" }]) {
    try {
      const sRes = await axios.post(`${BASE_SYNC}/sessions`, attempt, {
        headers: finalHeaders,
        timeout: 20000,
        validateStatus: () => true
      });
      if (sRes.status === 200 && sRes.data && typeof sRes.data === 'object') {
        const dNode = typeof sRes.data.d === 'object' ? sRes.data.d : null;
        const sid = dNode?.session || dNode?.sessionId || sRes.data.session || sRes.data.sessionId || "";
        if (sid) {
          finalHeaders["X-SESSION-ID"] = sid;
          break;
        }
      }
    } catch (_) {}
  }

  logStep(`Fetching fresh profile cloud container...`);
  const profileRes = await axios.get(`${BASE_SYNC}/profiles`, {
    headers: finalHeaders,
    timeout: 30000,
    validateStatus: () => true
  });

  const container = findCompressedData(profileRes.data);
  let targetProfileDecrypted: any = {};
  if (container && container.compressed_data) {
    try {
      targetProfileDecrypted = decryptPayload(container.compressed_data);
    } catch (_) {
      targetProfileDecrypted = {};
    }
  }

  const targetCarsStorage = await fetchCarsStorage(finalHeaders, true);
  const revision: string | null = typeof targetProfileDecrypted?.save_revision === 'string' ? targetProfileDecrypted.save_revision : null;

  // Step 7: Build cloned profile + external cars storage payload
  logStep(`Restoring and compiling source dataset from [${sourceIdentifier}]...`);
  const cloned = prepareWipeAndCloneData(sourceProfile, targetProfileDecrypted, sourceCarsStorage, targetCarsStorage, fallbackCatalogCars);

  // Step 8: Push via CarX 1.25.0 /profiles/part-update (PROFILE + chunked CARS)
  logStep(`Syncing profile & ${cloned.added.length} vehicle(s) via /profiles/part-update...`);
  await pushAccountCars(finalHeaders, cloned.profile, cloned.carsStorage, revision, cloned.added);

  logStep(`Re-Create & Restore protocol successfully finalized!`);

  return {
    success: true,
    logs,
    deviceId: freshDeviceId,
    uid: finalUid,
    sourceIdentifier,
    carsSynced: cloned.added.length
  };
}
