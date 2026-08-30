-- 1. Users Table
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'reseller' CHECK (role IN ('admin', 'reseller')),
  telegram_id TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Profile Sets Table
CREATE TABLE IF NOT EXISTS profile_sets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label TEXT UNIQUE NOT NULL,
  storage_path TEXT NOT NULL,
  description TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. Cosmetics Table
CREATE TABLE IF NOT EXISTS cosmetics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT CHECK (category IN ('banner', 'avatar', 'frame', 'plate', 'emoji', 'rim')),
  key TEXT UNIQUE NOT NULL,
  name TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 4. Tool Logs Table
CREATE TABLE IF NOT EXISTS tool_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  profile_set_label TEXT,
  target_type TEXT CHECK (target_type IN ('cloud', 'local')),
  target_identifier TEXT,
  status TEXT CHECK (status IN ('started', 'success', 'error')),
  message TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Enable RLS (Optional, since we use Service Role in backend)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE cosmetics ENABLE ROW LEVEL SECURITY;
ALTER TABLE tool_logs ENABLE ROW LEVEL SECURITY;

-- 5. Vehicle Metadata Table
CREATE TABLE IF NOT EXISTS vehicle_metadata (
  desc_id TEXT PRIMARY KEY,
  thumbnail_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
ALTER TABLE vehicle_metadata ENABLE ROW LEVEL SECURITY;

-- 6. Currency Presets Table
CREATE TABLE IF NOT EXISTS currency_presets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label TEXT NOT NULL,
  silver BIGINT DEFAULT 0,
  gold BIGINT DEFAULT 0,
  xp BIGINT DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
ALTER TABLE currency_presets ENABLE ROW LEVEL SECURITY;

-- 7. Base Source Accounts Table
CREATE TABLE IF NOT EXISTS base_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label TEXT NOT NULL,
  email TEXT NOT NULL,
  password TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
ALTER TABLE base_accounts ENABLE ROW LEVEL SECURITY;

-- 8. Wipe & Clone Created Accounts History Table
CREATE TABLE IF NOT EXISTS wipe_clone_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  user_email TEXT,
  email TEXT NOT NULL,
  password TEXT NOT NULL,
  source_identifier TEXT,
  status TEXT DEFAULT 'success',
  message TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
ALTER TABLE wipe_clone_history ENABLE ROW LEVEL SECURITY;

