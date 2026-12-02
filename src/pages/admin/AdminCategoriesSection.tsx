import React, { useState } from 'react';
import { Edit2, Plus, Trash2 } from 'lucide-react';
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
  Textarea,
  Th,
} from '@/components/ui';
import { superAdminApi, type AdminCategory } from '@/services/superAdminApi';
import { FeedbackBanner, type FeedbackState } from './adminShared';

interface AdminCategoriesSectionProps {
  categories: AdminCategory[];
  onChanged: () => Promise<void>;
}

export const AdminCategoriesSection: React.FC<AdminCategoriesSectionProps> = ({
  categories,
  onChanged,
}) => {
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminCategory | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [displayOrder, setDisplayOrder] = useState(0);
  const [isActive, setIsActive] = useState(true);
  const [updateParticipants, setUpdateParticipants] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminCategory | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  const openCreateModal = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setDisplayOrder(categories.length + 1);
    setIsActive(true);
    setUpdateParticipants(true);
    setFormOpen(true);
  };

  const openEditModal = (cat: AdminCategory) => {
    setEditing(cat);
    setName(cat.name);
    setDescription(cat.description || '');
    setDisplayOrder(cat.display_order);
    setIsActive(cat.is_active);
    setUpdateParticipants(true);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFeedback({ type: 'error', message: 'Category name is required.' });
      return;
    }

    setIsSaving(true);
    try {
      if (editing) {
        await superAdminApi.updateCategory(editing.id, {
          name: name.trim(),
          description: description.trim(),
          display_order: Number(displayOrder) || 0,
          is_active: isActive,
          update_participants: updateParticipants,
        });
        setFeedback({ type: 'success', message: `Updated category "${name.trim()}".` });
      } else {
        await superAdminApi.createCategory({
          name: name.trim(),
          description: description.trim(),
          display_order: Number(displayOrder) || 0,
          is_active: isActive,
        });
        setFeedback({ type: 'success', message: `Created category "${name.trim()}".` });
      }
      setFormOpen(false);
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save category.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async (cat: AdminCategory) => {
    try {
      await superAdminApi.updateCategory(cat.id, {
        name: cat.name,
        description: cat.description || '',
        display_order: cat.display_order,
        is_active: !cat.is_active,
        update_participants: false,
      });
      setFeedback({
        type: 'success',
        message: `Category "${cat.name}" ${!cat.is_active ? 'enabled' : 'disabled'}.`,
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to toggle category status.',
      });
    }
  };

  const openDeleteModal = (cat: AdminCategory) => {
    setDeleteTarget(cat);
    const replacement = categories.find((c) => c.id !== cat.id);
    setReassignTargetId(replacement?.id || '');
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;

    if (deleteTarget.participant_count > 0 && !reassignTargetId) {
      setFeedback({
        type: 'error',
        message:
          'Select a destination category to safely reassign participants before deleting this division.',
      });
      return;
    }

    setIsDeleting(true);
    try {
      await superAdminApi.deleteCategory(
        deleteTarget.id,
        deleteTarget.participant_count > 0 ? reassignTargetId : undefined
      );
      setFeedback({
        type: 'success',
        message: `Deleted category "${deleteTarget.name}".`,
      });
      setDeleteTarget(null);
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete category.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <Panel>
        <PanelHeader
          title="Marathon Categories & Participant Divisions"
          subtitle="Safely manage race divisions, participant counts, renames, and deletion reassignment"
          action={
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={openCreateModal}
            >
              Add Category
            </Button>
          }
        />
        <PanelBody>
          {categories.length === 0 ? (
            <EmptyState
              title="No marathon categories found"
              description="Categories are synced from the participants table or created here."
            />
          ) : (
            <TableWrapper>
              <Table>
                <thead>
                  <tr>
                    <Th>Order</Th>
                    <Th>Category Name</Th>
                    <Th>Description</Th>
                    <Th>Status</Th>
                    <Th>Participants</Th>
                    <Th>Eligible</Th>
                    <Th>Draws / Winners</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((cat) => (
                    <tr key={cat.id} className="border-t border-[#152D49]">
                      <Td className="font-mono text-xs text-[#9BAFC2]">{cat.display_order}</Td>
                      <Td className="text-xs font-semibold text-[#F5F8FC]">{cat.name}</Td>
                      <Td className="text-xs text-[#9BAFC2] max-w-xs truncate">
                        {cat.description || '—'}
                      </Td>
                      <Td>
                        <Badge tone={cat.is_active ? 'teal' : 'neutral'}>
                          {cat.is_active ? 'Active' : 'Disabled'}
                        </Badge>
                      </Td>
                      <Td className="font-mono text-xs text-[#F5F8FC]">
                        {cat.participant_count.toLocaleString()}
                      </Td>
                      <Td className="font-mono text-xs text-[#5EEAD4]">
                        {cat.eligible_count.toLocaleString()}
                      </Td>
                      <Td className="font-mono text-xs text-[#9BAFC2]">
                        {cat.draw_count} ({cat.confirmed_winner_count} confirmed)
                      </Td>
                      <Td className="text-right">
                        <div className="inline-flex items-center gap-1 justify-end">
                          <Button
                            variant="tertiary"
                            size="xs"
                            onClick={() => void handleToggleStatus(cat)}
                          >
                            {cat.is_active ? 'Disable' : 'Enable'}
                          </Button>
                          <Button
                            variant="tertiary"
                            size="xs"
                            onClick={() => openEditModal(cat)}
                            title="Edit category"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="tertiary"
                            size="xs"
                            onClick={() => openDeleteModal(cat)}
                            title="Delete category"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                          </Button>
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrapper>
          )}
        </PanelBody>
      </Panel>

      {/* Create / Edit Category Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Category: ${editing.name}` : 'Create Category'}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          <FormField label="Category Name" htmlFor="admin-cat-name" required>
            <Input
              id="admin-cat-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. 21K Half Marathon"
              required
            />
          </FormField>

          <FormField label="Description" htmlFor="admin-cat-desc">
            <Textarea
              id="admin-cat-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional division notes"
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Display Order" htmlFor="admin-cat-order">
              <Input
                id="admin-cat-order"
                type="number"
                value={displayOrder}
                onChange={(e) => setDisplayOrder(Number(e.target.value) || 0)}
              />
            </FormField>

            <FormField label="Status">
              <div className="h-9 px-3 rounded-md bg-[#091D35] border border-[#1B3654] flex items-center justify-between">
                <span className="text-xs text-[#D5E1EC]">{isActive ? 'Active' : 'Disabled'}</span>
                <Switch checked={isActive} onChange={setIsActive} />
              </div>
            </FormField>
          </div>

          {editing && editing.name !== name.trim() && (
            <div className="rounded-lg bg-[#091D35] border border-amber-500/35 p-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-amber-200">
                  Update Linked Participant Categories
                </div>
                <div className="text-[11px] text-[#9BAFC2]">
                  Cascade rename from "{editing.name}" to "{name.trim()}" on existing participant
                  records (historical draw snapshots remain intact).
                </div>
              </div>
              <Switch checked={updateParticipants} onChange={setUpdateParticipants} />
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={isSaving}>
              {editing ? 'Save Changes' : 'Create Category'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Safe Delete / Reassign Category Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Delete Category "${deleteTarget?.name || ''}"`}
        subtitle="Safe division removal protecting active runner assignments"
        maxWidthClass="max-w-md"
      >
        {deleteTarget && (
          <form onSubmit={handleConfirmDelete} className="space-y-4">
            {deleteTarget.participant_count > 0 ? (
              <>
                <div className="rounded-lg border border-amber-500/35 bg-amber-950/30 p-3 text-xs text-amber-100 leading-relaxed">
                  <strong>{deleteTarget.participant_count.toLocaleString()}</strong> participant(s)
                  are currently registered in <strong>{deleteTarget.name}</strong>. Select a target
                  category below to reassign them cleanly before deletion.
                </div>
                <FormField label="Reassign Participants To" htmlFor="reassign-cat-select" required>
                  <Select
                    id="reassign-cat-select"
                    value={reassignTargetId}
                    onChange={(e) => setReassignTargetId(e.target.value)}
                    required
                  >
                    <option value="">Select destination category...</option>
                    {categories
                      .filter((c) => c.id !== deleteTarget.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.participant_count} runners)
                        </option>
                      ))}
                  </Select>
                </FormField>
              </>
            ) : (
              <p className="text-xs text-[#9BAFC2]">
                This category currently has 0 assigned participants and can be removed safely.
              </p>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" isLoading={isDeleting}>
                {deleteTarget.participant_count > 0 ? 'Reassign & Delete' : 'Delete Category'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
