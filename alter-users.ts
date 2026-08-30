import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
dotenv.config();

// Since we have the service role key, wait, service role key doesn't allow ALTER TABLE easily without RPC or pgcrypto.
// Wait, is there an RPC to execute SQL?
