import axios from 'axios';
import crypto from 'crypto';
import { findCompressedData, decryptPayload, encryptPayloadStrict } from './crypto.ts';

const BASE_AUTH = "https://carx-id-prod.carx-online.com/api/auth";
const BASE_SYNC = "https://street-prod.carx-online.com/str/v1/client";

export async function getAccountSession(email: string, password: string, autoRegister = false) {
  // Generate consistent 32-character hex deviceId from email (standard Unity SystemInfo format)
  const deviceId = crypto.createHash('md5').update(`carx_${email.trim().toLowerCase()}`).digest('hex');
  let uid = "0";
  let token = "";

  const clientHeaders = {
    'User-Agent': 'UnityPlayer/6000.0.64f1',
    'X-Project': 'STREET',
    'Content-Type': 'application/json'
  };
  
  try {
    console.log(`[CarX] Attempting login for ${email}...`);
    
    // Initial login attempt
    const loginRes = await axios.post(`${BASE_AUTH}/login`, {
      project: "STREET",
      username: email,
      password: password,
      deviceId: deviceId,
      deviceUniqueId: deviceId
    }, {
      headers: clientHeaders,
      timeout: 20000,
      validateStatus: () => true // Allow non-200 to check status cleanly
    });

    if (loginRes.status === 200 && (loginRes.data?.d?.token || loginRes.data?.token)) {
      token = loginRes.data?.d?.token || loginRes.data?.token;
      uid = loginRes.data?.d?.uid || loginRes.data?.uid || "0";
      console.log(`[CarX] Initial login successful for ${email}. UID: ${uid}`);
    } else {
      console.log(`[CarX] Initial login status ${loginRes.status} for ${email}.`);
    }

    // Auto-registration flow if not logged in and autoRegister is enabled
    if (!token && autoRegister) {
      console.log(`[CarX] Account ${email} not registered. Registering now...`);
      
      // 1. Post to Register (do not throw if account already exists or returns 400/401)
      const regRes = await axios.post(`${BASE_AUTH}/register`, {
        project: "STREET",
        username: email,
        password: password,
        deviceId: deviceId,
        deviceUniqueId: deviceId
      }, {
        headers: clientHeaders,
        timeout: 20000,
        validateStatus: () => true
      });
      console.log(`[CarX] Register response status for ${email}: ${regRes.status}`);

      // 2. Post Verification Code
      const verifyRes = await axios.post(`${BASE_AUTH}/verify`, { 
        code: "g4a369" 
      }, {
        headers: clientHeaders,
        timeout: 15000,
        validateStatus: () => true
      });
      console.log(`[CarX] Verification response status for ${email}: ${verifyRes.status}`);

      // 3. Login after registration
      const regLoginRes = await axios.post(`${BASE_AUTH}/login`, {
        project: "STREET",
        username: email,
        password: password,
        deviceId: deviceId,
        deviceUniqueId: deviceId
      }, {
        headers: clientHeaders,
        timeout: 20000,
        validateStatus: () => true
      });

      if (regLoginRes.status === 200 && (regLoginRes.data?.d?.token || regLoginRes.data?.token)) {
        token = regLoginRes.data?.d?.token || regLoginRes.data?.token;
        uid = regLoginRes.data?.d?.uid || regLoginRes.data?.uid || "0";
        console.log(`[CarX] Post-registration login successful for ${email}. UID: ${uid}`);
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
      "X-CarX-Id": String(uid),
      "X-Device-Id": deviceId,
      "User-Agent": "UnityPlayer/6000.0.64f1",
      "X-Project": "STREET",
      "Content-Type": "application/json"
    };

    // Verify session with token headers
    try {
      console.log(`[CarX] Verifying session with code g4a369...`);
      await axios.post(`${BASE_AUTH}/verify`, { code: "g4a369" }, { 
        headers, 
        timeout: 15000,
        validateStatus: () => true
      });
    } catch (vErr: any) {
      console.warn("[CarX] Verify note:", vErr.message);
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

    if (!container) {
      console.log(`[CarX] Profile container empty for account. Initializing base container...`);
      container = {
        compressed_data: encryptPayloadStrict({ resources: { soft: { amount: 0 } } }),
        lastSyncTime: Math.floor(Date.now() / 1000)
      };
    }

    console.log(`[CarX] Decrypting profile dataset...`);
    const profile = decryptPayload(container.compressed_data);
    return { profile, container, headers };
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
