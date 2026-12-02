import React, { useMemo, useState } from 'react';
import {
  Activity,
  Copy,
  Edit2,
  KeyRound,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/common/Button';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import {
  Badge,
  EmptyState,
  FormField,
  Input,
  Modal,
  Panel,
  PanelBody,
  PanelHeader,
  Select,
  Switch,
  Table,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui';
import { superAdminApi, type AdminUserSession } from '@/services/superAdminApi';
import type { AuditLog, UserAccount, UserRole } from '@/types';
import { FeedbackBanner, formatDateTime, ROLE_META, type FeedbackState } from './adminShared';

interface AdminUsersSectionProps {
  users: UserAccount[];
  activeSessions: AdminUserSession[];
  currentUserId: string;
  onChanged: () => Promise<void>;
}

const ALL_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'crm_operator',
  'receipt_officer',
  'overview_viewer',
];

export const AdminUsersSection: React.FC<AdminUsersSectionProps> = ({
  users,
  activeSessions,
  currentUserId,
  onChanged,
}) => {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [oneTimeSecret, setOneTimeSecret] = useState<{
    username: string;
    password: string;
  } | null>(null);

  // Create / Edit User modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [formUsername, setFormUsername] = useState('');
  const [formFullName, setFormFullName] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('crm_operator');
  const [formActive, setFormActive] = useState(true);
  const [formGenerateTemp, setFormGenerateTemp] = useState(true);
  const [formPassword, setFormPassword] = useState('');
  const [formForceRotation, setFormForceRotation] = useState(true);
  const [isSavingUser, setIsSavingUser] = useState(false);

  // Reset Password modal state
  const [resetUser, setResetUser] = useState<UserAccount | null>(null);
  const [resetGenerateTemp, setResetGenerateTemp] = useState(true);
  const [resetManualPassword, setResetManualPassword] = useState('');
  const [resetRequireChange, setResetRequireChange] = useState(true);
  const [resetRevokeSessions, setResetRevokeSessions] = useState(true);
  const [isResettingPwd, setIsResettingPwd] = useState(false);

  // Confirmations (Revoke / Delete)
  const [revokeTarget, setRevokeTarget] = useState<UserAccount | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserAccount | null>(null);
  const [isBusyConfirm, setIsBusyConfirm] = useState(false);

  // User Activity Logs modal
  const [activityTarget, setActivityTarget] = useState<UserAccount | null>(null);
  const [activityLogs, setActivityLogs] = useState<AuditLog[]>([]);
  const [isLoadingActivity, setIsLoadingActivity] = useState(false);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.full_name.toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter]);

  const activeSuperAdminCount = useMemo(
    () => users.filter((u) => u.role === 'SUPER_ADMIN' && u.is_active).length,
    [users]
  );

  const sessionsByUser = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of activeSessions) {
      counts.set(s.user_id, (counts.get(s.user_id) || 0) + 1);
    }
    return counts;
  }, [activeSessions]);

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback({ type: 'success', message: `${label} copied to clipboard.` });
    } catch {
      setFeedback({ type: 'error', message: `Clipboard permission denied while copying ${label}.` });
    }
  };

  const openCreateModal = () => {
    setEditingUser(null);
    setFormUsername('');
    setFormFullName('');
    setFormRole('crm_operator');
    setFormActive(true);
    setFormGenerateTemp(true);
    setFormPassword('');
    setFormForceRotation(true);
    setFormOpen(true);
  };

  const openEditModal = (user: UserAccount) => {
    setEditingUser(user);
    setFormUsername(user.username);
    setFormFullName(user.full_name);
    setFormRole(user.role);
    setFormActive(user.is_active);
    setFormGenerateTemp(false);
    setFormPassword('');
    setFormForceRotation(Boolean(user.must_change_password));
    setFormOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!formUsername.trim() || !formFullName.trim()) {
      setFeedback({ type: 'error', message: 'Username and Display Name are required.' });
      return;
    }
    if (!editingUser && !formGenerateTemp && formPassword.length < 8) {
      setFeedback({
        type: 'error',
        message: 'Custom password must be at least 8 characters or enable temp password generation.',
      });
      return;
    }

    setIsSavingUser(true);
    try {
      if (editingUser) {
        await superAdminApi.updateUser(editingUser.id, {
          username: formUsername.trim(),
          full_name: formFullName.trim(),
          role: formRole,
          is_active: formActive,
          password: formPassword.trim() ? formPassword : undefined,
          must_change_password: formForceRotation,
        });
        setFormOpen(false);
        setFeedback({ type: 'success', message: `Updated account "${formUsername.trim()}".` });
      } else {
        const res = await superAdminApi.createUser({
          username: formUsername.trim(),
          full_name: formFullName.trim(),
          role: formRole,
          is_active: formActive,
          generate_temp_password: formGenerateTemp,
          password: formGenerateTemp ? undefined : formPassword,
          must_change_password: formGenerateTemp ? true : formForceRotation,
        });
        setFormOpen(false);
        if (res.temporary_password) {
          setOneTimeSecret({
            username: res.user.username,
            password: res.temporary_password,
          });
        }
        setFeedback({
          type: 'success',
          message: `Created user "${res.user.username}" (${res.user.role}).`,
        });
      }
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save user account.',
      });
    } finally {
      setIsSavingUser(false);
    }
  };

  const openResetModal = (user: UserAccount) => {
    setResetUser(user);
    setResetGenerateTemp(true);
    setResetManualPassword('');
    setResetRequireChange(true);
    setResetRevokeSessions(true);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    if (!resetGenerateTemp && resetManualPassword.length < 8) {
      setFeedback({
        type: 'error',
        message: 'Manual password must be at least 8 characters.',
      });
      return;
    }

    setIsResettingPwd(true);
    try {
      const res = await superAdminApi.resetUserPassword(resetUser.id, {
        generate_temp_password: resetGenerateTemp,
        new_password: resetGenerateTemp ? undefined : resetManualPassword,
        require_change_on_login: resetRequireChange,
        revoke_sessions: resetRevokeSessions,
      });
      setResetUser(null);
      if (res.temporary_password) {
        setOneTimeSecret({
          username: res.user.username,
          password: res.temporary_password,
        });
      }
      setFeedback({
        type: 'success',
        message: `Password reset for "${res.user.username}".`,
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to reset user password.',
      });
    } finally {
      setIsResettingPwd(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setIsBusyConfirm(true);
    try {
      const res = await superAdminApi.revokeUserSessions(revokeTarget.id);
      setFeedback({
        type: 'success',
        message: `Revoked ${res.revoked_count} active session(s) for "${revokeTarget.username}".`,
      });
      setRevokeTarget(null);
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to revoke sessions.',
      });
    } finally {
      setIsBusyConfirm(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsBusyConfirm(true);
    try {
      await superAdminApi.deleteUser(deleteTarget.id);
      setFeedback({
        type: 'success',
        message: `Deleted account "${deleteTarget.username}".`,
      });
      setDeleteTarget(null);
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete account.',
      });
    } finally {
      setIsBusyConfirm(false);
    }
  };

  const openActivityLogs = async (user: UserAccount) => {
    setActivityTarget(user);
    setActivityLogs([]);
    setIsLoadingActivity(true);
    try {
      const logs = await superAdminApi.getUserActivity(user.id);
      setActivityLogs(logs);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load user activity logs.',
      });
    } finally {
      setIsLoadingActivity(false);
    }
  };

  return (
    <div className="space-y-4">
      <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {oneTimeSecret && (
        <div className="rounded-xl border border-amber-400/50 bg-amber-950/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4" />
              One-Time Temporary Password — Save Securely Now
            </div>
            <p className="text-xs text-amber-100">
              Account <span className="font-mono font-semibold">{oneTimeSecret.username}</span>{' '}
              must change this temporary password immediately after signing in. It will never be
              shown again or written to logs.
            </p>
            <div className="mt-1 inline-flex items-center gap-2 rounded bg-[#04101E] border border-amber-500/40 px-3 py-1.5 font-mono text-sm text-amber-200">
              {oneTimeSecret.password}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="warning"
              size="sm"
              leftIcon={<Copy className="w-3.5 h-3.5" />}
              onClick={() => void copyText(oneTimeSecret.password, 'Temporary password')}
            >
              Copy Password
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setOneTimeSecret(null)}>
              Dismiss
            </Button>
          </div>
        </div>
      )}

      <Panel>
        <PanelHeader
          title="User & Role Credential Management"
          subtitle="Argon2id credential lifecycle, RBAC role assignment, and session enforcement"
          action={
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={openCreateModal}
              data-testid="admin-create-user-btn"
            >
              Create User
            </Button>
          }
        />
        <PanelBody className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#8EA6BF] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search username, display name, or User ID..."
                className="pl-8"
              />
            </div>
            <div className="w-full sm:w-52">
              <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                <option value="ALL">All Roles ({users.length})</option>
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_META[r].label} ({r})
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {filteredUsers.length === 0 ? (
            <EmptyState
              title="No matching user accounts"
              description="Adjust your search filter or create a new user account."
            />
          ) : (
            <TableWrapper>
              <Table>
                <thead>
                  <tr>
                    <Th>User ID</Th>
                    <Th>Username</Th>
                    <Th>Display Name</Th>
                    <Th>Role</Th>
                    <Th>Status</Th>
                    <Th>Password State</Th>
                    <Th>Sessions</Th>
                    <Th>Last Login</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((user) => {
                    const roleMeta = ROLE_META[user.role] || { label: user.role, tone: 'neutral' };
                    const isSelf = user.id === currentUserId;
                    const isLastSuperAdmin =
                      user.role === 'SUPER_ADMIN' && user.is_active && activeSuperAdminCount <= 1;
                    const activeSessionCount = sessionsByUser.get(user.id) || 0;

                    return (
                      <tr key={user.id} className="border-t border-[#152D49]">
                        <Td className="font-mono text-[11px] text-[#9BAFC2]">
                          <button
                            type="button"
                            title={`Copy full ID: ${user.id}`}
                            onClick={() => void copyText(user.id, 'User ID')}
                            className="hover:text-[#F5F8FC] inline-flex items-center gap-1"
                          >
                            {user.id.slice(0, 8)}
                            <Copy className="w-3 h-3 opacity-60" />
                          </button>
                        </Td>
                        <Td className="text-xs font-semibold text-[#F5F8FC]">
                          {user.username}
                          {isSelf && (
                            <span className="ml-1.5 text-[10px] text-[#20B8A0] font-normal">
                              (You)
                            </span>
                          )}
                        </Td>
                        <Td className="text-xs text-[#D5E1EC]">{user.full_name}</Td>
                        <Td>
                          <Badge tone={roleMeta.tone}>{roleMeta.label}</Badge>
                        </Td>
                        <Td>
                          <Badge tone={user.is_active ? 'teal' : 'danger'}>
                            {user.is_active ? 'Active' : 'Inactive'}
                          </Badge>
                        </Td>
                        <Td>
                          <Badge tone={user.must_change_password ? 'gold' : 'neutral'}>
                            {user.must_change_password
                              ? 'Temp / Rotation Req.'
                              : user.password_status || 'Configured'}
                          </Badge>
                        </Td>
                        <Td className="font-mono text-xs text-[#9BAFC2]">{activeSessionCount}</Td>
                        <Td className="text-[11px] text-[#9BAFC2] whitespace-nowrap">
                          {formatDateTime(user.last_login_at)}
                        </Td>
                        <Td className="text-right">
                          <div className="inline-flex items-center gap-1 justify-end">
                            <Button
                              variant="tertiary"
                              size="xs"
                              onClick={() => openEditModal(user)}
                              title="Edit user"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="tertiary"
                              size="xs"
                              onClick={() => openResetModal(user)}
                              title="Reset password"
                            >
                              <KeyRound className="w-3.5 h-3.5 text-amber-300" />
                            </Button>
                            <Button
                              variant="tertiary"
                              size="xs"
                              onClick={() => setRevokeTarget(user)}
                              title="Revoke active sessions"
                            >
                              <LogOut className="w-3.5 h-3.5 text-sky-300" />
                            </Button>
                            <Button
                              variant="tertiary"
                              size="xs"
                              onClick={() => void openActivityLogs(user)}
                              title="View user activity"
                            >
                              <Activity className="w-3.5 h-3.5 text-[#20B8A0]" />
                            </Button>
                            <Button
                              variant="tertiary"
                              size="xs"
                              disabled={isSelf || isLastSuperAdmin}
                              onClick={() => setDeleteTarget(user)}
                              title={
                                isSelf
                                  ? 'Cannot delete current session account'
                                  : isLastSuperAdmin
                                    ? 'Cannot delete the last active SUPER_ADMIN'
                                    : 'Delete user'
                              }
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                            </Button>
                          </div>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrapper>
          )}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title="Active Authentication Sessions"
          subtitle={`${activeSessions.length} active bearer token session(s) stored in user_sessions`}
        />
        <PanelBody>
          {activeSessions.length === 0 ? (
            <EmptyState
              title="No active sessions recorded"
              description="Signed-in browser and desktop sessions appear here."
            />
          ) : (
            <TableWrapper>
              <Table>
                <thead>
                  <tr>
                    <Th>Username</Th>
                    <Th>Role</Th>
                    <Th>Client IP</Th>
                    <Th>Device</Th>
                    <Th>Issued</Th>
                    <Th>Expires</Th>
                    <Th>Last Seen</Th>
                  </tr>
                </thead>
                <tbody>
                  {activeSessions.map((session) => (
                    <tr key={session.id} className="border-t border-[#152D49]">
                      <Td className="text-xs font-medium text-[#F5F8FC]">{session.username}</Td>
                      <Td>
                        <Badge tone={ROLE_META[session.role]?.tone || 'neutral'}>
                          {session.role}
                        </Badge>
                      </Td>
                      <Td className="font-mono text-[11px] text-[#9BAFC2]">{session.ip}</Td>
                      <Td className="text-xs text-[#9BAFC2]">
                        {session.device_name || 'Web / Desktop'}
                      </Td>
                      <Td className="text-[11px] text-[#9BAFC2]">
                        {formatDateTime(session.issued_at)}
                      </Td>
                      <Td className="text-[11px] text-[#9BAFC2]">
                        {formatDateTime(session.expires_at)}
                      </Td>
                      <Td className="text-[11px] text-[#9BAFC2]">
                        {formatDateTime(session.last_seen_at)}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrapper>
          )}
        </PanelBody>
      </Panel>

      {/* Create / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingUser ? `Edit Account: ${editingUser.username}` : 'Create System User'}
        subtitle="Passwords are hashed server-side with Argon2id. No credentials are exposed in logs."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveUser} className="space-y-3.5">
          <FormField label="Username" htmlFor="admin-user-username" required>
            <Input
              id="admin-user-username"
              value={formUsername}
              onChange={(e) => setFormUsername(e.target.value)}
              placeholder="e.g. stage_supervisor"
              required
            />
          </FormField>

          <FormField label="Display Name" htmlFor="admin-user-fullname" required>
            <Input
              id="admin-user-fullname"
              value={formFullName}
              onChange={(e) => setFormFullName(e.target.value)}
              placeholder="Full name or desk title"
              required
            />
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Role" htmlFor="admin-user-role" required>
              <Select
                id="admin-user-role"
                value={formRole}
                onChange={(e) => setFormRole(e.target.value as UserRole)}
              >
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_META[r].label} ({r})
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField label="Account Status">
              <div className="h-9 px-3 rounded-md bg-[#091D35] border border-[#1B3654] flex items-center justify-between">
                <span className="text-xs text-[#D5E1EC]">
                  {formActive ? 'Active (Can Sign In)' : 'Deactivated'}
                </span>
                <Switch checked={formActive} onChange={setFormActive} />
              </div>
            </FormField>
          </div>

          {!editingUser && (
            <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[#F5F8FC]">
                  Generate CSPRNG Temporary Password
                </div>
                <div className="text-[11px] text-[#9BAFC2]">
                  Automatically creates a high-entropy temporary password and forces change on first
                  login.
                </div>
              </div>
              <Switch checked={formGenerateTemp} onChange={setFormGenerateTemp} />
            </div>
          )}

          {(editingUser || !formGenerateTemp) && (
            <FormField
              label={editingUser ? 'New Password (optional)' : 'Initial Password'}
              htmlFor="admin-user-password"
              hint={
                editingUser
                  ? 'Leave blank to keep existing password hash unchanged.'
                  : 'Minimum 8 characters.'
              }
            >
              <Input
                id="admin-user-password"
                type="password"
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                placeholder={editingUser ? 'Leave empty to keep unchanged' : 'Enter password'}
              />
            </FormField>
          )}

          <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[#F5F8FC]">
                Require Password Change on Login
              </div>
              <div className="text-[11px] text-[#9BAFC2]">
                Locks workspace access until the user sets their own private password.
              </div>
            </div>
            <Switch
              checked={!editingUser && formGenerateTemp ? true : formForceRotation}
              disabled={!editingUser && formGenerateTemp}
              onChange={setFormForceRotation}
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={isSavingUser}>
              {editingUser ? 'Save Account Changes' : 'Create User'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetUser)}
        onClose={() => setResetUser(null)}
        title={`Reset Password: ${resetUser?.username || ''}`}
        subtitle="Creates a temporary or replacement credential hashed with Argon2id."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleResetPassword} className="space-y-3.5">
          <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[#F5F8FC]">Generate Random Temp Password</div>
              <div className="text-[11px] text-[#9BAFC2]">
                Displays the generated password once after saving.
              </div>
            </div>
            <Switch checked={resetGenerateTemp} onChange={setResetGenerateTemp} />
          </div>

          {!resetGenerateTemp && (
            <FormField label="Custom Replacement Password" htmlFor="reset-manual-pwd" required>
              <Input
                id="reset-manual-pwd"
                type="password"
                value={resetManualPassword}
                onChange={(e) => setResetManualPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                required
              />
            </FormField>
          )}

          <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[#F5F8FC]">Force Rotation on Next Login</div>
              <div className="text-[11px] text-[#9BAFC2]">
                Requires user to replace this password immediately.
              </div>
            </div>
            <Switch checked={resetRequireChange} onChange={setResetRequireChange} />
          </div>

          <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[#F5F8FC]">Revoke Active Sessions</div>
              <div className="text-[11px] text-[#9BAFC2]">
                Immediately signs out all active bearer tokens for this user.
              </div>
            </div>
            <Switch checked={resetRevokeSessions} onChange={setResetRevokeSessions} />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResetUser(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="warning" isLoading={isResettingPwd}>
              Reset Password
            </Button>
          </div>
        </form>
      </Modal>

      {/* Revoke Sessions Confirm */}
      <ConfirmModal
        open={Boolean(revokeTarget)}
        title={`Revoke Sessions for "${revokeTarget?.username || ''}"?`}
        description="All existing API bearer tokens and active user_sessions rows for this account will be invalidated immediately. The user will have to sign in again."
        confirmLabel="Revoke All Sessions"
        variant="warning"
        isBusy={isBusyConfirm}
        onConfirm={() => void handleConfirmRevoke()}
        onCancel={() => setRevokeTarget(null)}
      />

      {/* Delete User Confirm */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete Account "${deleteTarget?.username || ''}"?`}
        description="This permanently removes the user account and revokes its sessions. Historical audit logs retain the actor username for accountability."
        confirmLabel="Delete Account"
        variant="destructive"
        isBusy={isBusyConfirm}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* User Activity Logs Modal */}
      <Modal
        open={Boolean(activityTarget)}
        onClose={() => setActivityTarget(null)}
        title={`User Activity Logs: ${activityTarget?.username || ''}`}
        subtitle={`Role: ${activityTarget?.role || ''}`}
        maxWidthClass="max-w-3xl"
      >
        {isLoadingActivity ? (
          <div className="py-10 text-center text-xs text-[#9BAFC2]">Loading activity history...</div>
        ) : activityLogs.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="w-6 h-6" />}
            title="No activity recorded for this account"
            description="Authentication, administrative, and operational actions performed by this user appear here."
          />
        ) : (
          <TableWrapper>
            <Table>
              <thead>
                <tr>
                  <Th>Time</Th>
                  <Th>Action</Th>
                  <Th>Result</Th>
                  <Th>IP</Th>
                  <Th>Details</Th>
                </tr>
              </thead>
              <tbody>
                {activityLogs.map((log) => (
                  <tr key={log.id} className="border-t border-[#152D49]">
                    <Td className="text-[11px] text-[#9BAFC2] whitespace-nowrap">
                      {formatDateTime(log.created_at)}
                    </Td>
                    <Td className="font-mono text-[11px] text-sky-300">{log.action}</Td>
                    <Td>
                      <Badge
                        tone={
                          log.result === 'denied'
                            ? 'danger'
                            : log.result === 'failed'
                              ? 'gold'
                              : 'teal'
                        }
                      >
                        {log.result || 'success'}
                      </Badge>
                    </Td>
                    <Td className="font-mono text-[11px] text-[#9BAFC2]">
                      {log.client_ip || '—'}
                    </Td>
                    <Td className="text-xs text-[#D5E1EC]">{log.details}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrapper>
        )}
      </Modal>
    </div>
  );
};
