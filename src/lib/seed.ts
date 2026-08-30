import { getSupabaseAdmin } from './supabase.ts';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';

dotenv.config();

async function seed() {
  const supabase = getSupabaseAdmin();
  console.log("🚀 Starting database seeding...");

  // 1. Create Admin User
  const adminEmail = "admin@carx-tool.com";
  const adminPassword = "AdminPassword123!"; // Change this immediately after login
  const passwordHash = bcrypt.hashSync(adminPassword, 10);

  const { data: user, error: userError } = await supabase
    .from('users')
    .upsert({
      id: crypto.randomUUID(),
      email: adminEmail,
      password_hash: passwordHash,
      role: 'admin',
      is_active: true
    }, { onConflict: 'email' })
    .select()
    .single();

  if (userError) {
    console.error("❌ Error seeding admin user:", userError.message);
  } else {
    console.log("✅ Admin user seeded:", adminEmail);
  }

  // 2. Create Default Cosmetics
  const defaultCosmetics = [
    { category: 'banner', key: 'unlock_banner_1', name: 'Elite Carbon' },
    { category: 'banner', key: 'unlock_banner_2', name: 'Midnight Neon' },
    { category: 'avatar', key: 'unlock_avatar_1', name: 'Drift King' },
    { category: 'rim', key: 'unlock_wheel_rim_1376', name: 'Forged GT' },
    { category: 'rim', key: 'unlock_wheel_rim_1322', name: 'Volk TE37 Style' },
    { category: 'emoji', key: 'unlock_emoji_1', name: 'GG' },
  ];

  const { error: cosError } = await supabase
    .from('cosmetics')
    .upsert(defaultCosmetics, { onConflict: 'key' });

  if (cosError) {
    console.error("❌ Error seeding cosmetics:", cosError.message);
  } else {
    console.log("✅ Default cosmetics library seeded.");
  }

  // 3. Ensure Storage Bucket exists
  const { data: buckets } = await supabase.storage.listBuckets();
  if (!buckets?.find(b => b.name === 'profile-sets')) {
    const { error: bucketError } = await supabase.storage.createBucket('profile-sets', {
      public: false
    });
    if (bucketError) console.error("❌ Error creating storage bucket:", bucketError.message);
    else console.log("✅ Storage bucket 'profile-sets' created.");
  }

  console.log("🏁 Seeding process finished.");
  process.exit(0);
}

seed();
