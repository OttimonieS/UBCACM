import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Filter,
  Plus,
  Upload,
  Download,
  Trash2,
  Edit2,
  CheckCircle,
  XCircle,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  FileSpreadsheet,
} from 'lucide-react';
import type { Participant, EligibilityStatus } from '@/types';
import { StorageService, type ParticipantInput, type ParticipantStats } from '@/services/storage';
import { ImportExportService, type ParseResult } from '@/services/importExport';
import { soundEngine } from '@/services/audio';

export const ParticipantsModule: React.FC = () => {
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [stats, setStats] = useState<ParticipantStats>({
    total: 0,
    eligible: 0,
    ineligible: 0,
    disqualified: 0,
    winners_count: 0,
  });
  const [categories, setCategories] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedEligibility, setSelectedEligibility] = useState('all');
  const [isLoading, setIsLoading] = useState(false);

  // Pagination
  const [page, setPage] = useState(1);
  const pageSize = 50;

  // Add / Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingParticipant, setEditingParticipant] = useState<Participant | null>(null);
  const [formBib, setFormBib] = useState('');
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState('42K Full Marathon');
  const [formStatus, setFormStatus] = useState<EligibilityStatus>('eligible');
  const [formError, setFormError] = useState('');

  // Import Modal State
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [onDuplicateUpdate, setOnDuplicateUpdate] = useState(true);
  const [importStatusMessage, setImportStatusMessage] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [list, currentStats, cats] = await Promise.all([
        StorageService.getParticipants(search, selectedCategory, selectedEligibility),
        StorageService.getParticipantStats(),
        StorageService.getCategories(),
      ]);
      setParticipants(list);
      setStats(currentStats);
      setCategories(cats);
    } catch (err) {
      console.error('Failed to load participants:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, selectedCategory, selectedEligibility]);

  // Paginated View
  const paginatedParticipants = useMemo(() => {
    const start = (page - 1) * pageSize;
    return participants.slice(start, start + pageSize);
  }, [participants, page]);

  const totalPages = Math.ceil(participants.length / pageSize) || 1;

  // Toggle Eligibility directly
  const handleToggleEligibility = async (participant: Participant, nextStatus: EligibilityStatus) => {
    soundEngine.playClick();
    try {
      await StorageService.setParticipantEligibility(participant.id, nextStatus);
      await loadData();
    } catch (err) {
      console.error('Failed to change eligibility:', err);
    }
  };

  // Delete participant
  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to remove this participant?')) return;
    soundEngine.playClick();
    try {
      await StorageService.deleteParticipant(id);
      await loadData();
    } catch (err) {
      console.error('Failed to delete participant:', err);
    }
  };

  // Open Add modal
  const openAddModal = () => {
    soundEngine.playClick();
    setEditingParticipant(null);
    setFormBib('');
    setFormName('');
    setFormCategory('42K Full Marathon');
    setFormStatus('eligible');
    setFormError('');
    setIsModalOpen(true);
  };

  // Open Edit modal
  const openEditModal = (p: Participant) => {
    soundEngine.playClick();
    setEditingParticipant(p);
    setFormBib(p.bib_number);
    setFormName(p.full_name);
    setFormCategory(p.category);
    setFormStatus(p.eligibility_status);
    setFormError('');
    setIsModalOpen(true);
  };

  // Save Add/Edit
  const handleSaveParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!formBib.trim()) {
      setFormError('Bib number is mandatory');
      return;
    }
    if (!formName.trim()) {
      setFormError('Full name is required');
      return;
    }

    try {
      if (editingParticipant) {
        await StorageService.updateParticipant(editingParticipant.id, {
          bib_number: formBib.trim(),
          full_name: formName.trim(),
          category: formCategory.trim(),
          eligibility_status: formStatus,
        });
      } else {
        await StorageService.insertParticipant({
          bib_number: formBib.trim(),
          full_name: formName.trim(),
          category: formCategory.trim(),
          eligibility_status: formStatus,
        });
      }
      soundEngine.playClick();
      setIsModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      setFormError((err as Error).message || 'Failed to save participant');
    }
  };

  // Handle File Input for Import
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const allParticipants = await StorageService.getParticipants();
      const existingBibSet = new Set(allParticipants.map((p) => p.bib_number.toLowerCase()));
      const result = await ImportExportService.parseFile(file, existingBibSet);
      setParseResult(result);
      setImportStatusMessage('');
    } catch (err: unknown) {
      alert((err as Error).message || 'Failed to read file');
    }
  };

  // Confirm Batch Import
  const handleExecuteImport = async () => {
    if (!parseResult || parseResult.validRows.length === 0) return;
    soundEngine.playClick();
    setIsLoading(true);

    try {
      const inputs = parseResult.validRows.map((r) => r.data);
      const res = await StorageService.batchImportParticipants(inputs, onDuplicateUpdate);
      setImportStatusMessage(
        `Success! ${res.imported_count} imported, ${res.updated_count} updated, ${res.skipped_count} skipped.`
      );
      soundEngine.playCelebrationChime();
      await loadData();
      setTimeout(() => {
        setIsImportModalOpen(false);
        setParseResult(null);
      }, 1500);
    } catch (err: unknown) {
      setImportStatusMessage(`Import failed: ${(err as Error).message}`);
    } finally {
      setIsLoading(false);
    }
  };

  // Generate Sample Stress Test Dataset (1,000 marathon runners)
  const handleGenerateSampleDataset = async (count: number = 1000) => {
    if (
      !confirm(
        `Generate ${count} test marathon participants with realistic bibs (0001 to ${String(count).padStart(4, '0')}) and race categories?`
      )
    )
      return;

    soundEngine.playClick();
    setIsLoading(true);

    const firstNames = [
      'James', 'Mary', 'John', 'Patricia', 'Robert', 'Jennifer', 'Michael', 'Linda',
      'William', 'Elizabeth', 'David', 'Barbara', 'Richard', 'Susan', 'Joseph', 'Jessica',
      'Thomas', 'Sarah', 'Charles', 'Karen', 'Christopher', 'Nancy', 'Daniel', 'Lisa',
      'Matthew', 'Betty', 'Anthony', 'Margaret', 'Donald', 'Sandra', 'Mark', 'Ashley',
      'Kenji', 'Yuki', 'Hiroshi', 'Mei', 'Wei', 'Jun', 'Fatima', 'Ahmed', 'Carlos', 'Elena'
    ];
    const lastNames = [
      'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis',
      'Rodriguez', 'Martinez', 'Hernandez', 'Lopez', 'Gonzalez', 'Wilson', 'Anderson',
      'Thomas', 'Taylor', 'Moore', 'Jackson', 'Martin', 'Lee', 'Perez', 'Thompson', 'White',
      'Tanaka', 'Sato', 'Suzuki', 'Takahashi', 'Watanabe', 'Chen', 'Wang', 'Zhang', 'Kim'
    ];
    const categoriesPool = [
      '42K Full Marathon',
      '21K Half Marathon',
      '10K Challenge',
      '5K Fun Run',
      'Elite Championship',
    ];

    const generated: ParticipantInput[] = [];
    for (let i = 1; i <= count; i++) {
      const bib = String(i).padStart(4, '0');
      const fn = firstNames[Math.floor(Math.random() * firstNames.length)];
      const ln = lastNames[Math.floor(Math.random() * lastNames.length)];
      const cat = categoriesPool[Math.floor(Math.random() * categoriesPool.length)];
      generated.push({
        bib_number: bib,
        full_name: `${fn} ${ln}`,
        category: cat,
        eligibility_status: Math.random() > 0.05 ? 'eligible' : 'ineligible',
      });
    }

    try {
      await StorageService.batchImportParticipants(generated, true);
      soundEngine.playCelebrationChime();
      await loadData();
    } catch (err) {
      console.error('Failed to generate dataset:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // Clear all records
  const handleClearAll = async () => {
    if (
      !confirm(
        'WARNING: This will permanently delete ALL registered participants from SQLite. Confirm to proceed?'
      )
    )
      return;
    soundEngine.playClick();
    await StorageService.clearAllParticipants();
    await loadData();
  };

  return (
    <div className="space-y-6">
      {/* Top Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="p-4 rounded-xl bg-[#0d111a] border border-[#1e2538] flex flex-col justify-between">
          <span className="text-xs text-neutral-400 font-medium">Total Registered</span>
          <div className="text-2xl font-serif font-bold text-white mt-1">{stats.total}</div>
        </div>
        <div className="p-4 rounded-xl bg-[#0d111a] border border-[#1e2538] flex flex-col justify-between">
          <span className="text-xs text-emerald-400 font-medium">Eligible Candidates</span>
          <div className="text-2xl font-serif font-bold text-emerald-400 mt-1">{stats.eligible}</div>
        </div>
        <div className="p-4 rounded-xl bg-[#0d111a] border border-[#1e2538] flex flex-col justify-between">
          <span className="text-xs text-amber-400 font-medium">Ineligible</span>
          <div className="text-2xl font-serif font-bold text-amber-400 mt-1">{stats.ineligible}</div>
        </div>
        <div className="p-4 rounded-xl bg-[#0d111a] border border-[#1e2538] flex flex-col justify-between">
          <span className="text-xs text-red-400 font-medium">Disqualified</span>
          <div className="text-2xl font-serif font-bold text-red-400 mt-1">{stats.disqualified}</div>
        </div>
        <div className="p-4 rounded-xl bg-[#0d111a] border border-[#1e2538] flex flex-col justify-between">
          <span className="text-xs text-[#fed22d] font-medium">Prior Winners</span>
          <div className="text-2xl font-serif font-bold text-[#ffd54f] mt-1">{stats.winners_count}</div>
        </div>
      </div>

      {/* Action Controls & Filters */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 p-4 rounded-2xl bg-[#0a0d14] border border-[#1d2334]">
        {/* Search & Filters */}
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative min-w-[240px] flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              placeholder="Search Bib number or runner name..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full bg-[#121622] border border-[#232b40] rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#d4af37]"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-neutral-400" />
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setPage(1);
              }}
              className="bg-[#121622] border border-[#232b40] rounded-xl px-3 py-2 text-xs text-neutral-300 focus:outline-none focus:border-[#d4af37]"
            >
              <option value="all">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={selectedEligibility}
              onChange={(e) => {
                setSelectedEligibility(e.target.value);
                setPage(1);
              }}
              className="bg-[#121622] border border-[#232b40] rounded-xl px-3 py-2 text-xs text-neutral-300 focus:outline-none focus:border-[#d4af37]"
            >
              <option value="all">All Statuses</option>
              <option value="eligible">Eligible Only</option>
              <option value="ineligible">Ineligible Only</option>
              <option value="disqualified">Disqualified Only</option>
            </select>
          </div>
        </div>

        {/* Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handleGenerateSampleDataset(1000)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#141a28] border border-[#26324d] text-xs text-[#fed22d] hover:border-[#d4af37]/60 hover:bg-[#1a2336] transition-all"
            title="Generate 1,000 realistic marathon runners for stress testing"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#ffd54f]" />
            <span>Load 1,000 Runners</span>
          </button>

          <button
            onClick={() => {
              soundEngine.playClick();
              setIsImportModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#141a28] border border-[#26324d] text-xs text-neutral-200 hover:border-[#d4af37]/60 hover:text-white transition-all"
          >
            <Upload className="w-3.5 h-3.5 text-[#ffd54f]" />
            <span>Import CSV/Excel</span>
          </button>

          <button
            onClick={() => {
              soundEngine.playClick();
              ImportExportService.exportParticipantsExcel(participants);
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#141a28] border border-[#26324d] text-xs text-neutral-200 hover:border-[#d4af37]/60 hover:text-white transition-all"
          >
            <Download className="w-3.5 h-3.5 text-[#ffd54f]" />
            <span>Export</span>
          </button>

          <button
            onClick={openAddModal}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold text-xs tracking-wide shadow-md hover:brightness-110 active:scale-[0.98] transition-all"
          >
            <Plus className="w-3.5 h-3.5 text-black" />
            <span>Add Runner</span>
          </button>

          {participants.length > 0 && (
            <button
              onClick={handleClearAll}
              title="Clear all records"
              className="p-2 rounded-xl bg-red-950/20 text-red-400 border border-red-800/30 hover:bg-red-900/30 transition-all"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Participants Table */}
      <div className="rounded-2xl bg-[#0a0d14] border border-[#1b2234] overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0e121d] border-b border-[#1f273c] text-neutral-400 font-mono text-[11px] uppercase tracking-wider">
                <th className="py-3 px-4">Bib Number</th>
                <th className="py-3 px-4">Participant Name</th>
                <th className="py-3 px-4">Race Category</th>
                <th className="py-3 px-4">Eligibility Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#171d2c]">
              {paginatedParticipants.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-neutral-500 font-sans">
                    {isLoading ? (
                      <div className="flex items-center justify-center gap-2">
                        <RotateCcw className="w-4 h-4 animate-spin text-[#d4af37]" />
                        <span>Querying SQLite database...</span>
                      </div>
                    ) : (
                      'No participants found. Click "Add Runner", "Import CSV/Excel", or "Load 1,000 Runners" above.'
                    )}
                  </td>
                </tr>
              ) : (
                paginatedParticipants.map((p) => {
                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-white/[0.02] transition-colors group"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-sm text-[#ffd54f]">
                        {p.bib_number}
                      </td>
                      <td className="py-3 px-4 font-medium text-neutral-200">
                        {p.full_name}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2.5 py-1 rounded-md bg-[#141926] text-neutral-300 border border-[#232b40] font-sans">
                          {p.category}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          {p.eligibility_status === 'eligible' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-950/40 text-emerald-300 border border-emerald-600/30 text-[10px] font-mono">
                              <CheckCircle className="w-3 h-3 text-emerald-400" />
                              ELIGIBLE
                            </span>
                          )}
                          {p.eligibility_status === 'ineligible' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-950/40 text-amber-300 border border-amber-600/30 text-[10px] font-mono">
                              <AlertTriangle className="w-3 h-3 text-amber-400" />
                              INELIGIBLE
                            </span>
                          )}
                          {p.eligibility_status === 'disqualified' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-950/40 text-red-300 border border-red-600/30 text-[10px] font-mono">
                              <XCircle className="w-3 h-3 text-red-400" />
                              DISQUALIFIED
                            </span>
                          )}

                          {/* Quick status toggle pills */}
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity ml-2 flex items-center gap-1">
                            {p.eligibility_status !== 'eligible' && (
                              <button
                                onClick={() => handleToggleEligibility(p, 'eligible')}
                                title="Mark Eligible"
                                className="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 text-[9px] hover:bg-emerald-900"
                              >
                                Enable
                              </button>
                            )}
                            {p.eligibility_status !== 'ineligible' && (
                              <button
                                onClick={() => handleToggleEligibility(p, 'ineligible')}
                                title="Mark Ineligible"
                                className="px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 text-[9px] hover:bg-amber-900"
                              >
                                Exclude
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => openEditModal(p)}
                            title="Edit Participant"
                            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/5 transition-all"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(p.id)}
                            title="Delete Participant"
                            className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-red-950/30 transition-all"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {participants.length > pageSize && (
          <div className="flex items-center justify-between px-6 py-3 bg-[#0d1018] border-t border-[#1f273c] text-xs text-neutral-400">
            <div>
              Showing {(page - 1) * pageSize + 1} to{' '}
              {Math.min(page * pageSize, participants.length)} of {participants.length} runners
            </div>
            <div className="flex items-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg bg-[#141926] border border-[#273046] disabled:opacity-40 hover:text-white"
              >
                Previous
              </button>
              <span className="font-mono text-neutral-200">
                Page {page} / {totalPages}
              </span>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1 rounded-lg bg-[#141926] border border-[#273046] disabled:opacity-40 hover:text-white"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Participant Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#0f131f] border border-[#2a344d] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#222a3d] pb-3">
              <h3 className="font-serif font-bold text-base text-white">
                {editingParticipant ? 'Edit Marathon Runner' : 'Add New Participant'}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-neutral-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-red-950/40 border border-red-700/50 text-xs text-red-300">
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveParticipant} className="space-y-4 text-xs">
              <div>
                <label className="block text-neutral-400 font-mono mb-1">
                  Bib Number (Preserves Leading Zeros e.g. "0042")
                </label>
                <input
                  type="text"
                  required
                  value={formBib}
                  onChange={(e) => setFormBib(e.target.value)}
                  placeholder="e.g. 0001, 1042"
                  className="w-full bg-[#151a2a] border border-[#2b354d] rounded-xl px-3.5 py-2.5 text-white font-mono focus:outline-none focus:border-[#d4af37]"
                />
              </div>

              <div>
                <label className="block text-neutral-400 font-mono mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Eliud Kipchoge"
                  className="w-full bg-[#151a2a] border border-[#2b354d] rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-[#d4af37]"
                />
              </div>

              <div>
                <label className="block text-neutral-400 font-mono mb-1">Race Category</label>
                <input
                  type="text"
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
                  placeholder="e.g. 42K Full Marathon, 21K Half Marathon, 10K"
                  className="w-full bg-[#151a2a] border border-[#2b354d] rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-[#d4af37]"
                />
              </div>

              <div>
                <label className="block text-neutral-400 font-mono mb-1">Eligibility Status</label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as EligibilityStatus)}
                  className="w-full bg-[#151a2a] border border-[#2b354d] rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-[#d4af37]"
                >
                  <option value="eligible">Eligible for Lucky Draw</option>
                  <option value="ineligible">Ineligible (Not checked in / organizer)</option>
                  <option value="disqualified">Disqualified</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#222a3d]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#141926] text-neutral-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold shadow-md hover:brightness-110"
                >
                  {editingParticipant ? 'Update Runner' : 'Save Participant'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSV & Excel Import Modal with Real-time Validation Preview */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#0e121d] border border-[#2a344d] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#21283c] pb-3">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-[#fed22d]" />
                <h3 className="font-serif font-bold text-base text-white">
                  Import Participants (CSV / Excel)
                </h3>
              </div>
              <button
                onClick={() => {
                  setIsImportModalOpen(false);
                  setParseResult(null);
                }}
                className="text-neutral-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            {/* Upload Selector */}
            <div className="p-4 rounded-xl border-2 border-dashed border-[#29324a] bg-[#121624] text-center space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel"
                onChange={handleFileChange}
                className="hidden"
              />
              <Upload className="w-8 h-8 text-[#ffd54f] mx-auto" />
              <div className="text-xs text-neutral-200">
                Click to select a <span className="text-[#ffd54f] font-mono">.csv</span> or{' '}
                <span className="text-[#ffd54f] font-mono">.xlsx</span> file from your computer
              </div>
              <p className="text-[11px] text-neutral-400">
                Supports column headers: Bib / Bib Number, Full Name / Name, Category / Distance, Status.
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-xl bg-[#192033] text-[#ffd54f] border border-[#303d5c] hover:bg-[#202942] text-xs font-semibold"
              >
                Choose File
              </button>
            </div>

            {/* Validation Preview */}
            {parseResult && (
              <div className="flex-1 overflow-y-auto space-y-4 pr-1">
                <div className="grid grid-cols-4 gap-2 text-center text-xs">
                  <div className="p-2.5 rounded-xl bg-[#131724] border border-[#22293b]">
                    <div className="text-neutral-400 text-[10px]">Total Rows</div>
                    <div className="text-base font-bold text-white font-mono">{parseResult.totalRows}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#131724] border border-[#22293b]">
                    <div className="text-emerald-400 text-[10px]">Valid Candidates</div>
                    <div className="text-base font-bold text-emerald-400 font-mono">
                      {parseResult.validRows.length}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#131724] border border-[#22293b]">
                    <div className="text-amber-400 text-[10px]">Internal Duplicates</div>
                    <div className="text-base font-bold text-amber-400 font-mono">
                      {parseResult.internalDuplicatesCount}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#131724] border border-[#22293b]">
                    <div className="text-blue-400 text-[10px]">Existing Duplicates</div>
                    <div className="text-base font-bold text-blue-400 font-mono">
                      {parseResult.existingDuplicatesCount}
                    </div>
                  </div>
                </div>

                {/* Duplicate Policy */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-[#131726] border border-[#242c40] text-xs">
                  <span className="text-neutral-300">If a Bib number already exists in SQLite:</span>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onDuplicateUpdate}
                      onChange={(e) => setOnDuplicateUpdate(e.target.checked)}
                      className="rounded accent-[#d4af37]"
                    />
                    <span className="text-neutral-200">Update existing record with new details</span>
                  </label>
                </div>

                {/* Invalid Rows warnings if any */}
                {parseResult.invalidRows.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-800/40 text-xs space-y-1">
                    <div className="font-bold text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                      <span>{parseResult.invalidRows.length} Rows skipped due to errors:</span>
                    </div>
                    <div className="max-h-24 overflow-y-auto text-[11px] text-amber-200/80 space-y-0.5 font-mono">
                      {parseResult.invalidRows.map((inv) => (
                        <div key={inv.rowNumber}>
                          • Row {inv.rowNumber}: {inv.errors.join(', ')}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Sample Preview Rows */}
                <div className="border border-[#22293c] rounded-xl overflow-hidden">
                  <div className="px-3 py-1.5 bg-[#141926] text-[11px] font-mono text-neutral-400">
                    Preview of first 5 valid records to be committed:
                  </div>
                  <div className="divide-y divide-[#1e2538] text-xs">
                    {parseResult.validRows.slice(0, 5).map((r) => (
                      <div key={r.rowNumber} className="px-3 py-2 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-bold text-[#ffd54f]">
                            #{r.data.bib_number}
                          </span>
                          <span className="text-neutral-200">{r.data.full_name}</span>
                        </div>
                        <span className="text-neutral-400 text-[11px]">{r.data.category}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {importStatusMessage && (
              <div className="p-3 rounded-xl bg-[#141e2e] border border-[#2b3d5c] text-xs text-[#fed22d] font-mono">
                {importStatusMessage}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#21283c]">
              <button
                type="button"
                onClick={() => {
                  setIsImportModalOpen(false);
                  setParseResult(null);
                }}
                className="px-4 py-2 rounded-xl bg-[#141926] text-neutral-300 hover:text-white text-xs"
              >
                Close
              </button>
              <button
                type="button"
                disabled={!parseResult || !parseResult.canImport || isLoading}
                onClick={handleExecuteImport}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold text-xs shadow-md hover:brightness-110 disabled:opacity-40"
              >
                {isLoading ? 'Importing into SQLite...' : `Confirm Import (${parseResult?.validRows.length || 0} Runners)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
