import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
dotenv.config();

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

async function check() {
  const { data } = await supabase.from("users").select("*").limit(1);
  console.log("Users OK");
  // Check if we can query some metadata tables to get list of tables? No, postgrest doesn't expose it usually.
}
check();
