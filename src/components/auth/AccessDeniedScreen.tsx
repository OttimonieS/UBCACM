import React from 'react';
import { ArrowLeft, LogOut, ShieldOff } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Panel, PanelBody } from '@/components/ui';
import type { UserAccount } from '@/types';

interface AccessDeniedScreenProps {
  currentUser: UserAccount;
  attemptedRoute: string;
  onReturnToWorkspace: () => void;
  onLogout: () => Promise<void> | void;
}

export const AccessDeniedScreen: React.FC<AccessDeniedScreenProps> = ({
  currentUser,
  attemptedRoute,
  onReturnToWorkspace,
  onLogout,
}) => {
  return (
    <div
      className="min-h-screen bg-[#04101E] text-[#F5F8FC] flex items-center justify-center p-6"
      data-testid="access-denied-screen"
    >
      <div className="w-full max-w-lg">
        <Panel className="border-rose-500/35 bg-[#071B32] shadow-2xl">
          <PanelBody className="p-6 space-y-5">
            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                <ShieldOff className="w-5 h-5 text-rose-400" />
              </div>
              <div className="space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-widest text-rose-400">
                  HTTP 403 — Restricted System Route
                </div>
                <h1 className="text-lg font-bold text-[#F5F8FC]">
                  Access Denied
                </h1>
                <p className="text-xs text-[#9BAFC2] leading-relaxed">
                  The route <span className="font-mono text-[#F5F8FC]">{attemptedRoute}</span>{' '}
                  requires an authenticated <span className="font-mono text-amber-300">SUPER_ADMIN</span>{' '}
                  account. Your current account ({currentUser.username} — role{' '}
                  <span className="font-mono text-[#F5F8FC]">{currentUser.role}</span>) does not have
                  system administrator privileges.
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-[#091D35] border border-[#1B3654] px-3.5 py-2.5 text-[11px] text-[#9BAFC2]">
              Unauthorized administrative route attempts are governed by server-side RBAC checks on all{' '}
              <span className="font-mono text-[#F5F8FC]">/api/admin/*</span> endpoints.
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <Button
                variant="secondary"
                size="md"
                leftIcon={<LogOut className="w-3.5 h-3.5" />}
                onClick={() => void onLogout()}
              >
                Sign Out
              </Button>
              <Button
                variant="primary"
                size="md"
                leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                onClick={onReturnToWorkspace}
                data-testid="return-to-workspace-btn"
              >
                Return to My Workspace
              </Button>
            </div>
          </PanelBody>
        </Panel>
      </div>
    </div>
  );
};
