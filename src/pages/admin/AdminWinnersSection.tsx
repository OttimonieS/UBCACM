import React, { useMemo, useState } from 'react';
import { Download, Eye, Search, ShieldAlert } from 'lucide-react';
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
  Table,
  TableWrapper,
  Td,
  Textarea,
  Th,
} from '@/components/ui';
import { ImportExportService } from '@/services/importExport';
import { superAdminApi, type AdminPrizeSummary } from '@/services/superAdminApi';
import type { DrawRecord, PrizeReceipt } from '@/types';
import {
  csvEscape,
  FeedbackBanner,
  formatDateTime,
  getPrizeTierBadgeMeta,
  type FeedbackState,
} from './adminShared';

interface AdminWinnersSectionProps {
  winners: DrawRecord[];
  prizes: AdminPrizeSummary[];
  receipts: PrizeReceipt[];
  onChanged: () => Promise<void>;
}

export const AdminWinnersSection: React.FC<AdminWinnersSectionProps> = ({
  winners,
  prizes,
  receipts,
  onChanged,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const [inspectTarget, setInspectTarget] = useState<DrawRecord | null>(null);
  const [correctionTarget, setCorrectionTarget] = useState<DrawRecord | null>(null);
  const [correctionAction, setCorrectionAction] = useState<
    'confirm_pending' | 'invalidate_or_revoke'
  >('invalidate_or_revoke');
  const [correctionReason, setCorrectionReason] = useState('');
  const [isApplying, setIsApplying] = useState(false);

  const receiptByDrawId = useMemo(() => {
    const map = new Map<string, PrizeReceipt>();
    for (const r of receipts) {
      map.set(r.draw_id, r);
    }
    return map;
  }, [receipts]);

  const prizeById = useMemo(() => {
    const map = new Map<string, AdminPrizeSummary>();
    for (const p of prizes) {
      map.set(p.id, p);
    }
    return map;
  }, [prizes]);

  const filteredWinners = useMemo(() => {
    const q = search.trim().toLowerCase();
    return winners.filter((w) => {
      if (statusFilter !== 'ALL' && w.draw_status !== statusFilter) return false;
      if (tierFilter !== 'ALL' && w.prize_tier !== tierFilter) return false;
      if (!q) return true;
      const receipt = receiptByDrawId.get(w.id);
      return (
        w.bib_number_snapshot.toLowerCase().includes(q) ||
        w.participant_name_snapshot.toLowerCase().includes(q) ||
        w.prize_name.toLowerCase().includes(q) ||
        w.category_snapshot.toLowerCase().includes(q) ||
        (receipt?.receipt_number.toLowerCase().includes(q) ?? false)
      );
    });
  }, [winners, statusFilter, tierFilter, search, receiptByDrawId]);

  const handleExportCsv = () => {
    const header = [
      'Draw ID',
      'Bib Number',
      'Winner Name',
      'Category',
      'Prize Name',
      'Prize Tier',
      'Draw Status',
      'Call Status',
      'Receipt Number',
      'Receipt Status',
      'Drawn At',
      'Confirmed At',
    ].join(',');
    const rows = filteredWinners.map((w) => {
      const receipt = receiptByDrawId.get(w.id);
      return [
        csvEscape(w.id),
        csvEscape(w.bib_number_snapshot),
        csvEscape(w.participant_name_snapshot),
        csvEscape(w.category_snapshot),
        csvEscape(w.prize_name),
        csvEscape(w.prize_tier),
        csvEscape(w.draw_status),
        csvEscape(w.call_status || ''),
        csvEscape(receipt?.receipt_number || ''),
        csvEscape(receipt?.status || w.receipt_status || ''),
        csvEscape(w.drawn_at),
        csvEscape(w.confirmed_at || ''),
      ].join(',');
    });
    ImportExportService.downloadFile(
      [header, ...rows].join('\r\n'),
      'super_admin_winners_ledger.csv',
      'text/csv;charset=utf-8;'
    );
  };

  const openCorrection = (w: DrawRecord) => {
    setCorrectionTarget(w);
    setCorrectionAction(
      w.draw_status === 'pending_confirmation' ? 'confirm_pending' : 'invalidate_or_revoke'
    );
    setCorrectionReason('');
  };

  const handleApplyCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionTarget) return;
    if (correctionReason.trim().length < 5) {
      setFeedback({
        type: 'error',
        message: 'A detailed audit reason (at least 5 characters) is mandatory.',
      });
      return;
    }

    setIsApplying(true);
    try {
      await superAdminApi.correctWinner(
        correctionTarget.id,
        correctionAction,
        correctionReason.trim()
      );
      setFeedback({
        type: 'success',
        message: `Winner correction applied for Bib #${correctionTarget.bib_number_snapshot}.`,
      });
      setCorrectionTarget(null);
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to apply winner correction.',
      });
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="space-y-4">
      <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <Panel>
        <PanelHeader
          title="Winner Ledger, Prize Links & Receipt Handover"
          subtitle="Full relationship tracking between participant, prize snapshot, draw outcome, and handover receipt"
          action={
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Download className="w-3.5 h-3.5" />}
                onClick={handleExportCsv}
              >
                Export CSV
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Download className="w-3.5 h-3.5" />}
                onClick={() =>
                  ImportExportService.exportDrawHistoryExcel(
                    filteredWinners,
                    'super_admin_winners_ledger.xlsx'
                  )
                }
              >
                Export XLSX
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
                placeholder="Search Bib, winner, prize, or receipt no..."
                className="pl-8"
              />
            </div>
              <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="ALL">All Draw Statuses ({winners.length})</option>
                <option value="confirmed">Confirmed</option>
                <option value="pending_confirmation">Pending</option>
                <option value="invalidated">Invalidated</option>
              </Select>
            <Select value={tierFilter} onChange={(e) => setTierFilter(e.target.value)}>
              <option value="ALL">All Prize Tiers</option>
              <option value="grand">Grand Prize</option>
              <option value="main">Main Prize</option>
              <option value="special">Special Prize</option>
              <option value="lucky">Lucky Draw</option>
            </Select>
          </div>

          {filteredWinners.length === 0 ? (
            <EmptyState
              title="No matching winner records"
              description="Confirmed, pending, and invalidated draw winners appear here."
            />
          ) : (
            <TableWrapper>
              <Table>
                <thead>
                  <tr>
                    <Th>Bib Number</Th>
                    <Th>Winner Name</Th>
                    <Th>Category</Th>
                    <Th>Prize Snapshot</Th>
                    <Th>Tier</Th>
                    <Th>Draw Status</Th>
                    <Th>Receipt</Th>
                    <Th>Drawn At</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {filteredWinners.map((w) => {
                    const receipt = receiptByDrawId.get(w.id);
                    const tierMeta = getPrizeTierBadgeMeta(w.prize_tier);
                    return (
                      <tr key={w.id} className="border-t border-[#152D49]">
                        <Td className="font-mono text-xs font-bold text-amber-300">
                          {w.bib_number_snapshot}
                        </Td>
                        <Td className="text-xs font-medium text-[#F5F8FC]">
                          {w.participant_name_snapshot}
                        </Td>
                        <Td className="text-xs text-[#9BAFC2]">{w.category_snapshot}</Td>
                        <Td className="text-xs text-[#F5F8FC]">{w.prize_name}</Td>
                        <Td>
                          <Badge tone={tierMeta.tone}>{tierMeta.label}</Badge>
                        </Td>
                        <Td>
                          <Badge
                            tone={
                              w.draw_status === 'confirmed'
                                ? 'teal'
                                : w.draw_status === 'pending_confirmation'
                                  ? 'gold'
                                  : 'danger'
                            }
                          >
                            {w.draw_status}
                          </Badge>
                        </Td>
                        <Td className="text-xs text-[#9BAFC2]">
                          {receipt ? (
                            <span className="font-mono text-[11px] text-[#5EEAD4]">
                              {receipt.receipt_number} ({receipt.status})
                            </span>
                          ) : (
                            w.receipt_status || '—'
                          )}
                        </Td>
                        <Td className="text-[11px] text-[#9BAFC2] whitespace-nowrap">
                          {formatDateTime(w.drawn_at)}
                        </Td>
                        <Td className="text-right">
                          <div className="inline-flex items-center gap-1 justify-end">
                            <Button
                              variant="tertiary"
                              size="xs"
                              onClick={() => setInspectTarget(w)}
                              title="Inspect relationships"
                            >
                              <Eye className="w-3.5 h-3.5 text-sky-300" />
                            </Button>
                            {w.draw_status !== 'invalidated' && (
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => openCorrection(w)}
                              >
                                Correct
                              </Button>
                            )}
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

      {/* Relationship Inspector Modal */}
      <Modal
        open={Boolean(inspectTarget)}
        onClose={() => setInspectTarget(null)}
        title={`Winner Record Detail · Bib #${inspectTarget?.bib_number_snapshot || ''}`}
        subtitle={`Draw ID: ${inspectTarget?.id || ''}`}
        maxWidthClass="max-w-xl"
      >
        {inspectTarget && (() => {
          const linkedPrize = prizeById.get(inspectTarget.prize_id);
          const linkedReceipt = receiptByDrawId.get(inspectTarget.id);
          return (
            <div className="space-y-3 text-xs">
              <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 space-y-1.5">
                <div className="text-[11px] uppercase tracking-wider text-sky-300 font-semibold">
                  Participant Link
                </div>
                <div>Participant ID: {inspectTarget.participant_id}</div>
                <div>Snapshot Name: {inspectTarget.participant_name_snapshot}</div>
                <div>Snapshot Bib: {inspectTarget.bib_number_snapshot}</div>
                <div>Snapshot Category: {inspectTarget.category_snapshot}</div>
              </div>

              <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 space-y-1.5">
                <div className="text-[11px] uppercase tracking-wider text-amber-300 font-semibold">
                  Prize Link & Snapshot
                </div>
                <div>Prize ID: {inspectTarget.prize_id}</div>
                <div>Recorded Winner Snapshot: {inspectTarget.prize_name} ({inspectTarget.prize_tier})</div>
                <div>
                  Current Prize Catalog Title:{' '}
                  {linkedPrize
                    ? `${linkedPrize.name} (${linkedPrize.status || 'active'})`
                    : 'Not in active list'}
                </div>
              </div>

              <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 space-y-1.5">
                <div className="text-[11px] uppercase tracking-wider text-[#5EEAD4] font-semibold">
                  Handover Receipt & Verification
                </div>
                <div>Draw Status: {inspectTarget.draw_status}</div>
                <div>Call Status: {inspectTarget.call_status || '—'}</div>
                <div>Invalidation / Skip Reason: {inspectTarget.invalidation_reason || inspectTarget.skip_reason || '—'}</div>
                {linkedReceipt ? (
                  <>
                    <div>Receipt No: {linkedReceipt.receipt_number}</div>
                    <div>Receipt Status: {linkedReceipt.status}</div>
                    <div>Authorized Staff: {linkedReceipt.authorized_staff}</div>
                    <div>Handover Date: {formatDateTime(linkedReceipt.handover_date)}</div>
                  </>
                ) : (
                  <div className="text-[#8EA6BF]">No handover receipt issued yet.</div>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Sensitive Correction Modal */}
      <Modal
        open={Boolean(correctionTarget)}
        onClose={() => setCorrectionTarget(null)}
        title={`Audited Winner Correction · Bib #${correctionTarget?.bib_number_snapshot || ''}`}
        subtitle="Sensitive change recorded permanently with before/after diff in immutable audit logs."
        maxWidthClass="max-w-md"
      >
        {correctionTarget && (
          <form onSubmit={handleApplyCorrection} className="space-y-4">
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-100 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div>
                You are modifying winner record for{' '}
                <strong>{correctionTarget.participant_name_snapshot}</strong> ({correctionTarget.prize_name}).
                Revoking returns prize quantity to remaining pool if eligible.
              </div>
            </div>

            <FormField label="Correction Action" htmlFor="winner-correct-action">
              <Select
                id="winner-correct-action"
                value={correctionAction}
                onChange={(e) =>
                  setCorrectionAction(e.target.value as 'confirm_pending' | 'invalidate_or_revoke')
                }
              >
                {correctionTarget.draw_status === 'pending_confirmation' && (
                  <option value="confirm_pending">Confirm Pending Winner</option>
                )}
                <option value="invalidate_or_revoke">Invalidate / Revoke Winner Record</option>
              </Select>
            </FormField>

            <FormField label="Mandatory Audit Reason" htmlFor="winner-correct-reason" required>
              <Textarea
                id="winner-correct-reason"
                rows={3}
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="Document committee approval or discrepancy details..."
                required
              />
            </FormField>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCorrectionTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="destructive" isLoading={isApplying}>
                Apply Audited Correction
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
