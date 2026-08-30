/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UserRole = 'admin' | 'reseller';

export interface User {
  id: string;
  email: string;
  role: UserRole;
  telegram_id?: string;
  is_active: boolean;
  created_at: string;
}

export interface ProfileSet {
  id: string;
  label: string;
  storage_path: string;
  description?: string;
  created_by: string;
  created_at: string;
}

export interface Cosmetic {
  id: string;
  category: 'banner' | 'avatar' | 'frame' | 'plate' | 'emoji' | 'rim';
  key: string;
  name?: string;
  is_active: boolean;
  created_at: string;
}

export interface ToolLog {
  id: string;
  user_id: string;
  action: string;
  profile_set_label: string;
  target_type: 'cloud' | 'local';
  target_identifier: string;
  status: 'started' | 'success' | 'error';
  message?: string;
  created_at: string;
}

export interface ToolParameters {
  inject_scheme?: string;
  max_out?: boolean;
  soft_amount?: number;
  hard_amount?: number;
  xp_amount?: number;
  [key: string]: any;
}

export interface CurrencyPreset {
  id: string;
  name?: string;
  label?: string;
  silver?: number;
  gold?: number;
  xp?: number;
  is_active: boolean;
  created_at?: string;
}

