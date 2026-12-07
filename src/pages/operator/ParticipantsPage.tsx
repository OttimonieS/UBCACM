import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Search,
  Upload,
  Download,
  UserPlus,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  X,
  Users,
  MoreHorizontal,
} from 'lucide-react';
import type { Participant, EligibilityStatus } from '@/types';
import {
  StorageService,
  type ParticipantStats,
  type ParticipantInput,
  type ImportResult,
} from '@/services/storage';
import { realtimeClient } from '@/services/realtimeClient';
import {
  ImportExportService,
  type ColumnMapping,
  type ParseResult,
  type RawSheetData,
} from '@/services/importExport';
import { Button } from '@/components/common/Button';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { generateDummyParticipants } from '@/utils/dummyParticipants';
import {
  Badge,
  DropdownMenu,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  Modal,
  Panel,
  Select,
  Table,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui';

export interface ParticipantsPageProps {
  onDataChanged?: () => void;
}

const PRESET_CATEGORIES = [
  'Full Marathon (42K)',
  'Half Marathon (21K)',
  '10K Run',
  '5K Fun Run',
];

export const ParticipantsPage: React.FC<ParticipantsPageProps> = ({ onDataChanged }) => {
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [stats, setStats] = useState<ParticipantStats>({
    total: 0,
    eligible: 0,
    ineligible: 0,
    disqualified: 0,
    winners_count: 0,
  });
  const [categories, setCategories] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Search, filter & pagination state
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [eligibilityFilter, setEligibilityFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  // Add / Edit Modal Form state
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [bibNumber, setBibNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [categorySelect, setCategorySelect] = useState('Full Marathon (42K)');
  const [customCategory, setCustomCategory] = useState('');
  const [eligibilityStatus, setEligibilityStatus] = useState<EligibilityStatus>('eligible');
  const [isSavingForm, setIsSavingForm] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Delete & Clear Confirmations
  const [participantToDelete, setParticipantToDelete] = useState<Participant | null>(null);
  const [isClearAllOpen, setIsClearAllOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isGeneratingDummy, setIsGeneratingDummy] = useState(false);

  // Bulk Import Modal state
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [rawSheet, setRawSheet] = useState<RawSheetData | null>(null);
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({
    bibColumn: '',
    bibPrefixColumn: '',
    teamColumn: '',
    nameColumn: '',
    categoryColumn: '',
    statusColumn: '',
  });
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [existingBibSet, setExistingBibSet] = useState<Set<string>>(new Set());
  const [updateExistingOnImport, setUpdateExistingOnImport] = useState(true);
  const [importTab, setImportTab] = useState<'valid' | 'invalid'>('valid');
  const [isImporting, setIsImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [rows, st, cats] = await Promise.all([
        StorageService.getParticipants(
          searchQuery || undefined,
          categoryFilter !== 'all' ? categoryFilter : undefined,
          eligibilityFilter !== 'all' ? eligibilityFilter : undefined
        ),
        StorageService.getParticipantStats(),
        StorageService.getCategories(),
      ]);
      setParticipants(rows);
      setStats(st);
      setCategories(cats);
    } catch (err) {
      setFormFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load participants',
      });
    } finally {
      setIsLoading(false);
    }
  }, [searchQuery, categoryFilter, eligibilityFilter]);

  useEffect(() => {
    Promise.resolve().then(() => loadData());
    const unsub = realtimeClient.subscribeMany(
      ['participant.updated', 'winner.confirmed', 'winner.invalidated', 'draw.completed', '__reconnected__'],
      () => {
        void loadData();
      }
    );
    return unsub;
  }, [loadData]);

  const availableCategories = useMemo(() => {
    const merged = new Set<string>([...PRESET_CATEGORIES, ...categories]);
    return Array.from(merged);
  }, [categories]);

  const totalPages = Math.max(1, Math.ceil(participants.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return participants.slice(start, start + pageSize);
  }, [participants, safePage, pageSize]);

  const resetForm = () => {
    setEditingId(null);
    setBibNumber('');
    setFullName('');
    setCategorySelect('Full Marathon (42K)');
    setCustomCategory('');
    setEligibilityStatus('eligible');
  };

  const handleOpenAdd = () => {
    resetForm();
    setFormFeedback(null);
    setIsFormModalOpen(true);
  };

  const handleStartEdit = (participant: Participant) => {
    setEditingId(participant.id);
    setBibNumber(participant.bib_number);
    setFullName(participant.full_name);
    if (availableCategories.includes(participant.category)) {
      setCategorySelect(participant.category);
      setCustomCategory('');
    } else {
      setCategorySelect('__custom__');
      setCustomCategory(participant.category);
    }
    setEligibilityStatus(participant.eligibility_status);
    setFormFeedback(null);
    setIsFormModalOpen(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormFeedback(null);

    const trimmedBib = bibNumber.trim();
    const trimmedName = fullName.trim();
    const effectiveCategory =
      categorySelect === '__custom__' ? customCategory.trim() : categorySelect.trim();

    if (!trimmedBib) {
      setFormFeedback({ type: 'error', message: 'Bib Number is required.' });
      return;
    }
    if (!trimmedName) {
      setFormFeedback({ type: 'error', message: 'Full Name is required.' });
      return;
    }
    if (!effectiveCategory) {
      setFormFeedback({ type: 'error', message: 'Running Category is required.' });
      return;
    }

    const payload: ParticipantInput = {
      bib_number: trimmedBib,
      full_name: trimmedName,
      category: effectiveCategory,
      eligibility_status: eligibilityStatus,
    };

    setIsSavingForm(true);
    try {
      if (editingId) {
        await StorageService.updateParticipant(editingId, payload);
        setFormFeedback({
          type: 'success',
          message: `Updated runner Bib ${trimmedBib} (${trimmedName}).`,
        });
      } else {
        await StorageService.insertParticipant(payload);
        setFormFeedback({
          type: 'success',
          message: `Added runner Bib ${trimmedBib} (${trimmedName}).`,
        });
      }
      resetForm();
      setIsFormModalOpen(false);
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setFormFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleQuickEligibilityChange = async (
    participant: Participant,
    nextStatus: EligibilityStatus
  ) => {
    try {
      await StorageService.setParticipantEligibility(participant.id, nextStatus);
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setFormFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!participantToDelete) return;
    setIsDeleting(true);
    try {
      await StorageService.deleteParticipant(participantToDelete.id);
      if (editingId === participantToDelete.id) {
        resetForm();
        setIsFormModalOpen(false);
      }
      setParticipantToDelete(null);
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setParticipantToDelete(null);
      setFormFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Cannot delete participant (participant may have an existing draw record).',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmClearAll = async (mode: 'all' | 'unlinked' = 'unlinked') => {
    setIsDeleting(true);
    try {
      const res = await StorageService.clearAllParticipants(mode);
      setIsClearAllOpen(false);
      resetForm();
      await loadData();
      onDataChanged?.();
      setFormFeedback({
        type: 'success',
        message:
          mode === 'unlinked' && (res.preserved_linked_count ?? 0) > 0
            ? `Cleared ${res.deleted_count.toLocaleString()} unlinked participant(s); preserved ${res.preserved_linked_count?.toLocaleString()} participant(s) referenced by historical draws.`
            : `Cleared ${res.deleted_count.toLocaleString()} participant(s) from the registry.`,
      });
    } catch (err) {
      setIsClearAllOpen(false);
      setFormFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Cannot clear participants while draw records reference existing runners.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const openImportModal = async () => {
    setImportError(null);
    setImportSummary(null);
    setRawSheet(null);
    setParseResult(null);
    setImportTab('valid');
    setIsImportOpen(true);

    try {
      const allExisting = await StorageService.getParticipants();
      setExistingBibSet(new Set(allExisting.map((p) => p.bib_number.toLowerCase())));
    } catch {
      setExistingBibSet(new Set());
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportSummary(null);

    try {
      const extracted = await ImportExportService.extractRawData(file);
      setRawSheet(extracted);
      setColumnMapping(extracted.suggestedMapping);

      const validated = ImportExportService.validateRawRows(
        extracted.fileName,
        extracted.rawRows,
        existingBibSet,
        extracted.headers,
        extracted.suggestedMapping
      );
      setParseResult(validated);
      setImportTab(
        validated.invalidRows.length > 0 && validated.validRows.length === 0 ? 'invalid' : 'valid'
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
      setRawSheet(null);
      setParseResult(null);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleMappingChange = (field: keyof ColumnMapping, colName: string) => {
    if (!rawSheet) return;
    const updated: ColumnMapping = {
      ...columnMapping,
      [field]: colName,
    };
    setColumnMapping(updated);
    const revalidated = ImportExportService.validateRawRows(
      rawSheet.fileName,
      rawSheet.rawRows,
      existingBibSet,
      rawSheet.headers,
      updated
    );
    setParseResult(revalidated);
  };

  const handleConfirmImport = async () => {
    if (!parseResult || parseResult.validRows.length === 0) return;
    setIsImporting(true);
    setImportError(null);
    try {
      const inputs = parseResult.validRows.map((r) => r.data);
      const summary = await StorageService.batchImportParticipants(inputs, updateExistingOnImport);
      setImportSummary(summary);
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsImporting(false);
    }
  };

  const handleDownloadTemplateCsv = () => {
    const csvTemplate = [
      'Bib Number,Full Name,Category,Eligibility Status',
      '000101,Example Runner One,Full Marathon (42K),eligible',
      '000102,Example Runner Two,Half Marathon (21K),eligible',
      '010245,Example Runner Three,10K Run,eligible',
    ].join('\n');
    ImportExportService.downloadFile(
      csvTemplate,
      'bca_citraland_participants_template.csv',
      'text/csv;charset=utf-8;'
    );
  };

  const handleAdd1000DummyParticipants = async () => {
    setIsGeneratingDummy(true);
    setFormFeedback(null);
    try {
      const allExisting = await StorageService.getParticipants();
      let maxNum = 0;
      for (const p of allExisting) {
        if (/^\d+$/.test(p.bib_number)) {
          const parsed = Number.parseInt(p.bib_number, 10);
          if (Number.isFinite(parsed) && parsed > maxNum) {
            maxNum = parsed;
          }
        }
      }
      const startBib = maxNum + 1;
      const batch = generateDummyParticipants(1000, startBib);
      const res = await StorageService.batchImportParticipants(batch, false);
      await loadData();
      onDataChanged?.();
      setFormFeedback({
        type: 'success',
        message: `Added ${res.imported_count.toLocaleString()} dummy marathon participants (Bib ${String(
          startBib
        ).padStart(6, '0')} – ${String(startBib + 999).padStart(6, '0')}).`,
      });
    } catch (err) {
      setFormFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to generate dummy participants',
      });
    } finally {
      setIsGeneratingDummy(false);
    }
  };

  return (
    <div className="space-y-3" data-testid="participants-page">
      {/* Compact Header & KPI Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center divide-x divide-[#1B3654] rounded-md bg-[#0D243D] border border-[#1B3654]">
            <div className="px-3 py-1.5 flex items-baseline gap-2">
              <span className="text-[11px] text-[#9BAFC2]">Total</span>
              <span
                className="font-mono text-sm font-bold text-[#F5F8FC]"
                data-testid="total-participants-count"
              >
                {stats.total.toLocaleString()}
              </span>
            </div>
            <div className="px-3 py-1.5 flex items-baseline gap-2">
              <span className="text-[11px] text-[#20B8A0]">Eligible</span>
              <span
                className="font-mono text-sm font-bold text-[#20B8A0]"
                data-testid="eligible-participants-count"
              >
                {stats.eligible.toLocaleString()}
              </span>
            </div>
            <div className="px-3 py-1.5 flex items-baseline gap-2">
              <span className="text-[11px] text-[#9BAFC2]">Ineligible / DQ</span>
              <span className="font-mono text-sm font-bold text-[#9BAFC2]">
                {(stats.ineligible + stats.disqualified).toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            isLoading={isGeneratingDummy}
            leftIcon={<Users className="w-3.5 h-3.5" />}
            onClick={handleAdd1000DummyParticipants}
            data-testid="add-1000-dummy-btn"
          >
            +1,000 Test Data
          </Button>

          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Upload className="w-3.5 h-3.5" />}
            onClick={openImportModal}
            data-testid="open-import-modal-btn"
          >
            Import CSV / XLSX
          </Button>

          <Button
            variant="primary"
            size="sm"
            leftIcon={<UserPlus className="w-3.5 h-3.5" />}
            onClick={handleOpenAdd}
            data-testid="open-add-participant-btn"
          >
            Add Participant
          </Button>

          <DropdownMenu
            trigger={
              <Button variant="secondary" size="sm" leftIcon={<MoreHorizontal className="w-3.5 h-3.5" />}>
                More
              </Button>
            }
            items={[
              {
                id: 'template',
                label: 'Download CSV Template',
                icon: <Download className="w-3.5 h-3.5 text-[#9BAFC2]" />,
                onSelect: handleDownloadTemplateCsv,
              },
              {
                id: 'export-csv',
                label: 'Export Filtered CSV',
                icon: <Download className="w-3.5 h-3.5 text-[#9BAFC2]" />,
                onSelect: () => ImportExportService.exportParticipantsCsv(participants),
              },
              {
                id: 'export-xlsx',
                label: 'Export Filtered XLSX',
                icon: <Download className="w-3.5 h-3.5 text-[#9BAFC2]" />,
                onSelect: () => ImportExportService.exportParticipantsExcel(participants),
              },
              ...(stats.total > 0
                ? [
                    {
                      id: 'clear-all',
                      label: 'Clear Entire Registry',
                      icon: <Trash2 className="w-3.5 h-3.5" />,
                      danger: true,
                      onSelect: () => setIsClearAllOpen(true),
                    },
                  ]
                : []),
            ]}
          />
        </div>
      </div>

      {/* Transient Feedback Banner */}
      {formFeedback && !isFormModalOpen && (
        <div
          className={`px-3 py-2 rounded-md border text-xs flex items-center gap-2 ${
            formFeedback.type === 'success'
              ? 'bg-[#082B20] border-[#007A53]/60 text-[#6EE7B7]'
              : 'bg-[#2B1014] border-[#DC2626]/50 text-[#FCA5A5]'
          }`}
        >
          {formFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
          )}
          <span className="flex-1">{formFeedback.message}</span>
          <button
            type="button"
            onClick={() => setFormFeedback(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Full-Width Data Panel */}
      <Panel className="overflow-hidden flex flex-col">
        {/* Search & Filter Toolbar */}
        <div className="p-3 border-b border-[#1B3654] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex-1 min-w-[240px] max-w-md">
            <Input
              type="text"
              leftIcon={<Search className="w-3.5 h-3.5" />}
              placeholder="Search by Bib Number or Runner Name..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              data-testid="participant-search-input"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-44">
              <Select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setCurrentPage(1);
                }}
              >
                <option value="all">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </Select>
            </div>

            <div className="w-40">
              <Select
                aria-label="Filter by eligibility"
                value={eligibilityFilter}
                onChange={(e) => {
                  setEligibilityFilter(e.target.value);
                  setCurrentPage(1);
                }}
              >
                <option value="all">All Statuses</option>
                <option value="eligible">Eligible</option>
                <option value="ineligible">Ineligible</option>
                <option value="disqualified">Disqualified</option>
              </Select>
            </div>
          </div>
        </div>

        {/* Participant Table */}
        {isLoading ? (
          <LoadingState label="Loading participant registry…" />
        ) : paginatedRows.length === 0 ? (
          <EmptyState
            icon={<Users className="w-4 h-4" />}
            title="No participants match current filters"
            description="Add a runner manually or import an official CSV / XLSX start list."
            action={
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={openImportModal}>
                  Import CSV / XLSX
                </Button>
                <Button variant="primary" size="sm" onClick={handleOpenAdd}>
                  Add Participant
                </Button>
              </div>
            }
          />
        ) : (
          <TableWrapper className="max-h-[calc(100vh-235px)] overflow-y-auto">
            <Table data-testid="participants-table">
              <thead className="sticky top-0 z-10">
                <tr>
                  <Th className="w-32">Bib Number</Th>
                  <Th>Runner Name</Th>
                  <Th className="w-48">Category</Th>
                  <Th className="w-40">Eligibility</Th>
                  <Th className="w-28 text-right">Actions</Th>
                </tr>
              </thead>
              <tbody>
                {paginatedRows.map((p) => (
                  <tr
                    key={p.id}
                    className="hover:bg-[#112C4A]/50 transition-colors"
                  >
                    <Td>
                      <span className="inline-block font-mono font-semibold text-[#F5F8FC] bg-[#071B32] border border-[#1B3654] px-2 py-0.5 rounded">
                        {p.bib_number}
                      </span>
                    </Td>
                    <Td className="font-medium text-[#F5F8FC]">{p.full_name}</Td>
                    <Td className="text-[#9BAFC2]">{p.category}</Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full flex-shrink-0 ${
                            p.eligibility_status === 'eligible'
                              ? 'bg-[#20B8A0]'
                              : p.eligibility_status === 'ineligible'
                              ? 'bg-[#F5B942]'
                              : 'bg-[#EF4444]'
                          }`}
                        />
                        <select
                          aria-label={`Eligibility for ${p.full_name}`}
                          value={p.eligibility_status}
                          onChange={(e) =>
                            handleQuickEligibilityChange(
                              p,
                              e.target.value as EligibilityStatus
                            )
                          }
                          className="h-7 px-2 rounded bg-[#071B32] border border-[#1B3654] text-[11px] font-medium text-[#F5F8FC] focus:outline-none focus:border-[#20B8A0] cursor-pointer"
                        >
                          <option value="eligible">Eligible</option>
                          <option value="ineligible">Ineligible</option>
                          <option value="disqualified">Disqualified</option>
                        </select>
                      </div>
                    </Td>
                    <Td className="text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <Button
                          type="button"
                          variant="tertiary"
                          size="xs"
                          onClick={() => handleStartEdit(p)}
                          title="Edit participant"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="tertiary"
                          size="xs"
                          onClick={() => setParticipantToDelete(p)}
                          title="Delete participant"
                          className="text-[#FCA5A5] hover:bg-[#2B1014]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrapper>
        )}

        {/* Compact Pagination Bar */}
        <div className="px-3 py-2 bg-[#071B32] border-t border-[#1B3654] flex flex-wrap items-center justify-between gap-2 text-xs text-[#9BAFC2]">
          <div className="flex items-center gap-2.5">
            <span>
              Showing{' '}
              <strong className="text-[#F5F8FC]">
                {participants.length === 0 ? 0 : (safePage - 1) * pageSize + 1}
              </strong>
              –
              <strong className="text-[#F5F8FC]">
                {Math.min(safePage * pageSize, participants.length)}
              </strong>{' '}
              of <strong className="text-[#F5F8FC]">{participants.length.toLocaleString()}</strong>
            </span>

            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="h-7 px-2 rounded bg-[#0D243D] border border-[#1B3654] text-xs text-[#F5F8FC]"
            >
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
              <option value={250}>250 / page</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </Button>
            <span className="px-2 font-mono text-[11px] text-[#F5F8FC]">
              {safePage} / {totalPages}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </Panel>

      {/* Add / Edit Participant Dialog */}
      <Modal
        open={isFormModalOpen}
        title={editingId ? 'Edit Participant' : 'Add Participant'}
        subtitle="Leading zeros in bib numbers (e.g. 000123) are preserved verbatim."
        onClose={() => {
          setIsFormModalOpen(false);
          resetForm();
        }}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setIsFormModalOpen(false);
                resetForm();
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="participant-modal-form"
              variant="primary"
              size="sm"
              isLoading={isSavingForm}
              data-testid="submit-participant-btn"
            >
              {editingId ? 'Save Changes' : 'Add Participant'}
            </Button>
          </>
        }
      >
        <form
          id="participant-modal-form"
          onSubmit={handleSubmitForm}
          className="space-y-3"
          data-testid="participant-form"
        >
          {formFeedback && (
            <div className="p-2.5 rounded-md border bg-[#2B1014] border-[#DC2626]/50 text-xs text-[#FCA5A5] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{formFeedback.message}</span>
            </div>
          )}

          <FormField label="Bib Number" required htmlFor="bib-input">
            <Input
              id="bib-input"
              type="text"
              autoComplete="off"
              placeholder="e.g. 000123"
              value={bibNumber}
              onChange={(e) => setBibNumber(e.target.value)}
              className="font-mono"
            />
          </FormField>

          <FormField label="Full Name" required htmlFor="fullname-input">
            <Input
              id="fullname-input"
              type="text"
              autoComplete="off"
              placeholder="Runner full name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Running Category" required htmlFor="category-select">
              <Select
                id="category-select"
                value={categorySelect}
                onChange={(e) => setCategorySelect(e.target.value)}
              >
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                <option value="__custom__">+ Custom Category...</option>
              </Select>
            </FormField>

            <FormField label="Eligibility Status" htmlFor="eligibility-select">
              <Select
                id="eligibility-select"
                value={eligibilityStatus}
                onChange={(e) => setEligibilityStatus(e.target.value as EligibilityStatus)}
              >
                <option value="eligible">Eligible</option>
                <option value="ineligible">Ineligible</option>
                <option value="disqualified">Disqualified</option>
              </Select>
            </FormField>
          </div>

          {categorySelect === '__custom__' && (
            <FormField label="Custom Category Name" required>
              <Input
                type="text"
                placeholder="e.g. Master 42K"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
              />
            </FormField>
          )}
        </form>
      </Modal>

      {/* Delete Single Participant Confirmation Modal */}
      <ConfirmModal
        open={Boolean(participantToDelete)}
        title="Delete Participant"
        description={
          participantToDelete
            ? `Remove Bib ${participantToDelete.bib_number} (${participantToDelete.full_name}) from the participant database? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete Participant"
        variant="destructive"
        isBusy={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setParticipantToDelete(null)}
      />

      {/* Clear Participants Safe Options Modal */}
      <Modal
        open={isClearAllOpen}
        title="Clear Test / Unlinked Participants"
        subtitle="Historical draw records are protected by foreign key constraints and cannot be silently deleted."
        onClose={() => !isDeleting && setIsClearAllOpen(false)}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isDeleting}
              onClick={() => setIsClearAllOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              isLoading={isDeleting}
              onClick={() => void handleConfirmClearAll('unlinked')}
              data-testid="clear-unlinked-participants-btn"
            >
              Clear Unlinked Participants Only
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              isLoading={isDeleting}
              onClick={() => void handleConfirmClearAll('all')}
              data-testid="clear-entire-registry-btn"
            >
              Clear Entire Registry
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs text-[#C7D6E6] leading-relaxed">
          <div className="rounded-lg border border-amber-500/35 bg-amber-950/30 p-3 text-amber-100">
            <strong>Foreign Key Protection:</strong> Participants referenced by historical draws
            (`draws` / `prize_receipts`) cannot be removed by `Clear Entire Registry` (`{stats.total.toLocaleString()}` total loaded).
          </div>
          <ul className="space-y-1.5 list-disc pl-4">
            <li>
              <strong>Clear Unlinked Participants Only (Recommended):</strong> Safely deletes all test/unlinked
              runners with zero draw references while preserving every winner, draw record, receipt, and prize.
            </li>
            <li>
              <strong>Need to reset test draws, winners, or receipts too?</strong> Use{' '}
              <span className="font-semibold text-[#5EEAD4]">
                System Super Admin → Database &amp; Backups → Safe Test Data Reset
              </span>{' '}
              for a scoped dry-run preview, automatic backup snapshot, and prize stock restoration.
            </li>
          </ul>
        </div>
      </Modal>

      {/* Bulk CSV / XLSX Import Modal */}
      <Modal
        open={isImportOpen}
        title={
          <span className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#20B8A0]" />
            <span>Bulk Import Participants (CSV / XLSX)</span>
          </span>
        }
        subtitle="Leading zeros are preserved automatically. Invalid or duplicate rows are reported before import."
        onClose={() => !isImporting && setIsImportOpen(false)}
        maxWidthClass="max-w-4xl"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsImportOpen(false)}
              disabled={isImporting}
            >
              {importSummary ? 'Close' : 'Cancel'}
            </Button>
            {!importSummary && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={!parseResult || parseResult.validRows.length === 0}
                isLoading={isImporting}
                onClick={handleConfirmImport}
                data-testid="confirm-import-btn"
              >
                Confirm Import ({parseResult ? parseResult.validRows.length : 0} Valid Rows)
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-md bg-[#091D35] border border-[#1B3654]">
            <div>
              <div className="text-xs font-medium text-[#F5F8FC]">
                {rawSheet ? `Selected File: ${rawSheet.fileName}` : 'Select Spreadsheet File'}
              </div>
              <div className="text-[11px] text-[#9BAFC2]">
                Supported formats: <code className="font-mono">.csv</code>,{' '}
                <code className="font-mono">.xlsx</code>, <code className="font-mono">.xls</code>
              </div>
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={handleFileSelected}
                className="hidden"
                id="bulk-file-picker"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Upload className="w-3.5 h-3.5" />}
                onClick={() => fileInputRef.current?.click()}
              >
                {rawSheet ? 'Choose Different File' : 'Select CSV / XLSX File'}
              </Button>
            </div>
          </div>

          {importError && (
            <div className="p-3 rounded-md bg-[#2B1014] border border-[#DC2626]/50 text-xs text-[#FCA5A5] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{importError}</span>
            </div>
          )}

          {importSummary && (
            <div className="p-3.5 rounded-md bg-[#082B20] border border-[#007A53]/60 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#6EE7B7]">
                <CheckCircle2 className="w-4 h-4" />
                <span>Import Completed Successfully</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-xs">
                <div className="bg-[#071B32] p-2 rounded border border-[#1B3654]">
                  <div className="text-[10px] text-[#9BAFC2]">NEW IMPORTED</div>
                  <div className="text-sm font-bold text-[#F5F8FC]">
                    {importSummary.imported_count}
                  </div>
                </div>
                <div className="bg-[#071B32] p-2 rounded border border-[#1B3654]">
                  <div className="text-[10px] text-[#9BAFC2]">UPDATED</div>
                  <div className="text-sm font-bold text-[#F5F8FC]">
                    {importSummary.updated_count}
                  </div>
                </div>
                <div className="bg-[#071B32] p-2 rounded border border-[#1B3654]">
                  <div className="text-[10px] text-[#9BAFC2]">SKIPPED</div>
                  <div className="text-sm font-bold text-[#F5F8FC]">
                    {importSummary.skipped_count}
                  </div>
                </div>
                <div className="bg-[#071B32] p-2 rounded border border-[#1B3654]">
                  <div className="text-[10px] text-[#9BAFC2]">DB ERRORS</div>
                  <div className="text-sm font-bold text-[#F5F8FC]">
                    {importSummary.error_count}
                  </div>
                </div>
              </div>
            </div>
          )}

          {rawSheet && parseResult && !importSummary && (
            <>
              <div className="p-3 rounded-md bg-[#091D35] border border-[#1B3654] space-y-2.5">
                <div className="text-xs font-semibold text-[#F5F8FC]">Column Field Mapping</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  <FormField label="Gender / Prefix (M/F)">
                    <Select
                      value={columnMapping.bibPrefixColumn || ''}
                      onChange={(e) => handleMappingChange('bibPrefixColumn', e.target.value)}
                    >
                      <option value="">(None — Use Bib as-is)</option>
                      {rawSheet.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField label="Bib Number Column" required>
                    <Select
                      value={columnMapping.bibColumn}
                      onChange={(e) => handleMappingChange('bibColumn', e.target.value)}
                    >
                      <option value="">-- Select Column --</option>
                      {rawSheet.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField label="Full Name Column" required>
                    <Select
                      value={columnMapping.nameColumn}
                      onChange={(e) => handleMappingChange('nameColumn', e.target.value)}
                    >
                      <option value="">-- Select Column --</option>
                      {rawSheet.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField label="Ekiden Team Name Column">
                    <Select
                      value={columnMapping.teamColumn || ''}
                      onChange={(e) => handleMappingChange('teamColumn', e.target.value)}
                    >
                      <option value="">(None — Use Full Name)</option>
                      {rawSheet.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField label="Category Column">
                    <Select
                      value={columnMapping.categoryColumn}
                      onChange={(e) => handleMappingChange('categoryColumn', e.target.value)}
                    >
                      <option value="">(Default: Full Marathon)</option>
                      {rawSheet.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField label="Eligibility Column">
                    <Select
                      value={columnMapping.statusColumn}
                      onChange={(e) => handleMappingChange('statusColumn', e.target.value)}
                    >
                      <option value="">(Default: Eligible)</option>
                      {rawSheet.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="xs"
                    variant={importTab === 'valid' ? 'primary' : 'secondary'}
                    onClick={() => setImportTab('valid')}
                  >
                    Valid Rows ({parseResult.validRows.length})
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={importTab === 'invalid' ? 'destructive' : 'secondary'}
                    onClick={() => setImportTab('invalid')}
                  >
                    Invalid / Duplicate ({parseResult.invalidRows.length})
                  </Button>
                  {(parseResult.ekidenTeamsMergedCount ?? 0) > 0 && (
                    <Badge tone="teal">
                      {parseResult.ekidenTeamsMergedCount} Ekiden members merged (1 team = 1 entry)
                    </Badge>
                  )}
                  {parseResult.existingDuplicatesCount > 0 && (
                    <Badge tone="gold">
                      {parseResult.existingDuplicatesCount} match existing DB bibs
                    </Badge>
                  )}
                </div>

                <label className="flex items-center gap-2 text-xs text-[#E2ECF7] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={updateExistingOnImport}
                    onChange={(e) => setUpdateExistingOnImport(e.target.checked)}
                    className="rounded border-[#1B3654]"
                  />
                  <span>Update existing participants when Bib matches</span>
                </label>
              </div>

              <div className="border border-[#1B3654] rounded-md overflow-hidden max-h-56 overflow-y-auto">
                <Table>
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <Th className="w-16">Row</Th>
                      <Th className="w-28">Bib</Th>
                      <Th>Full Name</Th>
                      <Th className="w-36">Category</Th>
                      <Th>{importTab === 'valid' ? 'Status / DB Match' : 'Validation Errors'}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {(importTab === 'valid'
                      ? parseResult.validRows.slice(0, 100)
                      : parseResult.invalidRows.slice(0, 100)
                    ).map((row) => (
                      <tr key={row.rowNumber}>
                        <Td className="font-mono text-[#9BAFC2]">#{row.rowNumber}</Td>
                        <Td className="font-mono font-semibold text-[#F5F8FC]">
                          {row.data.bib_number || '—'}
                        </Td>
                        <Td>{row.data.full_name || '—'}</Td>
                        <Td className="text-[#9BAFC2]">{row.data.category}</Td>
                        <Td>
                          {importTab === 'valid' ? (
                            <span className="text-[11px] text-[#20B8A0]">
                              {row.isExistingDuplicate
                                ? updateExistingOnImport
                                  ? 'Will update existing'
                                  : 'Will skip existing'
                                : `Ready (${row.data.eligibility_status})`}
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#FCA5A5]">
                              {row.errors.join('; ')}
                            </span>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
};
