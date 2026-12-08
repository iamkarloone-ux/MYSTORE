import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Car, Lock, Mail } from 'lucide-react';
import { motion } from 'motion/react';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const { user, login } = useAuth();
  const { success: showSuccess, error: showError } = useNotification();
  const navigate = useNavigate();

  useEffect(() => {
    if (user) {
      navigate(user.role === 'admin' ? '/admin' : '/reseller', { replace: true });
    }
  }, [user, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const loggedInUser = await login(email, password);
      showSuccess(`Authorized successfully as ${email}`, "Access Granted");
      navigate(loggedInUser.role === 'admin' ? '/admin' : '/reseller', { replace: true });
    } catch (err: any) {
      const errMsg = err.response?.data?.error || 'Login failed';
      setError(errMsg);
      showError(errMsg, "Authentication Error");
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen bg-[#050505] px-4 font-sans text-[#e0e0e0]">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-[#111] rounded-2xl shadow-2xl p-8 border border-[#1a1a1a]"
      >
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-white/40 hover:text-white text-xs mb-6 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Client Store
        </Link>

        <div className="flex flex-col items-center mb-8">
          <div className="w-16 h-16 bg-[#1a1a1a] border border-[#d4af37]/30 rounded-full flex items-center justify-center mb-4 shadow-xl">
            <Car className="text-[#d4af37] w-10 h-10" />
          </div>
          <h1 className="text-3xl font-serif italic text-white tracking-tight">CarX Street</h1>
          <p className="text-white/40 mt-1 text-center text-xs uppercase tracking-widest">Staff & Reseller Portal</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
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

          <button 
            type="submit"
            className="w-full bg-[#d4af37] hover:bg-[#c4a030] text-black font-bold py-3 rounded-xl shadow-lg shadow-[#d4af37]/10 transition-all active:scale-95 text-xs uppercase tracking-widest"
          >
            Initiate Session
          </button>
        </form>

        <div className="mt-8 pt-6 border-t border-[#1a1a1a] text-center">
          <p className="text-white/30 text-xs">
            Don't have an account?{' '}
            <Link to="/register" className="text-[#d4af37] hover:underline font-bold uppercase tracking-widest text-[10px]">
              Register Access
            </Link>
          </p>
        </div>
      </motion.div>
    </div>
  );
}
