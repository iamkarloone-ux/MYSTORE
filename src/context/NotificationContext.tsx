import React, { createContext, useContext, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  message: string;
  type: ToastType;
  title?: string;
  duration?: number;
}

interface NotificationContextProps {
  showToast: (message: string, type?: ToastType, title?: string, duration?: number) => void;
  success: (message: string, title?: string, duration?: number) => void;
  error: (message: string, title?: string, duration?: number) => void;
  warn: (message: string, title?: string, duration?: number) => void;
  info: (message: string, title?: string, duration?: number) => void;
  removeToast: (id: string) => void;
}

const NotificationContext = createContext<NotificationContextProps | undefined>(undefined);

export const useNotification = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotification must be used within a NotificationProvider');
  }
  return context;
};

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((
    message: string,
    type: ToastType = 'info',
    title?: string,
    duration = 5000
  ) => {
    const id = Math.random().toString(36).substring(2, 9);
    
    // Set a default title if not provided
    let finalTitle = title;
    if (!finalTitle) {
      if (type === 'success') finalTitle = 'Success';
      else if (type === 'error') finalTitle = 'System Error';
      else if (type === 'warning') finalTitle = 'Warning';
      else finalTitle = 'Notification';
    }

    setToasts((prev) => [...prev, { id, message, type, title: finalTitle, duration }]);

    if (duration > 0) {
      setTimeout(() => {
        removeToast(id);
      }, duration);
    }
  }, [removeToast]);

  const success = useCallback((message: string, title?: string, duration?: number) => {
    showToast(message, 'success', title, duration);
  }, [showToast]);

  const error = useCallback((message: string, title?: string, duration?: number) => {
    showToast(message, 'error', title, duration);
  }, [showToast]);

  const warn = useCallback((message: string, title?: string, duration?: number) => {
    showToast(message, 'warning', title, duration);
  }, [showToast]);

  const info = useCallback((message: string, title?: string, duration?: number) => {
    showToast(message, 'info', title, duration);
  }, [showToast]);

  return (
    <NotificationContext.Provider value={{ showToast, success, error, warn, info, removeToast }}>
      {children}
      
      {/* Global Toast Container */}
      <div className="fixed top-5 right-5 z-[9999] flex flex-col gap-3.5 w-full max-w-sm pointer-events-none">
        <AnimatePresence mode="popLayout">
          {toasts.map((toast) => {
            // Stylings based on type
            let icon = <Info className="w-5 h-5 text-blue-400" />;
            let borderColor = 'border-[#222]';
            let bgAccent = 'bg-blue-500/10';
            let iconBg = 'bg-blue-950/20';
            let progressBarColor = 'bg-blue-500';

            if (toast.type === 'success') {
              icon = <CheckCircle2 className="w-5 h-5 text-[#d4af37]" />;
              borderColor = 'border-[#d4af37]/30';
              bgAccent = 'bg-[#d4af37]/5';
              iconBg = 'bg-[#d4af37]/10';
              progressBarColor = 'bg-[#d4af37]';
            } else if (toast.type === 'error') {
              icon = <AlertCircle className="w-5 h-5 text-red-500" />;
              borderColor = 'border-red-950';
              bgAccent = 'bg-red-950/10';
              iconBg = 'bg-red-950/30';
              progressBarColor = 'bg-red-600';
            } else if (toast.type === 'warning') {
              icon = <AlertTriangle className="w-5 h-5 text-amber-500" />;
              borderColor = 'border-amber-950';
              bgAccent = 'bg-amber-950/10';
              iconBg = 'bg-amber-950/30';
              progressBarColor = 'bg-amber-500';
            }

            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, y: -20, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.2 } }}
                transition={{ type: 'spring', stiffness: 350, damping: 25 }}
                className={`pointer-events-auto relative overflow-hidden w-full bg-[#0a0a0a] ${borderColor} border rounded-xl shadow-2xl ${bgAccent} backdrop-blur-md flex p-4 gap-3.5`}
              >
                {/* Icon Column */}
                <div className={`w-10 h-10 rounded-xl ${iconBg} flex items-center justify-center shrink-0 border border-white/5`}>
                  {icon}
                </div>

                {/* Content Column */}
                <div className="flex-1 space-y-1">
                  <h4 className="font-serif italic text-sm text-white/95 leading-none">
                    {toast.title}
                  </h4>
                  <p className="text-xs text-white/60 leading-relaxed font-sans">
                    {toast.message}
                  </p>
                </div>

                {/* Close Button */}
                <button
                  onClick={() => removeToast(toast.id)}
                  className="text-white/20 hover:text-white/60 hover:bg-white/5 p-1 rounded-lg shrink-0 transition-all self-start"
                >
                  <X className="w-4 h-4" />
                </button>

                {/* Toast Progress Indicator Bar */}
                {toast.duration && toast.duration > 0 && (
                  <motion.div 
                    initial={{ width: '100%' }}
                    animate={{ width: '0%' }}
                    transition={{ duration: toast.duration / 1000, ease: 'linear' }}
                    className={`absolute bottom-0 left-0 h-0.5 ${progressBarColor}`}
                  />
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </NotificationContext.Provider>
  );
};
