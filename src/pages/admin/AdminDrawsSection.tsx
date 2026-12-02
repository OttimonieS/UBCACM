import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Search,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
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
import { superAdminApi, type AdminDrawSession } from '@/services/superAdminApi';
import type { DrawRecord } from '@/types';
import {
  FeedbackBanner,
  formatDateTime,
  getPrizeTierBadgeMeta,
  type FeedbackState,
} from './adminShared';

interface AdminDrawsSectionProps {
  sessions: AdminDrawSession[];
  totalDraws: number;
  onChanged: () => Promise<void>;
}

export const AdminDrawsSection: React.FC<AdminDrawsSectionProps> = ({
  sessions,
  totalDraws,
  onChanged,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => {
    const firstPending = sessions.find((s) => s.pending_count > 0);
    return firstPending ? new Set([firstPending.session_key]) : new Set();
  });
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  // Controlled recovery modal
  const [recoveryTarget, setRecoveryTarget] = useState<{
    draw: DrawRecord;
    action: 'confirm_pending' | 'invalidate_or_revoke';
  } | null>(null);
  const [recoveryReason, setRecoveryReason] = useState('');
  const [isApplyingRecovery, setIsApplyingRecovery] = useState(false);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions.filter((s) => {
      if (statusFilter !== 'ALL' && s.session_status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.prize_name.toLowerCase().includes(q) ||
        s.draws.some(
          (d) =>
            d.bib_number_snapshot.toLowerCase().includes(q) ||
            d.participant_name_snapshot.toLowerCase().includes(q)
        )
      );
    });
  }, [sessions, search, statusFilter]);

  const toggleSession = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSubmitRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryTarget) return;
    if (recoveryReason.trim().length < 5) {
      setFeedback({
        type: 'error',
        message: 'Enter a clear audit reason (minimum 5 characters) before continuing.',
      });
      return;
    }

    setIsApplyingRecovery(true);
    try {
      await superAdminApi.correctWinner(
        recoveryTarget.draw.id,
        recoveryTarget.action,
        recoveryReason.trim()
      );
      setFeedback({
        type: 'success',
        message: `Administrative recovery applied to draw #${recoveryTarget.draw.bib_number_snapshot}.`,
      });
      setRecoveryTarget(null);
      setRecoveryReason('');
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to apply draw recovery.',
      });
    } finally {
      setIsApplyingRecovery(false);
    }
  };

  return (
    <div className="space-y-4">
      <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <div className="rounded-xl border border-sky-500/35 bg-sky-950/25 px-4 py-3 text-xs text-sky-100 flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
        <div>
          <strong>Live Draw Operations Stay on Stage Control Room:</strong> Random winner selection
          and projector animations cannot be triggered from System Admin. Use this section strictly
          to inspect draw sessions ({sessions.length} sessions · {totalDraws} records) and perform
          audited status recovery if an operational session stalled or requires correction.
        </div>
      </div>

      <Panel>
        <PanelHeader
          title="Draw Sessions & Controlled Recovery Monitor"
          subtitle="Grouped draw batches preserving requested vs confirmed vs invalidated outcomes"
        />
        <PanelBody className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8EA6BF] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search prize name, Bib number, or winner..."
                className="pl-8"
              />
            </div>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">All Session States ({sessions.length})</option>
              <option value="pending">Pending Verification</option>
              <option value="completed">Completed</option>
              <option value="partial">Partial</option>
              <option value="invalidated">Invalidated</option>
            </Select>
          </div>

          {filteredSessions.length === 0 ? (
            <EmptyState
              title="No matching draw sessions"
              description="Draw sessions recorded from the Stage Control Room appear here."
            />
          ) : (
            <div className="space-y-2.5">
              {filteredSessions.map((session) => {
                const isExpanded = expandedKeys.has(session.session_key);
                const tierMeta = getPrizeTierBadgeMeta(session.prize_tier);
                const statusTone =
                  session.session_status === 'completed'
                    ? 'teal'
                    : session.session_status === 'pending'
                      ? 'gold'
                      : session.session_status === 'invalidated'
                        ? 'danger'
                        : 'blue';

                return (
                  <div
                    key={session.session_key}
                    className="rounded-xl border border-[#1B3654] bg-[#071B32] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSession(session.session_key)}
                      className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#0B233F] transition-colors text-left"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-[#9BAFC2] shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-[#9BAFC2] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F5F8FC] truncate">
                            {session.prize_name}
                          </div>
                          <div className="text-[11px] text-[#8EA6BF] font-mono">
                            Drawn: {formatDateTime(session.drawn_at)} · Requested:{' '}
                            {session.requested_quantity}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={tierMeta.tone}>{tierMeta.label}</Badge>
                        <Badge tone={statusTone}>{session.session_status.toUpperCase()}</Badge>
                        <span className="text-[11px] font-mono text-[#9BAFC2]">
                          {session.confirmed_count} confirmed · {session.pending_count} pending ·{' '}
                          {session.invalidated_count + session.skipped_count} void
                        </span>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-[#152D49] p-3 bg-[#051426]">
                        <TableWrapper>
                          <Table>
                            <thead>
                              <tr>
                                <Th>Bib</Th>
                                <Th>Participant</Th>
                                <Th>Category</Th>
                                <Th>Pool</Th>
                                <Th>Draw Status</Th>
                                <Th>Call Status</Th>
                                <Th>Reason</Th>
                                <Th className="text-right">Recovery</Th>
                              </tr>
                            </thead>
                            <tbody>
                              {session.draws.map((d) => (
                                <tr key={d.id} className="border-t border-[#132A45]">
                                  <Td className="font-mono text-xs text-amber-300">
                                    {d.bib_number_snapshot}
                                  </Td>
                                  <Td className="text-xs text-[#F5F8FC]">
                                    {d.participant_name_snapshot}
                                  </Td>
                                  <Td className="text-xs text-[#9BAFC2]">{d.category_snapshot}</Td>
                                  <Td className="font-mono text-xs text-[#9BAFC2]">
                                    {d.candidate_pool_size}
                                  </Td>
                                  <Td>
                                    <Badge
                                      tone={
                                        d.draw_status === 'confirmed'
                                          ? 'teal'
                                          : d.draw_status === 'pending_confirmation'
                                            ? 'gold'
                                            : 'danger'
                                      }
                                    >
                                      {d.draw_status}
                                    </Badge>
                                  </Td>
                                  <Td className="text-[11px] text-[#9BAFC2]">
                                    {d.call_status || '—'}
                                  </Td>
                                  <Td className="text-[11px] text-[#8EA6BF] max-w-xs truncate">
                                    {d.invalidation_reason || d.skip_reason || '—'}
                                  </Td>
                                  <Td className="text-right">
                                    <div className="inline-flex items-center gap-1 justify-end">
                                      {d.draw_status === 'pending_confirmation' && (
                                        <Button
                                          variant="success"
                                          size="xs"
                                          leftIcon={<CheckCircle2 className="w-3 h-3" />}
                                          onClick={() => {
                                            setRecoveryReason('');
                                            setRecoveryTarget({
                                              draw: d,
                                              action: 'confirm_pending',
                                            });
                                          }}
                                        >
                                          Confirm
                                        </Button>
                                      )}
                                      {(d.draw_status === 'pending_confirmation' ||
                                        d.draw_status === 'confirmed') && (
                                        <Button
                                          variant="destructive"
                                          size="xs"
                                          leftIcon={<XCircle className="w-3 h-3" />}
                                          onClick={() => {
                                            setRecoveryReason('');
                                            setRecoveryTarget({
                                              draw: d,
                                              action: 'invalidate_or_revoke',
                                            });
                                          }}
                                        >
                                          Revoke
                                        </Button>
                                      )}
                                    </div>
                                  </Td>
                                </tr>
                              ))}
                            </tbody>
                          </Table>
                        </TableWrapper>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </PanelBody>
      </Panel>

      {/* Controlled Recovery Modal */}
      <Modal
        open={Boolean(recoveryTarget)}
        onClose={() => setRecoveryTarget(null)}
        title={
          recoveryTarget?.action === 'confirm_pending'
            ? `Recover & Confirm Pending Draw #${recoveryTarget.draw.bib_number_snapshot}`
            : `Revoke / Invalidate Draw #${recoveryTarget?.draw.bib_number_snapshot || ''}`
        }
        subtitle="Audited administrative status recovery. Changes remaining prize stock and participant eligibility."
        maxWidthClass="max-w-md"
      >
        {recoveryTarget && (
          <form onSubmit={handleSubmitRecovery} className="space-y-4">
            <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 text-xs space-y-1">
              <div>
                <span className="text-[#9BAFC2]">Runner:</span>{' '}
                <strong className="text-[#F5F8FC]">
                  {recoveryTarget.draw.participant_name_snapshot}
                </strong>{' '}
                ({recoveryTarget.draw.category_snapshot})
              </div>
              <div>
                <span className="text-[#9BAFC2]">Prize:</span>{' '}
                <strong className="text-[#F5F8FC]">{recoveryTarget.draw.prize_name}</strong>
              </div>
              <div>
                <span className="text-[#9BAFC2]">Current Status:</span>{' '}
                <span className="font-mono text-amber-300">{recoveryTarget.draw.draw_status}</span>
              </div>
            </div>

            <FormField
              label="Mandatory Audit Reason"
              htmlFor="admin-draw-recovery-reason"
              hint="Recorded verbatim in immutable System Activity Logs with before/after values."
              required
            >
              <Textarea
                id="admin-draw-recovery-reason"
                rows={3}
                value={recoveryReason}
                onChange={(e) => setRecoveryReason(e.target.value)}
                placeholder="Explain why this draw record is being confirmed or invalidated..."
                required
              />
            </FormField>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setRecoveryTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={
                  recoveryTarget.action === 'confirm_pending' ? 'success' : 'destructive'
                }
                isLoading={isApplyingRecovery}
              >
                {recoveryTarget.action === 'confirm_pending'
                  ? 'Confirm Pending Winner'
                  : 'Invalidate / Revoke Draw'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
