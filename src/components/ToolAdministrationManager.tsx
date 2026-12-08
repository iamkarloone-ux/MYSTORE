import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { 
  Archive,
  Database,
  RotateCcw,
  RefreshCw,
  Search,
  Download,
  Trash2,
  Play,
  Copy,
  Check,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  ShieldAlert,
  Sliders,
  Car,
  Coins,
  Trophy,
  Clock,
  ArrowRight,
  ExternalLink,
  Plus
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useNotification } from '../context/NotificationContext';
import ExecutionConfirmModal, { ConfirmDetailItem } from './ExecutionConfirmModal';

export interface AccountBackup {
  id: string;
  user_id: string;
  user_email: string;
  target_email: string;
  target_password?: string;
  label: string;
  note?: string;
  stats: {
    level: number;
    silver: number;
    gold: number;
    xp: number;
    cars_count: number;
    apartments_count?: number;
    distance?: number;
    max_speed?: number;
    play_time?: number;
  };
  storage_path: string;
  created_at: string;
}

export default function ToolAdministrationManager() {
  const { success: showSuccess, error: showError, info: showInfo } = useNotification();
  
  // Navigation inside Tool Administration
  const [subTab, setSubTab] = useState<'vault' | 'console' | 'settings'>('vault');

  // Backups state
  const [backups, setBackups] = useState<AccountBackup[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [operatorFilter, setOperatorFilter] = useState('all');

  // Stats
  const [stats, setStats] = useState<{
    totalBackups: number;
    totalCarsPreserved: number;
    uniqueAccounts: number;
    uniqueOperators: number;
  }>({
    totalBackups: 0,
    totalCarsPreserved: 0,
    uniqueAccounts: 0,
    uniqueOperators: 0
  });

  // Settings
  const [toolEnabled, setToolEnabled] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  // Console execution state (Admin Backup or Restore)
  const [consoleMode, setConsoleMode] = useState<'create_backup' | 'restore_backup'>('create_backup');
  const [targetEmail, setTargetEmail] = useState('');
  const [targetPassword, setTargetPassword] = useState('');
  const [backupLabel, setBackupLabel] = useState('');
  const [backupNote, setBackupNote] = useState('');
  const [selectedBackupToRestore, setSelectedBackupToRestore] = useState<AccountBackup | null>(null);

  // Execution modal
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [confirmDetails, setConfirmDetails] = useState<ConfirmDetailItem[]>([]);
  const [executing, setExecuting] = useState(false);
  const [executionResult, setExecutionResult] = useState<{
    status: 'success' | 'error';
    message: string;
  } | null>(null);

  // Delete modal
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isClearAllOpen, setIsClearAllOpen] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    fetchBackups();
    fetchStats();
    fetchSettings();
  }, []);

  const fetchBackups = async () => {
    setLoadingBackups(true);
    try {
      const res = await axios.get('/api/tools/backups');
      setBackups(res.data || []);
    } catch (err: any) {
      console.error("Failed to fetch backups:", err);
    } finally {
      setLoadingBackups(false);
    }
  };

  const fetchStats = async () => {
    try {
      const res = await axios.get('/api/admin/backups/stats');
      if (res.data) setStats(res.data);
    } catch (_) {}
  };

  const fetchSettings = async () => {
    try {
      const res = await axios.get('/api/admin/tool-settings');
      if (res.data && res.data.backup_restore_enabled !== undefined) {
        setToolEnabled(res.data.backup_restore_enabled);
      }
    } catch (_) {}
  };

  const handleToggleToolStatus = async (enabled: boolean) => {
    setSavingSettings(true);
    setToolEnabled(enabled);
    try {
      const res = await axios.put('/api/admin/tool-settings', { backup_restore_enabled: enabled });
      if (res.data?.settings?.backup_restore_enabled !== undefined) {
        setToolEnabled(res.data.settings.backup_restore_enabled);
      }
      showSuccess(
        enabled 
          ? "Master Switch ON: Backup & Restore tool enabled for all resellers in real-time." 
          : "Master Switch OFF: Backup & Restore tool paused/disabled for resellers in real-time.",
        "Master Switch Updated"
      );
    } catch (err: any) {
      setToolEnabled(!enabled);
      showError(err.response?.data?.error || "Failed to update tool setting", "Update Failed");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeleteBackup = async (id: string) => {
    setIsDeleting(true);
    try {
      await axios.delete(`/api/tools/backups/${id}`);
      setBackups(prev => prev.filter(b => b.id !== id));
      setDeleteTargetId(null);
      showSuccess("Account backup deleted successfully.", "Backup Removed");
      fetchStats();
    } catch (err: any) {
      showError(err.response?.data?.error || "Failed to delete backup", "Delete Error");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleClearAllBackups = async () => {
    setIsDeleting(true);
    try {
      await axios.delete('/api/tools/backups');
      setBackups([]);
      setIsClearAllOpen(false);
      showSuccess("All backups purged from cloud storage.", "Vault Cleared");
      fetchStats();
    } catch (err: any) {
      showError(err.response?.data?.error || "Failed to clear backups", "Clear Error");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDownloadBackup = async (backup: AccountBackup) => {
    if (!backup?.id || downloadingId === backup.id) return;
    setDownloadingId(backup.id);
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
      showSuccess(`Downloaded backup "${backup.label}".`, "Download Complete");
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
      setDownloadingId(null);
    }
  };

  const handleRequestExecute = () => {
    if (consoleMode === 'create_backup') {
      if (!targetEmail || !targetPassword) {
        showError("Please enter account email and password to create a backup.", "Missing Credentials");
        return;
      }
      setConfirmDetails([
        { label: 'Action Protocol', value: 'Create Account Cloud Backup', highlight: true },
        { label: 'Target Account', value: targetEmail, highlight: true },
        { label: 'Backup Label', value: backupLabel || 'Auto-generated timestamped label' },
        { label: 'Safety Note', value: 'Extracts and safely vaults a complete profile snapshot in Supabase cloud storage.' }
      ]);
    } else {
      if (!selectedBackupToRestore) {
        showError("Please select a backup snapshot to restore.", "Selection Required");
        return;
      }
      const emailToUse = targetEmail || selectedBackupToRestore.target_email;
      const passToUse = targetPassword || selectedBackupToRestore.target_password || '';
      if (!emailToUse || !passToUse) {
        showError("Please enter destination account email and password to apply restore.", "Credentials Required");
        return;
      }
      setConfirmDetails([
        { label: 'Action Protocol', value: 'Restore Cloud Backup to Account', highlight: true },
        { label: 'Backup Snapshot', value: selectedBackupToRestore.label, highlight: true },
        { label: 'Target Account', value: emailToUse, highlight: true },
        { label: 'Preserved Garage', value: `${selectedBackupToRestore.stats?.cars_count || 0} Vehicles` },
        { label: 'Warning', value: 'This will overwrite target account save with the backup profile dataset.' }
      ]);
    }
    setIsConfirmOpen(true);
  };

  const handleConfirmedExecute = async () => {
    setIsConfirmOpen(false);
    setExecuting(true);
    setExecutionResult(null);

    try {
      if (consoleMode === 'create_backup') {
        const res = await axios.post('/api/tools/backup', {
          email: targetEmail.trim(),
          password: targetPassword.trim(),
          label: backupLabel.trim(),
          note: backupNote.trim()
        });
        setExecutionResult({
          status: 'success',
          message: res.data.message || "Account backup created successfully!"
        });
        showSuccess(res.data.message || "Backup created!", "Backup Complete");
        setTargetEmail('');
        setTargetPassword('');
        setBackupLabel('');
        setBackupNote('');
        if (res.data?.backup) {
          setBackups(prev => [res.data.backup, ...prev.filter(b => b.id !== res.data.backup.id)]);
        }
        setSubTab('vault');
      } else {
        if (!selectedBackupToRestore) return;
        const res = await axios.post('/api/tools/restore', {
          backup_id: selectedBackupToRestore.id,
          target_email: targetEmail.trim() || selectedBackupToRestore.target_email,
          target_password: targetPassword.trim() || selectedBackupToRestore.target_password
        });
        setExecutionResult({
          status: 'success',
          message: res.data.message || "Account restored successfully!"
        });
        showSuccess(res.data.message || "Restore complete!", "Restore Success");
      }
      fetchBackups();
      fetchStats();
    } catch (err: any) {
      const errMsg = err.response?.data?.error || err.message;
      setExecutionResult({
        status: 'error',
        message: errMsg
      });
      showError(errMsg, "Operation Failed");
    } finally {
      setExecuting(false);
    }
  };

  const initiateRestoreFromCard = (backup: AccountBackup) => {
    setSelectedBackupToRestore(backup);
    setTargetEmail(backup.target_email);
    setTargetPassword(backup.target_password || '');
    setConsoleMode('restore_backup');
    setSubTab('console');
    showInfo(`Loaded backup "${backup.label}" into Admin Execution Console.`, "Ready to Restore");
  };

  // Filter backups
  const filteredBackups = backups.filter(b => {
    if (!b) return false;
    if (operatorFilter !== 'all' && (b.user_email || '').toLowerCase() !== operatorFilter.toLowerCase()) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchEmail = (b.target_email || '').toLowerCase().includes(q);
      const matchLabel = (b.label || '').toLowerCase().includes(q);
      const matchOperator = (b.user_email || '').toLowerCase().includes(q);
      const matchNote = (b.note || '').toLowerCase().includes(q);
      return matchEmail || matchLabel || matchOperator || matchNote;
    }
    return true;
  });

  const uniqueOperators = Array.from(new Set(backups.map(b => b.user_email).filter(Boolean)));

  return (
    <div className="space-y-6">
      {/* Top Banner & Control Deck */}
      <div className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-2xl p-6 relative overflow-hidden shadow-2xl">
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-[#d4af37] to-transparent" />
        
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="p-3 bg-[#d4af37]/10 border border-[#d4af37]/30 rounded-xl text-[#d4af37] shrink-0 mt-1">
              <Archive className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#d4af37] font-bold">
                  ADMINISTRATION CONTROL HUB
                </span>
                <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                  toolEnabled 
                    ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-800/60' 
                    : 'bg-red-950/60 text-red-400 border border-red-800/60'
                }`}>
                  {toolEnabled ? 'BACKUP & RESTORE ONLINE' : 'PAUSED BY ADMIN'}
                </span>
              </div>
              <h2 className="text-2xl font-serif italic text-white tracking-tight">
                CARX STREET - BACKUP & RESTORE ADMINISTRATION
              </h2>
              <p className="text-xs text-white/50 mt-1 max-w-2xl leading-relaxed">
                Platform-wide management for complete CarX Street account snapshots. Create cloud backups, restore profiles, inspect vehicle counts and currency states, download JSON saves, and supervise reseller activity.
              </p>
            </div>
          </div>

          {/* Master Reseller Toggle Switch */}
          <div className="bg-[#111] p-3.5 rounded-2xl border border-[#2a2a2a] flex items-center gap-4 self-start lg:self-auto shadow-2xl">
            <div className="text-left sm:text-right">
              <div className="flex items-center gap-1.5 justify-start sm:justify-end mb-0.5">
                <span className={`w-2 h-2 rounded-full ${toolEnabled ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                <span className="text-[10px] uppercase font-bold tracking-wider text-white/40">
                  Master Switch (Real-Time)
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className={`text-xs font-bold font-mono tracking-wider ${toolEnabled ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {toolEnabled ? 'RESELLERS: ENABLED' : 'RESELLERS: DISABLED'}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={savingSettings}
              onClick={() => handleToggleToolStatus(!toolEnabled)}
              title={toolEnabled ? "Click to Pause / Disable Backup & Restore for all Resellers in real-time" : "Click to Enable Backup & Restore for all Resellers in real-time"}
              className={`w-14 h-7 flex items-center rounded-full p-1 transition-all duration-300 cursor-pointer ${
                toolEnabled 
                  ? 'bg-[#d4af37] justify-end shadow-lg shadow-[#d4af37]/30 ring-2 ring-[#d4af37]/40' 
                  : 'bg-[#222] justify-start border border-[#333]'
              }`}
            >
              <motion.div 
                layout 
                className={`w-5 h-5 rounded-full shadow-md flex items-center justify-center ${
                  toolEnabled ? 'bg-black text-[#d4af37]' : 'bg-white/40 text-black'
                }`} 
              >
                {savingSettings && <Loader2 className="w-3 h-3 animate-spin text-black" />}
              </motion.div>
            </button>
          </div>
        </div>

        {/* Global Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-[#1a1a1a]">
          <div className="bg-[#050505] p-3.5 rounded-xl border border-[#1f1f1f]">
            <span className="text-[9px] uppercase font-bold tracking-wider text-white/40 block mb-1">Total Vaulted Backups</span>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono text-white">{backups.length}</span>
              <span className="text-[10px] text-[#d4af37]">snapshots</span>
            </div>
          </div>

          <div className="bg-[#050505] p-3.5 rounded-xl border border-[#1f1f1f]">
            <span className="text-[9px] uppercase font-bold tracking-wider text-white/40 block mb-1">Cars Preserved</span>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono text-emerald-400">
                {backups.reduce((acc, b) => acc + (b.stats?.cars_count || 0), 0)}
              </span>
              <span className="text-[10px] text-white/30">vehicles</span>
            </div>
          </div>

          <div className="bg-[#050505] p-3.5 rounded-xl border border-[#1f1f1f]">
            <span className="text-[9px] uppercase font-bold tracking-wider text-white/40 block mb-1">Unique Accounts Protected</span>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono text-[#d4af37]">
                {new Set(backups.map(b => b.target_email)).size}
              </span>
              <span className="text-[10px] text-white/30">accounts</span>
            </div>
          </div>

          <div className="bg-[#050505] p-3.5 rounded-xl border border-[#1f1f1f]">
            <span className="text-[9px] uppercase font-bold tracking-wider text-white/40 block mb-1">Operators Involved</span>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono text-white">{uniqueOperators.length}</span>
              <span className="text-[10px] text-white/30">resellers</span>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-Tab Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#222] pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('vault')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              subTab === 'vault'
                ? 'bg-[#d4af37] text-black shadow-lg shadow-[#d4af37]/20'
                : 'bg-[#111] text-white/50 hover:text-white hover:bg-[#1a1a1a] border border-[#222]'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>Global Backups Vault</span>
            <span className={`px-1.5 py-0.5 text-[9px] rounded-full font-mono ${
              subTab === 'vault' ? 'bg-black text-[#d4af37]' : 'bg-[#222] text-white/60'
            }`}>
              {backups.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('console')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              subTab === 'console'
                ? 'bg-[#d4af37] text-black shadow-lg shadow-[#d4af37]/20'
                : 'bg-[#111] text-white/50 hover:text-white hover:bg-[#1a1a1a] border border-[#222]'
            }`}
          >
            <Play className="w-4 h-4" />
            <span>Admin Backup & Restore Console</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              subTab === 'settings'
                ? 'bg-[#d4af37] text-black shadow-lg shadow-[#d4af37]/20'
                : 'bg-[#111] text-white/50 hover:text-white hover:bg-[#1a1a1a] border border-[#222]'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>Master Controls & Policies</span>
            <span className={`px-2 py-0.5 text-[9px] rounded-full font-mono font-bold ${
              toolEnabled ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
            }`}>
              {toolEnabled ? 'LIVE' : 'DISABLED'}
            </span>
          </button>
        </div>

        {subTab === 'vault' && backups.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsClearAllOpen(true)}
              className="px-3 py-1.5 bg-red-950/30 hover:bg-red-900/40 text-red-400 rounded-lg border border-red-900/50 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Purge All Backups</span>
            </button>
          </div>
        )}
      </div>

      {/* ======================= SUB-TAB 1: GLOBAL BACKUPS VAULT ======================= */}
      {subTab === 'vault' && (
        <div className="space-y-4">
          {/* Search & Filter Bar */}
          <div className="bg-[#0a0a0a] p-4 rounded-xl border border-[#1a1a1a] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
              <input
                type="text"
                placeholder="Search by target email, backup label, or reseller..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-[#050505] border border-[#222] rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder:text-white/20 focus:border-[#d4af37]/50 outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              {uniqueOperators.length > 0 && (
                <select
                  value={operatorFilter}
                  onChange={(e) => setOperatorFilter(e.target.value)}
                  className="bg-[#050505] border border-[#222] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#d4af37]/50 font-semibold"
                >
                  <option value="all">All Resellers</option>
                  {uniqueOperators.map(email => (
                    <option key={email} value={email}>{email}</option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={fetchBackups}
                disabled={loadingBackups}
                className="p-2 bg-[#111] hover:bg-[#1a1a1a] text-white/60 hover:text-white rounded-lg border border-[#222] transition-colors"
                title="Refresh Backups"
              >
                <RefreshCw className={`w-4 h-4 ${loadingBackups ? 'animate-spin text-[#d4af37]' : ''}`} />
              </button>
            </div>
          </div>

          {/* Backups Cards Grid */}
          {loadingBackups ? (
            <div className="py-20 text-center space-y-3 bg-[#0a0a0a] rounded-2xl border border-[#1a1a1a]">
              <Loader2 className="w-8 h-8 animate-spin text-[#d4af37] mx-auto" />
              <p className="text-xs text-white/40 uppercase tracking-widest font-mono">Synchronizing Cloud Backups...</p>
            </div>
          ) : filteredBackups.length === 0 ? (
            <div className="py-20 text-center space-y-2 bg-[#0a0a0a] rounded-2xl border border-[#1a1a1a]">
              <Archive className="w-10 h-10 text-white/20 mx-auto" />
              <p className="text-sm font-semibold text-white/60">No backups found.</p>
              <p className="text-xs text-white/30">
                {searchQuery ? 'No backups match your search query.' : 'Create an account backup using the Admin Console or from Reseller Dashboard.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredBackups.map((b) => (
                <div
                  key={b.id}
                  className="bg-[#0a0a0a] border border-[#1a1a1a] hover:border-[#d4af37]/40 rounded-xl p-4 transition-all flex flex-col justify-between space-y-4 shadow-xl"
                >
                  <div>
                    {/* Header */}
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="truncate">
                        <h4 className="text-sm font-bold text-white truncate" title={b.label}>
                          {b.label}
                        </h4>
                        <span className="text-[11px] font-mono text-[#d4af37] font-semibold block truncate">
                          {b.target_email}
                        </span>
                      </div>
                      <span className="text-[10px] bg-[#161616] border border-[#262626] px-2 py-0.5 rounded text-white/50 shrink-0">
                        {new Date(b.created_at).toLocaleDateString()}
                      </span>
                    </div>

                    {b.note && (
                      <p className="text-[11px] text-white/40 italic line-clamp-2 mb-3">
                        "{b.note}"
                      </p>
                    )}

                    {/* Stats Grid */}
                    <div className="grid grid-cols-3 gap-1.5 p-2 bg-[#050505] rounded-lg border border-[#1f1f1f] text-[10px] font-mono mb-2">
                      <div className="flex items-center gap-1 text-white/70">
                        <Car className="w-3 h-3 text-blue-400" />
                        <span>{b.stats?.cars_count || 0} Cars</span>
                      </div>
                      <div className="flex items-center gap-1 text-white/70">
                        <Coins className="w-3 h-3 text-yellow-400" />
                        <span>{((b.stats?.silver || 0) / 1000).toFixed(0)}k S</span>
                      </div>
                      <div className="flex items-center gap-1 text-white/70">
                        <Trophy className="w-3 h-3 text-amber-400" />
                        <span>Lv {b.stats?.level || 1}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-white/30 pt-1">
                      <span>Operator: <strong className="text-white/60">{b.user_email || 'Admin'}</strong></span>
                      <span>{new Date(b.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 pt-3 border-t border-[#1a1a1a]">
                    <button
                      type="button"
                      onClick={() => initiateRestoreFromCard(b)}
                      className="flex-1 py-1.5 bg-[#d4af37] hover:bg-[#c4a030] text-black font-bold text-xs uppercase tracking-wider rounded-lg transition-all flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restore</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDownloadBackup(b)}
                      disabled={downloadingId === b.id}
                      className="p-1.5 bg-[#141414] hover:bg-[#222] text-white/60 hover:text-white rounded-lg transition-colors border border-[#222] disabled:opacity-50"
                      title="Download raw profile JSON save"
                    >
                      {downloadingId === b.id ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#d4af37]" />
                      ) : (
                        <Download className="w-4 h-4 text-[#d4af37]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTargetId(b.id)}
                      className="p-1.5 bg-[#141414] hover:bg-red-950/40 text-white/40 hover:text-red-400 rounded-lg transition-colors border border-[#222]"
                      title="Delete backup"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ======================= SUB-TAB 2: ADMIN BACKUP & RESTORE CONSOLE ======================= */}
      {subTab === 'console' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Main Action Form */}
          <div className="lg:col-span-7 bg-[#0a0a0a] border border-[#1a1a1a] rounded-2xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-[#1f1f1f] pb-4">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#d4af37] font-bold">
                  ADMINISTRATIVE CONSOLE
                </span>
                <h3 className="text-lg font-serif italic text-white">Execute Backup or Restore</h3>
              </div>
              <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-[#d4af37]/20 text-[#d4af37] border border-[#d4af37]/30">
                Root Admin
              </span>
            </div>

            {/* Mode Selector */}
            <div>
              <label className="block text-[10px] uppercase font-bold text-[#d4af37] mb-2 tracking-wider">
                1. Select Action Mode
              </label>
              <div className="grid grid-cols-2 gap-3 p-1 bg-[#050505] rounded-xl border border-[#1f1f1f]">
                <button
                  type="button"
                  onClick={() => setConsoleMode('create_backup')}
                  className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                    consoleMode === 'create_backup'
                      ? 'bg-[#d4af37] text-black shadow-md shadow-[#d4af37]/20'
                      : 'text-white/40 hover:text-white hover:bg-[#111]'
                  }`}
                >
                  <Archive className="w-4 h-4" />
                  <span>Create Cloud Backup</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConsoleMode('restore_backup')}
                  className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                    consoleMode === 'restore_backup'
                      ? 'bg-[#d4af37] text-black shadow-md shadow-[#d4af37]/20'
                      : 'text-white/40 hover:text-white hover:bg-[#111]'
                  }`}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Restore From Backup</span>
                </button>
              </div>
            </div>

            {consoleMode === 'restore_backup' && (
              <div>
                <label className="block text-[10px] uppercase font-bold text-white/50 mb-1.5 tracking-wider">
                  2. Choose Backup Snapshot to Restore
                </label>
                <select
                  value={selectedBackupToRestore?.id || ''}
                  onChange={(e) => {
                    const found = backups.find(b => b.id === e.target.value);
                    setSelectedBackupToRestore(found || null);
                    if (found) {
                      setTargetEmail(found.target_email);
                      setTargetPassword(found.target_password || '');
                    }
                  }}
                  className="w-full bg-[#050505] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none font-mono"
                >
                  <option value="">-- Select Saved Backup Snapshot --</option>
                  {backups.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.label} — {b.target_email} ({b.stats?.cars_count || 0} cars, {new Date(b.created_at).toLocaleDateString()})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Account Credentials */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider">
                  Account Email
                </label>
                <input
                  type="email"
                  placeholder="account@example.com"
                  value={targetEmail}
                  onChange={(e) => setTargetEmail(e.target.value)}
                  className="w-full bg-[#050505] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none font-mono"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider">
                  Account Password
                </label>
                <input
                  type="password"
                  placeholder="••••••••"
                  value={targetPassword}
                  onChange={(e) => setTargetPassword(e.target.value)}
                  className="w-full bg-[#050505] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none font-mono"
                />
              </div>
            </div>

            {/* Backup Metadata (when creating) */}
            {consoleMode === 'create_backup' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider">
                    Backup Label (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Clean Garage Pre-Modification"
                    value={backupLabel}
                    onChange={(e) => setBackupLabel(e.target.value)}
                    className="w-full bg-[#050505] border border-[#222] rounded-lg px-3 py-2 text-xs text-white focus:border-[#d4af37]/50 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-bold text-white/50 mb-1 tracking-wider">
                    Notes & Directives (Optional)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Specific notes regarding cars or resources..."
                    value={backupNote}
                    onChange={(e) => setBackupNote(e.target.value)}
                    className="w-full bg-[#050505] border border-[#222] rounded-lg p-2.5 text-xs text-white focus:border-[#d4af37]/50 outline-none resize-none"
                  />
                </div>
              </div>
            )}

            {/* Execute Button */}
            <button
              type="button"
              onClick={handleRequestExecute}
              disabled={executing}
              className="w-full py-3 bg-[#d4af37] hover:bg-[#c4a030] text-black font-bold text-xs uppercase tracking-wider rounded-xl transition-all shadow-xl shadow-[#d4af37]/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {executing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-black" />
                  <span>Processing Cloud Request...</span>
                </>
              ) : (
                <>
                  {consoleMode === 'create_backup' ? <Archive className="w-4 h-4" /> : <RotateCcw className="w-4 h-4" />}
                  <span>{consoleMode === 'create_backup' ? 'Capture & Vault Backup' : 'Restore Backup to Account'}</span>
                </>
              )}
            </button>
          </div>

          {/* Feedback & Result Card */}
          <div className="lg:col-span-5 bg-[#0a0a0a] border border-[#1a1a1a] rounded-2xl p-6 shadow-2xl flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-[#1f1f1f] pb-4 mb-4">
                <div className="flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#d4af37]" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-white">Execution Output</h4>
                </div>
                {executing && (
                  <span className="flex items-center gap-1.5 text-[10px] text-[#d4af37] font-bold">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    RUNNING
                  </span>
                )}
              </div>

              {executionResult ? (
                <div className={`p-4 rounded-xl border ${
                  executionResult.status === 'success'
                    ? 'bg-emerald-950/20 border-emerald-800/40 text-emerald-300'
                    : 'bg-red-950/20 border-red-800/40 text-red-300'
                }`}>
                  <div className="flex items-center gap-2 font-bold text-xs mb-1">
                    {executionResult.status === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-red-400" />
                    )}
                    <span>{executionResult.status === 'success' ? 'Operation Succeeded' : 'Operation Failed'}</span>
                  </div>
                  <p className="text-xs leading-relaxed opacity-90">{executionResult.message}</p>
                </div>
              ) : (
                <div className="py-20 text-center space-y-3">
                  <Archive className="w-8 h-8 text-white/20 mx-auto" />
                  <p className="text-xs text-white/40 leading-relaxed max-w-xs mx-auto">
                    Fill out the account details on the left, then click Execute to trigger a cloud backup or restore operation.
                  </p>
                </div>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-[#1a1a1a] flex items-center justify-between text-[11px] text-white/40">
              <span>Backed by Supabase Storage</span>
              <button
                type="button"
                onClick={() => setSubTab('vault')}
                className="text-[#d4af37] hover:underline font-semibold flex items-center gap-1"
              >
                <span>View Backups Vault ({backups.length})</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: Master Controls & Policies */}
      {subTab === 'settings' && (
        <div className="space-y-6">
          {/* Hero Master Control Card */}
          <div className="bg-[#0a0a0a] border border-[#1f1f1f] rounded-2xl p-6 md:p-8 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 right-0 p-8 opacity-5 pointer-events-none">
              <Sliders className="w-32 h-32" />
            </div>

            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 pb-6 border-b border-[#1a1a1a]">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${toolEnabled ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                  <span className="text-[11px] uppercase font-bold tracking-widest text-[#d4af37]">
                    Master Reseller Switch (Real-Time Control)
                  </span>
                </div>
                <h3 className="text-xl md:text-2xl font-serif italic text-white">
                  Backup & Restore Tool Access Control
                </h3>
                <p className="text-xs text-white/50 mt-1 max-w-xl leading-relaxed">
                  Toggle global access for all resellers. Changes take effect instantly across all reseller sessions via real-time synchronization and server-side request guards.
                </p>
              </div>

              {/* Big Interactive Toggle Switch */}
              <div className="bg-[#111] border border-[#2a2a2a] p-4 rounded-2xl flex items-center gap-5 shadow-xl">
                <div>
                  <span className="text-[10px] uppercase font-bold tracking-wider text-white/40 block mb-0.5">
                    Current Global State
                  </span>
                  <span className={`text-sm font-bold font-mono tracking-wider ${toolEnabled ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {toolEnabled ? 'ONLINE • ENABLED' : 'RESTRICTED • DISABLED'}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => handleToggleToolStatus(!toolEnabled)}
                  className={`w-16 h-8 flex items-center rounded-full p-1 transition-all duration-300 cursor-pointer ${
                    toolEnabled 
                      ? 'bg-[#d4af37] justify-end shadow-xl shadow-[#d4af37]/30 ring-2 ring-[#d4af37]/50' 
                      : 'bg-[#222] justify-start border border-[#333]'
                  }`}
                >
                  <motion.div
                    layout
                    className={`w-6 h-6 rounded-full shadow-md flex items-center justify-center font-bold text-xs ${
                      toolEnabled ? 'bg-black text-[#d4af37]' : 'bg-white/40 text-black'
                    }`}
                  >
                    {savingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin text-black" /> : null}
                  </motion.div>
                </button>
              </div>
            </div>

            {/* Live Enforcement Specs */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
              <div className="bg-[#050505] p-4 rounded-xl border border-[#1a1a1a]">
                <div className="flex items-center gap-2 mb-2 text-[#d4af37]">
                  <ShieldCheck className="w-4 h-4" />
                  <h5 className="text-xs font-bold uppercase tracking-wider text-white">Backend Enforcement</h5>
                </div>
                <p className="text-[11px] text-white/50 leading-relaxed">
                  When toggled OFF, server routes <code className="text-[#d4af37] font-mono text-[10px]">/api/tools/backup</code> and <code className="text-[#d4af37] font-mono text-[10px]">/api/tools/restore</code> immediately return <span className="text-red-400 font-bold">403 Forbidden</span> for all non-admin callers.
                </p>
              </div>

              <div className="bg-[#050505] p-4 rounded-xl border border-[#1a1a1a]">
                <div className="flex items-center gap-2 mb-2 text-[#d4af37]">
                  <RefreshCw className="w-4 h-4" />
                  <h5 className="text-xs font-bold uppercase tracking-wider text-white">Reseller UI Sync</h5>
                </div>
                <p className="text-[11px] text-white/50 leading-relaxed">
                  Reseller dashboards poll <code className="text-[#d4af37] font-mono text-[10px]">/api/tools/status</code> every 4 seconds. Toggling OFF immediately adds amber warning banners and disables all execution buttons in real time.
                </p>
              </div>

              <div className="bg-[#050505] p-4 rounded-xl border border-[#1a1a1a]">
                <div className="flex items-center gap-2 mb-2 text-[#d4af37]">
                  <Archive className="w-4 h-4" />
                  <h5 className="text-xs font-bold uppercase tracking-wider text-white">Admin Console Override</h5>
                </div>
                <p className="text-[11px] text-white/50 leading-relaxed">
                  Administrators retain uninterrupted access to create backups and restore accounts via the <span className="text-white font-bold">Admin Execution Console</span> regardless of the reseller toggle state.
                </p>
              </div>
            </div>

            {/* Quick Action Bar */}
            <div className="mt-6 pt-5 border-t border-[#1a1a1a] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs text-white/40">
                <span>Persistence:</span>
                <span className="font-mono text-white/70 bg-[#111] px-2 py-0.5 rounded border border-[#222]">
                  Supabase Storage / system/tool_settings.json
                </span>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleToggleToolStatus(!toolEnabled)}
                  disabled={savingSettings}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                    toolEnabled
                      ? 'bg-amber-950/30 hover:bg-amber-900/40 text-amber-300 border border-amber-800/50'
                      : 'bg-emerald-950/30 hover:bg-emerald-900/40 text-emerald-300 border border-emerald-800/50'
                  }`}
                >
                  {savingSettings && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{toolEnabled ? 'Pause Reseller Access Now' : 'Restore Reseller Access Now'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSubTab('vault')}
                  className="px-4 py-2 bg-[#141414] hover:bg-[#222] text-white text-xs font-semibold rounded-lg border border-[#262626] transition-colors"
                >
                  Go to Backups Vault &rarr;
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      <ExecutionConfirmModal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={handleConfirmedExecute}
        title={consoleMode === 'create_backup' ? 'Confirm Cloud Backup Creation' : 'Authorize Account Restore'}
        toolName={consoleMode === 'create_backup' ? 'Backup Manager' : 'Restore Manager'}
        targetEmail={targetEmail}
        details={confirmDetails}
        loading={executing}
        warningText={
          consoleMode === 'create_backup'
            ? 'This will capture a clean snapshot of all cars, currency, tuning, and stats from the CarX cloud servers.'
            : 'Warning: Restoring will overwrite the current cloud save of the target account with the selected backup dataset.'
        }
      />

      {/* Delete Single Modal */}
      {deleteTargetId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#0a0a0a] border border-red-900/50 rounded-2xl p-6 max-w-sm w-full space-y-4">
            <div className="flex items-center gap-3 text-red-400">
              <AlertCircle className="w-6 h-6" />
              <h3 className="font-bold text-white text-base">Delete Backup Snapshot?</h3>
            </div>
            <p className="text-xs text-white/50 leading-relaxed">
              Are you sure you want to delete this backup from the cloud vault? This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTargetId(null)}
                className="px-4 py-2 bg-[#141414] hover:bg-[#222] text-white text-xs font-semibold rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDeleteBackup(deleteTargetId)}
                disabled={isDeleting}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear All Modal */}
      {isClearAllOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#0a0a0a] border border-red-900/50 rounded-2xl p-6 max-w-md w-full space-y-4">
            <div className="flex items-center gap-3 text-red-400">
              <ShieldAlert className="w-6 h-6" />
              <h3 className="font-bold text-white text-base">Purge All Account Backups?</h3>
            </div>
            <p className="text-xs text-white/50 leading-relaxed">
              This will permanently delete all {backups.length} stored account backups from the cloud storage bucket and registry.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setIsClearAllOpen(false)}
                className="px-4 py-2 bg-[#141414] hover:bg-[#222] text-white text-xs font-semibold rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearAllBackups}
                disabled={isDeleting}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Purge All</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
