import React, { useState } from 'react';
import { AlertTriangle, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import {
  Badge,
  FormField,
  Input,
  Modal,
  Panel,
  PanelBody,
  PanelHeader,
  Select,
  Switch,
} from '@/components/ui';
import {
  superAdminApi,
  type TestResetPreview,
  type TestResetRequest,
  type TestResetScope,
} from '@/services/superAdminApi';
import { FeedbackBanner, type FeedbackState } from './adminShared';

interface AdminTestResetPanelProps {
  onRefresh: () => Promise<void>;
}

export const AdminTestResetPanel: React.FC<AdminTestResetPanelProps> = ({ onRefresh }) => {
  const [scope, setScope] = useState<TestResetScope>('unlinked_participants_only');
  const [bibFrom, setBibFrom] = useState('');
  const [bibTo, setBibTo] = useState('');
  const [createdAfter, setCreatedAfter] = useState('');
  const [includeLinkedDraws, setIncludeLinkedDraws] = useState(false);
  const [resetStageState, setResetStageState] = useState(false);

  const [previewing, setPreviewing] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [preview, setPreview] = useState<TestResetPreview | null>(null);
  const [reason, setReason] = useState('');
  const [confirmationPhrase, setConfirmationPhrase] = useState('');
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const buildRequest = (): TestResetRequest => ({
    scope,
    bib_from: scope === 'bib_range_or_batch' && bibFrom.trim() ? bibFrom.trim() : undefined,
    bib_to: scope === 'bib_range_or_batch' && bibTo.trim() ? bibTo.trim() : undefined,
    created_after:
      scope === 'bib_range_or_batch' && createdAfter.trim() ? createdAfter.trim() : undefined,
    include_linked_draws: scope === 'unlinked_participants_only' ? false : includeLinkedDraws,
    reset_stage_state: resetStageState,
    reason: reason.trim(),
    confirmation_phrase: confirmationPhrase.trim(),
  });

  const handleScopeChange = (nextScope: TestResetScope) => {
    setScope(nextScope);
    if (nextScope === 'unlinked_participants_only') {
      setIncludeLinkedDraws(false);
    } else if (nextScope === 'all_test_event_data') {
      setIncludeLinkedDraws(true);
      setResetStageState(true);
    }
    setFeedback(null);
  };

  const handlePreview = async () => {
    setPreviewing(true);
    setFeedback(null);
    setModalError(null);
    try {
      const result = await superAdminApi.previewTestReset(buildRequest());
      setPreview(result);
      setConfirmationPhrase('');
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to preview reset scope.',
      });
    } finally {
      setPreviewing(false);
    }
  };

  const handleExecute = async () => {
    if (!preview) return;
    setExecuting(true);
    setModalError(null);
    try {
      const result = await superAdminApi.executeTestReset(buildRequest());
      setPreview(null);
      setReason('');
      setConfirmationPhrase('');
      await onRefresh();
      setFeedback({
        type: 'success',
        message: `Reset completed atomically: removed ${result.deleted_participants.toLocaleString()} participant(s), ${result.deleted_draws.toLocaleString()} draw(s), ${result.deleted_receipts.toLocaleString()} receipt(s); restored ${result.restored_prize_units} prize stock unit(s). Pre-reset backup: ${result.backup_file_name ?? 'saved'}.`,
      });
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Transactional test reset failed.');
    } finally {
      setExecuting(false);
    }
  };

  const hasTargets =
    preview !== null &&
    (preview.target_participants > 0 || preview.target_draws > 0 || preview.target_receipts > 0);
  const blockedFullReset =
    preview !== null &&
    preview.scope === 'all_test_event_data' &&
    preview.blocked_participants_with_draws > 0 &&
    !includeLinkedDraws;
  const phraseMatches =
    preview !== null && confirmationPhrase.trim() === preview.required_confirmation_phrase;
  const reasonValid = reason.trim().length >= 5;
  const canExecute = hasTargets && !blockedFullReset && phraseMatches && reasonValid && !executing;

  return (
    <Panel data-testid="admin-test-reset-panel" className="border-[#5B2133]">
      <PanelHeader
        title="Safe Test Data & Pre-Event Reset"
        subtitle="Dry-run preview, dependency-ordered FK cleanup, automatic pre-reset SQL backup, and prize stock restoration"
        action={<Badge tone="danger">SUPER_ADMIN ONLY</Badge>}
      />
      <PanelBody className="space-y-4">
        <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

        <div className="rounded-md border border-[#1B3654] bg-[#071B32] px-3 py-2.5 text-xs text-[#C7D4E2]">
          Prize catalog, user accounts, categories, draw settings, audit logs, and backup history
          are <span className="font-semibold text-[#F5F8FC]">always preserved</span>. MySQL foreign
          keys remain enforced throughout a single ACID transaction.
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField
            label="Reset Scope"
            hint="Choose whether to remove only unlinked dummy participants, a targeted Bib/timestamp batch, or all event test data."
            className="md:col-span-2"
          >
            <Select
              value={scope}
              onChange={(e) => handleScopeChange(e.target.value as TestResetScope)}
              data-testid="test-reset-scope-select"
            >
              <option value="unlinked_participants_only">
                Unlinked Test Participants Only (Preserves all draw winners & receipts)
              </option>
              <option value="bib_range_or_batch">
                Scoped Batch / Bib Range / Created After Timestamp
              </option>
              <option value="all_test_event_data">
                Full Pre-Event Reset (All Participants, Draws & Receipts)
              </option>
            </Select>
          </FormField>

          {scope === 'bib_range_or_batch' && (
            <>
              <FormField label="Bib From (optional)" hint="Inclusive lower Bib bound, e.g. 091000">
                <Input
                  value={bibFrom}
                  onChange={(e) => setBibFrom(e.target.value)}
                  placeholder="091232"
                  data-testid="test-reset-bib-from"
                />
              </FormField>
              <FormField label="Bib To (optional)" hint="Inclusive upper Bib bound, e.g. 092999">
                <Input
                  value={bibTo}
                  onChange={(e) => setBibTo(e.target.value)}
                  placeholder="092231"
                  data-testid="test-reset-bib-to"
                />
              </FormField>
              <FormField
                label="Created At or After (UTC ISO / MySQL DATETIME)"
                hint="Example: 2026-11-18T00:00:00Z — leave blank if filtering by Bib range only"
                className="md:col-span-2"
              >
                <Input
                  value={createdAfter}
                  onChange={(e) => setCreatedAfter(e.target.value)}
                  placeholder="2026-11-18T00:00:00Z"
                  data-testid="test-reset-created-after"
                />
              </FormField>
            </>
          )}
        </div>

        <div className="space-y-2.5 rounded-md border border-[#1B3654] bg-[#071B32]/80 p-3">
          {scope !== 'unlinked_participants_only' && (
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-[#F5F8FC]">
                  Also Delete Linked Draws & Prize Receipts
                </div>
                <div className="text-[11px] text-[#9BAFC2]">
                  Removes prize_receipts first, then draws, and restores prizes.remaining_quantity
                  for confirmed winners within this scope.
                </div>
              </div>
              <Switch
                checked={includeLinkedDraws}
                onChange={setIncludeLinkedDraws}
                aria-label="Also delete linked draws and prize receipts"
                data-testid="test-reset-include-draws-switch"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-[#F5F8FC]">
                Reset Live Stage Display to IDLE
              </div>
              <div className="text-[11px] text-[#9BAFC2]">
                Clears active stage spotlight winner/prize if you are resetting draw state.
              </div>
            </div>
            <Switch
              checked={resetStageState}
              onChange={setResetStageState}
              aria-label="Reset live stage display to IDLE"
              data-testid="test-reset-stage-switch"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <Button
            variant="destructive"
            size="sm"
            onClick={handlePreview}
            isLoading={previewing}
            data-testid="preview-test-reset-btn"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Preview Reset Scope
          </Button>
        </div>
      </PanelBody>

      <Modal
        open={preview !== null}
        title="Confirm Transactional Test Data Reset"
        subtitle="Review exact affected vs preserved records before creating pre-reset backup & executing"
        onClose={() => {
          if (!executing) {
            setPreview(null);
            setModalError(null);
          }
        }}
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={executing}
              onClick={() => {
                setPreview(null);
                setModalError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              isLoading={executing}
              disabled={!canExecute}
              onClick={handleExecute}
              data-testid="execute-test-reset-btn"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Execute Transactional Reset
            </Button>
          </>
        }
      >
        {preview && (
          <div className="space-y-4 text-xs" data-testid="test-reset-confirm-modal">
            {modalError && (
              <div className="rounded-md border border-[#7F1D1D] bg-[#3B0F14] px-3 py-2 text-[#FECACA]">
                {modalError}
              </div>
            )}

            <div className="flex items-start gap-2.5 rounded-md border border-[#92400E] bg-[#2D1A06] px-3 py-2.5 text-[#FDE68A]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#FBBF24]" />
              <div>
                An automatic MySQL `.sql` backup snapshot (`pre_test_reset`) is created before any
                delete runs. All deletions execute in FK dependency order inside one ACID
                transaction and roll back completely if any step fails.
              </div>
            </div>

            {preview.blocked_participants_with_draws > 0 && !includeLinkedDraws && (
              <div className="rounded-md border border-[#92400E] bg-[#2D1A06]/70 px-3 py-2 text-[#FCD34D]">
                {preview.blocked_participants_with_draws.toLocaleString()} participant(s) inside
                this scope are referenced by historical draws and will remain protected unless you
                enable &ldquo;Also Delete Linked Draws &amp; Prize Receipts&rdquo;.
              </div>
            )}

            {!hasTargets && (
              <div className="rounded-md border border-[#1B3654] bg-[#071B32] px-3 py-2.5 text-[#9BAFC2]">
                No participants, draws, or receipts matched the selected criteria.
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-md border border-[#5B2133] bg-[#2A0E17]/60 p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#FCA5A5]">
                  Permanently Deleted
                </div>
                <div className="flex justify-between">
                  <span className="text-[#E5B8C0]">Participants</span>
                  <span className="font-mono font-bold text-[#F5F8FC]" data-testid="preview-del-participants">
                    {preview.target_participants.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#E5B8C0]">Historical Draws</span>
                  <span className="font-mono font-bold text-[#F5F8FC]" data-testid="preview-del-draws">
                    {preview.target_draws.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#E5B8C0]">Prize Receipts</span>
                  <span className="font-mono font-bold text-[#F5F8FC]" data-testid="preview-del-receipts">
                    {preview.target_receipts.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#E5B8C0]">Stage Display Reset</span>
                  <span className="font-mono font-bold text-[#F5F8FC]">
                    {preview.stage_state_will_reset ? 'Yes (IDLE)' : 'No'}
                  </span>
                </div>
              </div>

              <div className="rounded-md border border-[#115E59] bg-[#062426]/60 p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5EEAD4]">
                  Preserved Untouched
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A7D8D2]">Participants</span>
                  <span className="font-mono font-bold text-[#F5F8FC]" data-testid="preview-keep-participants">
                    {preview.preserved_participants.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A7D8D2]">Draws / Receipts</span>
                  <span className="font-mono font-bold text-[#F5F8FC]">
                    {preview.preserved_draws.toLocaleString()} /{' '}
                    {preview.preserved_receipts.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A7D8D2]">Prizes Config</span>
                  <span className="font-mono font-bold text-[#F5F8FC]">
                    {preview.preserved_prizes.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A7D8D2]">User Accounts</span>
                  <span className="font-mono font-bold text-[#F5F8FC]">
                    {preview.preserved_users.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>

            {preview.sample_bibs.length > 0 && (
              <div className="rounded-md border border-[#1B3654] bg-[#071B32] px-3 py-2">
                <span className="text-[11px] text-[#9BAFC2]">Sample Target Bibs: </span>
                <span className="font-mono text-[#F5F8FC]">
                  {preview.sample_bibs.join(', ')}
                </span>
              </div>
            )}

            {preview.prize_stock_restorations.length > 0 && (
              <div className="rounded-md border border-[#1B3654] bg-[#071B32] p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9BAFC2]">
                  Prize Stock Restorations
                </div>
                {preview.prize_stock_restorations.map((item) => (
                  <div
                    key={item.prize_id}
                    className="flex items-center justify-between text-xs border-t border-[#142D49] pt-1"
                  >
                    <span className="text-[#F5F8FC]">{item.prize_name}</span>
                    <span className="font-mono text-[#5EEAD4]">
                      +{item.stock_restored} stock ({item.current_remaining} -&gt;{' '}
                      {item.projected_remaining} / {item.total_quantity})
                    </span>
                  </div>
                ))}
              </div>
            )}

            <FormField
              label="Administrative Audit Reason"
              required
              hint="Minimum 5 characters — recorded permanently in audit_logs."
            >
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Clearing pre-event dry run batch before race day"
                data-testid="test-reset-reason-input"
              />
            </FormField>

            <FormField
              label={`Confirmation Phrase — type ${preview.required_confirmation_phrase} exactly`}
              required
            >
              <Input
                value={confirmationPhrase}
                onChange={(e) => setConfirmationPhrase(e.target.value)}
                placeholder={preview.required_confirmation_phrase}
                leftIcon={<ShieldAlert className="w-3.5 h-3.5 text-[#FCA5A5]" />}
                data-testid="test-reset-phrase-input"
              />
            </FormField>
          </div>
        )}
      </Modal>
    </Panel>
  );
};
