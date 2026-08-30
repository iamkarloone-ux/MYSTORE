import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
dotenv.config();

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

async function check() {
  const { data: sets } = await supabase.from("profile_sets").select("*").limit(1);
  if (sets && sets.length > 0) {
    const { data } = await supabase.storage.from("profile-sets").download(sets[0].storage_path);
    if (data) {
      const json = JSON.parse(await data.text());
      const firstKey = Object.keys(json.cars.items)[0];
      console.log("Car key:", firstKey);
      console.log("Car block:", JSON.stringify(json.cars.items[firstKey]).substring(0, 300));
    }
  }
}
check();
