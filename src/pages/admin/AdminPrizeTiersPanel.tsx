import React, { useMemo, useState } from 'react';
import { Edit2, Layers, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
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
import { superAdminApi } from '@/services/superAdminApi';
import type { PrizeTierDefinition, PrizeTierTone } from '@/types';
import { slugifyPrizeTierCode } from '@/utils/prizeTierCatalog';
import { FeedbackBanner, type FeedbackState } from './adminShared';

interface AdminPrizeTiersPanelProps {
  prizeTiers: PrizeTierDefinition[];
  onChanged: () => Promise<void>;
}

const TONE_OPTIONS: { value: PrizeTierTone; label: string }[] = [
  { value: 'gold', label: 'Gold (Premium / Grand)' },
  { value: 'blue', label: 'Blue (Main / Primary)' },
  { value: 'teal', label: 'Teal (Special / Highlight)' },
  { value: 'neutral', label: 'Neutral (Standard / Lucky)' },
];

export const AdminPrizeTiersPanel: React.FC<AdminPrizeTiersPanelProps> = ({
  prizeTiers,
  onChanged,
}) => {
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [busy, setBusy] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingTier, setEditingTier] = useState<PrizeTierDefinition | null>(null);
  const [label, setLabel] = useState('');
  const [code, setCode] = useState('');
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [badgeTone, setBadgeTone] = useState<PrizeTierTone>('neutral');
  const [description, setDescription] = useState('');
  const [displayOrder, setDisplayOrder] = useState<number>(10);
  const [isActive, setIsActive] = useState<boolean>(true);
  const [updatePrizesOnRename, setUpdatePrizesOnRename] = useState<boolean>(true);

  const [deleteTarget, setDeleteTarget] = useState<PrizeTierDefinition | null>(null);
  const [reassignTo, setReassignTo] = useState<string>('');

  const sortedTiers = useMemo(
    () =>
      [...prizeTiers].sort(
        (a, b) => a.display_order - b.display_order || a.label.localeCompare(b.label)
      ),
    [prizeTiers]
  );

  const openCreateModal = () => {
    const maxOrder = sortedTiers.reduce((acc, t) => Math.max(acc, t.display_order), 0);
    setEditingTier(null);
    setLabel('');
    setCode('');
    setCodeManuallyEdited(false);
    setBadgeTone('neutral');
    setDescription('');
    setDisplayOrder(maxOrder + 10);
    setIsActive(true);
    setUpdatePrizesOnRename(true);
    setFormOpen(true);
  };

  const openEditModal = (tier: PrizeTierDefinition) => {
    setEditingTier(tier);
    setLabel(tier.label);
    setCode(tier.code);
    setCodeManuallyEdited(true);
    setBadgeTone(tier.badge_tone);
    setDescription(tier.description || '');
    setDisplayOrder(tier.display_order);
    setIsActive(tier.is_active);
    setUpdatePrizesOnRename(true);
    setFormOpen(true);
  };

  const handleLabelChange = (value: string) => {
    setLabel(value);
    if (!editingTier && !codeManuallyEdited) {
      setCode(slugifyPrizeTierCode(value));
    }
  };

  const handleCodeChange = (value: string) => {
    setCodeManuallyEdited(true);
    setCode(slugifyPrizeTierCode(value));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedLabel = label.trim();
    const normalizedCode = slugifyPrizeTierCode(code || trimmedLabel);
    if (!trimmedLabel || !normalizedCode) {
      setFeedback({ type: 'error', message: 'Tier display name and code are required.' });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const payload = {
        label: trimmedLabel,
        code: normalizedCode,
        badge_tone: badgeTone,
        description: description.trim() || undefined,
        display_order: Number.isFinite(displayOrder) ? displayOrder : 10,
        is_active: isActive,
        update_prizes: editingTier && editingTier.code !== normalizedCode ? updatePrizesOnRename : undefined,
      };
      if (editingTier) {
        await superAdminApi.updatePrizeTier(editingTier.id, payload);
        setFeedback({ type: 'success', message: `Prize tier "${trimmedLabel}" updated.` });
      } else {
        await superAdminApi.createPrizeTier(payload);
        setFeedback({ type: 'success', message: `Prize tier "${trimmedLabel}" created.` });
      }
      setFormOpen(false);
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save prize tier.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (tier: PrizeTierDefinition) => {
    setBusy(true);
    setFeedback(null);
    try {
      await superAdminApi.updatePrizeTier(tier.id, {
        label: tier.label,
        code: tier.code,
        badge_tone: tier.badge_tone,
        description: tier.description || undefined,
        display_order: tier.display_order,
        is_active: !tier.is_active,
      });
      setFeedback({
        type: 'success',
        message: `Tier "${tier.label}" ${!tier.is_active ? 'enabled' : 'disabled'}.`,
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update tier status.',
      });
    } finally {
      setBusy(false);
    }
  };

  const openDeleteModal = (tier: PrizeTierDefinition) => {
    const replacement = sortedTiers.find((t) => t.id !== tier.id);
    setDeleteTarget(tier);
    setReassignTo(replacement?.id || '');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      const needsReassign = (deleteTarget.prize_count ?? 0) > 0;
      await superAdminApi.deletePrizeTier(
        deleteTarget.id,
        needsReassign ? reassignTo : undefined
      );
      setFeedback({
        type: 'success',
        message: needsReassign
          ? `Prize tier "${deleteTarget.label}" deleted and its prizes reassigned.`
          : `Prize tier "${deleteTarget.label}" deleted.`,
      });
      setDeleteTarget(null);
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete prize tier.',
      });
    } finally {
      setBusy(false);
    }
  };

  const replacementCandidates = useMemo(
    () => (deleteTarget ? sortedTiers.filter((t) => t.id !== deleteTarget.id) : []),
    [deleteTarget, sortedTiers]
  );

  const codeChanged = Boolean(editingTier && slugifyPrizeTierCode(code) !== editingTier.code);

  return (
    <>
      <Panel data-testid="prize-tiers-panel">
        <PanelHeader
          title={`Prize Tiers (${sortedTiers.length})`}
          subtitle="Create, edit, reorder, or safely remove prize tiers used across Admin, Operator, Receipt, and Stage views."
          action={
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={openCreateModal}
              data-testid="add-prize-tier-btn"
            >
              Add Prize Tier
            </Button>
          }
        />
        <PanelBody className="space-y-3">
          <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

          {sortedTiers.length === 0 ? (
            <EmptyState
              icon={<Layers className="w-5 h-5" />}
              title="No prize tiers configured"
              description="Add at least one prize tier before organizing prize inventory."
            />
          ) : (
            <TableWrapper>
              <Table>
                <thead>
                  <tr>
                    <Th>Tier Badge</Th>
                    <Th>Code</Th>
                    <Th>Order</Th>
                    <Th>Linked Prizes</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {sortedTiers.map((tier) => {
                    const count = tier.prize_count ?? 0;
                    const isLastTier = sortedTiers.length <= 1;
                    return (
                      <tr
                        key={tier.id}
                        className="border-t border-[#152D49]"
                        data-testid={`prize-tier-row-${tier.code}`}
                      >
                        <Td>
                          <div className="flex flex-col gap-1">
                            <div>
                              <Badge tone={tier.badge_tone}>{tier.label}</Badge>
                            </div>
                            {tier.description && (
                              <span className="text-[11px] text-[#9BAFC2]">{tier.description}</span>
                            )}
                          </div>
                        </Td>
                        <Td className="font-mono text-xs text-[#9BAFC2]">{tier.code}</Td>
                        <Td className="font-mono text-xs tabular-nums text-[#F5F8FC]">
                          {tier.display_order}
                        </Td>
                        <Td className="font-mono text-xs tabular-nums text-[#F5F8FC]">{count}</Td>
                        <Td>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleActive(tier)}
                            className="cursor-pointer disabled:opacity-50"
                            title="Toggle active visibility in prize forms"
                            data-testid={`toggle-prize-tier-${tier.code}`}
                          >
                            <Badge tone={tier.is_active ? 'teal' : 'neutral'}>
                              {tier.is_active ? 'Active' : 'Disabled'}
                            </Badge>
                          </button>
                        </Td>
                        <Td className="text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="tertiary"
                              size="xs"
                              leftIcon={<Edit2 className="w-3 h-3" />}
                              onClick={() => openEditModal(tier)}
                              disabled={busy}
                              data-testid={`edit-prize-tier-${tier.code}`}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="destructive"
                              size="xs"
                              leftIcon={<Trash2 className="w-3 h-3" />}
                              onClick={() => openDeleteModal(tier)}
                              disabled={busy || isLastTier}
                              title={
                                isLastTier
                                  ? 'At least one prize tier must remain'
                                  : `Delete tier ${tier.label}`
                              }
                              data-testid={`delete-prize-tier-${tier.code}`}
                            >
                              Delete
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

      <Modal
        open={formOpen}
        onClose={() => {
          if (!busy) setFormOpen(false);
        }}
        title={editingTier ? `Edit Prize Tier: ${editingTier.label}` : 'Add Prize Tier'}
        subtitle="Configure tier display label, identifier code, badge color, and sort priority."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Display Name" htmlFor="prize-tier-label" required>
              <Input
                id="prize-tier-label"
                value={label}
                onChange={(e) => handleLabelChange(e.target.value)}
                placeholder="e.g. VIP Doorprize"
                required
                data-testid="prize-tier-label-input"
              />
            </FormField>

            <FormField label="Tier Code" htmlFor="prize-tier-code" required>
              <Input
                id="prize-tier-code"
                value={code}
                onChange={(e) => handleCodeChange(e.target.value)}
                placeholder="e.g. vip_doorprize"
                required
                data-testid="prize-tier-code-input"
              />
            </FormField>

            <FormField label="Badge Color" htmlFor="prize-tier-tone" required>
              <Select
                id="prize-tier-tone"
                value={badgeTone}
                onChange={(e) => setBadgeTone(e.target.value as PrizeTierTone)}
                data-testid="prize-tier-tone-select"
              >
                {TONE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField label="Display Order" htmlFor="prize-tier-order" required>
              <Input
                id="prize-tier-order"
                type="number"
                value={displayOrder}
                onChange={(e) => setDisplayOrder(parseInt(e.target.value, 10) || 0)}
                required
                data-testid="prize-tier-order-input"
              />
            </FormField>
          </div>

          <FormField label="Description" htmlFor="prize-tier-desc">
            <Input
              id="prize-tier-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional guidance for operators (e.g. Top finisher doorprizes)"
              data-testid="prize-tier-desc-input"
            />
          </FormField>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1B3654] bg-[#071B32] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#9BAFC2]">Preview:</span>
              <Badge tone={badgeTone}>{label.trim() || 'Tier Badge'}</Badge>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-xs text-[#E2E8F0]">Active in prize forms</span>
              <Switch
                checked={isActive}
                onChange={setIsActive}
                aria-label="Active in prize forms"
                data-testid="prize-tier-active-switch"
              />
            </div>
          </div>

          {codeChanged && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 space-y-2">
              <p className="text-xs text-amber-200">
                Tier code changed from <span className="font-mono">{editingTier?.code}</span> to{' '}
                <span className="font-mono">{slugifyPrizeTierCode(code)}</span>.
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-amber-100">
                  Update existing prizes referencing the old tier code
                </span>
                <Switch
                  checked={updatePrizesOnRename}
                  onChange={setUpdatePrizesOnRename}
                  aria-label="Update existing prizes referencing the old tier code"
                  data-testid="prize-tier-cascade-switch"
                />
              </div>
            </div>
          )}

          {editingTier?.code === 'grand' && slugifyPrizeTierCode(code) !== 'grand' && (
            <p className="text-xs text-amber-300">
              Note: Stage Display&apos;s special Grand Prize reveal cue checks tier code{' '}
              <span className="font-mono">grand</span>.
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setFormOpen(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={busy}
              data-testid="save-prize-tier-btn"
            >
              {busy ? 'Saving...' : editingTier ? 'Save Changes' : 'Create Tier'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!busy) setDeleteTarget(null);
        }}
        title="Delete Prize Tier"
        subtitle="Safely remove a prize tier and reassign any linked prizes."
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#1B3654] bg-[#071B32] p-3 text-xs text-[#E2E8F0] space-y-1">
              <div>
                Tier:{' '}
                <span className="font-semibold text-[#F5F8FC]">{deleteTarget.label}</span>{' '}
                (<span className="font-mono text-[#9BAFC2]">{deleteTarget.code}</span>)
              </div>
              <div>
                Linked prizes:{' '}
                <span className="font-mono font-semibold text-amber-300">
                  {deleteTarget.prize_count ?? 0}
                </span>
              </div>
            </div>

            {replacementCandidates.length === 0 ? (
              <p className="text-xs text-red-300">
                Cannot delete the last remaining prize tier. Create another tier first.
              </p>
            ) : (deleteTarget.prize_count ?? 0) > 0 ? (
              <FormField
                label="Reassign Linked Prizes To"
                htmlFor="reassign-prize-tier"
                required
              >
                <Select
                  id="reassign-prize-tier"
                  value={reassignTo}
                  onChange={(e) => setReassignTo(e.target.value)}
                  data-testid="reassign-prize-tier-select"
                >
                  {replacementCandidates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} ({t.code})
                    </option>
                  ))}
                </Select>
              </FormField>
            ) : (
              <p className="text-xs text-[#9BAFC2]">
                No prizes currently reference this tier. Historical draw snapshots remain preserved.
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setDeleteTarget(null)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={handleConfirmDelete}
                disabled={
                  busy ||
                  replacementCandidates.length === 0 ||
                  ((deleteTarget.prize_count ?? 0) > 0 && !reassignTo)
                }
                data-testid="confirm-delete-prize-tier-btn"
              >
                {busy ? 'Deleting...' : 'Confirm Delete'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
};
