import React, { useState, useEffect } from 'react';
import {
  Users,
  UserPlus,
  Shield,
  CheckCircle2,
  XCircle,
  Edit2,
  Trash2,
  AlertTriangle,
  X,
  Search,
  RefreshCw,
  FileCheck,
  Crown,
  Monitor,
} from 'lucide-react';
import { StorageService } from '@/services/storage';
import { realtimeClient } from '@/services/realtimeClient';
import { authService } from '@/services/auth';
import { Button } from '@/components/common/Button';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import {
  Badge,
  EmptyState,
  FormField,
  Input,
  Modal,
  Panel,
  PanelHeader,
  Select,
  Table,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui';
import type { UserAccount, UserRole } from '@/types';

export const UserManagementPage: React.FC = () => {
  const currentUser = authService.getCurrentUser();
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [deleteConfirmUser, setDeleteConfirmUser] = useState<UserAccount | null>(null);

  // Form states
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formFullName, setFormFullName] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('receipt_officer');
  const [formIsActive, setFormIsActive] = useState(true);

  // Alerts
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const fetched = await StorageService.getUsers();
      setUsers(fetched);
    } catch (err) {
      console.error('Failed to load users:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
    return realtimeClient.subscribeMany(['users.updated', '__reconnected__'], () => {
      void loadUsers();
    });
  }, []);

  const openAddModal = () => {
    setFormUsername('');
    setFormPassword('');
    setFormFullName('');
    setFormRole('receipt_officer');
    setFormIsActive(true);
    setErrorMsg(null);
    setIsAddModalOpen(true);
  };

  const openEditModal = (user: UserAccount) => {
    setEditingUser(user);
    setFormUsername(user.username);
    setFormPassword(''); // blank unless changing
    setFormFullName(user.full_name);
    setFormRole(user.role);
    setFormIsActive(user.is_active);
    setErrorMsg(null);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!formUsername.trim() || !formPassword.trim() || !formFullName.trim()) {
      setErrorMsg('Please complete all required fields.');
      return;
    }

    try {
      await StorageService.createUser({
        username: formUsername.trim(),
        password: formPassword.trim(),
        full_name: formFullName.trim(),
        role: formRole,
        is_active: formIsActive,
      });

      setSuccessMsg(`User ${formUsername} created successfully.`);
      setIsAddModalOpen(false);
      await loadUsers();
    } catch (err: any) {
      console.error('Create user error:', err);
      setErrorMsg(err.message || 'Failed to create user account.');
    }
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setErrorMsg(null);

    try {
      await StorageService.updateUser(editingUser.id, {
        username: editingUser.username,
        full_name: formFullName.trim(),
        role: formRole,
        is_active: formIsActive,
        password: formPassword.trim() || undefined,
      });
      setSuccessMsg(`User account updated successfully.`);
      setEditingUser(null);
      await loadUsers();
    } catch (err: any) {
      console.error('Update user error:', err);
      setErrorMsg(err.message || 'Failed to update user account.');
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteConfirmUser) return;
    setErrorMsg(null);

    if (deleteConfirmUser.username === currentUser?.username) {
      setErrorMsg('You cannot delete your own active operator account.');
      setDeleteConfirmUser(null);
      return;
    }

    try {
      await StorageService.deleteUser(deleteConfirmUser.id);
      setSuccessMsg(`Account ${deleteConfirmUser.username} removed.`);
      setDeleteConfirmUser(null);
      await loadUsers();
    } catch (err: any) {
      console.error('Delete user error:', err);
      setErrorMsg(err.message || 'Failed to delete account.');
    }
  };

  // Filtered users
  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      u.username.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (u.full_name || u.fullName || '').toLowerCase().includes(searchQuery.toLowerCase());
    const matchesRole = roleFilter === 'ALL' || u.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  const getRoleBadge = (role: UserRole) => {
    switch (role) {
      case 'crm_operator':
        return (
          <Badge tone="gold">
            <Crown className="w-3 h-3" />
            CRM Operator
          </Badge>
        );
      case 'receipt_officer':
        return (
          <Badge tone="teal">
            <FileCheck className="w-3 h-3" />
            Receipt Officer
          </Badge>
        );
      case 'overview_viewer':
        return (
          <Badge tone="teal">
            <Monitor className="w-3 h-3" />
            Hasil Undian Board
          </Badge>
        );
      case 'SUPER_ADMIN':
        return (
          <Badge tone="gold">
            <Shield className="w-3 h-3" />
            Super Admin
          </Badge>
        );
    }
  };

  return (
    <div className="max-w-[1600px] mx-auto space-y-4">
      {/* Header and Add Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-[#F5F8FC] tracking-tight flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#20B8A0]" />
            <span>Staff Accounts &amp; Permissions</span>
          </h1>
          <p className="text-xs text-[#9BAFC2] mt-0.5">
            Manage authorized marathon crew accounts, credentials, and operational role permissions.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={openAddModal}
          leftIcon={<UserPlus className="w-3.5 h-3.5" />}
          data-testid="add-staff-account-btn"
        >
          Add Staff Account
        </Button>
      </div>

      {/* Alerts */}
      {errorMsg && (
        <div className="bg-red-500/10 border border-red-500/40 rounded-md px-3.5 py-2.5 flex items-center justify-between text-red-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <p className="text-xs">{errorMsg}</p>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="bg-[#007A53]/20 border border-[#007A53]/50 rounded-md px-3.5 py-2.5 flex items-center justify-between text-[#6EE7B7]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#20B8A0] shrink-0" />
            <p className="text-xs">{successMsg}</p>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-[#6EE7B7] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* User Table Panel */}
      <Panel>
        <PanelHeader
          title={`Staff Accounts (${filteredUsers.length})`}
          subtitle="Active CRM Operator, Calling Officer, and Receipt Officer accounts."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-60">
                <Input
                  placeholder="Search username or name..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  leftIcon={<Search className="w-3.5 h-3.5" />}
                />
              </div>
              <div className="w-40">
                <Select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  aria-label="Filter staff by account role"
                >
                  <option value="ALL">All Roles</option>
                  <option value="crm_operator">CRM Operator</option>
                  <option value="receipt_officer">Receipt Officer</option>
                  <option value="overview_viewer">Hasil Undian Board</option>
                </Select>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={loadUsers}
                title="Refresh Users"
                leftIcon={
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#20B8A0]' : ''}`} />
                }
              >
                Refresh
              </Button>
            </div>
          }
        />

        {filteredUsers.length === 0 ? (
          <EmptyState
            icon={<Users className="w-5 h-5" />}
            title="No user accounts found"
            description="Adjust your search filter or add a new staff account."
          />
        ) : (
          <TableWrapper className="border-0 rounded-none">
            <Table>
              <thead>
                <tr>
                  <Th>Username</Th>
                  <Th>Full Name</Th>
                  <Th>Assigned Role</Th>
                  <Th>Account Status</Th>
                  <Th>Last Login</Th>
                  <Th align="right">Actions</Th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => (
                  <tr
                    key={u.id}
                    className="border-b border-[#1B3654]/60 hover:bg-[#132F4C]/50 transition-colors"
                  >
                    <Td>
                      <span className="font-mono font-semibold text-[#F5F8FC]">
                        {u.username}
                      </span>
                      {u.username === currentUser?.username && (
                        <Badge tone="teal" className="ml-2">
                          You
                        </Badge>
                      )}
                    </Td>
                    <Td className="font-medium text-[#F5F8FC]">{u.full_name}</Td>
                    <Td>{getRoleBadge(u.role)}</Td>
                    <Td>
                      {u.is_active ? (
                        <Badge tone="green">
                          <CheckCircle2 className="w-3 h-3" /> Active
                        </Badge>
                      ) : (
                        <Badge tone="danger">
                          <XCircle className="w-3 h-3" /> Disabled
                        </Badge>
                      )}
                    </Td>
                    <Td className="font-mono text-xs text-[#9BAFC2]">
                      {u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'Never'}
                    </Td>
                    <Td align="right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => openEditModal(u)}
                          title="Edit Account"
                          leftIcon={<Edit2 className="w-3 h-3" />}
                        >
                          Edit
                        </Button>
                        {u.username !== currentUser?.username && (
                          <Button
                            variant="destructive"
                            size="xs"
                            onClick={() => setDeleteConfirmUser(u)}
                            title="Delete Account"
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        )}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrapper>
        )}
      </Panel>

      {/* Add User Modal */}
      <Modal
        open={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title="Create Staff Account"
        subtitle="Assign role and initial login credentials."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateUser} className="space-y-3.5">
          <FormField label="Username" required>
            <Input
              type="text"
              required
              placeholder="e.g. jdoe"
              value={formUsername}
              onChange={(e) => setFormUsername(e.target.value)}
            />
          </FormField>

          <FormField label="Full Name" required>
            <Input
              type="text"
              required
              placeholder="e.g. John Doe"
              value={formFullName}
              onChange={(e) => setFormFullName(e.target.value)}
            />
          </FormField>

          <FormField label="Initial Password" required>
            <Input
              type="password"
              required
              placeholder="Minimum 6 characters"
              value={formPassword}
              onChange={(e) => setFormPassword(e.target.value)}
            />
          </FormField>

          <FormField label="Account Role" required>
            <Select
              value={formRole}
              onChange={(e) => setFormRole(e.target.value as UserRole)}
            >
              <option value="receipt_officer">Prize Receipt Officer (Receipt Desk)</option>
              <option value="overview_viewer">Hasil Undian Board (Tabel Hasil Undian)</option>
              <option value="crm_operator">CRM Operator (Full Access)</option>
            </Select>
          </FormField>

          <label
            htmlFor="isActiveToggle"
            className="flex items-center gap-2 pt-1 text-xs font-medium text-[#F5F8FC] cursor-pointer"
          >
            <input
              type="checkbox"
              id="isActiveToggle"
              checked={formIsActive}
              onChange={(e) => setFormIsActive(e.target.checked)}
              className="w-4 h-4 rounded bg-[#071B32] border-[#1B3654] accent-[#20B8A0]"
            />
            <span>Account is Active and permitted to sign in</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1B3654]">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsAddModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Create Account
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit User Modal */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={editingUser ? `Edit Account: ${editingUser.username}` : 'Edit Account'}
        subtitle="Update staff details or reset password."
        maxWidthClass="max-w-md"
      >
        {editingUser && (
          <form onSubmit={handleUpdateUser} className="space-y-3.5">
            <FormField label="Full Name" required>
              <Input
                type="text"
                required
                value={formFullName}
                onChange={(e) => setFormFullName(e.target.value)}
              />
            </FormField>

            <FormField label="Reset Password (leave blank to keep current)">
              <Input
                type="password"
                placeholder="New password..."
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
              />
            </FormField>

            <FormField label="Role">
              <Select
                value={formRole}
                disabled={editingUser.username === currentUser?.username}
                onChange={(e) => setFormRole(e.target.value as UserRole)}
              >
                <option value="receipt_officer">Prize Receipt Officer</option>
                <option value="overview_viewer">Hasil Undian Board</option>
                <option value="crm_operator">CRM Operator</option>
              </Select>
            </FormField>

            <label
              htmlFor="isActiveEditToggle"
              className="flex items-center gap-2 pt-1 text-xs font-medium text-[#F5F8FC] cursor-pointer"
            >
              <input
                type="checkbox"
                id="isActiveEditToggle"
                disabled={editingUser.username === currentUser?.username}
                checked={formIsActive}
                onChange={(e) => setFormIsActive(e.target.checked)}
                className="w-4 h-4 rounded bg-[#071B32] border-[#1B3654] accent-[#20B8A0]"
              />
              <span>Account is Active</span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1B3654]">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setEditingUser(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm">
                Save Changes
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteConfirmUser)}
        title="Delete Staff Account?"
        description={
          deleteConfirmUser
            ? `Are you sure you want to permanently delete "${deleteConfirmUser.username}" (${deleteConfirmUser.full_name})? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete Account"
        variant="destructive"
        onConfirm={() => void handleDeleteUser()}
        onCancel={() => setDeleteConfirmUser(null)}
      />
    </div>
  );
};
