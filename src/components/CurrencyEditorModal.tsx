import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { 
  Coins, 
  Sparkles, 
  X, 
  Loader2, 
  CheckCircle2, 
  AlertCircle, 
  Zap, 
  Layers,
  Info,
  Archive
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { CurrencyPreset } from '../types';
import ExecutionConfirmModal from './ExecutionConfirmModal';

export const DEFAULT_PRESETS: CurrencyPreset[] = [
  {
    id: 'preset-1',
    name: '1,600,000 Silver & 1,750 Gold',
    silver: 1600000,
    gold: 1750,
    xp: 0,
    is_active: true,
  },
  {
    id: 'preset-2',
    name: '2,500,000 Silver & 2,900 Gold',
    silver: 2500000,
    gold: 2900,
    xp: 0,
    is_active: true,
  },
  {
    id: 'preset-3',
    name: '4,000,000 Silver & 4,000 Gold',
    silver: 4000000,
    gold: 4000,
    xp: 0,
    is_active: true,
  },
  {
    id: 'preset-4',
    name: '6,000,000 Silver & 6,000 Gold',
    silver: 6000000,
    gold: 6000,
    xp: 0,
    is_active: true,
  },
  {
    id: 'preset-5',
    name: '8,000,000 Silver & 8,000 Gold',
    silver: 8000000,
    gold: 8000,
    xp: 0,
    is_active: true,
  },
  {
    id: 'preset-6',
    name: '10,000,000 Silver & 10,000 Gold',
    silver: 10000000,
    gold: 10000,
    xp: 0,
    is_active: true,
  },
];

export function formatCompactNumber(num?: number): string {
  if (num === undefined || num === null || num === 0) return '0';
  if (num >= 1000000) {
    const val = num / 1000000;
    return val % 1 === 0 ? `${val}M` : `${val.toFixed(1)}M`;
  }
  if (num >= 1000) {
    const val = num / 1000;
    return val % 1 === 0 ? `${val}k` : `${val.toLocaleString()}`;
  }
  return num.toLocaleString();
}

export function generateAutoPresetLabel(silver: number | '', gold: number | '', xp: number | ''): string {
  const sNum = typeof silver === 'number' ? silver : Number(silver) || 0;
  const gNum = typeof gold === 'number' ? gold : Number(gold) || 0;
  const xNum = typeof xp === 'number' ? xp : Number(xp) || 0;

  const parts: string[] = [];
  if (sNum > 0) parts.push(`${formatCompactNumber(sNum)} Silver`);
  if (gNum > 0) parts.push(`${gNum.toLocaleString()} Gold`);
  if (xNum > 0) parts.push(`${xNum.toLocaleString()} XP`);

  if (parts.length === 0) return 'Custom Preset';
  return parts.join(' & ');
}

export function getFormattedPresetTitle(preset: { name?: string; label?: string; silver?: number; gold?: number; xp?: number }): string {
  const rawTitle = (preset.name || preset.label || '').trim();
  const sNum = preset.silver || 0;
  const gNum = preset.gold || 0;
  const xNum = preset.xp || 0;

  const autoLabel = generateAutoPresetLabel(sNum, gNum, xNum);

  if (!rawTitle) {
    return autoLabel;
  }

  // Check if rawTitle is a currency formula title (e.g. contains "Silver", "Gold", or "XP" alongside numbers)
  const isCurrencyPattern = /(Silver|Gold|XP)/i.test(rawTitle) && /\d/.test(rawTitle);

  if (isCurrencyPattern) {
    return autoLabel;
  }

  return rawTitle;
}

interface CurrencyEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onExecute: (silver: number, gold: number, xp: number, saveBackup?: boolean) => Promise<void> | void;
  executing?: boolean;
  backupRestoreEnabled?: boolean;
  initialSilver?: number;
  initialGold?: number;
  initialXp?: number;
  result?: { status: 'success' | 'error'; message: string; steps?: string[] } | null;
}

