import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, Lock, User, ShieldCheck, AlertCircle } from 'lucide-react';
import { authService } from '@/services/auth';
import {
  ConnectionSettingsModal,
  ConnectionStatusPill,
} from '@/components/common/NetworkConnectionWidget';
import {
  StageBrandBackdrop,
} from '@/components/common/StageBrandBackdrop';
import type { OperatorRoute } from '@/types';

interface LoginPageProps {
  onLoginSuccess: (redirectRoute: OperatorRoute) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [connModalOpen, setConnModalOpen] = useState(false);

  // If already logged in, automatically redirect to the role's default dashboard
  useEffect(() => {
    const current = authService.getCurrentUser();
    if (current && !current.must_change_password) {
      onLoginSuccess(authService.resolveLandingRoute(current));
    }
  }, [onLoginSuccess]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (!cleanUser) {
      setErrorMsg('Please enter your username.');
      return;
    }
    if (!password) {
      setErrorMsg('Please enter your password.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      const user = await authService.login(cleanUser, password);
      const targetRoute = authService.resolveLandingRoute(user);
      onLoginSuccess(targetRoute);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid username or password. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-screen flex flex-col bg-[#002236] text-slate-100 relative overflow-hidden select-none">
      {/* Stage-identical BG_New.jpeg backdrop (includes CitraLand top-left, BCA top-right, and sponsor footer) */}
      <StageBrandBackdrop position="fixed" />

      {/* Main Centered Login Card */}
      <div className="flex-1 flex flex-col items-center justify-center p-4 relative z-10">
        <div className="w-full max-w-md">
          <div className="bg-[#05182C]/82 backdrop-blur-xl border border-[#20B8A0]/25 rounded-2xl p-7 sm:p-8 shadow-2xl shadow-black/60 relative overflow-hidden">
            {/* Top subtle brand strip */}
            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#005BAC] via-[#20B8A0] to-[#F5B942]" />

            {/* Header & Centered TITLE.png */}
            <div className="text-center mb-6 flex flex-col items-center">
              <img
                src="/assets/brand-welcome/TITLE.png"
                alt="BCA CitraLand Marathon 2026 - Grit, Growth, Glory"
                className="h-20 w-auto object-contain mb-2"
                draggable={false}
              />

              <h1 className="text-lg font-bold tracking-tight text-white uppercase font-sans">
                Grand Bib Draw
              </h1>
              <p className="text-[11px] text-[#9BAFC2] mt-0.5 uppercase tracking-wider font-mono">
                Official Marathon Portal 2026
              </p>
            </div>

          {/* Error Message Callout */}
          {errorMsg && (
            <div className="mb-6 p-3.5 bg-red-950/60 border border-red-500/40 rounded-xl flex items-start gap-3 text-red-200 text-sm animate-in fade-in slide-in-from-top-1">
              <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <div className="flex-1">{errorMsg}</div>
            </div>
          )}

          {/* Login Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                Username / ID
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username"
                  disabled={isLoading}
                  className="w-full pl-10 pr-4 py-2.5 bg-[#071322] border border-slate-700/80 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  disabled={isLoading}
                  className="w-full pl-10 pr-11 py-2.5 bg-[#071322] border border-slate-700/80 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-200 focus:outline-none"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-2 py-3 px-4 bg-gradient-to-r from-blue-600 hover:from-blue-500 to-blue-700 hover:to-blue-600 text-white font-semibold rounded-xl shadow-lg shadow-blue-900/30 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed text-sm"
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Authenticating...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4 text-emerald-300" />
                  <span>Secure Sign In</span>
                </>
              )}
            </button>
          </form>

          <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-400">Central Server (LAN):</span>
            <ConnectionStatusPill onClick={() => setConnModalOpen(true)} />
          </div>

          <ConnectionSettingsModal
            open={connModalOpen}
            onClose={() => setConnModalOpen(false)}
          />
        </div>

          {/* Footer info */}
          <div className="text-center mt-5 text-xs text-[#9BAFC2]/85">
            Official BCA × CitraLand Marathon 2026 Lucky Draw Portal • Protected System
          </div>
        </div>
      </div>
    </div>
  );
};
