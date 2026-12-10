// Live-probed CarX Street 1.25.0 limits
export const SOFT_CAP = 60_000_000;
export const HARD_CAP = 15_000;
export const XP_CAP = 93_060;
export const SOFT_MAX = 50_000_000;
export const HARD_MAX = 10_000;
export const SOFT_TARGET_CAP = 2_000_000_000;
export const HARD_TARGET_CAP = 999_999_999;
export const SOFT_STEP = 55_000_000;
export const HARD_STEP = 12_000;

export function setMoney(
  prof: any,
  soft?: number | null,
  hard?: number | null,
  xp?: number | null,
  cap = true
) {
  const out = JSON.parse(JSON.stringify(prof || {}));
  if (!out.resources || typeof out.resources !== 'object') out.resources = {};
  const res = out.resources;

  const put = (name: string, value: number | null | undefined, limit: number) => {
    if (value === undefined || value === null) return;
    if (!res[name] || typeof res[name] !== 'object') res[name] = {};
    res[name].amount = Math.trunc(Math.min(Math.max(0, value), limit));
  };

  put('soft', soft, cap ? SOFT_CAP : SOFT_TARGET_CAP);
  put('hard', hard, cap ? HARD_CAP : HARD_TARGET_CAP);

  if (xp !== undefined && xp !== null) {
    if (!res.experience || typeof res.experience !== 'object') res.experience = {};
    res.experience.amount = Math.trunc(Math.min(Math.max(0, xp), XP_CAP));
    if (res.experience.award_index === undefined) res.experience.award_index = 49;
  }

  return out;
}

export function addMoney(
  prof: any,
  soft = 0,
  hard = 0,
  xp = 0,
  firstSave = false
) {
  const out = JSON.parse(JSON.stringify(prof || {}));
  if (!out.resources || typeof out.resources !== 'object') out.resources = {};
  const res = out.resources;

  const getAmount = (name: string) => {
    const node = res[name];
    return node && typeof node === 'object' ? Math.trunc(Number(node.amount) || 0) : 0;
  };

  const put = (name: string, value: number) => {
    if (!res[name] || typeof res[name] !== 'object') res[name] = {};
    res[name].amount = Math.trunc(Math.max(0, value));
  };

  const softCap = firstSave ? SOFT_CAP : SOFT_TARGET_CAP;
  const hardCap = firstSave ? HARD_CAP : HARD_TARGET_CAP;

  put('soft', Math.min(getAmount('soft') + Math.max(0, soft), softCap));
  put('hard', Math.min(getAmount('hard') + Math.max(0, hard), hardCap));

  if (xp > 0) {
    put('experience', Math.min(getAmount('experience') + Math.max(0, xp), XP_CAP));
    if (res.experience && typeof res.experience === 'object' && res.experience.award_index === undefined) {
      res.experience.award_index = 49;
    }
  }

  return out;
}

export function statisticalAlignSoft(prof: any, carsStorage?: CarsStorage | null) {
  if (!prof || typeof prof !== 'object') return prof;
  if (!prof.resources || typeof prof.resources !== 'object') prof.resources = {};
  if (!prof.statistics || typeof prof.statistics !== 'object') prof.statistics = {};

  // 1. Clamp soft currency (Silver) to live-probed CarX 1.25.0 anti-cheat SOFT_CAP (60,000,000) and align lifetime statistic_total_soft
  if (prof.resources.soft && typeof prof.resources.soft === 'object') {
    const rawSoft = Math.trunc(Number(prof.resources.soft.amount) || 0);
    const safeSoft = Math.min(Math.max(0, rawSoft), SOFT_CAP);
    prof.resources.soft.amount = safeSoft;
    if (safeSoft > 0) {
      if (!prof.statistics.statistic_total_soft || typeof prof.statistics.statistic_total_soft !== 'object') {
        prof.statistics.statistic_total_soft = {};
      }
      const existingSoftStat = Math.trunc(Number(prof.statistics.statistic_total_soft.amount) || 0);
      prof.statistics.statistic_total_soft.amount = Math.max(existingSoftStat, safeSoft);
    }
  }

  // 2. Clamp hard currency (Gold) to live-probed CarX 1.25.0 anti-cheat HARD_CAP (15,000) and align lifetime statistic_total_hard
  if (prof.resources.hard && typeof prof.resources.hard === 'object') {
    const rawHard = Math.trunc(Number(prof.resources.hard.amount) || 0);
    const safeHard = Math.min(Math.max(0, rawHard), HARD_CAP);
    prof.resources.hard.amount = safeHard;
    if (safeHard > 0) {
      if (!prof.statistics.statistic_total_hard || typeof prof.statistics.statistic_total_hard !== 'object') {
        prof.statistics.statistic_total_hard = {};
      }
      const existingHardStat = Math.trunc(Number(prof.statistics.statistic_total_hard.amount) || 0);
      prof.statistics.statistic_total_hard.amount = Math.max(existingHardStat, safeHard);
    }
  }

  // 3. Clamp experience to XP_CAP (93,060)
  if (prof.resources.experience && typeof prof.resources.experience === 'object') {
    if (prof.resources.experience.amount !== undefined) {
      const rawXp = Math.trunc(Number(prof.resources.experience.amount) || 0);
      prof.resources.experience.amount = Math.min(Math.max(0, rawXp), XP_CAP);
    }
  }

  // 4. Align profile-level total distance and playing time so they are never smaller than the sum of individual car telemetry
  if (carsStorage?.cars && typeof carsStorage.cars === 'object') {
    let sumCarDist = 0;
    let sumCarDriveTime = 0;
    for (const bodyVal of Object.values(carsStorage.cars)) {
      try {
        const b = typeof bodyVal === 'string' ? JSON.parse(bodyVal) : bodyVal;
        const cr = b?.consumed_resources;
        if (cr && typeof cr === 'object') {
          const d = Number(cr.statistic_total_distance?.amount) || 0;
          const t = Number(cr.statistic_drive_time?.amount) || 0;
          if (d > 0) sumCarDist += d;
          if (t > 0) sumCarDriveTime += t;
        }
      } catch (_) {}
    }
    if (sumCarDist > 0) {
      if (!prof.statistics.statistic_total_distance || typeof prof.statistics.statistic_total_distance !== 'object') {
        prof.statistics.statistic_total_distance = {};
      }
      const curDist = Number(prof.statistics.statistic_total_distance.amount) || 0;
      if (curDist < sumCarDist) {
        prof.statistics.statistic_total_distance.amount = Number((sumCarDist + 25.5).toFixed(4));
      }
    }
    if (sumCarDriveTime > 0) {
      if (!prof.statistics.statistic_playing_time || typeof prof.statistics.statistic_playing_time !== 'object') {
        prof.statistics.statistic_playing_time = {};
      }
      const curTime = Number(prof.statistics.statistic_playing_time.amount) || 0;
      if (curTime < sumCarDriveTime) {
        prof.statistics.statistic_playing_time.amount = Number((sumCarDriveTime + 120.0).toFixed(4));
      }
    }
  }

  return prof;
}

