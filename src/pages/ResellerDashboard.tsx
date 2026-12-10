import React, { useState, useEffect, FormEvent, useRef } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { 
  Car, 
  Coins, 
  Unlock, 
  Map,
  Clock, 
  Package, 
  LayoutDashboard, 
  LogOut, 
  ChevronRight,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Smile,
  Tag,
  Menu,
  X,
  Zap,
  Trophy,
  Wrench,
  Scissors,
  ShieldCheck,
  RefreshCw,
  Server,
  Files,
  Eye,
  EyeOff,
  Copy,
  Check,
  Trash2,
  History,
  Calendar,
  Key,
  Search,
  RotateCcw,
  Archive,
  Download,
  Database,
  Store
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import CarSelectionModal from '../components/CarSelectionModal';
import CurrencyEditorModal from '../components/CurrencyEditorModal';
import ExecutionConfirmModal, { ConfirmDetailItem } from '../components/ExecutionConfirmModal';


const tools = [
  { id: 'backup_and_restore', name: 'Backup & Restore Manager', icon: Archive, color: 'bg-emerald-600', desc: 'Capture cloud profile snapshot backups, archive garage & resources, and restore saved snapshots anytime' },
  { id: 'wipe_and_clone', name: 'Total Wipe & Clone Manager', icon: RefreshCw, color: 'bg-cyan-600', desc: 'Auto-create account & overwrite target profile with Admin source profile set' },
  { id: 'car_injector', name: 'Car Injector', icon: Car, color: 'bg-blue-500', desc: 'Inject vehicles from profile sets' },
  { id: 'nomaps_bug_fixer', name: 'Profile / No-Maps Bug Fixer', icon: ShieldCheck, color: 'bg-emerald-500', desc: 'Fix missing root keys, orphan cars, unowned save points & no-maps bugs' },
  { id: 'part_remover', name: 'Car Part Remover', icon: Scissors, color: 'bg-rose-500', desc: 'Strip custom styling parts & body kits' },
  { id: 'currency_edit', name: 'Currency Editor', icon: Coins, color: 'bg-yellow-500', desc: 'Edit Silver, Gold, and XP' },
  { id: 'max_xp_boost', name: 'Max Level XP Boost', icon: Zap, color: 'bg-amber-500', desc: 'Set driver experience to 93,000 XP (Max Level)' },
  { id: 'battle_pass', name: 'EP Points 1k+ Street Pass', icon: Trophy, color: 'bg-amber-500', desc: 'EP points 1k+ street pass & task completer' },
  { id: 'plate_unlocker', name: 'Plate Unlocker', icon: Tag, color: 'bg-indigo-500', desc: 'Unlock all license plates' },
  { id: 'avatar_banner_frame_unlocker', name: 'Profile Cosmetics Unlocker', icon: Unlock, color: 'bg-purple-500', desc: 'Unlock all avatars, banners, & frames' },
  { id: 'emoji_unlocker', name: 'Emoji Unlocker', icon: Smile, color: 'bg-pink-500', desc: 'Unlock all chat emojis' },
  { id: 'map_unlocker', name: 'Map & Apartment Unlocker', icon: Map, color: 'bg-orange-500', desc: 'Unlock all maps & apartments' },
  { id: 'inventory_injector', name: 'Elite Inventory', icon: Package, color: 'bg-green-500', desc: 'Inject tuning & styling parts' },
  { id: 'cooldown_bypass', name: 'Cooldown Bypass', icon: Clock, color: 'bg-red-500', desc: 'Reset delivery timers' },
  { id: 'statistics_edit', name: 'Stats Editor', icon: LayoutDashboard, color: 'bg-indigo-500', desc: 'Edit distance, speed, and time' },
];

const PART_CATEGORIES = [
  { id: 'styling_bonnet', name: 'Hood (Bonnet)', desc: 'Engine hood & air vents' },
  { id: 'styling_bumper_front', name: 'Front Bumper', desc: 'Front bumper & splitter' },
  { id: 'styling_bumper_rear', name: 'Rear Bumper', desc: 'Rear bumper & diffuser' },
  { id: 'styling_spoiler', name: 'Spoiler / Wing', desc: 'Trunk wing & GT spoilers' },
  { id: 'styling_trunk', name: 'Trunk / Boot', desc: 'Rear trunk lid' },
  { id: 'styling_doors', name: 'Doors', desc: 'Left & right doors' },
  { id: 'styling_roof', name: 'Roof', desc: 'Roof panel' },
  { id: 'styling_mirrors', name: 'Mirrors', desc: 'Side wing mirrors' },
  { id: 'styling_lights_front', name: 'Headlights', desc: 'Front headlight housings' },
  { id: 'styling_lights_rear', name: 'Taillights', desc: 'Rear taillight housings' },
  { id: 'styling_fenders_front', name: 'Front Fenders', desc: 'Front fender arches' },
  { id: 'styling_fenders_rear', name: 'Rear Fenders', desc: 'Rear fender arches' },
  { id: 'styling_skirts', name: 'Side Skirts & Widebody', desc: 'Side skirts & body extensions' },
  { id: 'styling_exhaust', name: 'Exhaust Pipes', desc: 'Custom exhaust tips' },
  { id: 'styling_chassis', name: 'Chassis (Underbody)', desc: 'Underbody chassis' },
  { id: 'styling_cage', name: 'Roll Cage', desc: 'Interior roll cage' },
  { id: 'styling_seat_left', name: 'Driver Seat', desc: 'Driver bucket seat' },
  { id: 'styling_seat_right', name: 'Passenger Seat', desc: 'Passenger bucket seat' },
  { id: 'styling_steering_wheel', name: 'Steering Wheel', desc: 'Custom steering wheel' },
  { id: 'styling_hand_brake', name: 'Handbrake', desc: 'Drift handbrake' },
  { id: 'styling_shifter', name: 'Gear Shifter', desc: 'Gear stick knob' },
  { id: 'styling_general_interior', name: 'Interior Trim', desc: 'Dashboard & trim panels' },
  { id: 'styling_wheel_rim', name: 'Wheel Rims', desc: 'Front & rear rims' },
  { id: 'styling_brake_rotor', name: 'Brake Rotors', desc: 'Brake discs & rotors' },
  { id: 'styling_brake_caliper', name: 'Brake Calipers', desc: 'Brake calipers' },
  { id: 'styling_suspension', name: 'Suspension Arms', desc: 'Visual suspension arms' },
  { id: 'styling_neon_front', name: 'Front Neon', desc: 'Front underglow' },
  { id: 'styling_neon_side', name: 'Side Neon', desc: 'Side underglow' },
  { id: 'styling_neon_rear', name: 'Rear Neon', desc: 'Rear underglow' },
  { id: 'styling_number_plate', name: 'License Plate', desc: 'License plates' },
  { id: 'styling_exhaust_flame_back_fire', name: 'Backfire Flame Colour', desc: 'Exhaust backfire flame' },
  { id: 'styling_exhaust_flame_nitro', name: 'Nitro Flame Colour', desc: 'Nitro exhaust flame' },
];

export default function ResellerDashboard() {
  const { user, logout } = useAuth();
  const { success: showSuccess, error: showError, warn: showWarning, info: showInfo } = useNotification();
  const configRef = useRef<HTMLDivElement>(null);
  
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sets, setSets] = useState<any[]>([]);
  const [selectedSet, setSelectedSet] = useState('');
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [executing, setExecuting] = useState(false);
  const [result, setResult] = useState<{ status: 'success' | 'error', message: string } | null>(null);
  
  // Tool specific parameters
  const [params, setParams] = useState<any>({
    soft_amount: 100000,
    hard_amount: 5000,
    xp_amount: 1000,
    inject_all: true,
    max_out: true,
    distance: 0,
    max_speed: 0,
    playing_time: 0,
    remove_target_car: 'all',
    remove_parts_mode: 'all',
    selected_parts: [],
    save_backup: false
  });
  const [target, setTarget] = useState({ email: '', password: '' });
  const [targetSession, setTargetSession] = useState<{ 
    email: string; 
    lastSync: string;
    nickname: string;
    level: number;
    silver: number;
    gold: number;
    xp: number;
    cars: number;
    carsList?: { id: string; descId: string }[];
    apartments: number;
    maps: string;
    distance: string;
    maxSpeed: string;
    playTime: string;
  } | null>(null);

  const [profileCars, setProfileCars] = useState<any[]>([]);
  const [loadingCars, setLoadingCars] = useState(false);
  const [selectedCars, setSelectedCars] = useState<string[]>([]);
  const [carSearchQuery, setCarSearchQuery] = useState('');
  const [isCarModalOpen, setIsCarModalOpen] = useState(false);

  // Base Accounts State
  const [baseAccounts, setBaseAccounts] = useState<any[]>([]);
  const [selectedBaseAccountId, setSelectedBaseAccountId] = useState<string>('');
  const [cloneMode, setCloneMode] = useState<'base_account' | 'profile_set'>('base_account');

  // Total Wipe & Clone Created Accounts History State
  const [wipeHistory, setWipeHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [showPasswordMap, setShowPasswordMap] = useState<Record<string, boolean>>({});
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [wipeHistorySearch, setWipeHistorySearch] = useState<string>('');
  const [wipeSubTab, setWipeSubTab] = useState<'execute' | 'history'>('execute');

  // Backup & Restore State
  const [backups, setBackups] = useState<any[]>([]);
  const [loadingBackups, setLoadingBackups] = useState<boolean>(false);
  const [backupSubTab, setBackupSubTab] = useState<'create' | 'vault'>('create');
  const [backupLabelInput, setBackupLabelInput] = useState('');
  const [backupNoteInput, setBackupNoteInput] = useState('');
  const [backupSearch, setBackupSearch] = useState('');
  const [selectedBackupForRestore, setSelectedBackupForRestore] = useState<any | null>(null);
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);
  const [downloadingBackupId, setDownloadingBackupId] = useState<string | null>(null);

  // Dedicated Restore Modal State
  const [restoreModalBackup, setRestoreModalBackup] = useState<any | null>(null);
  const [restoreEmail, setRestoreEmail] = useState('');
  const [restorePassword, setRestorePassword] = useState('');
  const [showRestorePass, setShowRestorePass] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  // Execution Confirmation Modal State
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [confirmDetails, setConfirmDetails] = useState<ConfirmDetailItem[]>([]);
  const [pendingCarsToInject, setPendingCarsToInject] = useState<string[] | null>(null);
  const [executionLogs, setExecutionLogs] = useState<string[]>([]);
  const [lastAutoBackupLabel, setLastAutoBackupLabel] = useState<string | null>(null);

  // Real-Time Tool Master Status (synced with admin toggle switch & Store Control)
  const [backupRestoreEnabled, setBackupRestoreEnabled] = useState<boolean>(true);
  const [enabledToolsMap, setEnabledToolsMap] = useState<Record<string, boolean>>({});

  const fetchToolStatus = async () => {
    try {
      const res = await axios.get('/api/tools/status');
      if (res.data?.backup_restore_enabled !== undefined) {
        setBackupRestoreEnabled(res.data.backup_restore_enabled);
      }
      if (res.data?.enabled_tools && typeof res.data.enabled_tools === 'object') {
        setEnabledToolsMap(res.data.enabled_tools);
      }
    } catch (_) {}
  };

  useEffect(() => {
    if (activeTool && enabledToolsMap[activeTool] === false) {
      setActiveTool(null);
      showWarning('This tool was disabled by an administrator.', 'Access Updated');
    }
  }, [enabledToolsMap, activeTool]);

  useEffect(() => {
    fetchSets();
    fetchBaseAccounts();
    fetchWipeHistory();
    fetchBackups();
    fetchToolStatus();

    // Poll tool status every 4 seconds for real-time toggle response
    const statusInterval = setInterval(fetchToolStatus, 4000);
    return () => clearInterval(statusInterval);
  }, []);

  const fetchBackups = async () => {
    setLoadingBackups(true);
    try {
      const res = await axios.get('/api/tools/backups');
      setBackups(res.data || []);
    } catch (err) {
      console.error("Failed to fetch backups:", err);
    } finally {
      setLoadingBackups(false);
    }
  };

  const fetchWipeHistory = async () => {
    setLoadingHistory(true);
    try {
      const res = await axios.get('/api/reseller/wipe-clone-history');
      setWipeHistory(res.data || []);
    } catch (err) {
      console.error("Failed to fetch wipe clone history:", err);
    } finally {
      setLoadingHistory(false);
    }
  };

  const deleteWipeHistoryItem = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      await axios.delete(`/api/reseller/wipe-clone-history/${id}`);
      setWipeHistory(prev => prev.filter(item => item.id !== id));
      showSuccess("Record removed from history.", "History Updated");
    } catch (err: any) {
      showError("Failed to delete history record.", "Action Failed");
    }
  };

  const clearWipeHistory = async () => {
    if (!window.confirm("Are you sure you want to clear your created accounts history?")) return;
    try {
      await axios.delete('/api/reseller/wipe-clone-history');
      setWipeHistory([]);
      showSuccess("Created accounts history cleared.", "History Reset");
    } catch (err: any) {
      showError("Failed to clear history.", "Action Failed");
    }
  };

  const handleDownloadBackup = async (backup: any) => {
    if (!backup?.id || downloadingBackupId === backup.id) return;
    setDownloadingBackupId(backup.id);
    try {
      const token = localStorage.getItem('token');
      const res = await axios.get(`/api/tools/backups/${backup.id}/download`, {
        responseType: 'blob',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      const blob = new Blob([res.data], { type: 'application/json' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeName = (backup.label || `backup_${backup.id}`).replace(/[^a-zA-Z0-9_-]/g, '_');
      link.href = url;
      link.setAttribute('download', `${safeName}.json`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => window.URL.revokeObjectURL(url), 1000);
      showSuccess(`Downloaded backup "${backup.label || safeName}".`, "Download Complete");
    } catch (err: any) {
      let errMsg = "Failed to download backup.";
      if (err?.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.error) errMsg = parsed.error;
        } catch (_) {}
      } else if (err?.response?.data?.error) {
        errMsg = err.response.data.error;
      }
      showError(errMsg, "Download Failed");
    } finally {
      setDownloadingBackupId(null);
    }
  };

  const handleOpenRestoreModal = (backup: any) => {
    if (!backupRestoreEnabled) {
      showWarning("The Backup & Restore tool is currently temporarily disabled by an administrator in real-time.", "Access Restricted");
      return;
    }
    setRestoreModalBackup(backup);
    setRestoreEmail(backup.target_email || targetSession?.email || target.email || '');
    setRestorePassword(backup.target_password || target.password || '');
    setShowRestorePass(false);
  };

  const handleConfirmRestore = async () => {
    if (!restoreModalBackup) return;
    if (!restoreEmail || !restorePassword) {
      showWarning("Please provide destination account email and password.", "Credentials Required");
      return;
    }

    setIsRestoring(true);
    try {
      const res = await axios.post('/api/tools/restore', {
        backup_id: restoreModalBackup.id,
        target_email: restoreEmail.trim(),
        target_password: restorePassword.trim()
      });

      const msg = res.data.message || `Account ${restoreEmail} successfully restored from backup "${restoreModalBackup.label}"!`;
      setResult({ status: 'success', message: msg });
      showSuccess(msg, "Restore Completed");
      setRestoreModalBackup(null);

      // Re-sync target session
      try {
        const snapshotRes = await axios.post('/api/reseller/snapshot', {
          email: restoreEmail.trim(),
          password: restorePassword.trim()
        });
        setTargetSession({
          ...snapshotRes.data,
          email: restoreEmail.trim(),
          lastSync: new Date().toLocaleTimeString()
        });
      } catch (_) {}
    } catch (err: any) {
      const errMsg = err.response?.data?.error || err.message;
      setResult({ status: 'error', message: errMsg });
      showError(errMsg, "Restore Failed");
    } finally {
      setIsRestoring(false);
    }
  };

  const handleCopy = (text: string, fieldKey: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    navigator.clipboard.writeText(text);
    setCopiedField(fieldKey);
    showSuccess(`Copied "${text.length > 24 ? text.slice(0, 24) + '...' : text}" to clipboard.`, "Copied");
    setTimeout(() => setCopiedField(null), 2000);
  };

  const useAccountCredentials = (item: any) => {
    setParams({
      ...params,
      wipe_email: item.email,
      wipe_password: item.password
    });
    setWipeSubTab('execute');
    showInfo(`Credentials for "${item.email}" loaded into Wipe & Clone form.`, "Account Selected");
  };

  const togglePasswordVisibility = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setShowPasswordMap(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const fetchBaseAccounts = async () => {
    try {
      const res = await axios.get('/api/reseller/base-accounts');
      setBaseAccounts(res.data || []);
      if (res.data && res.data.length > 0) {
        setSelectedBaseAccountId(res.data[0].id);
      }
    } catch (err) {
      console.error("Failed to fetch base accounts:", err);
    }
  };

  const fetchSets = async () => {
    try {
      const res = await axios.get('/api/admin/profile-sets');
      setSets(res.data);
      if (res.data.length > 0) setSelectedSet(res.data[0].label);
    } catch (err: any) {
      console.error(err);
      showError("Could not retrieve profile set definitions from server.", "Vault Synced Error");
    }
  };

  const fetchCarsForSet = async (label: string) => {
    if (!label) {
      setProfileCars([]);
      setSelectedCars([]);
      return;
    }
    setLoadingCars(true);
    try {
      const res = await axios.get(`/api/reseller/profile-sets/${encodeURIComponent(label)}/cars`);
      const cars = res.data.cars || [];
      setProfileCars(cars);
      setSelectedCars(cars.map((c: any) => c.key));
    } catch (err: any) {
      console.error(err);
      showError("Could not retrieve list of cars in this profile set.", "Sync Error");
      setProfileCars([]);
      setSelectedCars([]);
    } finally {
      setLoadingCars(false);
    }
  };

  useEffect(() => {
    if (activeTool === 'car_injector' && selectedSet) {
      fetchCarsForSet(selectedSet);
    } else {
      setProfileCars([]);
      setSelectedCars([]);
    }
  }, [selectedSet, activeTool]);

  const handleConnect = async (e: FormEvent) => {
    e.preventDefault();
    setExecuting(true);
    setResult(null);
    try {
      const res = await axios.post('/api/reseller/snapshot', {
        email: target.email,
        password: target.password
      });
      
      setTargetSession({
        ...res.data,
        email: target.email,
        lastSync: new Date().toLocaleTimeString()
      });
      setResult({ status: 'success', message: 'Target Session Captured & Snapshotted' });
      showSuccess(`Authorized and synced with "${target.email}" successfully.`, "Target Account Synced");
    } catch (err: any) {
      const errMsg = err.response?.data?.error || "Failed to connect to account";
      showError(errMsg, "Authentication Denied");
    } finally {
      setExecuting(false);
    }
  };

  const handleRequestExecute = (selectedKeysFromModal?: string[]) => {
    const isCarInjector = activeTool === 'car_injector';
    const isWipeClone = activeTool === 'wipe_and_clone';
    const isRecreateRestore = activeTool === 'recreate_and_restore';
    const isBackupRestore = activeTool === 'backup_and_restore';

    if (isBackupRestore) {
      if (!backupRestoreEnabled) {
        showWarning("The Backup & Restore tool is currently temporarily disabled by an administrator in real-time.", "Access Restricted");
        return;
      }
      if (backupSubTab === 'create') {
        const emailToUse = params.backup_email || targetSession?.email || target.email;
        const passToUse = params.backup_password || target.password;
        if (!emailToUse || !passToUse) {
          showWarning("Please enter account Email and Password to capture a cloud backup.", "Credentials Required");
          return;
        }
        setConfirmDetails([
          { label: 'Protocol Operation', value: 'Create Account Cloud Backup Snapshot', highlight: true },
          { label: 'Account Email', value: emailToUse, highlight: true },
          { label: 'Backup Label', value: backupLabelInput || `Backup_${emailToUse.split('@')[0]}` },
          { label: 'Safety Note', value: 'Extracts full profile save and safely archives all cars & resources into Supabase cloud vault.' }
        ]);
        setIsConfirmModalOpen(true);
        return;
      } else {
        if (!selectedBackupForRestore) {
          showWarning("Please select a saved backup snapshot to restore.", "Selection Required");
          return;
        }
        const emailToUse = params.restore_email || targetSession?.email || target.email || selectedBackupForRestore.target_email;
        const passToUse = params.restore_password || target.password || selectedBackupForRestore.target_password;
        if (!emailToUse || !passToUse) {
          showWarning("Please enter destination account Email and Password to restore backup into.", "Credentials Required");
          return;
        }
        setConfirmDetails([
          { label: 'Protocol Operation', value: 'Restore Cloud Backup to Account', highlight: true },
          { label: 'Backup Snapshot', value: selectedBackupForRestore.label, highlight: true },
          { label: 'Destination Account', value: emailToUse, highlight: true },
          { label: 'Vehicles Preserved', value: `${selectedBackupForRestore.stats?.cars_count || 0} Vehicles`, highlight: true },
          { label: 'Warning', value: 'Restoring will overwrite current cloud save data with this backup dataset.' }
        ]);
        setIsConfirmModalOpen(true);
        return;
      }
    }

    if (isWipeClone || isRecreateRestore) {
      const emailToUse = params.wipe_email || targetSession?.email || target.email;
      const passToUse = params.wipe_password || target.password;

      let sourceDisplay = "";
      if (cloneMode === 'base_account') {
        const base = baseAccounts.find(b => b.id === selectedBaseAccountId);
        if (!base) {
          showWarning("Please select an Admin Source Base Account.", "Selection Required");
          return;
        }
        sourceDisplay = `${base.label} (${base.email})`;
      } else {
        if (!selectedSet) {
          showWarning("Please select a Source Profile Set provided by Admin.", "Selection Required");
          return;
        }
        sourceDisplay = selectedSet;
      }

      if (!emailToUse || !passToUse) {
        showWarning("Please enter both target account Email and Password.", "Credentials Required");
        return;
      }

      setConfirmDetails([
        { label: 'Protocol Operation', value: isRecreateRestore ? 'CARX - Re-Create & Restore' : 'Total Wipe & Clone', highlight: true },
        { label: 'Source Profile', value: sourceDisplay, highlight: true },
        { label: 'Target Account Email', value: emailToUse, highlight: true },
        { label: 'Security & Wipe Note', value: isRecreateRestore ? 'Wipes cloud profile, regenerates hardware device ID, auto-reregisters & restores source dataset.' : 'Erases target profile content and replaces it with Admin source profile data.' }
      ]);
      setIsConfirmModalOpen(true);
      return;
    }
    
    // If it's car injector and we don't have selected cars yet (and not injecting all), open modal
    if (isCarInjector && !params.inject_all && !selectedKeysFromModal && profileCars.length > 0) {
      setIsCarModalOpen(true);
      return;
    }

    if (!targetSession) {
      showWarning("No active target session is synchronized. Please authenticate an account first.", "Action Prevented");
      return;
    }
    if (isCarInjector && !selectedSet) {
      showWarning("Please select a valid source profile set first.", "Selection Required");
      return;
    }

    const currentSelectedCars = selectedKeysFromModal || selectedCars;

    if (isCarInjector && !params.inject_all && currentSelectedCars.length === 0) {
      showWarning("Please select at least one car to inject.", "Selection Required");
      return;
    }

    setIsCarModalOpen(false); // Ensure modal is closed
    setPendingCarsToInject(currentSelectedCars);

    // Build details breakdown for confirm modal
    const details: ConfirmDetailItem[] = [];
    const toolObj = tools.find(t => t.id === activeTool);

    if (isCarInjector) {
      details.push({ label: 'Profile Set Source', value: selectedSet || 'None', highlight: true });
      details.push({ 
        label: 'Vehicles Scope', 
        value: params.inject_all 
          ? `All Set Vehicles (${profileCars.length})` 
          : `${currentSelectedCars.length} Selected Vehicles`,
        highlight: true
      });
      details.push({ label: 'Max Out Upgrades', value: params.max_out ? 'Enabled (Level 5 Engine/Body/Trans)' : 'Disabled' });
    } else if (activeTool === 'statistics_edit') {
      details.push({ label: 'Target Distance', value: `${params.distance || 0} km`, highlight: true });
      details.push({ label: 'Max Speed', value: `${params.max_speed || 0} km/h`, highlight: true });
      details.push({ label: 'Playing Time', value: `${params.playing_time || 0} seconds`, highlight: true });
    } else if (activeTool === 'part_remover') {
      const selectedCarObj = targetSession?.carsList?.find((c: any) => c.id === params.remove_target_car);
      const carText = params.remove_target_car === 'all'
        ? 'All Garage Vehicles'
        : selectedCarObj
          ? `${selectedCarObj.descId} (ID: ${params.remove_target_car})`
          : `Vehicle ID: ${params.remove_target_car}`;

      const isAllParts = params.remove_parts_mode === 'all' || !params.selected_parts || params.selected_parts.length === 0;
      const partsText = isAllParts
        ? 'All Styling Parts & Body Kits'
        : `${params.selected_parts.length} Selected Category(ies)`;

      details.push({ label: 'Target Vehicle Scope', value: carText, highlight: true });
      details.push({ label: 'Parts to Strip', value: partsText, highlight: true });
    } else {
      details.push({ label: 'Execution Protocol', value: toolObj?.name || activeTool || 'Tool Protocol', highlight: true });
      details.push({ label: 'Description', value: toolObj?.desc || 'Protocol override' });
    }

    details.push({
      label: 'Pre-Edit Backup',
      value: params.save_backup ? 'Enabled (Save Snapshot to Vault)' : 'Skipped (Optional — Direct Sync)',
      highlight: Boolean(params.save_backup)
    });

    setConfirmDetails(details);
    setIsConfirmModalOpen(true);
  };

  const handleConfirmedExecute = async () => {
    setIsConfirmModalOpen(false);
    if (!activeTool) return;

    if (activeTool === 'backup_and_restore') {
      setExecuting(true);
      setResult(null);

      try {
        if (backupSubTab === 'create') {
          const emailToUse = params.backup_email || targetSession?.email || target.email;
          const passToUse = params.backup_password || target.password;

          const res = await axios.post('/api/tools/backup', {
            email: emailToUse,
            password: passToUse,
            label: backupLabelInput,
            note: backupNoteInput
          });

          const msg = res.data.message || "Cloud backup created successfully.";
          setResult({ status: 'success', message: msg });
          showSuccess(msg, "Backup Saved");
          setBackupLabelInput('');
          setBackupNoteInput('');

          if (res.data?.backup) {
            setBackups(prev => [res.data.backup, ...prev.filter(b => b.id !== res.data.backup.id)]);
          }
          setBackupSubTab('vault');
          fetchBackups();
        } else {
          if (!selectedBackupForRestore) return;
          const emailToUse = params.restore_email || targetSession?.email || target.email || selectedBackupForRestore.target_email;
          const passToUse = params.restore_password || target.password || selectedBackupForRestore.target_password;

          const res = await axios.post('/api/tools/restore', {
            backup_id: selectedBackupForRestore.id,
            target_email: emailToUse,
            target_password: passToUse
          });

          const msg = res.data.message || "Account restored successfully from backup.";
          setResult({ status: 'success', message: msg });
          showSuccess(msg, "Restore Complete");
          
          try {
            const snapshotRes = await axios.post('/api/reseller/snapshot', {
              email: emailToUse,
              password: passToUse
            });
            setTargetSession({
              ...snapshotRes.data,
              email: emailToUse,
              lastSync: new Date().toLocaleTimeString()
            });
          } catch (_) {}
        }
      } catch (err: any) {
        const errMsg = err.response?.data?.error || err.message;
        setResult({ status: 'error', message: errMsg });
        showError(errMsg, "Protocol Error");
      } finally {
        setExecuting(false);
      }
      return;
    }

    if (activeTool === 'wipe_and_clone' || activeTool === 'recreate_and_restore') {
      const isRecreate = activeTool === 'recreate_and_restore';
      const emailToUse = params.wipe_email || targetSession?.email || target.email;
      const passToUse = params.wipe_password || target.password;

      setExecuting(true);
      setResult(null);

      try {
        const payload: any = {
          email: emailToUse,
          password: passToUse,
          cooldown_seconds: params.cooldown_seconds || 3,
          max_retries: params.max_retries || 3,
          wipe_cloud_first: params.wipe_cloud_first !== false
        };
        if (cloneMode === 'base_account') {
          payload.base_account_id = selectedBaseAccountId;
        } else {
          payload.profile_set_label = selectedSet;
        }

        const endpoint = isRecreate ? '/api/tools/recreate-restore' : '/api/reseller/wipe-clone';
        const res = await axios.post(endpoint, payload);

        const successMsg = res.data.message || (isRecreate ? "CARX Re-Create & Restore completed successfully." : "Total Wipe & Clone completed successfully.");
        setResult({ status: 'success', message: successMsg });
        showSuccess(successMsg, "Execution Successful");

        try {
          const snapshotRes = await axios.post('/api/reseller/snapshot', {
            email: emailToUse,
            password: passToUse
          });
          setTargetSession({
            ...snapshotRes.data,
            email: emailToUse,
            lastSync: new Date().toLocaleTimeString()
          });
        } catch (sErr) {
          console.log("Snapshot update skipped");
        }
      } catch (err: any) {
        const errMsg = err.response?.data?.error || err.message;
        setResult({ status: 'error', message: errMsg });
        showError(errMsg, "Protocol Error");
      } finally {
        setExecuting(false);
        fetchWipeHistory();
      }
      return;
    }

    if (!targetSession) return;

    const isCarInjector = activeTool === 'car_injector';
    const currentSelectedCars = pendingCarsToInject || selectedCars;

    setExecuting(true);
    setResult(null);
    setExecutionLogs([]);
    setLastAutoBackupLabel(null);
    
    const executionParams = activeTool === 'currency_edit' ? {
      silver: Number(params.soft_amount),
      gold: Number(params.hard_amount),
      xp: Number(params.xp_amount),
      save_backup: Boolean(params.save_backup)
    } : activeTool === 'statistics_edit' ? {
      distance: Number(params.distance),
      max_speed: Number(params.max_speed),
      playing_time: Number(params.playing_time),
      save_backup: Boolean(params.save_backup)
    } : activeTool === 'part_remover' ? {
      car_id: params.remove_target_car || 'all',
      part_keys: (params.remove_parts_mode === 'all' || !params.selected_parts || params.selected_parts.length === 0)
        ? ['all']
        : params.selected_parts,
      save_backup: Boolean(params.save_backup)
    } : isCarInjector ? {
      inject_all: params.inject_all,
      max_out: params.max_out,
      selected_cars: params.inject_all ? null : currentSelectedCars,
      save_backup: Boolean(params.save_backup)
    } : {
      max_out: true,
      save_backup: Boolean(params.save_backup)
    };

    try {
      const res = await axios.post('/api/reseller/execute', {
        action: activeTool,
        profile_set_label: selectedSet,
        target: { type: 'cloud', email: targetSession.email, password: target.password },
        parameters: executionParams
      });
      
      const successMsg = res.data.message || "Operation completed successfully.";
      setResult({ status: 'success', message: successMsg });
      if (Array.isArray(res.data?.logs)) {
        setExecutionLogs(res.data.logs);
      }
      if (res.data?.backup_label) {
        setLastAutoBackupLabel(res.data.backup_label);
      }
      if (res.data?.backup) {
        setBackups(prev => [res.data.backup, ...prev.filter(b => b.id !== res.data.backup.id)]);
      } else if (res.data?.pipeline === 'backup_delete_edit_restore') {
        fetchBackups();
      }
      showSuccess(successMsg, "Execution Successful");
      
      // Refresh snapshot after execution to show live changes
      const snapshotRes = await axios.post('/api/reseller/snapshot', {
        email: target.email,
        password: target.password
      });
      setTargetSession({
        ...snapshotRes.data,
        email: target.email,
        lastSync: new Date().toLocaleTimeString()
      });

    } catch (err: any) {
      const errMsg = err.response?.data?.error || err.message;
      setResult({ status: 'error', message: errMsg });
      showError(errMsg, "Protocol Error");
    } finally {
      setExecuting(false);
    }
  };

  const handleExecuteCurrency = async (silver: number, gold: number, xp: number, saveBackup = false) => {
    if (!targetSession) {
      showWarning("No active target session is synchronized. Please authenticate an account first.", "Action Prevented");
      return;
    }

    setExecuting(true);
    setResult(null);
    setLastAutoBackupLabel(null);

    try {
      const res = await axios.post('/api/reseller/execute', {
        action: 'currency_edit',
        profile_set_label: selectedSet,
        target: { type: 'cloud', email: targetSession.email, password: target.password },
        parameters: {
          silver: Number(silver),
          gold: Number(gold),
          xp: Number(xp),
          save_backup: Boolean(saveBackup)
        }
      });

      const successMsg = res.data.message || "Resources updated successfully.";
      setResult({ status: 'success', message: successMsg });
      if (res.data?.backup_label) {
        setLastAutoBackupLabel(res.data.backup_label);
      }
      if (res.data?.backup) {
        setBackups(prev => [res.data.backup, ...prev.filter(b => b.id !== res.data.backup.id)]);
      }
      showSuccess(successMsg, "Execution Successful");

      // Refresh target session snapshot
      const snapshotRes = await axios.post('/api/reseller/snapshot', {
        email: target.email,
        password: target.password
      });
      setTargetSession({
        ...snapshotRes.data,
        email: target.email,
        lastSync: new Date().toLocaleTimeString()
      });
    } catch (err: any) {
      const errMsg = err.response?.data?.error || err.message;
      setResult({ status: 'error', message: errMsg });
      showError(errMsg, "Protocol Error");
    } finally {
      setExecuting(false);
    }
  };


  return (
    <div className="flex h-screen bg-[#050505] text-[#e0e0e0] font-sans overflow-hidden">
      {/* Sidebar Overlay */}
      {sidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/60 z-40 md:hidden" 
          onClick={() => setSidebarOpen(false)} 
        />
      )}

      {/* Sidebar */}
      <aside className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#0a0a0a] border-r border-[#1a1a1a] flex flex-col transition-transform duration-300 md:static md:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="p-6 border-b border-[#1a1a1a] flex flex-col">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-[#161616] border border-[#222] rounded-lg">
                <Car className="text-[#d4af37] w-6 h-6" />
              </div>
              <h1 className="font-serif text-xl italic text-white tracking-tight">Reseller <span className="block text-[10px] font-sans not-italic uppercase tracking-[0.2em] opacity-40">Protocol</span></h1>
            </div>
            <button 
              className="md:hidden p-1 text-white/40 hover:text-white transition-colors"
              onClick={() => setSidebarOpen(false)}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="bg-[#111] p-3 rounded-lg border border-[#222]">
            <p className="text-[10px] uppercase tracking-wider text-white/30 font-bold mb-1">Account</p>
            <p className="font-medium text-white text-sm truncate">{user?.email}</p>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
          <button 
            onClick={() => setSidebarOpen(false)}
            className="w-full flex items-center gap-3 px-4 py-3 bg-[#161616] border border-[#222] text-white rounded-lg font-medium shadow-xl"
          >
            <LayoutDashboard className="w-5 h-5 text-[#d4af37]" />
            Dashboard
          </button>
          <Link
            to="/"
            onClick={() => setSidebarOpen(false)}
            className="w-full flex items-center gap-3 px-4 py-3 text-white/50 hover:text-[#d4af37] hover:bg-[#111] rounded-lg font-medium transition-all"
          >
            <Store className="w-5 h-5" />
            Client Store
          </Link>
        </nav>

        <div className="p-4 border-t border-[#1a1a1a]">
          <button 
            onClick={() => {
              setSidebarOpen(false);
              logout();
            }}
            className="w-full flex items-center gap-3 px-4 py-3 text-white/40 hover:text-red-400 hover:bg-red-950/20 rounded-lg font-medium transition-all group"
          >
            <LogOut className="w-5 h-5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-4 md:p-8">
        <div className="max-w-4xl mx-auto">
          {/* Mobile Header */}
          <div className="md:hidden flex items-center justify-between p-4 mb-6 bg-[#0a0a0a] border border-[#1a1a1a] rounded-xl">
            <div className="flex items-center gap-3">
              <button 
                onClick={() => setSidebarOpen(true)}
                className="p-2 bg-[#111] border border-[#222] rounded-lg text-white/60 hover:text-[#d4af37] transition-all"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="font-serif italic text-base text-white">Reseller Panel</span>
            </div>
            <div className="flex items-center space-x-1.5">
              <div className="w-1.5 h-1.5 rounded-full bg-green-500"></div>
              <span className="text-[8px] uppercase tracking-widest font-bold text-green-500/80">Active</span>
            </div>
          </div>

          <div className="mb-8 flex items-center justify-between">
            <div>
              <h1 className="text-2xl md:text-3xl font-serif italic text-white tracking-tight">Global Modification</h1>
              <p className="text-white/30 mt-1 text-xs md:text-sm">Select a protocol and target to begin sync.</p>
            </div>
            <div className="hidden md:flex items-center space-x-2">
              <div className="w-1.5 h-1.5 rounded-full bg-green-500"></div>
              <span className="text-[10px] uppercase tracking-widest font-bold text-green-500/80">Cloud Sync: Active</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-8 max-w-2xl mx-auto">
            {/* Tool Selection & Target Connection */}
            <div className="space-y-8">
              {/* Target Connection Card */}
              <div className="bg-[#0a0a0a] rounded-xl border border-[#1a1a1a] overflow-hidden">
                <div className="p-4 border-b border-[#1a1a1a] flex items-center justify-between">
                  <h2 className="text-[10px] uppercase tracking-widest text-white/40 font-bold">Target Connection</h2>
                  {targetSession && (
                    <div className="flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></div>
                      <span className="text-[8px] text-green-500 font-bold uppercase tracking-widest">Snapshot Live</span>
                    </div>
                  )}
                </div>
                
                <div className="p-5">
                  {!targetSession ? (
                    <form onSubmit={handleConnect} className="space-y-4">
                      <div className="space-y-3">
                        <div className="relative">
                          <input 
                            type="email"
                            required
                            className="w-full bg-[#050505] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none placeholder:text-white/10"
                            placeholder="Target Cloud Email"
                            value={target.email}
                            onChange={(e) => setTarget({...target, email: e.target.value})}
                          />
                        </div>
                        <div className="relative">
                          <input 
                            type="password"
                            required
                            className="w-full bg-[#050505] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none placeholder:text-white/10"
                            placeholder="Target Cloud Password"
                            value={target.password}
                            onChange={(e) => setTarget({...target, password: e.target.value})}
                          />
                        </div>
                      </div>
                      <button 
                        type="submit"
                        disabled={executing}
                        className="w-full py-2.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-[10px] font-bold uppercase tracking-widest text-white transition-all flex items-center justify-center gap-2"
                      >
                        {executing ? <Loader2 className="w-3 h-3 animate-spin" /> : "Connect & Create Snapshot"}
                      </button>
                    </form>
                  ) : (
                    <div className="space-y-6">
                      {/* Terminal Snapshot UI */}
                      <div className="bg-[#050505] border border-cyan-900/30 rounded-lg p-4 font-mono text-[10px] relative overflow-hidden">
                        <div className="flex items-center justify-between border-b border-cyan-900/30 pb-2 mb-3">
                          <div className="flex items-center gap-2">
                            <span className="text-cyan-400">📊</span>
                            <span className="text-cyan-400 uppercase tracking-widest font-bold">Profile Snapshot</span>
                          </div>
                          <span className="text-white/20 italic">({targetSession.email})</span>
                        </div>

                        <div className="grid grid-cols-1 gap-y-3">
                          <div className="space-y-1">
                            <p className="flex justify-between">
                              <span className="text-white/40">👤 Nickname:</span>
                              <span className="text-white font-bold">{targetSession.nickname} <span className="text-white/20 font-normal">(Level: {targetSession.level})</span></span>
                            </p>
                            <p className="flex justify-between">
                              <span className="text-white/40">💵 Silver:</span>
                              <span className="text-green-500 font-bold">{targetSession.silver.toLocaleString()}</span>
                            </p>
                            <p className="flex justify-between">
                              <span className="text-white/40">🪙 Gold:</span>
                              <span className="text-yellow-500 font-bold">{targetSession.gold.toLocaleString()}</span>
                            </p>
                            <p className="flex justify-between">
                              <span className="text-white/40">⭐ XP:</span>
                              <span className="text-cyan-400 font-bold">{targetSession.xp.toLocaleString()}</span>
                            </p>
                          </div>

                          <div className="border-t border-white/5 pt-2 space-y-1">
                            <p className="flex justify-between">
                              <span className="text-white/40">🏎️ Cars Owned:</span>
                              <span className="text-pink-500 font-bold">{targetSession.cars}</span>
                            </p>
                            <p className="flex justify-between">
                              <span className="text-white/40">🏠 Apartments:</span>
                              <span className="text-orange-400 font-bold">{targetSession.apartments}</span>
                            </p>
                            <p className="flex justify-between">
                              <span className="text-white/40">🗺️ Unlocked Maps:</span>
                              <span className="text-white font-bold">{targetSession.maps}</span>
                            </p>
                          </div>

                          <div className="border-t border-white/5 pt-2 space-y-1">
                            <p className="flex justify-between">
                              <span className="text-white/40">🛣️ Driven Dist:</span>
                              <span className="text-green-400">{targetSession.distance}</span>
                            </p>
                            <p className="flex justify-between">
                              <span className="text-white/40">⚡ Max Speed:</span>
                              <span className="text-yellow-400">{targetSession.maxSpeed}</span>
                            </p>
                            <p className="flex justify-between">
                              <span className="text-white/40">⏱️ Play Time:</span>
                              <span className="text-white">{targetSession.playTime}</span>
                            </p>
                          </div>
                        </div>

                        <button 
                          onClick={() => setTargetSession(null)}
                          className="mt-4 w-full py-2 border border-red-900/30 text-red-400/60 hover:text-red-400 hover:bg-red-950/20 transition-all uppercase tracking-tighter font-bold"
                        >
                          Terminate Session
                        </button>
                      </div>

                      <div className="flex items-center justify-between px-1">
                        <span className="text-[8px] text-white/20 uppercase font-bold tracking-widest">Protocol: Cloud 2.0</span>
                        <span className="text-[8px] text-green-500/50 uppercase font-bold tracking-widest">Captured: {targetSession.lastSync}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-4">
                <h2 className="text-[10px] uppercase tracking-widest text-white/40 font-bold">Available Protocols</h2>
                <div className="grid grid-cols-1 gap-3">
                {tools
                  .filter((tool) => enabledToolsMap[tool.id] !== false)
                  .map((tool) => (
                  <button
                    key={tool.id}
                    onClick={() => {
                      setActiveTool(tool.id);
                      setResult(null);
                      setExecutionLogs([]);
                      setLastAutoBackupLabel(null);
                    }}
                    className={`flex items-center gap-4 p-4 rounded-xl border transition-all ${
                      activeTool === tool.id 
                        ? 'bg-[#161616] border-[#d4af37]/50 shadow-2xl' 
                        : 'bg-[#111] border-[#1a1a1a] hover:border-[#222]'
                    }`}
                  >
                    <div className={`p-3 rounded-lg ${activeTool === tool.id ? 'bg-[#d4af37] text-black' : 'bg-[#1a1a1a] text-white/40'}`}>
                      <tool.icon className="w-5 h-5" />
                    </div>
                    <div className="text-left flex-1">
                      <div className="flex items-center gap-2">
                        <p className={`font-bold ${activeTool === tool.id ? 'text-white' : 'text-white/60'}`}>{tool.name}</p>
                        {tool.id === 'backup_and_restore' && !backupRestoreEnabled && (
                          <span className="text-[9px] bg-amber-500/15 text-amber-400 border border-amber-500/30 px-2 py-0.5 rounded font-mono font-bold tracking-wider">
                            DISABLED BY ADMIN
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-white/30 uppercase tracking-wider">{tool.desc}</p>
                    </div>
                    {activeTool === tool.id && <div className="w-1.5 h-1.5 rounded-full bg-[#d4af37]"></div>}
                  </button>
                ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Config & Target Modal */}
      <AnimatePresence>
        {activeTool && activeTool !== 'currency_edit' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">

            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#0a0a0a] rounded-2xl shadow-2xl border border-[#1a1a1a] p-6 md:p-8 w-full max-w-2xl my-auto relative overflow-hidden"
            >
              <button 
                onClick={() => setActiveTool(null)}
                className="absolute top-4 right-4 p-2 text-white/40 hover:text-white bg-[#111] hover:bg-[#222] rounded-lg transition-all z-10"
              >
                <X className="w-5 h-5" />
              </button>
              
              <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
                {(() => {
                  const ToolIcon = tools.find(t => t.id === activeTool)?.icon;
                  return ToolIcon ? <ToolIcon className="w-16 h-16" /> : null;
                })()}
              </div>
              <h2 className="text-xl font-serif italic text-white mb-6">Execute {tools.find(t => t.id === activeTool)?.name}</h2>

              {activeTool === 'backup_and_restore' && !backupRestoreEnabled && (
                <div className="p-3.5 bg-amber-950/30 border border-amber-500/50 rounded-xl flex items-start gap-3 text-amber-300 text-xs mb-4 shadow-lg shadow-amber-950/40">
                  <AlertCircle className="w-5 h-5 shrink-0 text-amber-400 mt-0.5" />
                  <div>
                    <p className="font-bold text-amber-200 uppercase tracking-wider text-[11px]">Tool Paused by Administrator (Real-Time Enforcement)</p>
                    <p className="text-[11px] text-amber-300/80 mt-1 leading-relaxed">
                      The administrator has switched off reseller access for Backup & Restore. Taking cloud backups and restoring saves are temporarily restricted.
                    </p>
                  </div>
                </div>
              )}
              
              <div className="space-y-4">
                {(!['car_injector', 'currency_edit', 'statistics_edit', 'part_remover', 'wipe_and_clone', 'backup_and_restore'].includes(activeTool)) && (
                  <p className="text-white/40 text-sm border-l-2 border-[#d4af37]/30 pl-4 py-1 italic">
                    {tools.find(t => t.id === activeTool)?.desc}
                  </p>
                )}

                {activeTool === 'wipe_and_clone' && (
                  <div className="space-y-4 text-left">
                    {/* Sub-tabs for Execute vs Created Accounts History */}
                    <div className="flex items-center justify-between border-b border-[#222] pb-3 mb-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setWipeSubTab('execute')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            wipeSubTab === 'execute'
                              ? 'bg-[#d4af37] text-black shadow-md shadow-[#d4af37]/20'
                              : 'bg-[#111] text-white/50 hover:text-white hover:bg-[#1a1a1a] border border-[#222]'
                          }`}
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Execute Clone Protocol</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setWipeSubTab('history');
                            fetchWipeHistory();
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2 relative ${
                            wipeSubTab === 'history'
                              ? 'bg-[#d4af37] text-black shadow-md shadow-[#d4af37]/20'
                              : 'bg-[#111] text-white/50 hover:text-white hover:bg-[#1a1a1a] border border-[#222]'
                          }`}
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>Created Accounts History</span>
                          {wipeHistory.length > 0 && (
                            <span className={`px-1.5 py-0.2 text-[9px] rounded-full font-mono ${
                              wipeSubTab === 'history' ? 'bg-black text-[#d4af37]' : 'bg-[#d4af37] text-black font-bold'
                            }`}>
                              {wipeHistory.length}
                            </span>
                          )}
                        </button>
                      </div>

                      {wipeSubTab === 'history' && wipeHistory.length > 0 && (
                        <button
                          type="button"
                          onClick={clearWipeHistory}
                          className="text-[10px] text-red-400 hover:text-red-300 transition-colors flex items-center gap-1 font-semibold"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Clear All</span>
                        </button>
                      )}
                    </div>

                    {wipeSubTab === 'execute' ? (
                      <div className="bg-[#050505] p-4 rounded-xl border border-[#222]">
                        <div className="flex items-center gap-2 mb-3">
                          <RefreshCw className="w-4 h-4 text-[#d4af37]" />
                          <h4 className="text-xs font-bold uppercase tracking-wider text-white">
                            Total Wipe & Clone Manager
                          </h4>
                        </div>
                        <p className="text-xs text-white/50 mb-4 leading-relaxed">
                          This tool connects to or auto-registers a target client account using Email & Password and performs a total wipe & replacement using a live Admin Base Account or stored Profile Set.
                        </p>

                        {/* Source Selection Mode Tabs */}
                        <div className="mb-4">
                          <label className="block text-[10px] uppercase font-bold text-[#d4af37] mb-2 tracking-wider">
                            1. Choose Clone Source Type
                          </label>
                          <div className="grid grid-cols-2 gap-2 p-1 bg-[#0a0a0a] rounded-lg border border-[#1a1a1a]">
                            <button
                              type="button"
                              onClick={() => setCloneMode('base_account')}
                              className={`py-2 px-3 rounded-md text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                                cloneMode === 'base_account'
                                  ? 'bg-[#d4af37] text-black shadow-md shadow-[#d4af37]/20'
                                  : 'text-white/40 hover:text-white hover:bg-[#111]'
                              }`}
                            >
                              <Server className="w-3.5 h-3.5" />
                              <span>Option 3: Base Account</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setCloneMode('profile_set')}
                              className={`py-2 px-3 rounded-md text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                                cloneMode === 'profile_set'
                                  ? 'bg-[#d4af37] text-black shadow-md shadow-[#d4af37]/20'
                                  : 'text-white/40 hover:text-white hover:bg-[#111]'
                              }`}
                            >
                              <Files className="w-3.5 h-3.5" />
                              <span>Option 2: Profile Set</span>
                            </button>
                          </div>
                        </div>

                        {/* Source Selector depending on mode */}
                        {cloneMode === 'base_account' ? (
                          <div className="mb-4">
                            <label className="block text-[10px] uppercase font-bold text-white/60 mb-1.5 tracking-wider">
                              Source Base Account (Admin Credentials Vault)
                            </label>
                            <select 
                              value={selectedBaseAccountId} 
                              onChange={(e) => setSelectedBaseAccountId(e.target.value)}
                              className="w-full bg-[#0d0d0d] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none font-mono"
                            >
                              <option value="">-- Choose Admin Source Base Account --</option>
                              {baseAccounts.map(b => (
                                <option key={b.id} value={b.id}>
                                  {b.label} ({b.email})
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <div className="mb-4">
                            <label className="block text-[10px] uppercase font-bold text-white/60 mb-1.5 tracking-wider">
                              Source Profile Set (Admin Storage Vault)
                            </label>
                            <select 
                              value={selectedSet} 
                              onChange={(e) => setSelectedSet(e.target.value)}
                              className="w-full bg-[#0d0d0d] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none"
                            >
                              <option value="">-- Choose Admin Source Profile Set --</option>
                              {sets.map(s => (
                                <option key={s.id} value={s.label}>
                                  {s.label} ({s.description || 'Admin Source Profile'})
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {/* Target Account Credentials */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider">
                              2. Target Client Email
                            </label>
                            <input 
                              type="email"
                              placeholder="client@example.com"
                              value={params.wipe_email !== undefined ? params.wipe_email : (target.email || '')}
                              onChange={(e) => setParams({ ...params, wipe_email: e.target.value })}
                              className="w-full bg-[#0d0d0d] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider">
                              3. Target Client Password
                            </label>
                            <input 
                              type="password"
                              placeholder="••••••••"
                              value={params.wipe_password !== undefined ? params.wipe_password : (target.password || '')}
                              onChange={(e) => setParams({ ...params, wipe_password: e.target.value })}
                              className="w-full bg-[#0d0d0d] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none"
                            />
                          </div>
                        </div>

                        {/* Quick pick from recent created accounts */}
                        {wipeHistory.length > 0 && (
                          <div className="mt-3 pt-3 border-t border-[#1a1a1a]">
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-[9px] uppercase font-bold tracking-wider text-white/40">Recent Created Accounts (Quick Load):</span>
                              <button 
                                type="button" 
                                onClick={() => setWipeSubTab('history')} 
                                className="text-[9px] text-[#d4af37] hover:underline"
                              >
                                View all ({wipeHistory.length}) &rarr;
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {wipeHistory.slice(0, 3).map((item) => (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => useAccountCredentials(item)}
                                  className="text-[10px] bg-[#111] hover:bg-[#1c1c1c] text-white/70 hover:text-white px-2 py-1 rounded border border-[#222] transition-colors flex items-center gap-1.5"
                                >
                                  <span className="font-mono">{item.email}</span>
                                  <span className="text-[#d4af37] text-[9px] font-bold">&larr; Load</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <p className="text-[10px] text-white/30 mt-3">
                          * Note: If the account does not exist yet on CarX servers, it will automatically be created/registered and populated with the chosen source profile. All executions are recorded with date, time, email, and password in the History tab.
                        </p>
                      </div>
                    ) : (
                      /* Created Accounts History View */
                      <div className="bg-[#050505] p-4 rounded-xl border border-[#222] space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <History className="w-4 h-4 text-[#d4af37]" />
                            <h4 className="text-xs font-bold uppercase tracking-wider text-white">Created Accounts & Clone History</h4>
                            <span className="text-[10px] bg-[#161616] text-[#d4af37] border border-[#333] px-2 py-0.5 rounded-full font-mono font-bold">
                              {wipeHistory.length} total
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <div className="relative flex-1 sm:w-48">
                              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-white/30" />
                              <input
                                type="text"
                                placeholder="Search by email..."
                                value={wipeHistorySearch}
                                onChange={(e) => setWipeHistorySearch(e.target.value)}
                                className="w-full bg-[#0a0a0a] border border-[#222] rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white placeholder:text-white/20 focus:border-[#d4af37]/50 outline-none"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={fetchWipeHistory}
                              disabled={loadingHistory}
                              className="p-1.5 bg-[#111] hover:bg-[#1a1a1a] text-white/60 hover:text-white rounded-lg border border-[#222] transition-colors"
                              title="Refresh History"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
                            </button>
                          </div>
                        </div>

                        {/* History Records List */}
                        {loadingHistory && wipeHistory.length === 0 ? (
                          <div className="py-8 text-center text-white/30 text-xs flex items-center justify-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin text-[#d4af37]" />
                            <span>Loading created accounts history...</span>
                          </div>
                        ) : wipeHistory.length === 0 ? (
                          <div className="py-8 text-center border border-dashed border-[#222] rounded-xl">
                            <History className="w-8 h-8 text-white/10 mx-auto mb-2" />
                            <p className="text-xs text-white/40 font-medium">No accounts created or cloned yet.</p>
                            <p className="text-[10px] text-white/20 mt-1">Execute Total Wipe & Clone to register accounts and track them here.</p>
                          </div>
                        ) : (
                          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                            {wipeHistory
                              .filter(item => 
                                !wipeHistorySearch || 
                                item.email?.toLowerCase().includes(wipeHistorySearch.toLowerCase()) ||
                                item.source_identifier?.toLowerCase().includes(wipeHistorySearch.toLowerCase())
                              )
                              .map((item) => {
                                const isPasswordShown = showPasswordMap[item.id];
                                const isSuccess = item.status === 'success';
                                const formattedDate = item.created_at 
                                  ? new Date(item.created_at).toLocaleString('en-US', {
                                      month: 'short',
                                      day: 'numeric',
                                      year: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      second: '2-digit',
                                      hour12: true
                                    })
                                  : 'Recent';

                                return (
                                  <div 
                                    key={item.id} 
                                    className="bg-[#0a0a0a] hover:bg-[#0e0e0e] p-3.5 rounded-xl border border-[#1f1f1f] hover:border-[#333] transition-all space-y-2.5"
                                  >
                                    {/* Top Bar: Timestamp & Status */}
                                    <div className="flex items-center justify-between text-[10px]">
                                      <div className="flex items-center gap-2 text-white/50 font-mono">
                                        <Calendar className="w-3 h-3 text-[#d4af37]" />
                                        <span>{formattedDate}</span>
                                      </div>
                                      <div className="flex items-center gap-2">
                                        <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                                          isSuccess ? 'bg-emerald-950 text-emerald-400 border border-emerald-800' : 'bg-red-950 text-red-400 border border-red-800'
                                        }`}>
                                          {item.status || 'Success'}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={(e) => deleteWipeHistoryItem(item.id, e)}
                                          className="text-white/20 hover:text-red-400 p-1 transition-colors"
                                          title="Delete entry"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>

                                    {/* Credentials Grid */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-[#050505] p-2.5 rounded-lg border border-[#161616]">
                                      {/* Email */}
                                      <div className="space-y-0.5">
                                        <span className="text-[9px] uppercase tracking-wider text-white/30 font-bold block">Account Email</span>
                                        <div className="flex items-center justify-between gap-1">
                                          <span className="text-xs font-mono font-medium text-white select-all truncate">{item.email}</span>
                                          <button
                                            type="button"
                                            onClick={(e) => handleCopy(item.email, `email_${item.id}`, e)}
                                            className="p-1 text-white/40 hover:text-[#d4af37] hover:bg-[#111] rounded transition-all shrink-0"
                                            title="Copy Email"
                                          >
                                            {copiedField === `email_${item.id}` ? (
                                              <Check className="w-3.5 h-3.5 text-green-400" />
                                            ) : (
                                              <Copy className="w-3.5 h-3.5" />
                                            )}
                                          </button>
                                        </div>
                                      </div>

                                      {/* Password */}
                                      <div className="space-y-0.5">
                                        <span className="text-[9px] uppercase tracking-wider text-white/30 font-bold block">Password</span>
                                        <div className="flex items-center justify-between gap-1">
                                          <span className="text-xs font-mono font-medium text-white/90 select-all truncate">
                                            {isPasswordShown ? item.password : '••••••••••••'}
                                          </span>
                                          <div className="flex items-center gap-0.5 shrink-0">
                                            <button
                                              type="button"
                                              onClick={(e) => togglePasswordVisibility(item.id, e)}
                                              className="p-1 text-white/40 hover:text-white hover:bg-[#111] rounded transition-all"
                                              title={isPasswordShown ? "Hide password" : "Show password"}
                                            >
                                              {isPasswordShown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={(e) => handleCopy(item.password, `pass_${item.id}`, e)}
                                              className="p-1 text-white/40 hover:text-[#d4af37] hover:bg-[#111] rounded transition-all"
                                              title="Copy Password"
                                            >
                                              {copiedField === `pass_${item.id}` ? (
                                                <Check className="w-3.5 h-3.5 text-green-400" />
                                              ) : (
                                                <Copy className="w-3.5 h-3.5" />
                                              )}
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    </div>

                                    {/* Footer Details & Quick Action Buttons */}
                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                      <div className="text-[10px] text-white/40 flex items-center gap-1.5 truncate max-w-[65%]">
                                        <span className="text-white/20">Source:</span>
                                        <span className="text-[#d4af37] font-mono truncate">{item.source_identifier || 'Admin Base Profile'}</span>
                                      </div>

                                      <div className="flex items-center gap-1.5 ml-auto">
                                        {/* Copy formatted Combo */}
                                        <button
                                          type="button"
                                          onClick={(e) => handleCopy(`${item.email}:${item.password}`, `combo_${item.id}`, e)}
                                          className="px-2 py-1 bg-[#111] hover:bg-[#1a1a1a] text-[10px] text-white/70 hover:text-white rounded border border-[#222] transition-all flex items-center gap-1 font-mono"
                                          title="Copy email:password combination"
                                        >
                                          {copiedField === `combo_${item.id}` ? (
                                            <>
                                              <Check className="w-3 h-3 text-green-400" />
                                              <span className="text-green-400">Copied Combo</span>
                                            </>
                                          ) : (
                                            <>
                                              <Copy className="w-3 h-3 text-[#d4af37]" />
                                              <span>email:pass</span>
                                            </>
                                          )}
                                        </button>

                                        {/* Load into Form */}
                                        <button
                                          type="button"
                                          onClick={() => useAccountCredentials(item)}
                                          className="px-2.5 py-1 bg-[#d4af37]/10 hover:bg-[#d4af37] text-[10px] text-[#d4af37] hover:text-black rounded border border-[#d4af37]/30 hover:border-[#d4af37] font-bold transition-all flex items-center gap-1"
                                        >
                                          <span>Use in Form</span>
                                          <ChevronRight className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {activeTool === 'backup_and_restore' && (
                  <div className="space-y-4 text-left">
                    {/* Sub-tabs for Create Backup vs Saved Backups Vault */}
                    <div className="flex items-center justify-between border-b border-[#222] pb-3 mb-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setBackupSubTab('create')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            backupSubTab === 'create'
                              ? 'bg-[#d4af37] text-black shadow-md shadow-[#d4af37]/20'
                              : 'bg-[#111] text-white/50 hover:text-white hover:bg-[#1a1a1a] border border-[#222]'
                          }`}
                        >
                          <Archive className="w-3.5 h-3.5" />
                          <span>Create Cloud Backup</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBackupSubTab('vault');
                            fetchBackups();
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2 relative ${
                            backupSubTab === 'vault'
                              ? 'bg-[#d4af37] text-black shadow-md shadow-[#d4af37]/20'
                              : 'bg-[#111] text-white/50 hover:text-white hover:bg-[#1a1a1a] border border-[#222]'
                          }`}
                        >
                          <Database className="w-3.5 h-3.5" />
                          <span>Saved Backups Vault</span>
                          {backups.length > 0 && (
                            <span className={`px-1.5 py-0.2 text-[9px] rounded-full font-mono ${
                              backupSubTab === 'vault' ? 'bg-black text-[#d4af37]' : 'bg-[#d4af37] text-black font-bold'
                            }`}>
                              {backups.length}
                            </span>
                          )}
                        </button>
                      </div>

                      {backupSubTab === 'vault' && (
                        <button
                          type="button"
                          onClick={fetchBackups}
                          disabled={loadingBackups}
                          className="p-1.5 bg-[#111] hover:bg-[#1a1a1a] text-white/60 hover:text-white rounded-lg border border-[#222] transition-colors"
                          title="Refresh Backups"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${loadingBackups ? 'animate-spin text-[#d4af37]' : ''}`} />
                        </button>
                      )}
                    </div>

                    {backupSubTab === 'create' ? (
                      <div className="bg-[#050505] p-4 rounded-xl border border-[#222] space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Archive className="w-4 h-4 text-[#d4af37]" />
                            <h4 className="text-xs font-bold uppercase tracking-wider text-white">Capture Cloud Account Backup</h4>
                          </div>
                          {targetSession && (
                            <button
                              type="button"
                              onClick={() => {
                                setParams({
                                  ...params,
                                  backup_email: targetSession.email,
                                  backup_password: target.password
                                });
                                showInfo(`Pre-filled synchronized account ${targetSession.email}.`, "Credentials Loaded");
                              }}
                              className="text-[10px] bg-[#d4af37]/10 hover:bg-[#d4af37]/20 text-[#d4af37] border border-[#d4af37]/30 px-2 py-0.5 rounded font-semibold transition-colors"
                            >
                              Use Synced Session &larr;
                            </button>
                          )}
                        </div>

                        <p className="text-xs text-white/50 leading-relaxed">
                          Captures a server-side snapshot of the account's complete profile save (all garage cars, body kits, styling, currencies, and stats) and securely archives it to the Supabase cloud vault.
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider">
                              Account Email
                            </label>
                            <input 
                              type="email"
                              placeholder="client@example.com"
                              value={params.backup_email !== undefined ? params.backup_email : (targetSession?.email || target.email || '')}
                              onChange={(e) => setParams({ ...params, backup_email: e.target.value })}
                              className="w-full bg-[#0d0d0d] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider">
                              Account Password
                            </label>
                            <input 
                              type="password"
                              placeholder="••••••••"
                              value={params.backup_password !== undefined ? params.backup_password : (target.password || '')}
                              onChange={(e) => setParams({ ...params, backup_password: e.target.value })}
                              className="w-full bg-[#0d0d0d] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none font-mono"
                            />
                          </div>
                        </div>

                        <div className="space-y-3 pt-1">
                          <div>
                            <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider">
                              Backup Label (Optional)
                            </label>
                            <input 
                              type="text"
                              placeholder="e.g. Pre-Injection Save, Original Garage"
                              value={backupLabelInput}
                              onChange={(e) => setBackupLabelInput(e.target.value)}
                              className="w-full bg-[#0d0d0d] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider">
                              Notes & Tags (Optional)
                            </label>
                            <input 
                              type="text"
                              placeholder="e.g. Client requested backup before modification"
                              value={backupNoteInput}
                              onChange={(e) => setBackupNoteInput(e.target.value)}
                              className="w-full bg-[#0d0d0d] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRequestExecute()}
                            disabled={executing || !backupRestoreEnabled}
                            className="w-full mt-2 py-3 bg-[#d4af37] hover:bg-[#c4a030] text-black font-bold text-xs uppercase tracking-wider rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-[#d4af37]/20 disabled:opacity-50"
                          >
                            {executing ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Capturing Cloud Backup Snapshot...</span>
                              </>
                            ) : (
                              <>
                                <Archive className="w-4 h-4" />
                                <span>Capture & Save Cloud Backup Now</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* Saved Backups Vault */
                      <div className="bg-[#050505] p-4 rounded-xl border border-[#222] space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <Database className="w-4 h-4 text-[#d4af37]" />
                            <h4 className="text-xs font-bold uppercase tracking-wider text-white">Your Saved Cloud Backups</h4>
                            <span className="text-[10px] bg-[#161616] text-[#d4af37] border border-[#333] px-2 py-0.5 rounded-full font-mono font-bold">
                              {backups.length} total
                            </span>
                          </div>

                          <div className="relative flex-1 sm:w-48">
                            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-white/30" />
                            <input
                              type="text"
                              placeholder="Search backups..."
                              value={backupSearch}
                              onChange={(e) => setBackupSearch(e.target.value)}
                              className="w-full bg-[#0a0a0a] border border-[#222] rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white placeholder:text-white/20 focus:border-[#d4af37]/50 outline-none"
                            />
                          </div>
                        </div>

                        {loadingBackups ? (
                          <div className="py-8 text-center text-white/30 text-xs flex items-center justify-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin text-[#d4af37]" />
                            <span>Loading backups...</span>
                          </div>
                        ) : backups.length === 0 ? (
                          <div className="py-10 text-center space-y-2">
                            <Archive className="w-8 h-8 text-white/20 mx-auto" />
                            <p className="text-xs text-white/50">No backups saved yet.</p>
                            <button
                              type="button"
                              onClick={() => setBackupSubTab('create')}
                              className="text-[11px] text-[#d4af37] hover:underline font-bold"
                            >
                              Create your first cloud backup now &rarr;
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                            {backups
                              .filter(b => {
                                if (!b) return false;
                                if (!backupSearch) return true;
                                const q = backupSearch.toLowerCase();
                                return (b.target_email || '').toLowerCase().includes(q) || (b.label || '').toLowerCase().includes(q) || (b.note || '').toLowerCase().includes(q);
                              })
                              .map((item) => (
                                <div
                                  key={item.id}
                                  className="p-3 bg-[#0a0a0a] border border-[#1f1f1f] hover:border-[#333] rounded-xl transition-all space-y-2.5"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="truncate">
                                      <h5 className="text-xs font-bold text-white truncate">{item.label}</h5>
                                      <span className="text-[11px] font-mono text-[#d4af37] block truncate">
                                        {item.target_email}
                                      </span>
                                    </div>
                                    <span className="text-[10px] text-white/40 shrink-0">
                                      {new Date(item.created_at).toLocaleDateString()}
                                    </span>
                                  </div>

                                  {item.note && (
                                    <p className="text-[10px] text-white/40 italic">"{item.note}"</p>
                                  )}

                                  <div className="flex items-center gap-2 text-[10px] font-mono text-white/60">
                                    <span className="bg-[#141414] px-2 py-0.5 rounded border border-[#222]">
                                      🚗 {item.stats?.cars_count || 0} Cars
                                    </span>
                                    <span className="bg-[#141414] px-2 py-0.5 rounded border border-[#222]">
                                      🪙 {((item.stats?.silver || 0) / 1000).toFixed(0)}k S
                                    </span>
                                    <span className="bg-[#141414] px-2 py-0.5 rounded border border-[#222]">
                                      ⭐ Lv {item.stats?.level || 1}
                                    </span>
                                  </div>

                                  <div className="flex items-center justify-between pt-2 border-t border-[#1a1a1a]">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenRestoreModal(item)}
                                      className="px-3 py-1 bg-[#d4af37] hover:bg-[#c4a030] text-black font-bold text-[10px] uppercase tracking-wider rounded transition-all flex items-center gap-1 cursor-pointer"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      <span>Restore to Account</span>
                                    </button>

                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleDownloadBackup(item)}
                                        disabled={downloadingBackupId === item.id}
                                        className="p-1 bg-[#141414] hover:bg-[#222] text-[#d4af37] rounded border border-[#262626] transition-colors cursor-pointer disabled:opacity-50"
                                        title="Download JSON save"
                                      >
                                        {downloadingBackupId === item.id ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Download className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          if (confirm("Delete this backup snapshot?")) {
                                            await axios.delete(`/api/tools/backups/${item.id}`);
                                            fetchBackups();
                                            showSuccess("Backup deleted.", "Removed");
                                          }
                                        }}
                                        className="p-1 bg-[#141414] hover:bg-red-950/40 text-white/40 hover:text-red-400 rounded border border-[#262626] transition-colors cursor-pointer"
                                        title="Delete backup"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {(activeTool === 'car_injector') && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Profile Set (Source)</label>
                      <select 
                        value={selectedSet}
                        onChange={(e) => setSelectedSet(e.target.value)}
                        className="w-full bg-[#050505] border border-[#222] rounded-lg px-3 py-2 text-sm text-white focus:border-[#d4af37]/50 outline-none"
                      >
                        <option value="">Select a source profile...</option>
                        {sets.map(set => (
                          <option key={set.id} value={set.label} className="bg-[#0a0a0a]">{set.label}</option>
                        ))}
                      </select>
                    </div>

                    {selectedSet && (
                      <>
                        {/* Option Switches */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <label className="flex items-center gap-3 cursor-pointer bg-[#050505] hover:bg-[#0c0c0c] p-3 rounded-lg border border-[#222] transition-colors">
                            <input 
                              type="checkbox"
                              className="accent-[#d4af37] h-4 w-4 rounded"
                              checked={params.inject_all}
                              onChange={(e) => setParams({ ...params, inject_all: e.target.checked })}
                            />
                            <div>
                              <p className="text-xs font-bold text-white">Inject All Cars</p>
                              <p className="text-[9px] text-white/30">Overwrite/merge all set items</p>
                            </div>
                          </label>

                          <label className="flex items-center gap-3 cursor-pointer bg-[#050505] hover:bg-[#0c0c0c] p-3 rounded-lg border border-[#222] transition-colors">
                            <input 
                              type="checkbox"
                              className="accent-[#d4af37] h-4 w-4 rounded"
                              checked={params.max_out}
                              onChange={(e) => setParams({ ...params, max_out: e.target.checked })}
                            />
                            <div>
                              <p className="text-xs font-bold text-white">Max Out Upgrades</p>
                              <p className="text-[9px] text-white/30">Max out engine, body, suspension</p>
                            </div>
                          </label>
                        </div>

                        {/* Trigger for Selection Modal */}
                        {!params.inject_all && (
                          <button
                            type="button"
                            onClick={() => setIsCarModalOpen(true)}
                            className="w-full p-4 rounded-xl border border-dashed border-white/10 hover:border-[#d4af37]/30 hover:bg-[#d4af37]/5 transition-all group flex flex-col items-center justify-center gap-2"
                          >
                            <div className="flex items-center gap-2 text-sm font-bold text-white/70 group-hover:text-white transition-colors">
                              <Zap className="w-4 h-4 text-[#d4af37]" />
                              {selectedCars.length > 0 ? `Modify Selection (${selectedCars.length} selected)` : 'Choose Vehicles to Inject'}
                            </div>
                            <p className="text-[10px] text-white/30">Click to open selection vault</p>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}

                {activeTool === 'currency_edit' && (
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[9px] uppercase font-bold text-white/20 mb-1 tracking-widest">Silver</label>
                      <input 
                        type="number"
                        className="w-full bg-[#050505] border border-[#222] rounded-lg px-2 py-1.5 text-xs text-white"
                        value={params.soft_amount}
                        onChange={(e) => setParams({...params, soft_amount: parseInt(e.target.value)})}
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] uppercase font-bold text-white/20 mb-1 tracking-widest">Gold</label>
                      <input 
                        type="number"
                        className="w-full bg-[#050505] border border-[#222] rounded-lg px-2 py-1.5 text-xs text-white"
                        value={params.hard_amount}
                        onChange={(e) => setParams({...params, hard_amount: parseInt(e.target.value)})}
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] uppercase font-bold text-white/20 mb-1 tracking-widest">XP</label>
                      <input 
                        type="number"
                        className="w-full bg-[#050505] border border-[#222] rounded-lg px-2 py-1.5 text-xs text-white"
                        value={params.xp_amount}
                        onChange={(e) => setParams({...params, xp_amount: parseInt(e.target.value)})}
                      />
                    </div>
                  </div>
                )}

                {activeTool === 'statistics_edit' && (
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[9px] uppercase font-bold text-white/20 mb-1 tracking-widest">Dist (km)</label>
                      <input 
                        type="number"
                        className="w-full bg-[#050505] border border-[#222] rounded-lg px-2 py-1.5 text-xs text-white"
                        value={params.distance || 0}
                        onChange={(e) => setParams({...params, distance: parseFloat(e.target.value)})}
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] uppercase font-bold text-white/20 mb-1 tracking-widest">Max Spd</label>
                      <input 
                        type="number"
                        className="w-full bg-[#050505] border border-[#222] rounded-lg px-2 py-1.5 text-xs text-white"
                        value={params.max_speed || 0}
                        onChange={(e) => setParams({...params, max_speed: parseFloat(e.target.value)})}
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] uppercase font-bold text-white/20 mb-1 tracking-widest">Time (s)</label>
                      <input 
                        type="number"
                        className="w-full bg-[#050505] border border-[#222] rounded-lg px-2 py-1.5 text-xs text-white"
                        value={params.playing_time || 0}
                        onChange={(e) => setParams({...params, playing_time: parseFloat(e.target.value)})}
                      />
                    </div>
                  </div>
                )}

                {activeTool === 'part_remover' && (
                  <div className="space-y-4 text-left">
                    {/* Car Scope */}
                    <div className="bg-[#050505] p-3.5 rounded-xl border border-[#222]">
                      <label className="block text-[10px] uppercase tracking-widest text-[#d4af37] mb-2 font-bold flex items-center gap-1.5">
                        <Car className="w-3.5 h-3.5" /> Target Vehicle Scope
                      </label>
                      <div className="grid grid-cols-2 gap-2 mb-2">
                        <button
                          type="button"
                          onClick={() => setParams({ ...params, remove_target_car: 'all' })}
                          className={`py-2 px-3 rounded-lg border text-xs font-bold transition-all ${
                            params.remove_target_car === 'all'
                              ? 'bg-[#d4af37] text-black border-[#d4af37]'
                              : 'bg-[#111] text-white/60 border-[#222] hover:border-[#333]'
                          }`}
                        >
                          All Garage Cars
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const firstCarId = targetSession?.carsList?.[0]?.id || '';
                            setParams({ ...params, remove_target_car: params.remove_target_car !== 'all' ? params.remove_target_car : firstCarId });
                          }}
                          className={`py-2 px-3 rounded-lg border text-xs font-bold transition-all ${
                            params.remove_target_car !== 'all'
                              ? 'bg-[#d4af37] text-black border-[#d4af37]'
                              : 'bg-[#111] text-white/60 border-[#222] hover:border-[#333]'
                          }`}
                        >
                          Specific Vehicle
                        </button>
                      </div>

                      {params.remove_target_car !== 'all' && (
                        <div className="mt-2.5">
                          {targetSession?.carsList && targetSession.carsList.length > 0 ? (
                            <div>
                              <label className="block text-[9px] uppercase text-white/40 mb-1 font-semibold">Select Owned Vehicle from Snapshot</label>
                              <select
                                value={params.remove_target_car}
                                onChange={(e) => setParams({ ...params, remove_target_car: e.target.value })}
                                className="w-full bg-[#0a0a0a] border border-[#333] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none"
                              >
                                {targetSession.carsList.map((c: any) => (
                                  <option key={c.id} value={c.id}>
                                    {c.descId} (ID: {c.id})
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <div>
                              <label className="block text-[9px] uppercase text-white/40 mb-1 font-semibold">Enter Vehicle Numeric ID Manually</label>
                              <input
                                type="text"
                                placeholder="e.g. 1001"
                                value={params.remove_target_car}
                                onChange={(e) => setParams({ ...params, remove_target_car: e.target.value })}
                                className="w-full bg-[#0a0a0a] border border-[#333] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Parts Scope */}
                    <div className="bg-[#050505] p-3.5 rounded-xl border border-[#222]">
                      <label className="block text-[10px] uppercase tracking-widest text-[#d4af37] mb-2 font-bold flex items-center gap-1.5">
                        <Scissors className="w-3.5 h-3.5" /> Styling Parts to Strip
                      </label>
                      <div className="grid grid-cols-2 gap-2 mb-2">
                        <button
                          type="button"
                          onClick={() => setParams({ ...params, remove_parts_mode: 'all', selected_parts: [] })}
                          className={`py-2 px-3 rounded-lg border text-xs font-bold transition-all ${
                            params.remove_parts_mode === 'all'
                              ? 'bg-rose-500 text-white border-rose-500'
                              : 'bg-[#111] text-white/60 border-[#222] hover:border-[#333]'
                          }`}
                        >
                          Strip ALL Styling Parts
                        </button>
                        <button
                          type="button"
                          onClick={() => setParams({ ...params, remove_parts_mode: 'custom' })}
                          className={`py-2 px-3 rounded-lg border text-xs font-bold transition-all ${
                            params.remove_parts_mode === 'custom'
                              ? 'bg-rose-500 text-white border-rose-500'
                              : 'bg-[#111] text-white/60 border-[#222] hover:border-[#333]'
                          }`}
                        >
                          Select Specific Parts ({params.selected_parts?.length || 0})
                        </button>
                      </div>

                      {params.remove_parts_mode === 'custom' && (
                        <div className="space-y-2 mt-2.5">
                          <div className="flex items-center justify-between px-1">
                            <span className="text-[10px] text-white/40 uppercase font-semibold">Choose Parts to Strip:</span>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => setParams({ ...params, selected_parts: PART_CATEGORIES.map(c => c.id) })}
                                className="text-[10px] text-[#d4af37] hover:underline font-bold"
                              >
                                Select All
                              </button>
                              <span className="text-white/20 text-[10px]">|</span>
                              <button
                                type="button"
                                onClick={() => setParams({ ...params, selected_parts: [] })}
                                className="text-[10px] text-white/40 hover:underline font-bold"
                              >
                                Clear All
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                            {PART_CATEGORIES.map((cat) => {
                              const isSelected = params.selected_parts?.includes(cat.id);
                              return (
                                <label
                                  key={cat.id}
                                  className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition-all ${
                                    isSelected
                                      ? 'bg-rose-950/40 border-rose-500/60 text-white'
                                      : 'bg-[#0a0a0a] border-[#222] text-white/40 hover:border-[#333]'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={(e) => {
                                      const current = params.selected_parts || [];
                                      if (e.target.checked) {
                                        setParams({ ...params, selected_parts: [...current, cat.id] });
                                      } else {
                                        setParams({ ...params, selected_parts: current.filter((p: string) => p !== cat.id) });
                                      }
                                    }}
                                    className="mt-0.5 accent-rose-500 h-3.5 w-3.5 rounded"
                                  />
                                  <div>
                                    <p className="text-xs font-bold">{cat.name}</p>
                                    <p className="text-[9px] text-white/30">{cat.desc}</p>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {backupRestoreEnabled && !['backup_and_restore', 'wipe_and_clone', 'recreate_and_restore'].includes(activeTool) && (
                <label className="mt-4 flex items-center justify-between gap-3 cursor-pointer bg-[#050505] hover:bg-[#0c0c0c] p-3 rounded-xl border border-[#222] transition-colors">
                  <div className="flex items-center gap-2.5">
                    <Archive className="w-4 h-4 text-[#d4af37] shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-white">Save Pre-Edit Backup (Optional)</p>
                      <p className="text-[10px] text-white/40">Archive current account save to your Backup Vault before modifying</p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    className="accent-[#d4af37] h-4 w-4 rounded cursor-pointer"
                    checked={Boolean(params.save_backup)}
                    onChange={(e) => setParams({ ...params, save_backup: e.target.checked })}
                  />
                </label>
              )}

              {!(activeTool === 'backup_and_restore' && backupSubTab === 'vault') && !(activeTool === 'wipe_and_clone' && wipeSubTab === 'history') && (
                <button 
                  disabled={executing || (activeTool === 'backup_and_restore' && !backupRestoreEnabled)}
                  onClick={() => handleRequestExecute()}
                  className={`w-full mt-6 font-bold py-4 rounded-xl shadow-lg transition-all active:scale-95 flex items-center justify-center gap-3 uppercase text-xs tracking-widest ${
                    activeTool === 'backup_and_restore' && !backupRestoreEnabled
                      ? 'bg-amber-950/40 text-amber-400/60 border border-amber-900/40 cursor-not-allowed'
                      : 'bg-[#d4af37] disabled:bg-white/10 disabled:text-white/20 hover:bg-[#c4a030] text-black shadow-[#d4af37]/10 cursor-pointer'
                  }`}
                >
                  {executing ? (
                    <>
                      <Loader2 className="animate-spin w-4 h-4" />
                      Processing CarX Cloud Operation...
                    </>
                  ) : activeTool === 'backup_and_restore' ? (
                    !backupRestoreEnabled ? (
                      <>
                        <AlertCircle className="w-4 h-4 text-amber-400" />
                        Tool Disabled by Administrator in Real-Time
                      </>
                    ) : (
                      <>
                        <Archive className="w-4 h-4" />
                        Capture Cloud Account Backup
                      </>
                    )
                  ) : activeTool === 'wipe_and_clone' ? (
                    <>
                      <RefreshCw className="w-4 h-4" />
                      Execute Total Wipe & Clone
                    </>
                  ) : (
                    <>Execute Global Sync</>
                  )}
                </button>
              )}

              {result && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`mt-4 p-4 rounded-lg border space-y-2.5 ${
                    result.status === 'success' 
                      ? 'bg-green-900/20 border-green-800 text-green-500' 
                      : 'bg-red-900/20 border-red-800 text-red-500'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {result.status === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                    <p className="text-[10px] font-bold uppercase tracking-wider">{result.message}</p>
                  </div>

                  {lastAutoBackupLabel && (
                    <div className="pt-2 border-t border-green-800/40 flex items-center justify-between gap-2 text-[10px] font-mono text-emerald-300">
                      <span>Saved Vault Backup: <strong className="text-white">{lastAutoBackupLabel}</strong></span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTool('backup_and_restore');
                          setBackupSubTab('vault');
                          fetchBackups();
                        }}
                        className="text-[#d4af37] hover:underline font-bold shrink-0 cursor-pointer"
                      >
                        Open Vault &rarr;
                      </button>
                    </div>
                  )}

                  {executionLogs.length > 0 && (
                    <div className="pt-2 border-t border-green-800/40 max-h-32 overflow-y-auto space-y-1 font-mono tabular-nums text-[10px] text-white/70">
                      {executionLogs.map((entry, idx) => (
                        <div key={idx} className="leading-snug">
                          {idx + 1}. {entry}
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Car Selection Modal */}
      <CarSelectionModal
        isOpen={isCarModalOpen}
        onClose={() => setIsCarModalOpen(false)}
        cars={profileCars}
        loading={loadingCars}
        onConfirm={(keys) => {
          setSelectedCars(keys);
          handleRequestExecute(keys);
        }}
      />

      {/* Currency Editor Modal */}
      <CurrencyEditorModal
        isOpen={activeTool === 'currency_edit'}
        onClose={() => setActiveTool(null)}
        onExecute={handleExecuteCurrency}
        executing={executing}
        backupRestoreEnabled={backupRestoreEnabled}
        initialSilver={params.soft_amount}
        initialGold={params.hard_amount}
        initialXp={params.xp_amount}
        result={result}
      />

      {/* Global Tool Execution Security Confirmation Modal */}
      <ExecutionConfirmModal
        isOpen={isConfirmModalOpen}
        onClose={() => setIsConfirmModalOpen(false)}
        onConfirm={handleConfirmedExecute}
        title="Confirm Protocol Execution"
        toolName={tools.find(t => t.id === activeTool)?.name || 'Tool Protocol'}
        targetEmail={targetSession?.email}
        details={confirmDetails}
        loading={executing}
        warningText={
          params.save_backup
            ? "An unmodified snapshot of the target account will be archived to your Backup Vault before applying the selected changes."
            : undefined
        }
      />

      {/* Dedicated Backup Restore Modal */}
      {restoreModalBackup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="bg-[#0a0a0a] border border-[#d4af37]/30 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl shadow-black/80">
            <div className="flex items-center justify-between pb-3 border-b border-[#222]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-[#d4af37]/10 text-[#d4af37] rounded-lg border border-[#d4af37]/20">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-sm">Restore Cloud Save Snapshot</h3>
                  <p className="text-[10px] text-white/40">Apply vaulted profile data to target CarX account</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRestoreModalBackup(null)}
                className="text-white/40 hover:text-white text-xs px-2 py-1 rounded hover:bg-[#1a1a1a]"
              >
                ✕
              </button>
            </div>

            {/* Backup Snapshot Details */}
            <div className="p-3 bg-[#111] rounded-xl border border-[#222] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase font-bold text-[#d4af37] tracking-wider">Snapshot</span>
                <span className="text-[10px] text-white/40">{new Date(restoreModalBackup.created_at).toLocaleString()}</span>
              </div>
              <p className="text-xs font-bold text-white">{restoreModalBackup.label}</p>
              {restoreModalBackup.note && (
                <p className="text-[10px] text-white/40 italic">"{restoreModalBackup.note}"</p>
              )}
              <div className="flex items-center gap-2 pt-1 text-[10px] font-mono text-white/70">
                <span className="bg-[#181818] px-2 py-0.5 rounded border border-[#282828]">
                  🚗 {restoreModalBackup.stats?.cars_count || 0} Cars
                </span>
                <span className="bg-[#181818] px-2 py-0.5 rounded border border-[#282828]">
                  🪙 {((restoreModalBackup.stats?.silver || 0) / 1000).toFixed(0)}k Silver
                </span>
                <span className="bg-[#181818] px-2 py-0.5 rounded border border-[#282828]">
                  ⭐ Lv {restoreModalBackup.stats?.level || 1}
                </span>
              </div>
            </div>

            {/* Destination Target Account Credentials */}
            <div className="space-y-3">
              <div>
                <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider">
                  Destination Account Email
                </label>
                <input
                  type="email"
                  value={restoreEmail}
                  onChange={(e) => setRestoreEmail(e.target.value)}
                  className="w-full bg-[#111] border border-[#222] focus:border-[#d4af37]/50 rounded-lg px-3 py-2 text-xs text-white font-mono outline-none"
                  placeholder="client@example.com"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider flex items-center justify-between">
                  <span>Destination Account Password</span>
                  <button
                    type="button"
                    onClick={() => setShowRestorePass(!showRestorePass)}
                    className="text-[#d4af37] text-[10px] hover:underline"
                  >
                    {showRestorePass ? 'Hide' : 'Show'}
                  </button>
                </label>
                <input
                  type={showRestorePass ? 'text' : 'password'}
                  value={restorePassword}
                  onChange={(e) => setRestorePassword(e.target.value)}
                  className="w-full bg-[#111] border border-[#222] focus:border-[#d4af37]/50 rounded-lg px-3 py-2 text-xs text-white font-mono outline-none"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <div className="p-3 bg-red-950/20 border border-red-900/40 rounded-xl flex items-start gap-2.5 text-red-300 text-[11px] leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
              <span>
                <strong>Warning:</strong> Restoring will overwrite the current cloud save profile of this account.
              </span>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRestoreModalBackup(null)}
                className="px-4 py-2 bg-[#141414] hover:bg-[#222] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={isRestoring}
                className="px-5 py-2 bg-[#d4af37] hover:bg-[#c4a030] text-black text-xs font-bold rounded-lg transition-all flex items-center gap-2 shadow-lg shadow-[#d4af37]/20 cursor-pointer disabled:opacity-50"
              >
                {isRestoring && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isRestoring ? 'Applying Restore...' : 'Confirm & Restore Save'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
