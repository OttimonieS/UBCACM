import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit2,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserX,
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
import { ImportExportService, type ParseResult } from '@/services/importExport';
import { superAdminApi, type AdminCategory } from '@/services/superAdminApi';
import type { ParticipantStats } from '@/services/storage';
import type { EligibilityStatus, Participant } from '@/types';
import { FeedbackBanner, formatDateTime, type FeedbackState } from './adminShared';

interface AdminParticipantsSectionProps {
  categories: AdminCategory[];
  onChanged: () => Promise<void>;
}

const ELIGIBILITY_TONE: Record<EligibilityStatus, 'teal' | 'neutral' | 'gold'> = {
  eligible: 'teal',
  ineligible: 'neutral',
  disqualified: 'gold',
};

export const AdminParticipantsSection: React.FC<AdminParticipantsSectionProps> = ({
  categories,
  onChanged,
}) => {
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [stats, setStats] = useState<ParticipantStats>({
    total: 0,
    eligible: 0,
    disqualified: 0,
    ineligible: 0,
    winners_count: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [eligibilityFilter, setEligibilityFilter] = useState('ALL');
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  // Create / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Participant | null>(null);
  const [bibNumber, setBibNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [category, setCategory] = useState('');
  const [eligibility, setEligibility] = useState<EligibilityStatus>('eligible');
  const [isSaving, setIsSaving] = useState(false);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<Participant | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Batch Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [parsedResult, setParsedResult] = useState<ParseResult | null>(null);
  const [onDuplicateUpdate, setOnDuplicateUpdate] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  const loadParticipants = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await superAdminApi.getParticipants({
        search: search.trim() || undefined,
        category: categoryFilter,
        eligibility: eligibilityFilter,
        limit: 500,
      });
      setParticipants(res.participants);
      setStats(res.stats);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load participants.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [search, categoryFilter, eligibilityFilter]);

  useEffect(() => {
    void loadParticipants();
  }, [loadParticipants]);

  const availableCategoryNames = Array.from(
    new Set([
      ...categories.map((c) => c.name),
      ...participants.map((p) => p.category),
    ])
  ).filter(Boolean);

  const openCreateModal = () => {
    setEditing(null);
    setBibNumber('');
    setFullName('');
    setCategory(availableCategoryNames[0] || '10K Challenge');
    setEligibility('eligible');
    setFormOpen(true);
  };

  const openEditModal = (p: Participant) => {
    setEditing(p);
    setBibNumber(p.bib_number);
    setFullName(p.full_name);
    setCategory(p.category);
    setEligibility(p.eligibility_status);
    setFormOpen(true);
  };

  const handleSaveParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bibNumber.trim() || !fullName.trim() || !category.trim()) {
      setFeedback({ type: 'error', message: 'Bib number, full name, and category are required.' });
      return;
    }

    setIsSaving(true);
    try {
      if (editing) {
        await superAdminApi.updateParticipant(editing.id, {
          bib_number: bibNumber.trim(),
          full_name: fullName.trim(),
          category: category.trim(),
          eligibility_status: eligibility,
        });
        setFeedback({ type: 'success', message: `Updated participant #${bibNumber.trim()}.` });
      } else {
        await superAdminApi.createParticipant({
          bib_number: bibNumber.trim(),
          full_name: fullName.trim(),
          category: category.trim(),
          eligibility_status: eligibility,
        });
        setFeedback({ type: 'success', message: `Registered participant #${bibNumber.trim()}.` });
      }
      setFormOpen(false);
      await loadParticipants();
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save participant.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleEligibility = async (p: Participant) => {
    const nextStatus: EligibilityStatus =
      p.eligibility_status === 'eligible' ? 'ineligible' : 'eligible';
    try {
      await superAdminApi.setParticipantEligibility(p.id, nextStatus);
      setFeedback({
        type: 'success',
        message: `Participant #${p.bib_number} set to ${nextStatus}.`,
      });
      await loadParticipants();
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update participant eligibility.',
      });
    }
  };

  const handleDeleteParticipant = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await superAdminApi.deleteParticipant(deleteTarget.id);
      setFeedback({
        type: 'success',
        message: `Removed participant #${deleteTarget.bib_number}.`,
      });
      setDeleteTarget(null);
      await loadParticipants();
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete participant.',
      });
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleImportFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const existingBibs = new Set(participants.map((p) => p.bib_number));
      const res = await ImportExportService.parseFile(file, existingBibs);
      setParsedResult(res);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to parse import file.',
      });
    }
  };

  const handleCommitImport = async () => {
    if (!parsedResult) return;
    const rowsToSend = onDuplicateUpdate
      ? [
          ...parsedResult.validRows.map((r) => r.data),
          ...parsedResult.invalidRows.filter((r) => r.isExistingDuplicate).map((r) => r.data),
        ]
      : parsedResult.validRows.map((r) => r.data);

    if (rowsToSend.length === 0) {
      setFeedback({ type: 'error', message: 'No eligible rows available to import.' });
      return;
    }

    setIsImporting(true);
    try {
      const result = await superAdminApi.batchImportParticipants(rowsToSend, onDuplicateUpdate);
      setImportOpen(false);
      setParsedResult(null);
      setFeedback({
        type: 'success',
        message: `Import complete: ${result.imported_count} inserted, ${result.updated_count} updated, ${result.skipped_count} skipped.`,
      });
      await loadParticipants();
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Batch import failed.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#1B3654] bg-[#071B32] p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[#9BAFC2]">Total Runners</div>
          <div className="text-xl font-bold text-[#F5F8FC] mt-1">{stats.total.toLocaleString()}</div>
        </div>
        <div className="rounded-xl border border-[#1B3654] bg-[#071B32] p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[#9BAFC2]">Eligible Pool</div>
          <div className="text-xl font-bold text-[#5EEAD4] mt-1">
            {stats.eligible.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-[#1B3654] bg-[#071B32] p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[#9BAFC2]">
            Won / Disqualified
          </div>
          <div className="text-xl font-bold text-amber-300 mt-1">
            {stats.disqualified.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-[#1B3654] bg-[#071B32] p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[#9BAFC2]">Inactive</div>
          <div className="text-xl font-bold text-[#9BAFC2] mt-1">
            {stats.ineligible.toLocaleString()}
          </div>
        </div>
      </div>

      <Panel>
        <PanelHeader
          title="Participant Registry & Eligibility Control"
          subtitle="Leading-zero Bib numbers preserved strictly as strings; winner records are protected against unsafe deletion"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Upload className="w-3.5 h-3.5" />}
                onClick={() => {
                  setParsedResult(null);
                  setImportOpen(true);
                }}
              >
                Import CSV/XLSX
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Download className="w-3.5 h-3.5" />}
                onClick={() => ImportExportService.exportParticipantsCsv(participants)}
              >
                Export CSV
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Download className="w-3.5 h-3.5" />}
                onClick={() => ImportExportService.exportParticipantsExcel(participants)}
              >
                Export XLSX
              </Button>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={openCreateModal}
              >
                Add Participant
              </Button>
            </div>
          }
        />
        <PanelBody className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8EA6BF] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Bib number or runner name..."
                className="pl-8"
              />
            </div>
            <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="ALL">All Categories</option>
              {availableCategoryNames.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </Select>
            <Select
              value={eligibilityFilter}
              onChange={(e) => setEligibilityFilter(e.target.value)}
            >
              <option value="ALL">All Eligibility States</option>
              <option value="eligible">Eligible</option>
              <option value="disqualified">Disqualified / Won</option>
              <option value="ineligible">Inactive / Ineligible</option>
            </Select>
          </div>

          {isLoading ? (
            <div className="py-10 text-center text-xs text-[#9BAFC2]">Loading participants...</div>
          ) : participants.length === 0 ? (
            <EmptyState
              title="No matching participants"
              description="Adjust your filters or import runners via CSV/XLSX."
            />
          ) : (
            <TableWrapper>
              <Table>
                <thead>
                  <tr>
                    <Th>Bib Number</Th>
                    <Th>Full Name</Th>
                    <Th>Category</Th>
                    <Th>Eligibility Status</Th>
                    <Th>Updated At</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {participants.map((p) => (
                    <tr key={p.id} className="border-t border-[#152D49]">
                      <Td className="font-mono text-xs font-bold text-amber-300">
                        {p.bib_number}
                      </Td>
                      <Td className="text-xs font-medium text-[#F5F8FC]">{p.full_name}</Td>
                      <Td>
                        <Badge tone="blue">{p.category}</Badge>
                      </Td>
                      <Td>
                        <Badge tone={ELIGIBILITY_TONE[p.eligibility_status] || 'neutral'}>
                          {p.eligibility_status}
                        </Badge>
                      </Td>
                      <Td className="text-[11px] text-[#9BAFC2]">
                        {formatDateTime(p.updated_at)}
                      </Td>
                      <Td className="text-right">
                        <div className="inline-flex items-center gap-1 justify-end">
                          <Button
                            variant="tertiary"
                            size="xs"
                            disabled={p.eligibility_status === 'disqualified'}
                            onClick={() => void handleToggleEligibility(p)}
                            title={
                              p.eligibility_status === 'eligible'
                                ? 'Deactivate runner'
                                : 'Activate runner'
                            }
                          >
                            {p.eligibility_status === 'eligible' ? (
                              <UserX className="w-3.5 h-3.5 text-amber-300" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5 text-[#5EEAD4]" />
                            )}
                          </Button>
                          <Button
                            variant="tertiary"
                            size="xs"
                            onClick={() => openEditModal(p)}
                            title="Edit participant"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="tertiary"
                            size="xs"
                            onClick={() => setDeleteTarget(p)}
                            title="Delete participant"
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

      {/* Add / Edit Participant Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Participant #${editing.bib_number}` : 'Add Participant'}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveParticipant} className="space-y-3.5">
          <FormField
            label="Bib Number"
            htmlFor="admin-p-bib"
            hint="Exactly preserved as entered (e.g. 000969)."
            required
          >
            <Input
              id="admin-p-bib"
              value={bibNumber}
              onChange={(e) => setBibNumber(e.target.value)}
              placeholder="e.g. 001024"
              required
            />
          </FormField>

          <FormField label="Full Name" htmlFor="admin-p-name" required>
            <Input
              id="admin-p-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Runner full name"
              required
            />
          </FormField>

          <FormField label="Category" htmlFor="admin-p-category" required>
            <Select
              id="admin-p-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {availableCategoryNames.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
              {!availableCategoryNames.includes(category) && category && (
                <option value={category}>{category}</option>
              )}
            </Select>
          </FormField>

          <FormField label="Eligibility Status" htmlFor="admin-p-status">
            <Select
              id="admin-p-status"
              value={eligibility}
              onChange={(e) => setEligibility(e.target.value as EligibilityStatus)}
            >
              <option value="eligible">eligible</option>
              <option value="ineligible">ineligible</option>
              <option value="disqualified">disqualified</option>
            </Select>
          </FormField>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={isSaving}>
              {editing ? 'Save Changes' : 'Create Participant'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Batch Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Batch Import Participants (CSV / XLSX)"
        subtitle="Automatically preserves leading-zero Bib strings and registers missing categories"
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <FormField label="Select .csv or .xlsx File" htmlFor="admin-p-import-file">
            <input
              id="admin-p-import-file"
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={(e) => void handleImportFileSelect(e)}
              className="block w-full text-xs text-[#9BAFC2] file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-[#234366] file:bg-[#0D243D] file:text-[#F5F8FC] hover:file:bg-[#133152]"
            />
          </FormField>

          {parsedResult && (
            <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3.5 space-y-2 text-xs">
              <div className="font-semibold text-[#F5F8FC] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#5EEAD4]" />
                Parsed: {parsedResult.fileName}
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-[#9BAFC2]">
                <div>Total rows: {parsedResult.totalRows}</div>
                <div className="text-emerald-300">Valid new rows: {parsedResult.validRows.length}</div>
                <div className="text-amber-300">
                  Existing Bib duplicates: {parsedResult.existingDuplicatesCount}
                </div>
                <div className="text-rose-300">
                  Invalid / skipped: {parsedResult.invalidRows.length}
                </div>
              </div>
            </div>
          )}

          <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[#F5F8FC]">
                Update Existing Bib Records on Duplicate
              </div>
              <div className="text-[11px] text-[#9BAFC2]">
                When disabled, rows matching existing Bib numbers are skipped.
              </div>
            </div>
            <Switch checked={onDuplicateUpdate} onChange={setOnDuplicateUpdate} />
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!parsedResult}
              isLoading={isImporting}
              onClick={() => void handleCommitImport()}
            >
              Run Import
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete Participant #${deleteTarget?.bib_number || ''}?`}
        description="Note: If this participant already holds any confirmed or pending draw/winner record, the backend blocks deletion to preserve historical draw integrity."
        confirmLabel="Delete Participant"
        variant="destructive"
        isBusy={isDeleting}
        onConfirm={() => void handleDeleteParticipant()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
