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
  if (!profile.game_world_parts) profile.game_world_parts = {};
  const regions = ["industrial", "midtown", "suburb", "port", "mountain", "sunset"];
  for (const r of regions) {
    if (!profile.game_world_parts[r]) profile.game_world_parts[r] = {};
    profile.game_world_parts[r].unlocked = true;
  }
}

export function unlockApartments(profile: any) {
  const apartments = [
    "apartment_01", "apartment_51", "apartment_95", "apartment_industrial_SP", "apartment_midtown_SP", "apartment_midtown2_SP", "apartment_midtown3_SP", 
    "Industrial_apartment_1", "Industrial_apartment_2", "Industrial_apartment_3", "Industrial_apartment_4", "Industrial_apartment_5", "Industrial_apartment_6", 
    "Midtown_apartment_1", "Midtown_apartment_2", "Midtown_apartment_3", "Midtown_apartment_4", "Midtown_apartment_5", "Midtown_apartment_6", "Midtown_apartment_7", 
    "Midtown_apartment_8", "Midtown_apartment_9", "Midtown_apartment_10", "Midtown_apartment_11", "Midtown_apartment_12", "Mountain_apartment_1", "Mountain_apartment_2", 
    "Mountain_apartment_3", "Mountain_apartment_4", "Mountain_apartment_5", "Mountain_apartment_6", "Mountain_apartment_7", "Mountain_apartment_8", "Mountain_apartment_9", 
    "Mountain_apartment_11", "Mountain_apartment_13", "Mountain_apartment_14", "Mountain_apartment_15", "Mountain_apartment_16", "Mountain_apartment_17", "Mountain_apartment_18", 
    "Mountain_apartment_19", "Prigorod_apartment_1", "Prigorod_apartment_2", "Prigorod_apartment_3", "Prigorod_apartment_4", "Prigorod_apartment_5", "Prigorod_apartment_6", 
    "Prigorod_apartment_7", "Speedway_apartment_1", "Speedway_apartment_2", "Speedway_apartment_3"
  ];
  if (!profile.real_estates) profile.real_estates = {};
  for (const apt of apartments) {
    if (!profile.real_estates[apt]) profile.real_estates[apt] = {};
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

export function unlockCosmetics(profile: any, cosmeticKeys: string[]) {
  if (!profile.battle_pass_event_rewards) profile.battle_pass_event_rewards = {};
  if (!profile.battle_pass_event_rewards.keys) profile.battle_pass_event_rewards.keys = [];
  
  const existingKeys = new Set(profile.battle_pass_event_rewards.keys);
  for (const key of cosmeticKeys) {
    existingKeys.add(key);
  }
  profile.battle_pass_event_rewards.keys = Array.from(existingKeys);

  // Also add to customizations for immediate use
  if (!profile.profile_customization_set) profile.profile_customization_set = {};
  for (const key of cosmeticKeys) {
    const baseKey = key.replace('unlock_', '');
    if (!profile.profile_customization_set[baseKey]) {
      profile.profile_customization_set[baseKey] = {};
    }
  }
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
}

export function repairProfileAndNoMapsBug(profile: any): ProfileRepairResult {
  if (!profile || typeof profile !== 'object') {
    return { wasRepaired: false, actionsTaken: [] };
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

  // 2. Ensure cars.items exists
  if (!profile.cars.items || typeof profile.cars.items !== 'object' || Array.isArray(profile.cars.items)) {
    profile.cars.items = {};
    repaired = true;
    actionsTaken.push(`Initialized missing 'cars.items'`);
  }

  // 3. Fix invalid location_id (apartment not bought or unowned save point)
  const locId = profile.location_id;
  if (locId && typeof locId === 'string') {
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
  const carItems = profile.cars?.items || {};
  const existingCarIds = new Set(Object.keys(carItems));

  // 5. Correct current_car_id if invalid or pointing to non-existent car
  const currentCar = profile.current_car_id ? String(profile.current_car_id) : '';
  if (existingCarIds.size > 0) {
    if (!currentCar || !existingCarIds.has(currentCar)) {
      const fallbackCar = Array.from(existingCarIds)[0];
      profile.current_car_id = String(fallbackCar);
      repaired = true;
      actionsTaken.push(`Corrected 'current_car_id' to '${fallbackCar}' (was '${currentCar || 'empty'}')`);
    }
  } else {
    if (currentCar !== '') {
      profile.current_car_id = '';
      repaired = true;
      actionsTaken.push(`Cleared orphan 'current_car_id'`);
    }
  }

  // 6. Repair cross-references (orphan car references)
  // 6a. car_to_club
  if (profile.car_to_club && typeof profile.car_to_club === 'object') {
    const keys = profile.car_to_club.keys;
    const values = profile.car_to_club.values;
    if (Array.isArray(keys) && Array.isArray(values)) {
      const newKeys: any[] = [];
      const newValues: any[] = [];
      let removedClubCars = 0;
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const v = values[i];
        if (existingCarIds.has(String(k))) {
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

  // 6b. car_to_real_estate_slot
  if (profile.car_to_real_estate_slot && typeof profile.car_to_real_estate_slot === 'object') {
    const keys = profile.car_to_real_estate_slot.keys;
    const values = profile.car_to_real_estate_slot.values;
    if (Array.isArray(keys) && Array.isArray(values)) {
      const newKeys: any[] = [];
      const newValues: any[] = [];
      let removedSlotCars = 0;
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const v = values[i];
        if (existingCarIds.has(String(k))) {
          newKeys.push(k);
          newValues.push(v);
        } else {
          removedSlotCars++;
        }
      }
      if (removedSlotCars > 0) {
        profile.car_to_real_estate_slot.keys = newKeys;
        profile.car_to_real_estate_slot.values = newValues;
        repaired = true;
        actionsTaken.push(`Removed ${removedSlotCars} orphan car reference(s) in 'car_to_real_estate_slot'`);
      }
    }
  }

  // 6c. real_estate_slots (remove car_id if car doesn't exist)
  if (profile.real_estate_slots && typeof profile.real_estate_slots === 'object') {
    let removedSlotCarIds = 0;
    for (const [, slotData] of Object.entries(profile.real_estate_slots)) {
      if (slotData && typeof slotData === 'object' && 'car_id' in slotData) {
        const carId = String((slotData as any).car_id);
        if (!existingCarIds.has(carId)) {
          delete (slotData as any).car_id;
          removedSlotCarIds++;
        }
      }
    }
    if (removedSlotCarIds > 0) {
      repaired = true;
      actionsTaken.push(`Removed ${removedSlotCarIds} invalid car_id assignments in 'real_estate_slots'`);
    }
  }

  return { wasRepaired: repaired, actionsTaken };
}

export function removeCarStylingParts(profile: any, targetCarId?: string, partKeys?: string[]): { removedCount: number; carsModifiedCount: number } {
  if (!profile || typeof profile !== 'object') return { removedCount: 0, carsModifiedCount: 0 };
  if (!profile.cars || typeof profile.cars !== 'object') return { removedCount: 0, carsModifiedCount: 0 };
  if (!profile.cars.items || typeof profile.cars.items !== 'object') return { removedCount: 0, carsModifiedCount: 0 };

  const items = profile.cars.items;
  let targetCars: any[] = [];

  if (targetCarId && targetCarId !== 'all' && items[targetCarId]) {
    targetCars = [items[targetCarId]];
  } else {
    targetCars = Object.values(items);
  }

  let totalRemoved = 0;
  let carsModified = 0;

  for (const car of targetCars) {
    if (!car || typeof car !== 'object') continue;
    const tuning = car.tuning;
    if (!tuning?.cells) continue;

    let stylingCell: any = null;
    for (const cellKey of Object.keys(tuning.cells)) {
      const cell = tuning.cells[cellKey];
      if (cell?.stack?.id === 'styling_stock') {
        stylingCell = cell;
        break;
      }
    }

    if (!stylingCell) continue;

    const cellData = stylingCell.stack?._lv?.value?.cells
      || stylingCell.stack?.lv?.value?.cells
      || stylingCell.stack?.value?.cells;

    if (!cellData || typeof cellData !== 'object') continue;

    let carPartRemoved = 0;
    const allKeys = Object.keys(cellData).filter(k => k.startsWith('styling_'));
    
    let targetKeys: string[] = [];
    if (!partKeys || partKeys.length === 0 || partKeys.includes('all')) {
      targetKeys = allKeys;
    } else {
      targetKeys = allKeys.filter(k => {
        return partKeys.some(pk => {
          if (k === pk || k.startsWith(pk)) return true;
          // Key alias mappings for CarX Street JSON structure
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
        totalRemoved++;
      }
    }

    if (carPartRemoved > 0) {
      carsModified++;
    }
  }

  return { removedCount: totalRemoved, carsModifiedCount: carsModified };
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


