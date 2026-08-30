import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertTriangle, Zap, X, ShieldAlert, Loader2 } from 'lucide-react';

export interface ConfirmDetailItem {
  label: string;
  value: string | number;
  highlight?: boolean;
}

interface ExecutionConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title?: string;
  toolName: string;
  targetEmail?: string;
  details?: ConfirmDetailItem[];
  loading?: boolean;
  warningText?: string;
}

export const ExecutionConfirmModal: React.FC<ExecutionConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title = "Confirm Execution Protocol",
  toolName,
  targetEmail,
  details = [],
  loading = false,
  warningText = "This action will directly modify resources and state on the synchronized target account. Please verify settings before proceeding."
}) => {
  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={loading ? undefined : onClose}
          className="absolute inset-0 bg-black/85 backdrop-blur-md"
        />

        {/* Modal Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.9, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.9, y: 15 }}
          className="relative w-full max-w-lg bg-[#0a0a0a] border border-[#EAB308]/40 rounded-2xl p-6 sm:p-7 shadow-[0_0_50px_rgba(234,179,8,0.15)] overflow-hidden"
          id="execution-confirm-modal"
        >
          {/* Subtle Top Ambient Glow Bar */}
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-[#EAB308] to-transparent" />

          {/* Close Button */}
          <button
            onClick={onClose}
            disabled={loading}
            className="absolute top-4 right-4 p-2 text-white/40 hover:text-white bg-[#141414] hover:bg-[#222] rounded-full transition-all cursor-pointer disabled:opacity-30"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Header Icon & Title */}
          <div className="flex items-start gap-4 mb-5">
            <div className="p-3 bg-[#EAB308]/10 border border-[#EAB308]/30 rounded-xl text-[#EAB308] shrink-0">
              <ShieldAlert className="w-7 h-7 text-[#EAB308]" />
            </div>
            <div className="pr-6">
              <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#EAB308] font-bold block mb-0.5">
                SECURITY VERIFICATION
              </span>
              <h2 className="text-xl font-bold text-white tracking-tight">{title}</h2>
              <p className="text-xs text-white/60 mt-1">
                You are about to execute <span className="text-[#EAB308] font-semibold">{toolName}</span>.
              </p>
            </div>
          </div>

          {/* Details Summary Box */}
          <div className="bg-[#121212] border border-[#262626] rounded-xl p-4 mb-5 space-y-2.5 font-mono text-xs">
            {targetEmail && (
              <div className="flex items-center justify-between pb-2 border-b border-white/5">
                <span className="text-white/40 uppercase tracking-wider text-[10px]">Target Account</span>
                <span className="text-white font-bold truncate max-w-[220px]">{targetEmail}</span>
              </div>
            )}

            {details.map((item, idx) => (
              <div key={idx} className="flex items-center justify-between">
                <span className="text-white/50">{item.label}</span>
                <span className={`font-bold ${item.highlight ? 'text-[#EAB308]' : 'text-white'}`}>
                  {item.value}
                </span>
              </div>
            ))}
          </div>

          {/* Warning Notice */}
          <div className="p-3.5 bg-amber-950/20 border border-amber-800/40 rounded-xl text-amber-300 text-xs flex items-start gap-2.5 mb-6">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#EAB308] mt-0.5" />
            <p className="text-[11px] leading-relaxed">{warningText}</p>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="flex-1 py-3 px-4 bg-[#181818] hover:bg-[#252525] border border-[#333] text-white/80 hover:text-white font-bold rounded-xl text-xs uppercase tracking-wider transition-all cursor-pointer disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={loading}
              className="flex-1 py-3 px-4 bg-[#EAB308] hover:bg-[#ca9a06] text-black font-extrabold rounded-xl text-xs uppercase tracking-wider transition-all shadow-[0_0_20px_rgba(234,179,8,0.25)] active:scale-98 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Executing...</span>
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4 fill-black" />
                  <span>Confirm & Execute</span>
                </>
              )}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default ExecutionConfirmModal;
