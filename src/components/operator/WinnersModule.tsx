import React, { useState, useEffect } from 'react';
import {
  History,
  CheckCircle,
  XCircle,
  Search,
  Filter,
  FileSpreadsheet,
  ShieldAlert,
} from 'lucide-react';
import type { DrawRecord } from '@/types';
import { StorageService } from '@/services/storage';
import { ImportExportService } from '@/services/importExport';
import { soundEngine } from '@/services/audio';
import { getPrizeTierConfig } from '@/constants/theme';

export const WinnersModule: React.FC = () => {
  const [draws, setDraws] = useState<DrawRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'invalidated'>('all');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const loadDrawHistory = async () => {
    setIsLoading(true);
    try {
      const list = await StorageService.getDrawHistory();
      setDraws(list);
    } catch (err) {
      console.error('Failed to load draw history:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadDrawHistory();
  }, []);

  const filteredDraws = draws.filter((d) => {
    if (statusFilter !== 'all' && d.draw_status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const matchBib = d.bib_number_snapshot.toLowerCase().includes(q);
      const matchName = d.participant_name_snapshot.toLowerCase().includes(q);
      const matchPrize = d.prize_name.toLowerCase().includes(q);
      if (!matchBib && !matchName && !matchPrize) return false;
    }
    return true;
  });

  const confirmedWinnersCount = draws.filter((d) => d.draw_status === 'confirmed').length;
  const invalidatedCount = draws.filter((d) => d.draw_status === 'invalidated').length;

  return (
    <div className="space-y-6">
      {/* Top Stat Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-[#0c101a] border border-[#1e2538] flex items-center justify-between">
          <div>
            <span className="text-xs font-mono uppercase text-neutral-400">Total Draws Conducted</span>
            <div className="text-2xl font-serif font-bold text-white mt-1">{draws.length}</div>
          </div>
          <History className="w-8 h-8 text-[#fed22d]/30" />
        </div>

        <div className="p-4 rounded-xl bg-[#0c101a] border border-[#1e2538] flex items-center justify-between">
          <div>
            <span className="text-xs font-mono uppercase text-emerald-400">Confirmed Champions</span>
            <div className="text-2xl font-serif font-bold text-emerald-400 mt-1">{confirmedWinnersCount}</div>
          </div>
          <CheckCircle className="w-8 h-8 text-emerald-500/30" />
        </div>

        <div className="p-4 rounded-xl bg-[#0c101a] border border-[#1e2538] flex items-center justify-between">
          <div>
            <span className="text-xs font-mono uppercase text-red-400">Invalidated Redraws</span>
            <div className="text-2xl font-serif font-bold text-red-400 mt-1">{invalidatedCount}</div>
          </div>
          <ShieldAlert className="w-8 h-8 text-red-500/30" />
        </div>
      </div>

      {/* Control Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 p-4 rounded-2xl bg-[#0a0d14] border border-[#1e2538]">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative min-w-[240px] flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              placeholder="Search winning bib, name, or prize..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-[#121622] border border-[#232b40] rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#d4af37]"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-neutral-400" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'confirmed' | 'invalidated')}
              className="bg-[#121622] border border-[#232b40] rounded-xl px-3 py-2 text-xs text-neutral-300 focus:outline-none focus:border-[#d4af37]"
            >
              <option value="all">All Draw Records</option>
              <option value="confirmed">Confirmed Winners Only</option>
              <option value="invalidated">Invalidated Entries Only</option>
            </select>
          </div>
        </div>

        <button
          onClick={() => {
            soundEngine.playClick();
            ImportExportService.exportDrawHistoryExcel(draws);
          }}
          disabled={draws.length === 0}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#141a28] border border-[#26324d] text-xs text-[#fed22d] hover:border-[#d4af37]/60 hover:text-white transition-all disabled:opacity-40"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-[#ffd54f]" />
          <span>Export Official Results (Excel)</span>
        </button>
      </div>

      {/* Draws Audit Table */}
      <div className="rounded-2xl bg-[#0a0d14] border border-[#1b2234] overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0e121d] border-b border-[#1f273c] text-neutral-400 font-mono text-[11px] uppercase tracking-wider">
                <th className="py-3 px-4">Prize Category</th>
                <th className="py-3 px-4">Winning Bib #</th>
                <th className="py-3 px-4">Runner Name</th>
                <th className="py-3 px-4">Candidate Pool</th>
                <th className="py-3 px-4">Status & Audit Notes</th>
                <th className="py-3 px-4 text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#171d2c]">
              {filteredDraws.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-neutral-500 font-sans">
                    {isLoading ? 'Querying draw history from SQLite...' : 'No completed draw records yet.'}
                  </td>
                </tr>
              ) : (
                filteredDraws.map((d) => {
                  const tierConfig = getPrizeTierConfig(d.prize_tier);
                  return (
                    <tr key={d.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3 px-4">
                        <span
                          className={`text-[9px] font-mono tracking-widest uppercase px-2 py-0.5 rounded-full border mr-2 ${tierConfig.badgeClass}`}
                        >
                          {d.prize_tier}
                        </span>
                        <span className="font-serif font-bold text-white">{d.prize_name}</span>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-base text-[#ffd54f]">
                        #{d.bib_number_snapshot}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-neutral-200">
                          {d.participant_name_snapshot}
                        </div>
                        <div className="text-[10px] text-neutral-500">{d.category_snapshot}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-neutral-400">
                        {d.candidate_pool_size.toLocaleString()} eligible
                      </td>
                      <td className="py-3 px-4">
                        {d.draw_status === 'confirmed' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-950/40 text-emerald-300 border border-emerald-600/30 text-[10px] font-mono">
                            <CheckCircle className="w-3 h-3 text-emerald-400" />
                            CONFIRMED WINNER
                          </span>
                        )}
                        {d.draw_status === 'invalidated' && (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-950/40 text-red-300 border border-red-600/30 text-[10px] font-mono">
                              <XCircle className="w-3 h-3 text-red-400" />
                              INVALIDATED
                            </span>
                            {d.invalidation_reason && (
                              <div className="text-[10px] text-neutral-400 italic">
                                Reason: {d.invalidation_reason}
                              </div>
                            )}
                          </div>
                        )}
                        {d.draw_status === 'pending_confirmation' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-yellow-950/40 text-yellow-300 border border-yellow-600/30 text-[10px] font-mono">
                            PENDING VERIFICATION
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[11px] text-neutral-400">
                        {new Date(d.drawn_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
