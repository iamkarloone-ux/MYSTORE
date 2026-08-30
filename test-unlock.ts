import { unlockCosmetics } from "./src/lib/carx/modifiers.ts";
let profile: any = {};
unlockCosmetics(profile, ["unlock_banner_1", "unlock_wheel_rim_123"]);
console.log(profile);
