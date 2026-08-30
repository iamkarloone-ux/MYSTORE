import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { 
  Coins, 
  Plus, 
  Trash2, 
  Edit3, 
  Check, 
  X, 
  Search, 
  RefreshCw, 
  ToggleLeft, 
  ToggleRight, 
  Sparkles,
  Zap,
  Save,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Info
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { CurrencyPreset } from '../types';
import { DEFAULT_PRESETS, formatCompactNumber, generateAutoPresetLabel, getFormattedPresetTitle } from './CurrencyEditorModal';

interface CurrencyPresetManagerProps {
  onPresetsUpdated?: () => void;
}

export default function CurrencyPresetManager({ onPresetsUpdated }: CurrencyPresetManagerProps) {
  const [presets, setPresets] = useState<CurrencyPreset[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  
  // Notification alert inside manager
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modal / Form state for Add or Edit
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingPreset, setEditingPreset] = useState<CurrencyPreset | null>(null);
  const [formSaving, setFormSaving] = useState<boolean>(false);

  // Form Fields
  const [formName, setFormName] = useState<string>('');
  const [formSilver, setFormSilver] = useState<number | ''>(0);
  const [formGold, setFormGold] = useState<number | ''>(0);
  const [formXp, setFormXp] = useState<number | ''>(0);
  const [formIsActive, setFormIsActive] = useState<boolean>(true);

  // Delete modal confirmation
  const [deleteTarget, setDeleteTarget] = useState<CurrencyPreset | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  useEffect(() => {
    fetchPresets();
  }, []);

  const fetchPresets = async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/presets?all=true');
      if (Array.isArray(res.data) && res.data.length > 0) {
        const normalized = res.data.map((p: any) => ({
          ...p,
          name: p.name || p.label || 'Untitled Preset',
          label: p.label || p.name || 'Untitled Preset',
          is_active: p.is_active !== false
        }));
        setPresets(normalized);
      } else {
        setPresets(DEFAULT_PRESETS);
      }
    } catch (err) {
      console.warn('Failed to load presets from server, using fallback:', err);
      setPresets(DEFAULT_PRESETS);
    } finally {
      setLoading(false);
    }
  };

  const handleAutoGenerateName = (s = formSilver, g = formGold, x = formXp) => {
    setFormName(generateAutoPresetLabel(s, g, x));
  };

  const handleSilverChange = (val: number | '') => {
    const prevAuto = generateAutoPresetLabel(formSilver, formGold, formXp);
    setFormSilver(val);
    if (!formName || formName === prevAuto || /(Silver|Gold|XP)/i.test(formName)) {
      setFormName(generateAutoPresetLabel(val, formGold, formXp));
    }
  };

  const handleGoldChange = (val: number | '') => {
    const prevAuto = generateAutoPresetLabel(formSilver, formGold, formXp);
    setFormGold(val);
    if (!formName || formName === prevAuto || /(Silver|Gold|XP)/i.test(formName)) {
      setFormName(generateAutoPresetLabel(formSilver, val, formXp));
    }
  };

  const handleXpChange = (val: number | '') => {
    const prevAuto = generateAutoPresetLabel(formSilver, formGold, formXp);
    setFormXp(val);
    if (!formName || formName === prevAuto || /(Silver|Gold|XP)/i.test(formName)) {
      setFormName(generateAutoPresetLabel(formSilver, formGold, val));
    }
  };

  const handleOpenAddForm = () => {
    setEditingPreset(null);
    setFormName('');
    setFormSilver('');
    setFormGold('');
    setFormXp('');
    setFormIsActive(true);
    setMessage(null);
    setIsFormOpen(true);
  };

  const handleOpenEditForm = (preset: CurrencyPreset) => {
    setEditingPreset(preset);
    setFormName(getFormattedPresetTitle(preset));
    setFormSilver(preset.silver ?? '');
    setFormGold(preset.gold ?? '');
    setFormXp(preset.xp ?? '');
    setFormIsActive(preset.is_active);
    setMessage(null);
    setIsFormOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const presetLabel = (formName || '').trim();
    if (!presetLabel) {
      setMessage({ type: 'error', text: 'Preset Name/Label is required.' });
      return;
    }

    setFormSaving(true);
    setMessage(null);

    const payload = {
      label: presetLabel,
      name: presetLabel,
      silver: formSilver === '' ? 0 : Number(formSilver),
      gold: formGold === '' ? 0 : Number(formGold),
      xp: formXp === '' ? 0 : Number(formXp),
      is_active: formIsActive
    };

    try {
      if (editingPreset) {
        // Edit existing
        const res = await axios.put(`/api/presets/${editingPreset.id}`, payload);
        const updated = res.data;
        const normalized = {
          ...updated,
          name: updated.name || updated.label || payload.name,
          label: updated.label || updated.name || payload.label
        };
        setPresets(prev => prev.map(p => p.id === editingPreset.id ? normalized : p));
        setMessage({ type: 'success', text: `Preset "${payload.name}" updated successfully.` });
      } else {
        // Add new
        const res = await axios.post('/api/presets', payload);
        const created = res.data;
        const normalized = {
          ...created,
          name: created.name || created.label || payload.name,
          label: created.label || created.name || payload.label
        };
        setPresets(prev => [normalized, ...prev]);
        setMessage({ type: 'success', text: `New preset "${payload.name}" created successfully.` });
      }

      setIsFormOpen(false);
      if (onPresetsUpdated) onPresetsUpdated();
    } catch (err: any) {
      const errMsg = err.response?.data?.error || err.message || 'Failed to save preset.';
      setMessage({ type: 'error', text: errMsg });
    } finally {
      setFormSaving(false);
    }
  };

  const handleToggleActive = async (preset: CurrencyPreset) => {
    const nextState = !preset.is_active;
    const presetDisplayName = preset.name || preset.label || 'Preset';
    try {
      // Optimistic UI update
      setPresets(prev => prev.map(p => p.id === preset.id ? { ...p, is_active: nextState } : p));
      await axios.put(`/api/presets/${preset.id}`, { is_active: nextState });
      setMessage({ 
        type: 'success', 
        text: `Preset "${presetDisplayName}" is now ${nextState ? 'ENABLED' : 'DISABLED'}.` 
      });
      if (onPresetsUpdated) onPresetsUpdated();
    } catch (err: any) {
      // Revert if error
      setPresets(prev => prev.map(p => p.id === preset.id ? { ...p, is_active: preset.is_active } : p));
      setMessage({ type: 'error', text: 'Failed to update preset status.' });
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const deleteDisplayName = deleteTarget.name || deleteTarget.label || 'Preset';
    try {
      await axios.delete(`/api/presets/${deleteTarget.id}`);
      setPresets(prev => prev.filter(p => p.id !== deleteTarget.id));
      setMessage({ type: 'success', text: `Preset "${deleteDisplayName}" deleted.` });
      setDeleteTarget(null);
      if (onPresetsUpdated) onPresetsUpdated();
    } catch (err: any) {
      setMessage({ type: 'error', text: 'Failed to delete preset.' });
    } finally {
      setDeleting(false);
    }
  };

  const filteredPresets = presets.filter(p => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      (p.silver?.toString() || '').includes(q) ||
      (p.gold?.toString() || '').includes(q) ||
      (p.xp?.toString() || '').includes(q)
    );
  });

  return (
    <div className="bg-[#0d0d0d] border border-[#2e2e2e] rounded-2xl p-6 shadow-2xl space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#2e2e2e] pb-5">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-[#EAB308]/10 border border-[#EAB308]/30 rounded-xl">
            <Coins className="w-6 h-6 text-[#EAB308]" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
              Currency Preset Manager
            </h2>
            <p className="text-white/40 text-xs">Configure quick dynamic presets for Silver, Gold, and XP adjustments.</p>
          </div>
        </div>

        <div className="flex items-center gap-2 justify-end">
          <button
            type="button"
            onClick={fetchPresets}
            className="p-2.5 bg-[#141414] hover:bg-[#1f1f1f] border border-[#2e2e2e] text-white/50 hover:text-[#EAB308] rounded-xl transition-all"
            title="Refresh Presets"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#EAB308]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleOpenAddForm}
            className="px-4 py-2.5 bg-[#EAB308] hover:bg-[#ca9a06] text-black font-extrabold rounded-xl transition-all flex items-center gap-2 uppercase text-xs tracking-wider shadow-lg shadow-[#EAB308]/10 cursor-pointer"
          >
            <Plus className="w-4 h-4 text-black stroke-[3]" />
            <span>Add New Preset</span>
          </button>
        </div>
      </div>

      {/* Alert banner */}
      {message && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className={`p-3.5 rounded-xl border flex items-center justify-between text-xs font-mono ${
            message.type === 'success'
              ? 'bg-green-950/30 border-green-800/50 text-green-400'
              : 'bg-red-950/30 border-red-800/50 text-red-400'
          }`}
        >
          <div className="flex items-center gap-2">
            {message.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{message.text}</span>
          </div>
          <button type="button" onClick={() => setMessage(null)} className="opacity-50 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </motion.div>
      )}

      {/* Filter and Stats Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/30 w-4 h-4" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search preset name or amounts..."
            className="w-full pl-10 pr-4 py-2 bg-[#000000] border border-[#2e2e2e] rounded-xl text-xs text-white outline-none focus:border-[#EAB308]"
          />
        </div>

        <div className="flex items-center gap-3 text-xs font-mono text-white/40">
          <span>Total: <strong className="text-white">{presets.length}</strong></span>
          <span>•</span>
          <span>Enabled: <strong className="text-[#EAB308]">{presets.filter(p => p.is_active).length}</strong></span>
          <span>•</span>
          <span>Disabled: <strong className="text-slate-500">{presets.filter(p => !p.is_active).length}</strong></span>
        </div>
      </div>

      {/* Presets List Table / Cards */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-white/30 font-mono">
          <Loader2 className="w-6 h-6 animate-spin text-[#EAB308]" />
          <span>Synchronizing Preset Engine...</span>
        </div>
      ) : filteredPresets.length === 0 ? (
        <div className="py-12 text-center text-white/30 font-mono text-xs border border-dashed border-[#2e2e2e] rounded-xl p-8">
          No presets found matching your query. Click "Add New Preset" to create one.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPresets.map((preset) => {
            const hasSilver = (preset.silver ?? 0) > 0;
            const hasGold = (preset.gold ?? 0) > 0;
            const hasXp = (preset.xp ?? 0) > 0;

            return (
              <div
                key={preset.id}
                className={`bg-[#141414] border rounded-2xl p-5 transition-all flex flex-col justify-between relative group ${
                  preset.is_active
                    ? 'border-[#2e2e2e] hover:border-[#EAB308]/50 shadow-lg'
                    : 'border-[#1f1f1f] opacity-60'
                }`}
              >
                <div>
                  {/* Top Header */}
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <h3 className="font-bold text-white text-sm tracking-tight">{getFormattedPresetTitle(preset)}</h3>
                      <p className="text-[10px] font-mono text-white/30">ID: {preset.id}</p>
                    </div>

                    {/* Enable / Disable Quick Toggle */}
                    <button
                      type="button"
                      onClick={() => handleToggleActive(preset)}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold font-mono transition-all border cursor-pointer ${
                        preset.is_active
                          ? 'bg-[#EAB308]/10 border-[#EAB308]/30 text-[#EAB308] hover:bg-[#EAB308]/20'
                          : 'bg-slate-900/50 border-slate-700/50 text-slate-400 hover:bg-slate-800'
                      }`}
                      title={preset.is_active ? 'Click to Disable' : 'Click to Enable'}
                    >
                      {preset.is_active ? (
                        <>
                          <ToggleRight className="w-4 h-4 text-[#EAB308]" />
                          <span>Active</span>
                        </>
                      ) : (
                        <>
                          <ToggleLeft className="w-4 h-4 text-slate-500" />
                          <span>Disabled</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Currency Badge Breakdown */}
                  <div className="flex flex-wrap gap-2 my-4">
                    {hasSilver ? (
                      <div className="bg-black/60 border border-slate-800 px-3 py-1.5 rounded-xl font-mono text-xs flex items-center gap-1.5 text-slate-200">
                        <span className="text-[10px] uppercase font-bold text-slate-400">SILVER:</span>
                        <span className="font-bold">{preset.silver?.toLocaleString()}</span>
                        <span className="text-[10px] text-slate-400">({formatCompactNumber(preset.silver)})</span>
                      </div>
                    ) : null}

                    {hasGold ? (
                      <div className="bg-[#EAB308]/10 border border-[#EAB308]/30 px-3 py-1.5 rounded-xl font-mono text-xs flex items-center gap-1.5 text-[#EAB308]">
                        <span className="text-[10px] uppercase font-bold text-[#EAB308]/70">GOLD:</span>
                        <span className="font-bold">{preset.gold?.toLocaleString()}</span>
                        <span className="text-[10px] text-[#EAB308]/80">({formatCompactNumber(preset.gold)})</span>
                      </div>
                    ) : null}

                    {hasXp ? (
                      <div className="bg-cyan-950/40 border border-cyan-800/40 px-3 py-1.5 rounded-xl font-mono text-xs flex items-center gap-1.5 text-cyan-400">
                        <span className="text-[10px] uppercase font-bold text-cyan-500">XP:</span>
                        <span className="font-bold">{preset.xp?.toLocaleString()}</span>
                        <span className="text-[10px] text-cyan-400">({formatCompactNumber(preset.xp)})</span>
                      </div>
                    ) : null}

                    {!hasSilver && !hasGold && !hasXp && (
                      <span className="text-xs font-mono text-white/30 italic">No currency amounts specified</span>
                    )}
                  </div>
                </div>

                {/* Actions Row */}
                <div className="flex items-center justify-between pt-3 border-t border-[#2e2e2e]/50 mt-2">
                  <span className="text-[10px] font-mono text-white/20">
                    {preset.created_at ? new Date(preset.created_at).toLocaleDateString() : 'System Default'}
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenEditForm(preset)}
                      className="p-2 bg-[#000000] hover:bg-[#1a1a1a] border border-[#2e2e2e] text-white/70 hover:text-[#EAB308] rounded-xl text-xs transition-all flex items-center gap-1"
                      title="Edit Preset"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span className="text-[10px] font-bold">Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(preset)}
                      className="p-2 bg-red-950/20 hover:bg-red-950/40 border border-red-800/30 text-red-400/70 hover:text-red-400 rounded-xl text-xs transition-all flex items-center gap-1"
                      title="Delete Preset"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Add/Edit Preset Form */}
      <AnimatePresence>
        {isFormOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#0d0d0d] border border-[#2e2e2e] rounded-2xl p-6 sm:p-8 w-full max-w-lg shadow-2xl relative"
            >
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="absolute top-4 right-4 p-2 text-white/40 hover:text-white bg-[#141414] hover:bg-[#222] border border-[#2e2e2e] rounded-lg transition-all"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 mb-6">
                <div className="p-3 bg-[#EAB308]/10 border border-[#EAB308]/30 rounded-xl">
                  {editingPreset ? <Edit3 className="w-5 h-5 text-[#EAB308]" /> : <Plus className="w-5 h-5 text-[#EAB308]" />}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white tracking-tight">
                    {editingPreset ? 'Edit Currency Preset' : 'Add New Currency Preset'}
                  </h3>
                  <p className="text-white/40 text-xs">Specify amounts for Silver, Gold, or XP.</p>
                </div>
              </div>

              <form onSubmit={handleSaveForm} className="space-y-5">
                {/* Name / Label */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[10px] uppercase font-mono font-bold tracking-widest text-[#EAB308]">
                      Preset Label / Name *
                    </label>
                    <button
                      type="button"
                      onClick={() => handleAutoGenerateName()}
                      className="text-[10px] font-mono text-[#EAB308] hover:underline flex items-center gap-1 cursor-pointer bg-[#EAB308]/10 px-2 py-0.5 rounded border border-[#EAB308]/30"
                    >
                      <Sparkles className="w-3 h-3 text-[#EAB308]" />
                      <span>Auto-Generate Label</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder='e.g., "1.6M Silver & 1,750 Gold" or "Starter Pack"'
                    className="w-full bg-[#000000] border border-[#2e2e2e] rounded-xl px-3.5 py-2.5 text-sm text-white font-sans outline-none focus:border-[#EAB308]"
                  />
                </div>

                {/* Currency Amounts Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Silver */}
                  <div>
                    <label className="block text-[10px] uppercase font-mono font-bold tracking-widest text-slate-400 mb-1.5">
                      SILVER
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={formSilver}
                      onChange={(e) => handleSilverChange(e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10)))}
                      placeholder="Optional"
                      className="w-full bg-[#000000] border border-[#2e2e2e] rounded-xl px-3 py-2 text-xs text-white font-mono outline-none focus:border-[#EAB308]"
                    />
                  </div>

                  {/* Gold */}
                  <div>
                    <label className="block text-[10px] uppercase font-mono font-bold tracking-widest text-[#EAB308] mb-1.5">
                      GOLD
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      value={formGold}
                      onChange={(e) => handleGoldChange(e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10)))}
                      placeholder="Optional"
                      className="w-full bg-[#000000] border border-[#2e2e2e] rounded-xl px-3 py-2 text-xs text-white font-mono outline-none focus:border-[#EAB308]"
                    />
                  </div>

                  {/* XP */}
                  <div>
                    <label className="block text-[10px] uppercase font-mono font-bold tracking-widest text-cyan-400 mb-1.5">
                      XP
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="500"
                      value={formXp}
                      onChange={(e) => handleXpChange(e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10)))}
                      placeholder="Optional"
                      className="w-full bg-[#000000] border border-[#2e2e2e] rounded-xl px-3 py-2 text-xs text-white font-mono outline-none focus:border-[#EAB308]"
                    />
                  </div>
                </div>

                {/* Status Toggle */}
                <div className="flex items-center justify-between bg-[#141414] border border-[#2e2e2e] p-3.5 rounded-xl">
                  <div>
                    <span className="block text-xs font-bold text-white">Preset Active Status</span>
                    <span className="block text-[10px] text-white/30">Enabled presets appear in the reseller Currency Editor modal.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFormIsActive(!formIsActive)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold font-mono transition-all cursor-pointer border ${
                      formIsActive
                        ? 'bg-[#EAB308]/15 border-[#EAB308]/40 text-[#EAB308]'
                        : 'bg-slate-900 border-slate-800 text-slate-500'
                    }`}
                  >
                    {formIsActive ? 'ENABLED' : 'DISABLED'}
                  </button>
                </div>

                <div className="flex gap-3 pt-3">
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(false)}
                    className="flex-1 py-3 bg-[#141414] hover:bg-[#1a1a1a] border border-[#2e2e2e] text-white/60 hover:text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={formSaving}
                    className="flex-1 py-3 bg-[#EAB308] hover:bg-[#ca9a06] text-black font-extrabold rounded-xl text-xs font-mono uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-[#EAB308]/10"
                  >
                    {formSaving ? <Loader2 className="w-4 h-4 animate-spin text-black" /> : <Save className="w-4 h-4 text-black" />}
                    <span>{editingPreset ? 'Update Preset' : 'Save Preset'}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deleteTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#0d0d0d] border border-red-900/40 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4"
            >
              <div className="flex items-center gap-3">
                <div className="p-3 bg-red-950/30 border border-red-800/40 rounded-xl text-red-500">
                  <Trash2 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Delete Currency Preset?</h3>
                  <p className="text-xs text-white/40">This action will remove "{deleteTarget.name}".</p>
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="flex-1 py-2.5 bg-[#141414] border border-[#2e2e2e] text-white/60 hover:text-white rounded-xl text-xs font-bold uppercase transition-all"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteConfirm}
                  disabled={deleting}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2"
                >
                  {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>Confirm Delete</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
