import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Search, Check, Info, Gauge, Zap, Cog, Activity, Loader2, AlertCircle } from 'lucide-react';

interface CarSpec {
  engine: string;
  body: string;
  transmission: string;
  suspension: string;
}

interface CarData {
  key: string;
  id: string;
  sourceCarId?: string | null;
  name: string;
  descId: string;
  thumbnail?: string | null;
  specs: CarSpec;
}

interface CarSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  cars: CarData[];
  onConfirm: (selectedKeys: string[]) => void;
  loading?: boolean;
}

const isFerrariF40BanRiskCar = (car: { descId?: string; key?: string; name?: string }) => {
  const norm = `${car.descId || ''} ${car.key || ''} ${car.name || ''}`
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  return norm.includes('ferrarif40') || norm.includes('ferrari40');
};

const CarSelectionModal: React.FC<CarSelectionModalProps> = ({ 
  isOpen, 
  onClose, 
  cars, 
  onConfirm,
  loading = false
}) => {
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [banRiskAccepted, setBanRiskAccepted] = useState(false);
  const [pendingBanRiskCar, setPendingBanRiskCar] = useState<CarData | null>(null);

  useEffect(() => {
    if (isOpen) {
      // Automatically exclude high ban-risk cars (ferrari40 / ferrarif40) from default selection
      setSelectedKeys(cars.filter(c => !isFerrariF40BanRiskCar(c)).map(c => c.key));
      setBanRiskAccepted(false);
      setPendingBanRiskCar(null);
    }
  }, [isOpen, cars]);

  const filteredCars = cars.filter((car) => {
    const q = searchQuery.toLowerCase();
    return (
      car.name.toLowerCase().includes(q) ||
      car.key.toLowerCase().includes(q) ||
      car.descId.toLowerCase().includes(q) ||
      String(car.id || '').toLowerCase().includes(q)
    );
  });

  const selectedBanRiskCars = useMemo(() => {
    return cars.filter(c => selectedKeys.includes(c.key) && isFerrariF40BanRiskCar(c));
  }, [cars, selectedKeys]);

  const toggleCar = (car: CarData) => {
    const isAlreadySelected = selectedKeys.includes(car.key);
    if (isAlreadySelected) {
      setSelectedKeys(prev => prev.filter(k => k !== car.key));
      return;
    }
    if (isFerrariF40BanRiskCar(car) && !banRiskAccepted) {
      setPendingBanRiskCar(car);
      return;
    }
    setSelectedKeys(prev => [...prev, car.key]);
  };

  const confirmAddBanRiskCar = () => {
    if (!pendingBanRiskCar) return;
    setBanRiskAccepted(true);
    setSelectedKeys(prev => prev.includes(pendingBanRiskCar.key) ? prev : [...prev, pendingBanRiskCar.key]);
    setPendingBanRiskCar(null);
  };

  const removeBanRiskCars = () => {
    const riskKeys = new Set(selectedBanRiskCars.map(c => c.key));
    setSelectedKeys(prev => prev.filter(k => !riskKeys.has(k)));
    setBanRiskAccepted(false);
    setPendingBanRiskCar(null);
  };

  const selectAll = () => setSelectedKeys(cars.filter(c => !isFerrariF40BanRiskCar(c)).map(c => c.key));
  const clearAll = () => {
    setSelectedKeys([]);
    setBanRiskAccepted(false);
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        {/* Backdrop */}
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        />

        {/* Modal */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.9, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.9, y: 20 }}
          className="relative w-full max-w-4xl h-[85vh] bg-[#0a0a0a] border border-white/10 rounded-2xl overflow-hidden flex flex-col shadow-2xl"
          id="car-selection-modal"
        >
          {/* Header */}
          <div className="p-6 border-b border-white/5 flex items-center justify-between bg-[#0f0f0f]">
            <div>
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <Zap className="w-5 h-5 text-[#d4af37]" />
                Select Vehicles to Inject
              </h2>
              <p className="text-xs text-white/40 mt-1">Choose the specific vehicles from the profile set you want to add to the target account.</p>
            </div>
            <button 
              onClick={onClose}
              className="p-2 hover:bg-white/5 rounded-full transition-colors text-white/40 hover:text-white"
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          {/* Controls */}
          <div className="p-4 bg-[#0d0d0d] border-b border-white/5 flex flex-col sm:flex-row gap-4 items-center justify-between">
            <div className="relative w-full sm:w-80">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/20" />
              <input 
                type="text"
                placeholder="Search by name or ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-black/40 border border-white/10 rounded-lg pl-10 pr-4 py-2 text-sm text-white focus:border-[#d4af37]/50 outline-none transition-all placeholder:text-white/20"
              />
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <button 
                onClick={selectAll}
                className="flex-1 sm:flex-none px-3 py-1.5 text-[10px] uppercase tracking-wider font-bold bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-white transition-all"
              >
                Select All (Safe)
              </button>
              <button 
                onClick={clearAll}
                className="flex-1 sm:flex-none px-3 py-1.5 text-[10px] uppercase tracking-wider font-bold bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-white/60 hover:text-white transition-all"
              >
                Clear
              </button>
              <div className="h-4 w-px bg-white/10 mx-1 hidden sm:block" />
              <div className="text-[10px] uppercase tracking-widest text-white/40 font-bold">
                Selected: <span className="text-[#d4af37]">{selectedKeys.length}</span> / {cars.length}
              </div>
            </div>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
            {loading ? (
              <div className="h-full flex flex-col items-center justify-center text-white/20">
                <Loader2 className="w-10 h-10 animate-spin text-[#d4af37] mb-4" />
                <span className="uppercase tracking-[0.2em] text-xs font-bold">Parsing Source Vault...</span>
              </div>
            ) : filteredCars.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-white/20 italic">
                <Search className="w-12 h-12 mb-4 opacity-10" />
                <p>No vehicles found matching your search.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredCars.map(car => {
                  const isSelected = selectedKeys.includes(car.key);
                  const isBanRisk = isFerrariF40BanRiskCar(car);
                  return (
                    <motion.button
                      key={car.key}
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.99 }}
                      onClick={() => toggleCar(car)}
                      className={`group relative flex items-start p-4 rounded-xl border transition-all text-left ${
                        isSelected 
                          ? isBanRisk
                            ? 'bg-red-950/30 border-red-500/60'
                            : 'bg-[#d4af37]/5 border-[#d4af37]/30' 
                          : isBanRisk
                          ? 'bg-red-950/15 border-red-900/50 hover:border-red-500/60'
                          : 'bg-white/[0.02] border-white/5 hover:border-white/10'
                      }`}
                    >
                      {/* Selection Badge */}
                      <div className={`absolute top-3 right-3 w-5 h-5 rounded-full border flex items-center justify-center transition-all ${
                        isSelected 
                          ? isBanRisk
                            ? 'bg-red-500 border-red-500 text-white scale-110'
                            : 'bg-[#d4af37] border-[#d4af37] text-black scale-110 shadow-[0_0_15px_rgba(212,175,55,0.3)]' 
                          : 'border-white/20 text-transparent'
                      }`}>
                        <Check className="w-3 h-3 stroke-[4]" />
                      </div>

                      {/* Thumbnail Container */}
                      <div className="w-20 h-20 rounded-lg bg-black/40 border border-white/5 flex items-center justify-center mr-4 shrink-0 overflow-hidden relative">
                        {car.thumbnail ? (
                          <img 
                            src={car.thumbnail} 
                            alt={car.name} 
                            className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <>
                            <Activity className="w-8 h-8 text-white/5 group-hover:scale-110 transition-transform" />
                            <div className="absolute inset-0 flex items-center justify-center text-[10px] font-mono text-white/10 break-all p-2 text-center leading-tight">
                              {car.descId}
                            </div>
                          </>
                        )}
                      </div>

                      {/* Info */}
                      <div className="flex-1 min-w-0 pr-6">
                        <div className="flex items-center gap-2">
                          <h3 className={`font-bold truncate transition-colors ${isSelected ? 'text-white' : 'text-white/70 group-hover:text-white'}`}>
                            {car.name}
                          </h3>
                          {isBanRisk && (
                            <span className="px-1.5 py-0.5 rounded bg-red-600/90 text-white text-[9px] font-bold uppercase tracking-wider shrink-0">
                              Ban Risk
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mb-2 font-mono text-[9px]">
                          <span className="bg-[#d4af37]/10 text-[#d4af37] px-1.5 py-0.5 rounded border border-[#d4af37]/20 font-bold">
                            ID #{car.id || car.key}
                          </span>
                          <span className="text-white/20 truncate">
                            {car.descId}
                          </span>
                        </div>
                        
                        {isBanRisk ? (
                          <p className="text-[10px] text-red-400 font-semibold leading-snug">
                            Warning: Injecting ferrari40 carries a high risk of account ban.
                          </p>
                        ) : (
                          /* Specs Grid */
                          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                            <div className="flex items-center gap-1.5">
                              <Gauge className="w-3 h-3 text-[#d4af37]/60" />
                              <span className="text-[9px] text-white/40 uppercase font-bold tracking-wider">Engine:</span>
                              <span className="text-[9px] text-white/80">{car.specs.engine}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Cog className="w-3 h-3 text-[#d4af37]/60" />
                              <span className="text-[9px] text-white/40 uppercase font-bold tracking-wider">Trans:</span>
                              <span className="text-[9px] text-white/80">{car.specs.transmission}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Activity className="w-3 h-3 text-[#d4af37]/60" />
                              <span className="text-[9px] text-white/40 uppercase font-bold tracking-wider">Susp:</span>
                              <span className="text-[9px] text-white/80">{car.specs.suspension}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Info className="w-3 h-3 text-[#d4af37]/60" />
                              <span className="text-[9px] text-white/40 uppercase font-bold tracking-wider">Body:</span>
                              <span className="text-[9px] text-white/80">{car.specs.body}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Ban-Risk Guard Banner */}
          {selectedBanRiskCars.length > 0 && (
            <div className="px-6 py-3 bg-red-950/60 border-t border-red-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-bold text-red-300 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                  <span>Ban Risk Guard — Ferrari F40 (ferrari40) Selected</span>
                </p>
                <label className="inline-flex items-center gap-2 text-xs text-white cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={banRiskAccepted}
                    onChange={(e) => setBanRiskAccepted(e.target.checked)}
                    className="accent-red-500 w-3.5 h-3.5 rounded cursor-pointer"
                  />
                  <span>I understand injecting Ferrari F40 (ferrari40) carries a ban risk and want to proceed</span>
                </label>
              </div>
              <button
                type="button"
                onClick={removeBanRiskCars}
                className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-400/50 text-xs font-bold text-red-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Remove Ferrari F40 (Safe)
              </button>
            </div>
          )}

          {/* Footer */}
          <div className="p-6 bg-[#0f0f0f] border-t border-white/5 flex items-center justify-between">
            <button 
              onClick={onClose}
              className="px-6 py-2.5 rounded-xl text-sm font-bold text-white/60 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button 
              onClick={() => onConfirm(selectedKeys)}
              disabled={selectedKeys.length === 0 || (selectedBanRiskCars.length > 0 && !banRiskAccepted)}
              className="px-8 py-2.5 bg-[#d4af37] hover:bg-[#c5a02e] disabled:opacity-50 disabled:cursor-not-allowed text-black font-bold rounded-xl text-sm transition-all shadow-[0_0_20px_rgba(212,175,55,0.2)] flex items-center gap-2"
            >
              Inject {selectedKeys.length} Vehicles
              <Zap className="w-4 h-4 fill-current" />
            </button>
          </div>

          {/* Immediate Guard Confirmation Dialog */}
          {pendingBanRiskCar && (
            <div
              className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
              onClick={() => setPendingBanRiskCar(null)}
            >
              <div
                className="w-full max-w-md bg-[#131114] border border-red-500/60 rounded-2xl p-6 space-y-4 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/40 flex items-center justify-center shrink-0">
                    <AlertCircle className="w-5 h-5 text-red-400" />
                  </div>
                  <div>
                    <p className="text-[11px] font-mono uppercase tracking-wider text-red-400 font-semibold">
                      Account Safety Guard
                    </p>
                    <h4 className="text-base font-bold text-white mt-0.5">
                      Ban Risk Warning: {pendingBanRiskCar.name}
                    </h4>
                  </div>
                </div>

                <p className="text-xs text-zinc-300 leading-relaxed">
                  Injecting <strong className="text-white">{pendingBanRiskCar.name}</strong> (
                  <span className="font-mono text-red-300">{pendingBanRiskCar.descId}</span>) into a CarX Street 1.25.0 account carries a high risk of triggering an anti-cheat ban.
                </p>

                <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPendingBanRiskCar(null)}
                    className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold transition-colors cursor-pointer"
                  >
                    Keep Account Safe (Skip Car)
                  </button>
                  <button
                    type="button"
                    onClick={confirmAddBanRiskCar}
                    className="px-4 py-2 rounded-lg bg-red-950/80 hover:bg-red-900/80 border border-red-500/60 text-red-200 text-xs font-bold transition-colors cursor-pointer"
                  >
                    I Accept Ban Risk — Add Car
                  </button>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default CarSelectionModal;