export function normalizeTimestamps(prof: any) {
  if (!prof || typeof prof !== 'object') return prof;
  const nowSec = Math.floor(Date.now() / 1000);
  const d = new Date(nowSec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  prof.date_time = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;

  const items = prof.cars?.items;
  if (items && typeof items === 'object') {
    for (const car of Object.values(items) as any[]) {
      if (!car || typeof car !== 'object') continue;
      const cr = car.consumed_resources;
      if (!cr || typeof cr !== 'object') continue;
      for (const [name, def] of [['gasoline', 40], ['nitro', 20]] as const) {
        const node = cr[name];
        if (node && typeof node === 'object') {
          node.ts = nowSec;
          node.amount = node.max_amount ?? def;
        }
      }
    }
  }
  return prof;
}

export function stampCarBody(body: any, index = 0) {
  const stamped = JSON.parse(JSON.stringify(body || {}));
  if (!stamped.consumed_resources || typeof stamped.consumed_resources !== 'object') {
    stamped.consumed_resources = {};
  }
  const cr = stamped.consumed_resources;
  cr.statistic_drive_time = { amount: 7283.0 + (index % 7) * 113.0 };
  cr.statistic_total_distance = { amount: 98332.0 + (index % 5) * 401.0 };
  const nowSec = Math.floor(Date.now() / 1000);
  for (const [name, def] of [['gasoline', 40], ['nitro', 20]] as const) {
    if (cr[name] && typeof cr[name] === 'object') {
      cr[name].ts = nowSec;
      cr[name].amount = cr[name].max_amount ?? def;
    }
  }
  return stamped;
}

export function pruneCarLinks(prof: any) {
  if (!prof || typeof prof !== 'object') return prof;
  const items = prof.cars?.items || {};
  const ids = new Set(Object.keys(items).map(String));

  const link = prof.car_to_real_estate_slot;
  if (link && typeof link === 'object' && Array.isArray(link.keys)) {
    const ks: any[] = [];
    const vs: any[] = [];
    const vals = Array.isArray(link.values) ? link.values : [];
    for (let i = 0; i < link.keys.length; i++) {
      if (ids.has(String(link.keys[i]))) {
        ks.push(link.keys[i]);
        vs.push(vals[i]);
      }
    }
    link.keys = ks;
    link.values = vs;
  }

  const slots = prof.real_estate_slots;
  if (slots && typeof slots === 'object') {
    for (const node of Object.values(slots) as any[]) {
      if (node && typeof node === 'object' && node.car_id !== undefined && node.car_id !== null) {
        if (!ids.has(String(node.car_id))) {
          delete node.car_id;
        }
      }
    }
  }
  return prof;
}

export interface CarsStorage {
  seed: number;
  cars: Record<string, string>;
  removed: string[];
}

export interface CarEntryInput {
  model: string;
  body: any;
}

export function unwrapProfilePayload(raw: any): {
  profile: any;
  bundledCars: Record<string, string>;
  seed: number;
  isBundle: boolean;
} {
  const looksLikeInnerRootProfile =
    raw?.profile &&
    typeof raw.profile === 'object' &&
    !('nickname' in raw.profile) &&
    Boolean(raw.profile.resources || raw.profile.cars || raw.profile.data_version !== undefined || raw.profile.real_estates || raw.cars?.cars);
  const outerIsRootProfile = Boolean(
    raw?.resources ||
    raw?.format ||
    raw?.cars?.items ||
    raw?.data_version !== undefined ||
    raw?.real_estates ||
    typeof raw?.profile?.nickname === 'string'
  );

  if (raw && typeof raw === 'object' && raw.profile && typeof raw.profile === 'object' && looksLikeInnerRootProfile && !outerIsRootProfile) {
    const rawCars = raw.cars?.cars || raw.cars;
    const bundledCars: Record<string, string> = {};
    if (rawCars && typeof rawCars === 'object' && !Array.isArray(rawCars)) {
      for (const [k, v] of Object.entries(rawCars)) {
        bundledCars[String(k)] = typeof v === 'string' ? v : JSON.stringify(v);
      }
    }
    return {
      profile: raw.profile,
      bundledCars,
      seed: Number(raw.cars?.seed ?? raw.profile?.cars?.seed ?? 0) || 0,
      isBundle: true,
    };
  }
  return {
    profile: raw,
    bundledCars: {},
    seed: Number(raw?.cars?.seed ?? 0) || 0,
    isBundle: false,
  };
}

export function hasInlineCarBodies(prof: any): boolean {
  const items = prof?.cars?.items;
  if (!items || typeof items !== 'object') return false;
  for (const val of Object.values(items)) {
    if (val && typeof val === 'object' && Object.keys(val).some((k) => k !== '__desc_id')) {
      return true;
    }
  }
  return false;
}

export function migrateInlineCarsToExternal(
  prof: any,
  storage?: CarsStorage | null
): {
  profile: any;
  carsStorage: CarsStorage;
  migrated: Array<{ cid: string; model: string }>;
} {
  const outProf = JSON.parse(JSON.stringify(prof || {}));
  const outStorage: CarsStorage = {
    seed: Number(storage?.seed ?? outProf?.cars?.seed ?? 0) || 0,
    cars: { ...(storage?.cars || {}) },
    removed: Array.isArray(storage?.removed) ? [...storage.removed] : [],
  };

  const items: Record<string, any> = {
    ...((outProf.cars && typeof outProf.cars === 'object' ? outProf.cars.items : {}) || {}),
  };

  const migrated: Array<{ cid: string; model: string }> = [];
  for (const [cid, val] of Object.entries(items)) {
    if (!val || typeof val !== 'object') continue;
    const model = String(val.__desc_id || '').trim();
    if (!model) continue;

    const isInline = Object.keys(val).some((k) => k !== '__desc_id');
    if (isInline) {
      if (!outStorage.cars[cid]) {
        const stamped = stampCarBody(val, migrated.length);
        if (!stamped.__desc_id) stamped.__desc_id = model;
        outStorage.cars[cid] = JSON.stringify(stamped);
        migrated.push({ cid, model });
      }
      items[cid] = { __desc_id: model };
    }
  }

  outProf.cars = {
    seed: Number(outStorage.seed) || 0,
    external: true,
    items,
  };
  outProf.data_version = Math.max(Number(outProf.data_version) || 0, 77);

  return { profile: outProf, carsStorage: outStorage, migrated };
}

export function addCarsToExternalStorage(
  prof: any,
  storage: CarsStorage,
  entries: CarEntryInput[],
  options: { skipOwned?: boolean; maxOut?: boolean } = {}
): {
  profile: any;
  carsStorage: CarsStorage;
  added: Array<{ cid: string; model: string }>;
  migrated: Array<{ cid: string; model: string }>;
} {
  const migratedResult = migrateInlineCarsToExternal(prof, storage);
  const outProf = migratedResult.profile;
  const outStorage = migratedResult.carsStorage;
  const migrated = migratedResult.migrated;

  const existingItems: Record<string, any> = {
    ...((outProf.cars && typeof outProf.cars === 'object' ? outProf.cars.items : {}) || {}),
  };

  const owned = new Set<string>();
  for (const val of Object.values(existingItems)) {
    if (val && typeof val === 'object' && val.__desc_id) {
      owned.add(String(val.__desc_id));
    }
  }

  const allNums = [...Object.keys(existingItems), ...Object.keys(outStorage.cars)]
    .filter((k) => /^\d+$/.test(k))
    .map((k) => parseInt(k, 10));
  let nxt = Math.max(999, ...allNums) + 1;

  const added: Array<{ cid: string; model: string }> = [];
  for (const entry of entries) {
    const model = String(entry.model || entry.body?.__desc_id || '').trim();
    if (!model || !entry.body) continue;
    if (options.skipOwned && owned.has(model)) continue;

    const cid = String(nxt);
    nxt++;

    const carBody = stampCarBody(entry.body, added.length);
    if (!carBody.__desc_id) carBody.__desc_id = model;
    if (options.maxOut) {
      maxOutCar(carBody);
    }

    outStorage.cars[cid] = JSON.stringify(carBody);
    existingItems[cid] = { __desc_id: model };
    owned.add(model);
    added.push({ cid, model });
  }

  outProf.cars = {
    seed: Number(outStorage.seed) || 0,
    external: true,
    items: existingItems,
  };
  outProf.data_version = Math.max(Number(outProf.data_version) || 0, 77);

  if (!outProf.car_models || typeof outProf.car_models !== 'object') {
    outProf.car_models = { keys: [], values: [] };
  }
  const cmKeys: string[] = Array.isArray(outProf.car_models.keys) ? [...outProf.car_models.keys] : [];
  const cmValues: number[] = Array.isArray(outProf.car_models.values) ? [...outProf.car_models.values] : [];
  while (cmValues.length < cmKeys.length) cmValues.push(0);

  for (const { model } of added) {
    const idx = cmKeys.indexOf(model);
    if (idx >= 0) {
      cmValues[idx] = (Number(cmValues[idx]) || 0) + 1;
    } else {
      cmKeys.push(model);
      cmValues.push(1);
    }
  }
  outProf.car_models.keys = cmKeys;
  outProf.car_models.values = cmValues;

  const validIds = Object.keys(existingItems);
  const currentCar = String(outProf.current_car_id || '');
  if (validIds.length > 0 && (!currentCar || !validIds.includes(currentCar))) {
    outProf.current_car_id = validIds[0];
  }

  return { profile: outProf, carsStorage: outStorage, added, migrated };
}

export function updateResources(profile: any, soft?: number, hard?: number, xp?: number) {
  if (!profile.resources) profile.resources = {};

  if (soft !== undefined) {
    if (!profile.resources.soft) profile.resources.soft = { amount: 0 };
    if (profile.resources.soft.amount === undefined) profile.resources.soft.amount = 0;
    profile.resources.soft.amount += soft;
  }

  if (hard !== undefined) {
    if (!profile.resources.hard) profile.resources.hard = { amount: 0 };
    if (profile.resources.hard.amount === undefined) profile.resources.hard.amount = 0;
    profile.resources.hard.amount += hard;
  }

  if (xp !== undefined) {
    if (!profile.resources.experience) profile.resources.experience = { amount: 0 };
    if (profile.resources.experience.amount === undefined) profile.resources.experience.amount = 0;
    profile.resources.experience.amount += xp;
  }
}

export function maxOutCar(carBlock: any) {
  const cells = carBlock.tuning?.cells;
  if (!cells) return;

  const updateCell = (cell: any, mapping: Record<string, string>) => {
    // Try to find the cells regardless of whether they are under _lv, lv, or value
    const cellData = cell.stack?._lv?.value?.cells || cell.stack?.lv?.value?.cells || cell.stack?.value?.cells;
    if (!cellData) return;

    for (const cid in mapping) {
      if (cellData[cid]?.stack) {
        cellData[cid].stack.id = mapping[cid];
      }
    }
  };

  // Engine (Cell 0)
  if (cells["0"]) {
    const mapping: any = { "0": "engine_block_4", "1": "engine_camshaft_9", "3": "engine_cylinder_head_8", "4": "engine_ecu_4", "5": "engine_exhaust_manifold_4", "6": "engine_exhaust_4", "7": "engine_fuel_system_4", "8": "engine_intake_manifold_5", "9": "engine_turbine_4" };
    updateCell(cells["0"], mapping);
  }

  // Body (Cell 1)
  if (cells["1"]) {
    const mapping: any = { "1": "body_front_aero_5", "2": "body_rear_aero_4", "3": "body_fuel_tank_5" };
    updateCell(cells["1"], mapping);
  }

  // Transmission (Cell 2)
  if (cells["2"]) {
    const mapping: any = { "0": "transmission_gearbox_5", "1": "transmission_clutch_5", "2": "transmission_differential_clutch_2_1" };
    updateCell(cells["2"], mapping);
  }

  // Suspension (Cell 3)
  if (cells["3"]) {
    const mapping: any = { "0": "suspension_springs_front_5", "1": "suspension_springs_rear_5", "2": "suspension_shocks_front_5", "3": "suspension_shocks_rear_5", "4": "suspension_stabs_front_5", "5": "suspension_stabs_rear_5", "6": "suspension_arms_front_5", "7": "suspension_arms_rear_5", "8": "suspension_brakes_4" };
    updateCell(cells["3"], mapping);
  }
}

export function unlockMaps(profile: any) {
  if (!profile.game_world_parts || typeof profile.game_world_parts !== 'object') {
    profile.game_world_parts = {};
  }
  const regions = ["industrial", "midtown", "suburb", "port", "mountain", "sunset"];
  for (const r of regions) {
    if (!profile.game_world_parts[r] || typeof profile.game_world_parts[r] !== 'object') {
      profile.game_world_parts[r] = {};
    }
    profile.game_world_parts[r].unlocked = true;
  }
  for (const key of Object.keys(profile.game_world_parts)) {
    const node = profile.game_world_parts[key];
    if (node && typeof node === 'object') {
      node.unlocked = true;
    }
  }
  profile.data_version = Math.max(Number(profile.data_version) || 0, 77);
}

export function unlockApartments(profile: any) {
  const apartments = new Set<string>([
    "apartment_01", "apartment_51", "apartment_95", "apartment_industrial_SP", "apartment_midtown_SP", "apartment_midtown2_SP", "apartment_midtown3_SP", 
    "Industrial_apartment_1", "Industrial_apartment_2", "Industrial_apartment_3", "Industrial_apartment_4", "Industrial_apartment_5", "Industrial_apartment_6", 
    "Midtown_apartment_1", "Midtown_apartment_2", "Midtown_apartment_3", "Midtown_apartment_4", "Midtown_apartment_5", "Midtown_apartment_6", "Midtown_apartment_7", 
    "Midtown_apartment_8", "Midtown_apartment_9", "Midtown_apartment_10", "Midtown_apartment_11", "Midtown_apartment_12", "Mountain_apartment_1", "Mountain_apartment_2", 
    "Mountain_apartment_3", "Mountain_apartment_4", "Mountain_apartment_5", "Mountain_apartment_6", "Mountain_apartment_7", "Mountain_apartment_8", "Mountain_apartment_9", 
    "Mountain_apartment_11", "Mountain_apartment_13", "Mountain_apartment_14", "Mountain_apartment_15", "Mountain_apartment_16", "Mountain_apartment_17", "Mountain_apartment_18", 
    "Mountain_apartment_19", "Prigorod_apartment_1", "Prigorod_apartment_2", "Prigorod_apartment_3", "Prigorod_apartment_4", "Prigorod_apartment_5", "Prigorod_apartment_6", 
    "Prigorod_apartment_7", "Speedway_apartment_1", "Speedway_apartment_2", "Speedway_apartment_3"
  ]);
  const slots = profile.real_estate_slots;
  if (slots && typeof slots === 'object') {
    for (const slotKey of Object.keys(slots)) {
      const idx = slotKey.lastIndexOf('_slot_');
      if (idx > 0) {
        apartments.add(slotKey.slice(0, idx));
      }
    }
  }
  if (!profile.real_estates || typeof profile.real_estates !== 'object') {
    profile.real_estates = {};
  }
  for (const apt of apartments) {
    if (!profile.real_estates[apt] || typeof profile.real_estates[apt] !== 'object') {
      profile.real_estates[apt] = {};
    }
    profile.real_estates[apt].is_bought = true;
  }
}

export function unlockLocations(profile: any) {
  const allLocationKeys = [
    "styling_01", "styling_02", "styling_03", "styling_04", "styling_05", "styling_06", "styling_07", "styling_08", "styling_09",
    "tuning_01", "tuning_02", "tuning_03", "tuning_04", "tuning_05", "tuning_06", "tuning_07", "tuning_08", "tuning_09", "tuning_10", "tuning_11", "tuning_12", "tuning_13", "tuning_14", "tuning_15",
    "gas_station_0", "gas_station_1", "gas_station_2", "gas_station_3", "gas_station_4", "gas_station_5", "gas_station_6", "gas_station_7", "gas_station_8", "gas_station_9", "gas_station_10", "gas_station_11", "gas_station_12", "gas_station_13", "gas_station_14", "gas_station_15", "gas_station_16", "gas_station_17", "gas_station_18", "gas_station_19", "gas_station_20", "gas_station_21", "gas_station_22", "gas_station_23", "gas_station_24", "gas_station_25", "gas_station_26", "gas_station_27", "gas_station_28", "gas_station_29", "gas_station_30", "gas_station_31", "gas_station_32", "gas_station_33", "gas_station_34", "gas_station_35", "gas_station_36", "gas_station_37",
    "apartment_01", "apartment_51", "apartment_95", "apartment_industrial_SP", "apartment_midtown_SP", "apartment_midtown2_SP", "apartment_midtown3_SP",
    "Industrial_apartment_1", "Industrial_apartment_2", "Industrial_apartment_3", "Industrial_apartment_6",
    "Midtown_apartment_1", "Midtown_apartment_2", "Midtown_apartment_3", "Midtown_apartment_4", "Midtown_apartment_5", "Midtown_apartment_6", "Midtown_apartment_7", "Midtown_apartment_8", "Midtown_apartment_9", "Midtown_apartment_10", "Midtown_apartment_11", "Midtown_apartment_12",
    "Prigorod_apartment_1", "Prigorod_apartment_2", "Prigorod_apartment_3", "Prigorod_apartment_4", "Prigorod_apartment_5", "Prigorod_apartment_7",
    "Mountain_apartment_1", "Mountain_apartment_2", "Mountain_apartment_3", "Mountain_apartment_4", "Mountain_apartment_5", "Mountain_apartment_6", "Mountain_apartment_7", "Mountain_apartment_8", "Mountain_apartment_9", "Mountain_apartment_11", "Mountain_apartment_13", "Mountain_apartment_14", "Mountain_apartment_15", "Mountain_apartment_16", "Mountain_apartment_17", "Mountain_apartment_18", "Mountain_apartment_19",
    "Speedway_apartment_1", "Speedway_apartment_2", "Speedway_apartment_3",
    "club_white_tigers", "club_chimeras", "club_pitons", "club_drift_united", "club_burnout_rangers", "club_pythons", "club_speedline_syndicate", "club_streethunters", "club_falcons_outlaws", "club_savage", "club_21_tribe", "club_road_runner", "club_black_lotus", "club_western_sierra", "club_speedstar_energy", "club_arctic_outlaws", "club_grip_masters", "club_hyper_sonic", "club_spitfire",
    "car_showroom_0", "car_showroom_1", "car_showroom_2", "car_market_0"
  ];
  if (!profile.locations) profile.locations = {};
  if (!profile.locations.default) profile.locations.default = {};
  if (!profile.locations.default.location_objects_set) profile.locations.default.location_objects_set = {};
  
  const existingKeys = profile.locations.default.location_objects_set.keys || [];
  for (const key of allLocationKeys) {
    if (!existingKeys.includes(key)) {
      existingKeys.push(key);
    }
  }
  profile.locations.default.location_objects_set.keys = existingKeys;
}

export function injectEliteInventory(profile: any) {
  if (!profile.player_inventory) profile.player_inventory = {};
  
  for (const collection of ["tuning_parts_collection", "styling_parts_collection"]) {
    if (!profile.player_inventory[collection]) profile.player_inventory[collection] = { seed: 0, items: {} };
  }

  const tuningItems = ["engine_block_4", "engine_camshaft_9", "engine_cylinder_head_8", "engine_ecu_4", "engine_exhaust_manifold_4", "engine_exhaust_4", "engine_fuel_system_4", "engine_intake_manifold_5", "transmission_gearbox_5", "transmission_clutch_5", "suspension_springs_front_5", "suspension_springs_rear_5", "suspension_shocks_front_5", "suspension_shocks_rear_5", "suspension_stabs_front_5", "suspension_stabs_rear_5", "suspension_arms_front_5", "suspension_arms_rear_5", "suspension_brakes_4"];
  const existingTuning = profile.player_inventory.tuning_parts_collection.items;
  for (const part of tuningItems) {
    existingTuning[part] = { __desc_id: part, count: 99 };
  }

  const stylingItems = ["wheel_rim_1376", "wheel_rim_1322", "wheel_rim_459", "wheel_rim_445", "wheel_rim_383", "wheel_rim_366"];
  const existingStyling = profile.player_inventory.styling_parts_collection.items;
  for (const rim of stylingItems) {
    existingStyling[rim] = { __desc_id: rim, count: 99 };
  }
}

export type CosmeticUnlockMode = 'all' | 'plate' | 'profile_cosmetics' | 'emoji';

export function unlockCosmetics(
  profile: any,
  cosmeticKeys: string[],
  mode: CosmeticUnlockMode = 'all'
) {
  if (!profile.battle_pass_event_rewards || typeof profile.battle_pass_event_rewards !== 'object' || Array.isArray(profile.battle_pass_event_rewards)) {
    profile.battle_pass_event_rewards = { keys: [] };
  }
  if (!Array.isArray(profile.battle_pass_event_rewards.keys)) {
    profile.battle_pass_event_rewards.keys = [];
  }

  const existingKeys = new Set<string>(
    profile.battle_pass_event_rewards.keys.map((k: any) => String(k || '').trim()).filter(Boolean)
  );
  const normalizedBaseKeys: string[] = [];

  for (const rawKey of cosmeticKeys) {
    const key = String(rawKey || '').trim();
    if (!key) continue;
    const baseKey = key.startsWith('unlock_') ? key.slice(7) : key;
    const battlePassKey = key.startsWith('unlock_') ? key : `unlock_${baseKey}`;
    existingKeys.add(battlePassKey);
    normalizedBaseKeys.push(baseKey);
  }
  if (mode === 'emoji') {
    for (const stdKey of ['unlock_emoji_1', 'unlock_emoji_2', 'unlock_emoji_3', 'unlock_emoji_4']) {
      existingKeys.add(stdKey);
    }
  }
  profile.battle_pass_event_rewards.keys = Array.from(existingKeys).sort();

  if (mode === 'profile_cosmetics' || mode === 'all') {
    if (!profile.profile_customization_set || typeof profile.profile_customization_set !== 'object' || Array.isArray(profile.profile_customization_set)) {
      profile.profile_customization_set = {};
    }
    for (const baseKey of normalizedBaseKeys) {
      if (!baseKey) continue;
      if (
        baseKey.startsWith('avatar_') ||
        baseKey.startsWith('banner_') ||
        baseKey.startsWith('frame_') ||
        (mode === 'profile_cosmetics' &&
          !baseKey.startsWith('numberplate') &&
          !baseKey.startsWith('plate_') &&
          !baseKey.startsWith('emoji_') &&
          !baseKey.startsWith('wheel_rim'))
      ) {
        if (!profile.profile_customization_set[baseKey] || typeof profile.profile_customization_set[baseKey] !== 'object') {
          profile.profile_customization_set[baseKey] = {};
        }
      }
    }
  }

  if (mode === 'emoji') {
    // Only the four standard emoji slots: unknown emoji ids break the environment initializer on load.
    profile.emoji = {
      keys: ['0', '1', '2', '3'],
      values: ['emoji_1', 'emoji_2', 'emoji_3', 'emoji_4'],
    };
  }

  profile.data_version = Math.max(Number(profile.data_version) || 0, 77);
  return profile;
}

export function resetDeliveryCooldowns(profile: any) {
  if (profile.business_counter?.values) {
    profile.business_counter.values = profile.business_counter.values.map(() => 1);
    return true;
  }
  return false;
}

export interface ProfileRepairResult {
  wasRepaired: boolean;
  actionsTaken: string[];
  carsStorage: CarsStorage;
  carsToPush: Array<{ cid: string; model: string }>;
}

export function repairProfileAndNoMapsBug(
  profile: any,
  carsStorage?: CarsStorage | null
): ProfileRepairResult {
  const outStorage: CarsStorage = {
    seed: Number(carsStorage?.seed ?? profile?.cars?.seed ?? 0) || 0,
    cars: { ...(carsStorage?.cars || {}) },
    removed: Array.isArray(carsStorage?.removed) ? [...carsStorage.removed] : [],
  };
  const carsToPush: Array<{ cid: string; model: string }> = [];

  if (!profile || typeof profile !== 'object') {
    return { wasRepaired: false, actionsTaken: [], carsStorage: outStorage, carsToPush };
  }

  const actionsTaken: string[] = [];
  let repaired = false;

  // 1. Ensure core root objects exist (resources, cars, real_estates, game_world_parts)
  const coreKeys = ['resources', 'cars', 'real_estates', 'game_world_parts'];
  for (const key of coreKeys) {
    if (!profile[key] || typeof profile[key] !== 'object' || Array.isArray(profile[key])) {
      profile[key] = {};
      repaired = true;
      actionsTaken.push(`Initialized missing root key '${key}'`);
    }
  }

  // 1b. Fix No-Maps Bug specifically: ensure base world parts exist
  if (profile.game_world_parts) {
    const defaultMaps = ['industrial', 'midtown', 'suburb', 'port'];
    for (const mapKey of defaultMaps) {
      if (!profile.game_world_parts[mapKey] || typeof profile.game_world_parts[mapKey] !== 'object') {
        profile.game_world_parts[mapKey] = { unlocked: true };
        repaired = true;
        actionsTaken.push(`Restored base world map part '${mapKey}'`);
      }
    }
  }

  // 2. Ensure cars.items exists & reconcile inline vs v77 external car code blocks
  if (!profile.cars.items || typeof profile.cars.items !== 'object' || Array.isArray(profile.cars.items)) {
    profile.cars.items = {};
    repaired = true;
    actionsTaken.push(`Initialized missing 'cars.items'`);
  }

  const carItems = profile.cars.items;
  let migratedInlineCount = 0;
  for (const [cid, item] of Object.entries<any>(carItems)) {
    if (!item || typeof item !== 'object') continue;
    const isInline = Object.keys(item).some((k) => k !== '__desc_id');
    if (isInline && (profile.cars.external === true || Object.keys(outStorage.cars).length > 0 || (Number(profile.data_version) || 0) >= 77)) {
      const model = String(item.__desc_id || '').trim();
      if (model) {
        if (!outStorage.cars[cid]) {
          const stamped = stampCarBody(item, migratedInlineCount);
          if (!stamped.__desc_id) stamped.__desc_id = model;
          outStorage.cars[cid] = JSON.stringify(stamped);
          carsToPush.push({ cid, model });
        }
        carItems[cid] = { __desc_id: model };
        migratedInlineCount++;
      }
    }
  }
  if (migratedInlineCount > 0) {
    profile.cars.external = true;
    profile.data_version = Math.max(Number(profile.data_version) || 0, 77);
    repaired = true;
    actionsTaken.push(`Migrated ${migratedInlineCount} legacy inline car block(s) to v77 external storage`);
  }

  // If external /profiles/cars contains cars missing from profile.cars.items, restore their model stubs
  if (Object.keys(outStorage.cars).length > 0) {
    let restoredStubCount = 0;
    for (const [cid, bodyStr] of Object.entries(outStorage.cars)) {
      if (!carItems[cid]) {
        try {
          const parsed = JSON.parse(bodyStr);
          const model = String(parsed?.__desc_id || '').trim();
          if (model) {
            carItems[cid] = { __desc_id: model };
            restoredStubCount++;
          }
        } catch (_) {}
      }
    }
    if (restoredStubCount > 0) {
      profile.cars.external = true;
      repaired = true;
      actionsTaken.push(`Re-linked ${restoredStubCount} external car block(s) into profile 'cars.items'`);
    }
  }

  // Normalize standard emoji slots (prevents CarX 1.25.0+ Initializing user hang on unknown/malformed emoji IDs)
  const stdEmojis = ['emoji_1', 'emoji_2', 'emoji_3', 'emoji_4'];
  const curEmojiKeys = Array.isArray(profile.emoji?.keys) ? profile.emoji.keys.map(String) : [];
  const curEmojiVals = Array.isArray(profile.emoji?.values) ? profile.emoji.values.map(String) : [];
  const hasInvalidEmoji =
    !profile.emoji ||
    curEmojiKeys.length !== 4 ||
    curEmojiVals.length !== 4 ||
    curEmojiVals.some((v: string) => !stdEmojis.includes(v));
  if (hasInvalidEmoji) {
    profile.emoji = {
      keys: ['0', '1', '2', '3'],
      values: [...stdEmojis],
    };
    repaired = true;
    actionsTaken.push(`Normalized 'emoji' slots to standard values`);
  }

  // Sanitize profile_customization_set & equipped profile cosmetics (prevents Initializing user hang on bad/missing cosmetic IDs)
  if (profile.profile_customization_set && typeof profile.profile_customization_set === 'object' && !Array.isArray(profile.profile_customization_set)) {
    let removedCos = 0;
    for (const [k, v] of Object.entries(profile.profile_customization_set)) {
      if (
        !k ||
        k.startsWith('unlock_') ||
        k.startsWith('emoji_') ||
        k.startsWith('numberplate') ||
        k.startsWith('plate_') ||
        !v ||
        typeof v !== 'object' ||
        Array.isArray(v)
      ) {
        delete profile.profile_customization_set[k];
        removedCos++;
      }
    }
    if (removedCos > 0) {
      repaired = true;
      actionsTaken.push(`Removed ${removedCos} invalid entry(s) in 'profile_customization_set'`);
    }
  } else {
    profile.profile_customization_set = {};
  }

  if (!profile.profile || typeof profile.profile !== 'object' || Array.isArray(profile.profile)) {
    profile.profile = {
      nickname: 'Player',
      avatar: 'avatar_default',
      banner: 'banner_default',
      frame: 'frame_default',
      favorite_achievents: {},
    };
    repaired = true;
    actionsTaken.push(`Initialized missing 'profile' card metadata`);
  } else {
    if (!profile.profile.favorite_achievents || typeof profile.profile.favorite_achievents !== 'object' || Array.isArray(profile.profile.favorite_achievents)) {
      profile.profile.favorite_achievents = {};
      repaired = true;
    }
    const ownedCosmetics = new Set(Object.keys(profile.profile_customization_set || {}));
    for (const [slot, defVal] of [
      ['avatar', 'avatar_default'],
      ['banner', 'banner_default'],
      ['frame', 'frame_default'],
    ] as const) {
      const val = typeof profile.profile[slot] === 'string' ? profile.profile[slot].trim() : '';
      if (!val || (val !== defVal && !ownedCosmetics.has(val))) {
        profile.profile[slot] = defVal;
        repaired = true;
        actionsTaken.push(`Reset unowned/invalid equipped '${slot}' (${val || 'empty'}) to '${defVal}'`);
      }
    }
  }

  // Ensure battle_pass_event_rewards.keys is a valid deduped ASCII string array (strip Cyrillic/homoglyph or invalid keys)
  if (!profile.battle_pass_event_rewards || typeof profile.battle_pass_event_rewards !== 'object' || Array.isArray(profile.battle_pass_event_rewards)) {
    profile.battle_pass_event_rewards = { keys: [] };
    repaired = true;
  } else if (!Array.isArray(profile.battle_pass_event_rewards.keys)) {
    profile.battle_pass_event_rewards.keys = [];
    repaired = true;
  } else {
    const cleanBpass = Array.from(
      new Set(
        profile.battle_pass_event_rewards.keys
          .map((k: any) => String(k || '').trim())
          .filter((k: string) => Boolean(k) && /^[\x20-\x7E]+$/.test(k))
      )
    );
    if (cleanBpass.length !== profile.battle_pass_event_rewards.keys.length) {
      repaired = true;
      actionsTaken.push(`Sanitized non-ASCII/duplicate keys in 'battle_pass_event_rewards'`);
    }
    profile.battle_pass_event_rewards.keys = cleanBpass;
  }

  if (!profile.owned_styling_vinyls_categories || typeof profile.owned_styling_vinyls_categories !== 'object' || Array.isArray(profile.owned_styling_vinyls_categories)) {
    profile.owned_styling_vinyls_categories = {};
  }

  // 3. Fix missing or invalid location_id (empty, apartment not bought, or unowned save point)
  const locId = profile.location_id;
  if (!locId || typeof locId !== 'string' || !locId.trim()) {
    profile.location_id = 'gas_station_0';
    repaired = true;
    actionsTaken.push(`Set default spawn point 'gas_station_0' for missing 'location_id'`);
  } else {
    const isApartment = locId.toLowerCase().includes('apartment');
    const isRealEstate = profile.real_estates && locId in profile.real_estates;
    if (isApartment || isRealEstate) {
      const estate = profile.real_estates?.[locId];
      if (!estate || typeof estate !== 'object' || !estate.is_bought) {
        profile.location_id = 'gas_station_0';
        repaired = true;
        actionsTaken.push(`Reset unowned save point '${locId}' to 'gas_station_0'`);
      }
    }
  }

  // 4. Existing car IDs set
  const existingCarIds = new Set(Object.keys(carItems));

  // 5. Correct current_car_id if invalid, numeric, or pointing to non-existent car
  const currentCar = profile.current_car_id !== undefined && profile.current_car_id !== null ? String(profile.current_car_id).trim() : '';
  if (existingCarIds.size > 0) {
    if (!currentCar || !existingCarIds.has(currentCar)) {
      const fallbackCar = Array.from(existingCarIds)[0];
      profile.current_car_id = String(fallbackCar);
      repaired = true;
      actionsTaken.push(`Corrected 'current_car_id' to '${fallbackCar}' (was '${currentCar || 'empty'}')`);
    } else if (profile.current_car_id !== currentCar) {
      profile.current_car_id = currentCar;
      repaired = true;
    }
  } else {
    if (currentCar !== '') {
      profile.current_car_id = '';
      repaired = true;
      actionsTaken.push(`Cleared orphan 'current_car_id'`);
    }
  }

  // 6. Repair cross-references (orphan car references & unbought apartment slots)
  const isSlotBought = (slotKey: string): boolean => {
    const m = String(slotKey || '').match(/^(.+)_slot_\d+$/i);
    if (!m) return true;
    const aptKey = m[1];
    const estate = profile.real_estates?.[aptKey];
    return Boolean(estate && typeof estate === 'object' && estate.is_bought);
  };

  // 6a. car_to_club
  if (profile.car_to_club && typeof profile.car_to_club === 'object') {
    const keys = profile.car_to_club.keys;
    const values = profile.car_to_club.values;
    if (Array.isArray(keys) && Array.isArray(values)) {
      const newKeys: any[] = [];
      const newValues: any[] = [];
      let removedClubCars = 0;
      for (let i = 0; i < keys.length; i++) {
        const k = String(keys[i]);
        const v = values[i];
        if (existingCarIds.has(k)) {
          newKeys.push(k);
          newValues.push(v);
        } else {
          removedClubCars++;
        }
      }
      if (removedClubCars > 0) {
        profile.car_to_club.keys = newKeys;
        profile.car_to_club.values = newValues;
        repaired = true;
        actionsTaken.push(`Removed ${removedClubCars} orphan car reference(s) in 'car_to_club'`);
      }
    }
  }

  // 6b. car_to_real_estate_slot & 6c. real_estate_slots (enforce strict 1-to-1 bidirectional mapping, no duplicate car_ids across slots)
  if (!profile.car_to_real_estate_slot || typeof profile.car_to_real_estate_slot !== 'object' || Array.isArray(profile.car_to_real_estate_slot)) {
    profile.car_to_real_estate_slot = { keys: [], values: [] };
    repaired = true;
  }

  const authoritativeCarToSlot = new Map<string, string>();
  const usedSlots = new Set<string>();

  const rawLinkKeys = Array.isArray(profile.car_to_real_estate_slot.keys) ? profile.car_to_real_estate_slot.keys : [];
  const rawLinkVals = Array.isArray(profile.car_to_real_estate_slot.values) ? profile.car_to_real_estate_slot.values : [];
  for (let i = 0; i < rawLinkKeys.length; i++) {
    const cid = String(rawLinkKeys[i] || '').trim();
    const slotKey = String(rawLinkVals[i] || '').trim();
    if (
      cid &&
      slotKey &&
      existingCarIds.has(cid) &&
      isSlotBought(slotKey) &&
      !authoritativeCarToSlot.has(cid) &&
      !usedSlots.has(slotKey)
    ) {
      authoritativeCarToSlot.set(cid, slotKey);
      usedSlots.add(slotKey);
    } else {
      repaired = true;
    }
  }

  if (profile.real_estate_slots && typeof profile.real_estate_slots === 'object') {
    for (const [slotKey, slotData] of Object.entries(profile.real_estate_slots)) {
      if (slotData && typeof slotData === 'object' && 'car_id' in slotData) {
        const cid = String((slotData as any).car_id || '').trim();
        const expectedSlot = authoritativeCarToSlot.get(cid);
        if (expectedSlot === slotKey) {
          // Valid and matches car_to_real_estate_slot
          (slotData as any).car_id = cid;
        } else if (
          !expectedSlot &&
          cid &&
          existingCarIds.has(cid) &&
          isSlotBought(slotKey) &&
          !usedSlots.has(slotKey)
        ) {
          // Link was missing in car_to_real_estate_slot; adopt this valid slot
          authoritativeCarToSlot.set(cid, slotKey);
          usedSlots.add(slotKey);
          (slotData as any).car_id = cid;
          repaired = true;
        } else {
          // Duplicate or invalid car_id assignment — remove it
          delete (slotData as any).car_id;
          repaired = true;
          actionsTaken.push(`Removed duplicate/invalid car_id '${cid}' from slot '${slotKey}'`);
        }
      }
    }
  }

  // Ensure every authoritative car->slot mapping is also reflected in real_estate_slots
  if (!profile.real_estate_slots || typeof profile.real_estate_slots !== 'object') {
    profile.real_estate_slots = {};
  }
  for (const [cid, slotKey] of authoritativeCarToSlot.entries()) {
    if (!profile.real_estate_slots[slotKey] || typeof profile.real_estate_slots[slotKey] !== 'object') {
      profile.real_estate_slots[slotKey] = {};
    }
    if (profile.real_estate_slots[slotKey].car_id !== cid) {
      profile.real_estate_slots[slotKey].car_id = cid;
      repaired = true;
    }
  }

  profile.car_to_real_estate_slot = {
    keys: Array.from(authoritativeCarToSlot.keys()),
    values: Array.from(authoritativeCarToSlot.values()),
  };

  return { wasRepaired: repaired, actionsTaken, carsStorage: outStorage, carsToPush };
}

function stripStylingPartsFromCarObject(car: any, partKeys?: string[]): number {
  if (!car || typeof car !== 'object') return 0;
  const tuning = car.tuning;
  if (!tuning?.cells) return 0;

  let stylingCell: any = null;
  for (const cellKey of Object.keys(tuning.cells)) {
    const cell = tuning.cells[cellKey];
    if (cell?.stack?.id === 'styling_stock') {
      stylingCell = cell;
      break;
    }
  }

  if (!stylingCell) return 0;

  const cellData = stylingCell.stack?._lv?.value?.cells
    || stylingCell.stack?.lv?.value?.cells
    || stylingCell.stack?.value?.cells;

  if (!cellData || typeof cellData !== 'object') return 0;

  let carPartRemoved = 0;
  const allKeys = Object.keys(cellData).filter((k) => k.startsWith('styling_'));

  let targetKeys: string[] = [];
  if (!partKeys || partKeys.length === 0 || partKeys.includes('all')) {
    targetKeys = allKeys;
  } else {
    targetKeys = allKeys.filter((k) => {
      return partKeys.some((pk) => {
        if (k === pk || k.startsWith(pk)) return true;
        if ((pk === 'styling_hood' || pk === 'styling_bonnet') && (k === 'styling_bonnet' || k === 'styling_hood')) return true;
        if ((pk === 'styling_skirts' || pk === 'styling_widebody') && (k === 'styling_skirts' || k === 'styling_widebody')) return true;
        if (pk === 'styling_fenders' && (k.startsWith('styling_fenders') || k === 'styling_fenders_front' || k === 'styling_fenders_rear')) return true;
        if (pk === 'styling_lights' && (k.startsWith('styling_lights') || k === 'styling_lights_front' || k === 'styling_lights_rear')) return true;
        if (pk === 'styling_bumper' && (k.startsWith('styling_bumper') || k === 'styling_bumper_front' || k === 'styling_bumper_rear')) return true;
        if (pk === 'styling_neon' && (k.startsWith('styling_neon') || k === 'styling_neon_front' || k === 'styling_neon_side' || k === 'styling_neon_rear')) return true;
        if (pk === 'styling_exhaust_flame' && (k.startsWith('styling_exhaust_flame') || k === 'styling_exhaust_flame_back_fire' || k === 'styling_exhaust_flame_nitro')) return true;
        return false;
      });
    });
  }

  for (const pKey of targetKeys) {
    if (cellData[pKey] && typeof cellData[pKey] === 'object') {
      cellData[pKey].stack = {};
      carPartRemoved++;
    }
  }

  return carPartRemoved;
}

export function removeCarStylingParts(
  profile: any,
  targetCarId?: string,
  partKeys?: string[],
  carsStorage?: CarsStorage | null
): {
  removedCount: number;
  carsModifiedCount: number;
  modifiedExternalIds: string[];
  carsStorage: CarsStorage;
} {
  const outStorage: CarsStorage = {
    seed: Number(carsStorage?.seed ?? profile?.cars?.seed ?? 0) || 0,
    cars: { ...(carsStorage?.cars || {}) },
    removed: Array.isArray(carsStorage?.removed) ? [...carsStorage.removed] : [],
  };

  if (!profile || typeof profile !== 'object') {
    return { removedCount: 0, carsModifiedCount: 0, modifiedExternalIds: [], carsStorage: outStorage };
  }

  const items = (profile.cars && typeof profile.cars === 'object' ? profile.cars.items : {}) || {};
  const candidateIds = new Set<string>();

  if (targetCarId && targetCarId !== 'all') {
    const cid = String(targetCarId);
    if (items[cid] || outStorage.cars[cid]) {
      candidateIds.add(cid);
    }
  } else {
    for (const cid of Object.keys(items)) candidateIds.add(String(cid));
    for (const cid of Object.keys(outStorage.cars)) candidateIds.add(String(cid));
  }

  let totalRemoved = 0;
  let carsModified = 0;
  const modifiedExternalIds: string[] = [];

  for (const cid of candidateIds) {
    let carModified = false;

    // 1. Check external car body (CarX v77+ /profiles/cars)
    if (outStorage.cars[cid]) {
      try {
        const extBody = typeof outStorage.cars[cid] === 'string' ? JSON.parse(outStorage.cars[cid]) : outStorage.cars[cid];
        const removedExt = stripStylingPartsFromCarObject(extBody, partKeys);
        if (removedExt > 0) {
          outStorage.cars[cid] = JSON.stringify(extBody);
          totalRemoved += removedExt;
          carModified = true;
          modifiedExternalIds.push(cid);
        }
      } catch (_) {}
    }

    // 2. Also check inline car body (legacy profile data_version < 77)
    const inlineCar = items[cid];
    if (inlineCar && typeof inlineCar === 'object' && inlineCar.tuning?.cells) {
      const removedInline = stripStylingPartsFromCarObject(inlineCar, partKeys);
      if (removedInline > 0) {
        totalRemoved += removedInline;
        carModified = true;
      }
    }

    if (carModified) {
      carsModified++;
    }
  }

  return { removedCount: totalRemoved, carsModifiedCount: carsModified, modifiedExternalIds, carsStorage: outStorage };
}

export function editStatistics(profile: any, distance?: number, max_speed?: number, playing_time?: number) {
  if (!profile.statistics) profile.statistics = {};

  if (distance !== undefined && !isNaN(Number(distance))) {
    profile.statistics.statistic_total_distance = {
      amount: Number(distance) * 1000
    };
  }

  if (max_speed !== undefined && !isNaN(Number(max_speed))) {
    profile.statistics.statistic_max_speed = {
      amount: Number(max_speed)
    };
  }

  if (playing_time !== undefined && !isNaN(Number(playing_time))) {
    profile.statistics.statistic_playing_time = {
      amount: Number(playing_time)
    };
  }
}

export function wipeAndReplaceProfile(sourceProf: any, targetProf: any) {
  // 1. Grab ONLY the bare minimum identity from Target so the account isn't corrupted
  const identityData: any = {};
  if (targetProf?.profile) {
    identityData.profile = targetProf.profile;
  }
  if (targetProf?.location_id) {
    identityData.location_id = targetProf.location_id;
  }

  // 2. THE WIPE: We take the Source Profile as the base (completely ignoring the Target's old data)
  const newTargetProf = JSON.parse(JSON.stringify(sourceProf));

  // 3. INJECT: Put the Target's Name/Avatar and Last Spawn Location back into the clone
  if (identityData.profile) {
    newTargetProf.profile = identityData.profile;
  }
  if (identityData.location_id) {
    newTargetProf.location_id = identityData.location_id;
  }

  // 4. REPAIR: Check if the injected Spawn Location is safe.
  if (newTargetProf.location_id && (newTargetProf.location_id.toLowerCase().includes('apartment') || (newTargetProf.real_estates && newTargetProf.location_id in newTargetProf.real_estates))) {
    const estate = newTargetProf.real_estates?.[newTargetProf.location_id];
    if (!estate || !estate.is_bought) {
      newTargetProf.location_id = "gas_station_0";
    }
  }

  // Run deep profile repair routine to ensure dataset integrity
  repairProfileAndNoMapsBug(newTargetProf);

  return newTargetProf;
}

export interface WipeAndCloneResult {
  profile: any;
  carsStorage: CarsStorage;
  added: Array<{ cid: string; model: string }>;
}

export function prepareWipeAndCloneData(
  sourceRaw: any,
  targetProf: any,
  sourceCarsStorage?: CarsStorage | null,
  targetExistingCarsStorage?: CarsStorage | null,
  fallbackCatalogCars?: Record<string, any> | null
): WipeAndCloneResult {
  // Collect all old car IDs on the target account so CarX /profiles/part-update deletes stale external bodies
  const oldTargetCarIds = new Set<string>([
    ...Object.keys(targetProf?.cars?.items || {}).map(String),
    ...Object.keys(targetExistingCarsStorage?.cars || {}).map(String),
  ]);

  // Support {"profile": ..., "cars": ...} backup bundles
  const unwrapped = unwrapProfilePayload(sourceRaw);
  const sourceProfile = unwrapped.profile;
  const bundledCarsMap = unwrapped.bundledCars;

  // Handle format: 2 car database profile sets (e.g. fb_firstsetsp1..fb_fourthsetsp1)
  if (sourceProfile?.format === 2 && sourceProfile?.cars && !sourceProfile.cars.items) {
    const baseProf = JSON.parse(JSON.stringify(targetProf || {}));
    baseProf.cars = { seed: 0, external: true, items: {} };
    baseProf.car_models = { keys: [], values: [] };
    baseProf.car_to_club = { keys: [], values: [] };
    baseProf.car_to_real_estate_slot = { keys: [], values: [] };
    if (baseProf.real_estate_slots && typeof baseProf.real_estate_slots === 'object') {
      for (const node of Object.values(baseProf.real_estate_slots) as any[]) {
        if (node && typeof node === 'object' && 'car_id' in node) {
          delete node.car_id;
        }
      }
    }
    baseProf.current_car_id = '';

    const entries: CarEntryInput[] = [];
    for (const [key, entry] of Object.entries<any>(sourceProfile.cars)) {
      if (!entry || typeof entry !== 'object') continue;
      const model = String(entry.model || entry.body?.__desc_id || key).trim();
      const body = entry.body || entry;
      if (model && body) entries.push({ model, body });
    }

    const emptyStorage: CarsStorage = { seed: 0, cars: {}, removed: [] };
    const injected = addCarsToExternalStorage(baseProf, emptyStorage, entries, { skipOwned: false, maxOut: false });
    const newIds = new Set(Object.keys(injected.profile.cars?.items || {}).map(String));
    injected.carsStorage.removed = Array.from(oldTargetCarIds).filter((cid) => !newIds.has(cid));

    unlockApartments(injected.profile);
    repairProfileAndNoMapsBug(injected.profile, injected.carsStorage);
    statisticalAlignSoft(injected.profile);
    pruneCarLinks(injected.profile);
    normalizeTimestamps(injected.profile);
    injected.profile.data_version = Math.max(Number(injected.profile.data_version) || 0, 77);

    return {
      profile: injected.profile,
      carsStorage: injected.carsStorage,
      added: injected.added,
    };
  }

  // Capture any inline car code blocks from old profiles before wipeAndReplaceProfile runs repairProfileAndNoMapsBug
  const sourceCarsMap: Record<string, string> = { ...bundledCarsMap };
  const rawSourceItems = sourceProfile?.cars?.items;
  if (rawSourceItems && typeof rawSourceItems === 'object') {
    for (const [cid, item] of Object.entries<any>(rawSourceItems)) {
      if (item && typeof item === 'object' && Object.keys(item).some((k) => k !== '__desc_id')) {
        if (!sourceCarsMap[String(cid)]) {
          sourceCarsMap[String(cid)] = JSON.stringify(item);
        }
      }
    }
  }
  if (sourceCarsStorage?.cars && typeof sourceCarsStorage.cars === 'object') {
    for (const [cid, bodyVal] of Object.entries(sourceCarsStorage.cars)) {
      sourceCarsMap[String(cid)] = typeof bodyVal === 'string' ? bodyVal : JSON.stringify(bodyVal);
    }
  }

  // Standard full profile clone (from Base Account or full Profile Set JSON)
  const clonedProfile = wipeAndReplaceProfile(sourceProfile, targetProf);

  const rawItems: Record<string, any> = {
    ...(clonedProfile?.cars?.items || {}),
  };

  // Fallback if sourceProfile had external cars in storage but empty items
  if (Object.keys(rawItems).length === 0 && Object.keys(sourceCarsMap).length > 0) {
    for (const [cid, bodyStr] of Object.entries(sourceCarsMap)) {
      try {
        const parsed = JSON.parse(bodyStr);
        if (parsed && typeof parsed === 'object' && parsed.__desc_id) {
          rawItems[cid] = { __desc_id: String(parsed.__desc_id) };
        }
      } catch (_) {}
    }
  }

  const slimItems: Record<string, any> = {};
  const finalCarsBodies: Record<string, string> = {};
  const added: Array<{ cid: string; model: string }> = [];

  const sortedCids = Object.keys(rawItems).sort((a, b) => {
    const na = /^\d+$/.test(a) ? parseInt(a, 10) : Number.MAX_SAFE_INTEGER;
    const nb = /^\d+$/.test(b) ? parseInt(b, 10) : Number.MAX_SAFE_INTEGER;
    return na !== nb ? na - nb : a.localeCompare(b);
  });

  for (let i = 0; i < sortedCids.length; i++) {
    const cid = sortedCids[i];
    const item = rawItems[cid];
    if (!item || typeof item !== 'object') continue;

    let bodyObj: any = null;
    if (sourceCarsMap[cid]) {
      try {
        bodyObj = JSON.parse(sourceCarsMap[cid]);
      } catch (_) {}
    }
    if (!bodyObj && Object.keys(item).some((k) => k !== '__desc_id')) {
      bodyObj = item;
    }

    const model = String(item.__desc_id || bodyObj?.__desc_id || '').trim();
    if (!model) continue;

    // Fallback to vehicle catalog body ONLY if external/inline body is completely missing
    if ((!bodyObj || typeof bodyObj !== 'object') && fallbackCatalogCars?.[model]) {
      const catEntry = fallbackCatalogCars[model];
      bodyObj = catEntry?.body || catEntry;
    }

    // NEVER write an orphan stub to slimItems without a resolved external body (hangs CarX at Initializing user)
    if (!bodyObj || typeof bodyObj !== 'object') {
      console.warn(`[PrepareWipeAndClone] Skipping orphan car stub cid=${cid} model=${model} (no external/inline/catalog body resolved)`);
      continue;
    }

    const stamped = JSON.parse(JSON.stringify(bodyObj));
    if (!stamped.__desc_id) stamped.__desc_id = model;
    if (!stamped.consumed_resources || typeof stamped.consumed_resources !== 'object') {
      stamped.consumed_resources = {};
    }
    const nowSec = Math.floor(Date.now() / 1000);
    for (const [name, def] of [['gasoline', 40], ['nitro', 20]] as const) {
      if (stamped.consumed_resources[name] && typeof stamped.consumed_resources[name] === 'object') {
        const maxAmt = stamped.consumed_resources[name].max_amount ?? def;
        stamped.consumed_resources[name].ts = nowSec;
        stamped.consumed_resources[name].max_amount = maxAmt;
        stamped.consumed_resources[name].amount = maxAmt;
      }
    }

    slimItems[cid] = { __desc_id: model };
    finalCarsBodies[cid] = JSON.stringify(stamped);
    added.push({ cid, model });
  }

  if (Object.keys(rawItems).length > 0 && added.length === 0) {
    throw new Error(
      `Source profile lists ${Object.keys(rawItems).length} external car(s), but 0 car bodies could be retrieved from /profiles/cars or fallback catalog. Export/sync a complete source backup before cloning.`
    );
  }

  const maxNumericCid = Object.keys(slimItems)
    .filter((k) => /^\d+$/.test(k))
    .reduce((max, k) => Math.max(max, parseInt(k, 10)), 1000);
  const rawSeed = Math.max(
    Number(sourceCarsStorage?.seed) || 0,
    Number(unwrapped.seed) || 0,
    Number(clonedProfile?.cars?.seed) || 0,
    maxNumericCid + 1
  );
  const seed = rawSeed;
  clonedProfile.cars = {
    seed,
    external: true,
    items: slimItems,
  };

  // Recalculate car_models cleanly from slimItems (drop stale 0 counts)
  const modelCounts = new Map<string, number>();
  for (const item of Object.values(slimItems) as any[]) {
    const m = String(item?.__desc_id || '').trim();
    if (m) modelCounts.set(m, (modelCounts.get(m) || 0) + 1);
  }
  clonedProfile.car_models = {
    keys: Array.from(modelCounts.keys()),
    values: Array.from(modelCounts.values()),
  };

  // Unconditionally enforce the four standard emoji slots so environment initialization never stalls
  clonedProfile.emoji = {
    keys: ['0', '1', '2', '3'],
    values: ['emoji_1', 'emoji_2', 'emoji_3', 'emoji_4'],
  };

  // Strip source account's stale save_revision so pushPartUpdate mints/bumps the target account's revision cleanly
  delete clonedProfile.save_revision;

  const newIds = new Set(Object.keys(slimItems).map(String));
  const removed = Array.from(oldTargetCarIds).filter((cid) => !newIds.has(cid));
  const carsStorageOut: CarsStorage = {
    seed,
    cars: finalCarsBodies,
    removed,
  };

  repairProfileAndNoMapsBug(clonedProfile, carsStorageOut);
  statisticalAlignSoft(clonedProfile, carsStorageOut);
  pruneCarLinks(clonedProfile);
  normalizeTimestamps(clonedProfile);
  clonedProfile.data_version = Math.max(Number(clonedProfile.data_version) || 0, 77);

  return {
    profile: clonedProfile,
    carsStorage: carsStorageOut,
    added,
  };
}
