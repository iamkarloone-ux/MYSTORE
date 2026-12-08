import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Car, Mail, Lock, Send, Loader2, ArrowLeft, Clock, CheckCircle2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';

const RegisterPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [telegramId, setTelegramId] = useState('');
  const [loading, setLoading] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { loginState } = useAuth();
  const { success: showSuccess, error: showError } = useNotification();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, telegram_id: telegramId }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed');

      if (data.pendingApproval || !data.token) {
        setIsPending(true);
        showSuccess("Registration successful! Your account is pending admin approval.", "Registration Received");
      } else {
        loginState(data.token, data.user);
        showSuccess(`Account ${email} has been established successfully.`, "Account Provisioned");
        navigate(data.user?.role === 'admin' ? '/admin' : '/reseller', { replace: true });
      }
    } catch (err: any) {
      setError(err.message);
      showError(err.message, "Registration Failure");
    } finally {
      setLoading(false);
    }
  };

  if (isPending) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#050505] px-4 font-sans text-[#e0e0e0]">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="w-full max-w-md bg-[#111] rounded-2xl shadow-2xl p-8 border border-[#1a1a1a] text-center"
        >
          <div className="w-16 h-16 bg-[#d4af37]/10 border border-[#d4af37]/30 rounded-full flex items-center justify-center mx-auto mb-4 shadow-xl">
            <Clock className="text-[#d4af37] w-8 h-8 animate-pulse" />
          </div>

          <h1 className="text-2xl font-serif italic text-white tracking-tight mb-2">Pending Admin Approval</h1>
          <p className="text-white/60 text-xs mb-6 leading-relaxed">
            Your account <strong className="text-white">{email}</strong> has been created successfully. An administrator must review and activate your account before you can log in.
          </p>

          <div className="p-4 bg-[#080808] border border-[#222] rounded-xl text-left text-xs space-y-2 mb-6">
            <div className="flex items-center gap-2 text-green-400 font-bold">
              <CheckCircle2 className="w-4 h-4" />
              <span>Registration Submitted</span>
            </div>
            <p className="text-white/40 pl-6 text-[11px]">
              Admin notification sent. Please check back later or contact your administrator.
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            <Link 
              to="/login"
              className="w-full inline-flex items-center justify-center gap-2 bg-[#d4af37] hover:bg-[#c4a030] text-black font-bold py-3 rounded-xl transition-all text-xs uppercase tracking-widest"
            >
              Return to Login
            </Link>
            <Link
              to="/"
              className="w-full inline-flex items-center justify-center gap-2 border border-[#222] hover:border-white/20 text-white/60 hover:text-white py-2.5 rounded-xl transition-all text-xs uppercase tracking-widest"
            >
              Back to Client Store
            </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center min-h-screen bg-[#050505] px-4 font-sans text-[#e0e0e0]">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-[#111] rounded-2xl shadow-2xl p-8 border border-[#1a1a1a]"
      >
        <div className="flex items-center justify-between mb-6">
          <Link to="/login" className="inline-flex items-center gap-2 text-white/40 hover:text-white text-xs transition-colors">
            <ArrowLeft className="w-3 h-3" />
            Back to Login
          </Link>
          <Link to="/" className="text-white/40 hover:text-[#d4af37] text-xs transition-colors">
            Client Store
          </Link>
        </div>

        <div className="flex flex-col items-center mb-8">
          <div className="w-16 h-16 bg-[#1a1a1a] border border-[#d4af37]/30 rounded-full flex items-center justify-center mb-4 shadow-xl">
            <Car className="text-[#d4af37] w-10 h-10" />
          </div>
          <h1 className="text-3xl font-serif italic text-white tracking-tight">Create Account</h1>
          <p className="text-white/40 mt-1 text-center text-xs uppercase tracking-widest">Reseller Registration</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="p-3 bg-red-900/20 border border-red-900/50 text-red-400 rounded-lg text-sm">
              {error}
            </div>
          )}
          
          <div>
            <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-bold">Email Address</label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-white/20 w-5 h-5" />
              <input 
                type="email" 
                required
                className="w-full pl-10 pr-4 py-3 bg-[#050505] border border-[#222] rounded-xl text-white outline-none focus:border-[#d4af37]/50 transition-all placeholder:text-white/10"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-bold">Password</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-white/20 w-5 h-5" />
              <input 
                type="password" 
                required
                className="w-full pl-10 pr-4 py-3 bg-[#050505] border border-[#222] rounded-xl text-white outline-none focus:border-[#d4af37]/50 transition-all placeholder:text-white/10"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-bold">Telegram ID (Optional)</label>
            <div className="relative">
              <Send className="absolute left-3 top-1/2 -translate-y-1/2 text-white/20 w-5 h-5" />
              <input 
                type="text"
                className="w-full pl-10 pr-4 py-3 bg-[#050505] border border-[#222] rounded-xl text-white outline-none focus:border-[#d4af37]/50 transition-all placeholder:text-white/10"
                placeholder="@username"
                value={telegramId}
                onChange={(e) => setTelegramId(e.target.value)}
              />
            </div>
          </div>

          <button 
            type="submit"
            disabled={loading}
            className="w-full bg-[#d4af37] disabled:bg-white/10 disabled:text-white/20 hover:bg-[#c4a030] text-black font-bold py-3 rounded-xl shadow-lg shadow-[#d4af37]/10 transition-all active:scale-95 text-xs uppercase tracking-widest flex items-center justify-center gap-2"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Register Account'}
          </button>
        </form>
      </motion.div>
    </div>
  );
};

export default RegisterPage;
