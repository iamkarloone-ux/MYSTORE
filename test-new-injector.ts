import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
dotenv.config();

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

async function check() {
  const { data: sets } = await supabase.from("profile_sets").select("*").limit(1);
  if (!sets || sets.length === 0) return;
  const { data } = await supabase.storage.from("profile-sets").download(sets[0].storage_path);
  if (!data) return;
  
  const sourceProfile = JSON.parse(await data.text());
  const targetProfile: any = { cars: { items: {} }, car_models: { keys: [], values: [] } };
  
  let nextId = 1000;
  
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
  
  for (const [key, carObj] of Object.entries(sourceProfile.cars.items)) {
    const modelKey = (carObj as any).__desc_id;
    if (modelKey) {
      addCar(carObj, modelKey);
    }
  }
  
  console.log("Injected cars count:", Object.keys(targetProfile.cars.items).length);
  console.log("Target car_models keys:", targetProfile.car_models.keys.length);
  console.log("First car ID:", Object.keys(targetProfile.cars.items)[0]);
}
check();