export default function CurrencyEditorModal({
  isOpen,
  onClose,
  onExecute,
  executing = false,
  backupRestoreEnabled = true,
  initialSilver = 100000,
  initialGold = 5000,
  initialXp = 1000,
  result
}: CurrencyEditorModalProps) {
  const [silver, setSilver] = useState<number | ''>(initialSilver);
  const [gold, setGold] = useState<number | ''>(initialGold);
  const [xp, setXp] = useState<number | ''>(initialXp);
  const [saveBackup, setSaveBackup] = useState<boolean>(false);
  
  const [presets, setPresets] = useState<CurrencyPreset[]>(DEFAULT_PRESETS);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [loadingPresets, setLoadingPresets] = useState<boolean>(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState<boolean>(false);

  // Fetch active presets from server or localStorage
  useEffect(() => {
    if (isOpen) {
      setSilver(initialSilver);
      setGold(initialGold);
      setXp(initialXp);
      setSaveBackup(false);
      fetchPresets(initialSilver, initialGold, initialXp);
    }
  }, [isOpen, initialSilver, initialGold, initialXp]);

  const fetchPresets = async (sVal = Number(silver) || 0, gVal = Number(gold) || 0, xVal = Number(xp) || 0) => {
    setLoadingPresets(true);
    try {
      const res = await axios.get('/api/presets');
      if (Array.isArray(res.data) && res.data.length > 0) {
        const normalized = res.data.map((p: any) => ({
          ...p,
          name: p.name || p.label || 'Untitled Preset',
          label: p.label || p.name || 'Untitled Preset',
        }));
        setPresets(normalized);
        checkPresetMatch(sVal, gVal, xVal, normalized);
      } else {
        setPresets(DEFAULT_PRESETS);
        checkPresetMatch(sVal, gVal, xVal, DEFAULT_PRESETS);
      }
    } catch (err) {
      console.warn('Failed to load presets from server, using defaults:', err);
      setPresets(DEFAULT_PRESETS);
      checkPresetMatch(sVal, gVal, xVal, DEFAULT_PRESETS);
    } finally {
      setLoadingPresets(false);
    }
  };

  const checkPresetMatch = (sVal: number, gVal: number, xVal: number, presetList: CurrencyPreset[]) => {
    const matched = presetList.find(p => {
      const pSilver = p.silver ?? 0;
      const pGold = p.gold ?? 0;
      const pXp = p.xp ?? 0;
      return pSilver === sVal && pGold === gVal && pXp === xVal;
    });

    if (matched) {
      setSelectedPresetId(matched.id);
    } else {
      setSelectedPresetId(null);
    }
  };

  const handlePresetSelect = (preset: CurrencyPreset) => {
    const newSilver = preset.silver ?? 0;
    const newGold = preset.gold ?? 0;
    const newXp = preset.xp ?? 0;

    setSilver(newSilver);
    setGold(newGold);
    setXp(newXp);
    setSelectedPresetId(preset.id);
  };

  const handleSilverChange = (val: string) => {
    const num = val === '' ? '' : Math.max(0, parseInt(val, 10) || 0);
    setSilver(num);
    const s = num === '' ? 0 : num;
    const g = gold === '' ? 0 : gold;
    const x = xp === '' ? 0 : xp;
    checkPresetMatch(s, g, x, presets);
  };

  const handleGoldChange = (val: string) => {
    const num = val === '' ? '' : Math.max(0, parseInt(val, 10) || 0);
    setGold(num);
    const s = silver === '' ? 0 : silver;
    const g = num === '' ? 0 : num;
    const x = xp === '' ? 0 : xp;
    checkPresetMatch(s, g, x, presets);
  };

  const handleXpChange = (val: string) => {
    const num = val === '' ? '' : Math.max(0, parseInt(val, 10) || 0);
    setXp(num);
    const s = silver === '' ? 0 : silver;
    const g = gold === '' ? 0 : gold;
    const x = num === '' ? 0 : num;
    checkPresetMatch(s, g, x, presets);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsConfirmOpen(true);
  };

  const handleConfirmExecute = async () => {
    setIsConfirmOpen(false);
    const finalSilver = silver === '' ? 0 : silver;
    const finalGold = gold === '' ? 0 : gold;
    const finalXp = xp === '' ? 0 : xp;
    await onExecute(finalSilver, finalGold, finalXp, saveBackup);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md overflow-y-auto">
      <AnimatePresence>
        <motion.div 
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          className="bg-[#0d0d0d] rounded-2xl shadow-2xl border border-[#2e2e2e] p-6 sm:p-8 w-full max-w-xl my-auto relative overflow-hidden"
        >
          {/* Close Button */}
          <button 
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-2 text-white/40 hover:text-white bg-[#141414] hover:bg-[#222] border border-[#2e2e2e] rounded-lg transition-all z-10"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Header */}
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-[#EAB308]/10 border border-[#EAB308]/30 rounded-xl">
              <Coins className="w-6 h-6 text-[#EAB308]" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
                Execute Currency Editor
              </h2>
              <p className="text-white/40 text-xs">Modify Silver, Gold, and XP balances for target account.</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Quick Presets Section */}
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <label className="text-[10px] uppercase font-bold tracking-widest text-[#EAB308] flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-[#EAB308]" />
                  Quick Presets
                </label>
                {selectedPresetId && (
                  <span className="text-[10px] uppercase font-mono font-semibold text-[#EAB308] bg-[#EAB308]/10 px-2 py-0.5 rounded border border-[#EAB308]/30">
                    Preset Active
                  </span>
                )}
              </div>

              {loadingPresets ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-white/30 font-mono">
                  <Loader2 className="w-4 h-4 animate-spin text-[#EAB308]" />
                  <span>Loading currency presets...</span>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto pr-1 custom-scrollbar">
                  {presets.map((p) => {
                    const isActive = selectedPresetId === p.id;
                    const hasSilver = (p.silver ?? 0) > 0;
                    const hasGold = (p.gold ?? 0) > 0;
                    const hasXp = (p.xp ?? 0) > 0;

                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handlePresetSelect(p)}
                        className={`text-left p-3 rounded-xl border transition-all relative group flex flex-col justify-between ${
                          isActive
                            ? 'bg-[#EAB308]/15 border-[#EAB308] text-white shadow-[0_0_15px_rgba(234,179,8,0.15)] ring-1 ring-[#EAB308]/50'
                            : 'bg-[#141414] border-[#2e2e2e] text-white/80 hover:border-[#EAB308]/50 hover:bg-[#1a1a1a]'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <span className={`text-xs font-bold truncate pr-2 ${isActive ? 'text-[#EAB308]' : 'text-white'}`}>
                            {getFormattedPresetTitle(p)}
                          </span>
                          <div className={`w-2 h-2 rounded-full shrink-0 ${isActive ? 'bg-[#EAB308] animate-pulse' : 'bg-white/20'}`} />
                        </div>

                        {/* Currency Breakdown Pills */}
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                          {hasSilver && (
                            <span className="px-2 py-0.5 rounded bg-black/40 border border-white/10 text-slate-300 flex items-center gap-1">
                              <span className="text-slate-400 font-bold">S:</span>
                              <span>{formatCompactNumber(p.silver)}</span>
                            </span>
                          )}
                          {hasGold && (
                            <span className="px-2 py-0.5 rounded bg-[#EAB308]/10 border border-[#EAB308]/30 text-[#EAB308] flex items-center gap-1">
                              <span className="font-bold">G:</span>
                              <span>{formatCompactNumber(p.gold)}</span>
                            </span>
                          )}
                          {hasXp && (
                            <span className="px-2 py-0.5 rounded bg-cyan-950/40 border border-cyan-800/40 text-cyan-400 flex items-center gap-1">
                              <span className="font-bold">XP:</span>
                              <span>{formatCompactNumber(p.xp)}</span>
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Input Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#2e2e2e]">
              {/* Silver */}
              <div>
                <label className="block text-[10px] uppercase font-mono font-bold tracking-widest text-slate-400 mb-1.5 flex items-center justify-between">
                  <span>SILVER</span>
                  <span className="text-white/20 font-normal">Soft</span>
                </label>
                <div className="relative">
                  <input 
                    type="number"
                    min="0"
                    step="1000"
                    value={silver}
                    onChange={(e) => handleSilverChange(e.target.value)}
                    placeholder="0"
                    className="w-full bg-[#000000] border border-[#2e2e2e] rounded-xl px-3.5 py-2.5 text-sm text-white font-mono outline-none focus:border-[#EAB308] transition-colors"
                  />
                </div>
              </div>

              {/* Gold */}
              <div>
                <label className="block text-[10px] uppercase font-mono font-bold tracking-widest text-[#EAB308] mb-1.5 flex items-center justify-between">
                  <span>GOLD</span>
                  <span className="text-white/20 font-normal">Hard</span>
                </label>
                <div className="relative">
                  <input 
                    type="number"
                    min="0"
                    step="100"
                    value={gold}
                    onChange={(e) => handleGoldChange(e.target.value)}
                    placeholder="0"
                    className="w-full bg-[#000000] border border-[#2e2e2e] rounded-xl px-3.5 py-2.5 text-sm text-white font-mono outline-none focus:border-[#EAB308] transition-colors"
                  />
                </div>
              </div>

              {/* XP */}
              <div>
                <label className="block text-[10px] uppercase font-mono font-bold tracking-widest text-cyan-400 mb-1.5 flex items-center justify-between">
                  <span>XP</span>
                  <span className="text-white/20 font-normal">Rank</span>
                </label>
                <div className="relative">
                  <input 
                    type="number"
                    min="0"
                    step="500"
                    value={xp}
                    onChange={(e) => handleXpChange(e.target.value)}
                    placeholder="0"
                    className="w-full bg-[#000000] border border-[#2e2e2e] rounded-xl px-3.5 py-2.5 text-sm text-white font-mono outline-none focus:border-[#EAB308] transition-colors"
                  />
                </div>
              </div>
            </div>

            <p className="text-[11px] text-white/30 italic flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0 text-[#EAB308]/60" />
              <span>Editing input values manually automatically deselects active presets.</span>
            </p>

            {backupRestoreEnabled && (
              <label className="flex items-center justify-between gap-3 cursor-pointer bg-[#121212] hover:bg-[#171717] px-3.5 py-2.5 rounded-xl border border-[#262626] transition-colors">
                <div className="flex items-center gap-2.5">
                  <Archive className="w-4 h-4 text-[#EAB308] shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-white">Save Backup Before Sync (Optional)</p>
                    <p className="text-[10px] text-white/40">Archive current save into Backup Vault first</p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={saveBackup}
                  onChange={(e) => setSaveBackup(e.target.checked)}
                  className="accent-[#EAB308] h-4 w-4 rounded cursor-pointer"
                />
              </label>
            )}

            {/* Execute Button */}
            <button 
              type="submit"
              disabled={executing}
              className="w-full bg-[#EAB308] hover:bg-[#ca9a06] disabled:bg-[#1f1f1f] disabled:text-white/20 text-black font-extrabold py-3.5 px-6 rounded-xl shadow-lg shadow-[#EAB308]/10 transition-all active:scale-98 flex items-center justify-center gap-2 uppercase text-xs tracking-widest cursor-pointer"
            >
              {executing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-black" />
                  <span>Syncing Protocol...</span>
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4 fill-black" />
                  <span>EXECUTE GLOBAL SYNC</span>
                </>
              )}
            </button>

            {/* Status Message & Pipeline Activity Log */}
            {result && (
              <motion.div 
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className={`p-3.5 rounded-xl border text-xs font-mono space-y-2.5 ${
                  result.status === 'success' 
                    ? 'bg-green-950/30 border-green-800/50 text-green-400' 
                    : 'bg-red-950/30 border-red-800/50 text-red-400'
                }`}
              >
                <div className="flex items-center gap-3">
                  {result.status === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-green-400" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                  )}
                  <span>{result.message}</span>
                </div>
                {result.steps && result.steps.length > 0 && (
                  <div className="pt-2 border-t border-white/10">
                    <p className="text-[10px] uppercase tracking-widest text-white/50 font-bold mb-1.5">
                      Pipeline Activity Log ({result.steps.length} steps)
                    </p>
                    <div className="bg-black/60 border border-white/10 rounded-lg p-2.5 max-h-36 overflow-y-auto space-y-1 text-[10px] text-white/75">
                      {result.steps.map((step, i) => (
                        <div key={i} className="leading-relaxed break-words">
                          {step}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </form>
        </motion.div>
      </AnimatePresence>

      <ExecutionConfirmModal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={handleConfirmExecute}
        title="Confirm Currency Global Sync"
        toolName="Currency Editor"
        loading={executing}
        details={[
          { label: 'Silver Balance', value: `${(silver === '' ? 0 : silver).toLocaleString()} Silver`, highlight: true },
          { label: 'Gold Balance', value: `${(gold === '' ? 0 : gold).toLocaleString()} Gold`, highlight: true },
          { label: 'XP Balance', value: `${(xp === '' ? 0 : xp).toLocaleString()} XP`, highlight: true },
          { 
            label: 'Selected Preset', 
            value: selectedPresetId 
              ? getFormattedPresetTitle(presets.find(p => p.id === selectedPresetId) || {}) 
              : 'Custom Values' 
          },
          {
            label: 'Sync Pipeline',
            value: 'Direct CarX 1.25.0 Sync'
          },
          {
            label: 'Pre-Sync Backup',
            value: saveBackup ? 'Enabled (Save to Vault)' : 'Skipped (Optional)',
            highlight: saveBackup
          }
        ]}
      />
    </div>
  );
}
