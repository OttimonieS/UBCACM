import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, LogOut, ShieldAlert } from 'lucide-react';
import { authService } from '@/services/auth';
import { Button } from '@/components/common/Button';
import {
  StageBrandBackdrop,
  StageBrandLogos,
} from '@/components/common/StageBrandBackdrop';
import { FormField, Input, Panel, PanelBody, PanelHeader } from '@/components/ui';
import type { UserAccount } from '@/types';

interface ForcePasswordChangeScreenProps {
  currentUser: UserAccount;
  onPasswordChanged: (updatedUser: UserAccount) => void;
  onLogout: () => Promise<void> | void;
}

function validatePasswordStrength(password: string): string | null {
  if (password.length < 10) {
    return 'New password must be at least 10 characters long.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'New password must include at least one uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'New password must include at least one lowercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'New password must include at least one number.';
  }
  return null;
}

export const ForcePasswordChangeScreen: React.FC<ForcePasswordChangeScreenProps> = ({
  currentUser,
  onPasswordChanged,
  onLogout,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!currentPassword) {
      setError('Enter your current or temporary password.');
      return;
    }

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      setError(strengthError);
      return;
    }

    if (newPassword === currentPassword) {
      setError('New password must be different from your temporary password.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Password confirmation does not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const updated = await authService.changeOwnPassword(currentPassword, newPassword);
      onPasswordChanged(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rotate password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setIsLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  const checks = [
    { label: 'At least 10 characters', ok: newPassword.length >= 10 },
    { label: 'Uppercase letter (A-Z)', ok: /[A-Z]/.test(newPassword) },
    { label: 'Lowercase letter (a-z)', ok: /[a-z]/.test(newPassword) },
    { label: 'Number (0-9)', ok: /[0-9]/.test(newPassword) },
    { label: 'Matches confirmation', ok: newPassword.length > 0 && newPassword === confirmPassword },
  ];

  return (
    <div className="relative min-h-screen bg-[#002236] text-[#F5F8FC] flex items-center justify-center p-6 overflow-hidden">
      <StageBrandBackdrop position="fixed" />
      <div className="relative z-10 w-full max-w-md space-y-4">
        <div className="flex justify-center">
          <StageBrandLogos size="sm" />
        </div>
        <Panel className="border-[#1F3F64] bg-[#05182C]/88 backdrop-blur-xl shadow-2xl">
          <PanelHeader
            title="Password Rotation Required"
            subtitle={`Account: ${currentUser.username} (${currentUser.role})`}
            action={
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[11px] font-semibold">
                <ShieldAlert className="w-3.5 h-3.5" />
                Action Required
              </span>
            }
          />
          <PanelBody className="space-y-4">
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-100 leading-relaxed">
              Your account is signed in with a temporary or administrator-reset password. You must
              set a new personal password before accessing any workspace or API actions. All older
              sessions will be invalidated automatically.
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2.5 text-xs text-rose-200 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <FormField label="Current / Temporary Password" htmlFor="pwd-rotate-current" required>
                <div className="relative">
                  <Input
                    id="pwd-rotate-current"
                    type={showCurrent ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Enter your temporary password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9BAFC2] hover:text-[#F5F8FC]"
                    aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                  >
                    {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </FormField>

              <FormField label="New Password" htmlFor="pwd-rotate-new" required>
                <div className="relative">
                  <Input
                    id="pwd-rotate-new"
                    type={showNew ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Create a strong private password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9BAFC2] hover:text-[#F5F8FC]"
                    aria-label={showNew ? 'Hide new password' : 'Show new password'}
                  >
                    {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </FormField>

              <FormField label="Confirm New Password" htmlFor="pwd-rotate-confirm" required>
                <Input
                  id="pwd-rotate-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                />
              </FormField>

              <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 grid grid-cols-1 gap-1.5">
                {checks.map((check) => (
                  <div
                    key={check.label}
                    className={`flex items-center gap-2 text-[11px] ${
                      check.ok ? 'text-emerald-300' : 'text-[#9BAFC2]'
                    }`}
                  >
                    <CheckCircle2
                      className={`w-3.5 h-3.5 shrink-0 ${
                        check.ok ? 'text-emerald-400' : 'text-[#395575]'
                      }`}
                    />
                    <span>{check.label}</span>
                  </div>
                ))}
              </div>

              <div className="pt-1 flex items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  isLoading={isLoggingOut}
                  leftIcon={<LogOut className="w-3.5 h-3.5" />}
                  onClick={handleSignOut}
                >
                  Sign Out
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  isLoading={isSubmitting}
                  leftIcon={<KeyRound className="w-3.5 h-3.5" />}
                  data-testid="submit-password-rotation"
                >
                  Save Password & Continue
                </Button>
              </div>
            </form>
          </PanelBody>
        </Panel>
      </div>
    </div>
  );
};
