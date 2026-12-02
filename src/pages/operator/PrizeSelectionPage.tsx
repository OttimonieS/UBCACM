import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Plus,
  Edit2,
  Trash2,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  AlertCircle,
  Upload,
  X,
  Box,
  Users,
  Award,
  Archive,
  Eye,
  EyeOff,
  Wifi,
  RefreshCw,
} from 'lucide-react';
import type {
  CanonicalStageScene,
  Prize,
  PrizeProjectorSyncStatus,
  PrizeShowcaseStatus,
  PrizeTier,
  PrizeImageSettings,
} from '@/types';
import { DEFAULT_PRIZE_IMAGE_SETTINGS } from '@/types';
import { StorageService, type PrizeInput } from '@/services/storage';
import { realtimeClient } from '@/services/realtimeClient';
import { stageSync } from '@/services/stageSync';
import { getPrizeTierBadgeMeta, usePrizeTiers } from '@/utils/prizeTierCatalog';
import { Button } from '@/components/common/Button';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { PrizeVisual } from '@/components/common/PrizeVisual';
import { PrizeImageAdjuster } from '@/components/operator/PrizeImageAdjuster';
import {
  Badge,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  Modal,
  Panel,
  PanelHeader,
  Select,
  Table,
  TableWrapper,
  Td,
  Textarea,
  Th,
} from '@/components/ui';

export interface PrizeSelectionPageProps {
  mode?: 'management' | 'selection';
  preparedPrizeId: string | null;
  currentStageScene?: CanonicalStageScene;
  drawMode?: 'single' | 'multiple';
  multiDrawQuantity?: number;
  onChangeDrawMode?: (mode: 'single' | 'multiple') => void;
  onChangeMultiDrawQuantity?: (qty: number) => void;
  onPrepareDraw: (prize: Prize) => Promise<void>;
  onPrizesChanged?: () => void;
}

const ACTIVE_DRAW_SCENES = new Set<CanonicalStageScene>([
  'COUNTDOWN',
  'BOX_ANIMATION',
  'NUMBER_SELECTION',
  'BOX_REVEAL',
]);

const ICON_STYLES = [
  { value: 'car', label: 'Electric Vehicle' },
  { value: 'plane', label: 'Runcation / Travel' },
  { value: 'phone', label: 'Smartphone / Tech' },
  { value: 'watch', label: 'Smart Running Watch' },
  { value: 'shoe', label: 'Carbon Racing Shoes' },
  { value: 'voucher', label: 'Cash / Reward Voucher' },
  { value: 'gift', label: 'Marathon Gift Box' },
];

export const PrizeSelectionPage: React.FC<PrizeSelectionPageProps> = ({
  mode = 'selection',
  preparedPrizeId,
  currentStageScene = 'WELCOME',
  drawMode = 'single',
  multiDrawQuantity = 2,
  onChangeDrawMode,
  onChangeMultiDrawQuantity,
  onPrepareDraw,
  onPrizesChanged,
}) => {
  const { activeTiers, tiers: allTiers } = usePrizeTiers();
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [selectedPrizeId, setSelectedPrizeId] = useState<string | null>(preparedPrizeId);
  const [eligiblePoolCount, setEligiblePoolCount] = useState<number>(0);
  const [drawStatsByPrize, setDrawStatsByPrize] = useState<
    Record<string, { total: number; confirmed: number; pending: number }>
  >({});
  const [syncStatus, setSyncStatus] = useState<PrizeProjectorSyncStatus>(() =>
    stageSync.getPrizeSyncStatus()
  );
  const [showArchived, setShowArchived] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isPreparing, setIsPreparing] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  // Add / Edit Prize Modal state
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingPrize, setEditingPrize] = useState<Prize | null>(null);
  const [formName, setFormName] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formTier, setFormTier] = useState<PrizeTier>('lucky');
  const [formQty, setFormQty] = useState<number>(1);
  const [formOrder, setFormOrder] = useState<number>(0);
  const [formStatus, setFormStatus] = useState<PrizeShowcaseStatus>('active');
  const [formIconStyle, setFormIconStyle] = useState<string>('gift');
  const [formImagePath, setFormImagePath] = useState<string>('');
  const [formImageSettings, setFormImageSettings] = useState<PrizeImageSettings>({
    ...DEFAULT_PRIZE_IMAGE_SETTINGS,
  });
  const [isSavingPrize, setIsSavingPrize] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // Delete / Archive confirmation
  const [prizeToDelete, setPrizeToDelete] = useState<Prize | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadPrizeData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [prizeList, stats, settings, draws] = await Promise.all([
        StorageService.getPrizes(),
        StorageService.getParticipantStats(),
        StorageService.getSettings(),
        StorageService.getDrawHistory(),
      ]);

      const perPrize: Record<string, { total: number; confirmed: number; pending: number }> = {};
      for (const d of draws) {
        if (!perPrize[d.prize_id]) {
          perPrize[d.prize_id] = { total: 0, confirmed: 0, pending: 0 };
        }
        perPrize[d.prize_id].total += 1;
        if (d.draw_status === 'confirmed') perPrize[d.prize_id].confirmed += 1;
        if (d.draw_status === 'pending_confirmation') perPrize[d.prize_id].pending += 1;
      }
      setDrawStatsByPrize(perPrize);

      let effectiveEligible = stats.eligible;
      if (!settings.allow_multiple_wins) {
        const confirmedIds = new Set(
          draws.filter((d) => d.draw_status === 'confirmed').map((d) => d.participant_id)
        );
        const eligibleParticipants = await StorageService.getParticipants(
          undefined,
          undefined,
          'eligible'
        );
        effectiveEligible = eligibleParticipants.filter(
          (p) => !confirmedIds.has(p.id)
        ).length;
      }

      setPrizes(prizeList);
      setEligiblePoolCount(effectiveEligible);

      const activeList = prizeList.filter((p) => p.status !== 'archived');
      setSelectedPrizeId((prev) => {
        if (prev && prizeList.some((p) => p.id === prev && p.status !== 'archived')) {
          return prev;
        }
        if (
          preparedPrizeId &&
          prizeList.some((p) => p.id === preparedPrizeId && p.status !== 'archived')
        ) {
          return preparedPrizeId;
        }
        const firstAvailable = activeList.find((p) => p.remaining_quantity > 0);
        return firstAvailable ? firstAvailable.id : activeList[0]?.id || null;
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load prizes',
      });
    } finally {
      setIsLoading(false);
    }
  }, [preparedPrizeId]);

  useEffect(() => {
    Promise.resolve().then(() => loadPrizeData());

    const unsubSyncStatus = stageSync.subscribePrizeSyncStatus((next) => {
      setSyncStatus(next);
    });
    const unsubConn = stageSync.subscribeConnection(() => {
      setSyncStatus(stageSync.getPrizeSyncStatus());
    });
    const unsubPrizes = stageSync.subscribePrizes(() => {
      void loadPrizeData();
    });
    const unsubWs = realtimeClient.subscribeMany(
      ['prize.updated', 'winner.confirmed', 'winner.invalidated', 'winner.skipped', 'draw.completed', '__reconnected__'],
      () => {
        void loadPrizeData();
      }
    );

    return () => {
      unsubSyncStatus();
      unsubConn();
      unsubPrizes();
      unsubWs();
    };
  }, [loadPrizeData]);

  const activeShowcasePrizes = prizes.filter((p) => p.status !== 'archived');
  const archivedPrizes = prizes.filter((p) => p.status === 'archived');
  const visiblePrizes = showArchived ? prizes : activeShowcasePrizes;
  const selectedPrize = prizes.find((p) => p.id === selectedPrizeId) || null;

  const isPrizeInActiveDraw = useCallback(
    (prizeId: string): boolean => {
      const pStats = drawStatsByPrize[prizeId];
      if (pStats && pStats.pending > 0) return true;
      if (prizeId === preparedPrizeId && ACTIVE_DRAW_SCENES.has(currentStageScene)) {
        return true;
      }
      return false;
    },
    [drawStatsByPrize, preparedPrizeId, currentStageScene]
  );

  const getPrizeStatusBadge = (prize: Prize): { label: string; tone: 'teal' | 'blue' | 'gold' | 'neutral' } => {
    if (prize.status === 'archived') return { label: 'ARCHIVED', tone: 'neutral' };
    const drawn = Math.max(0, prize.quantity - prize.remaining_quantity);
    if (prize.remaining_quantity <= 0) return { label: 'COMPLETED', tone: 'neutral' };
    if (prize.id === preparedPrizeId) return { label: 'PREPARED', tone: 'blue' };
    if (drawn > 0) return { label: 'IN PROGRESS', tone: 'gold' };
    return { label: 'AVAILABLE', tone: 'teal' };
  };

  const handlePrepareSelectedDraw = async () => {
    if (!selectedPrize) return;
    setFeedback(null);

    if (selectedPrize.status === 'archived') {
      setFeedback({
        type: 'error',
        message: `"${selectedPrize.name}" is archived. Restore it to the active showcase first.`,
      });
      return;
    }
    if (selectedPrize.remaining_quantity <= 0) {
      setFeedback({
        type: 'error',
        message: `"${selectedPrize.name}" has 0 remaining winners to draw.`,
      });
      return;
    }
    if (eligiblePoolCount <= 0) {
      setFeedback({
        type: 'error',
        message:
          'No eligible participants available in the pool. Register or import runners on the Participants page first.',
      });
      return;
    }

    setIsPreparing(true);
    try {
      await onPrepareDraw(selectedPrize);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsPreparing(false);
    }
  };

  // --- Prize CRUD Modal Helpers ---
  const openCreateModal = () => {
    const nextOrder =
      prizes.length > 0
        ? Math.max(...prizes.map((p) => Number(p.display_order) || 0)) + 1
        : 0;
    setEditingPrize(null);
    setFormName('');
    setFormDesc('');
    setFormTier('lucky');
    setFormQty(1);
    setFormOrder(nextOrder);
    setFormStatus('active');
    setFormIconStyle('gift');
    setFormImagePath('');
    setFormImageSettings({ ...DEFAULT_PRIZE_IMAGE_SETTINGS });
    setIsFormModalOpen(true);
  };

  const openEditModal = (prize: Prize, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setEditingPrize(prize);
    setFormName(prize.name);
    setFormDesc(prize.description);
    setFormTier(prize.prize_tier);
    setFormQty(prize.quantity);
    setFormOrder(prize.display_order);
    setFormStatus(prize.status === 'archived' ? 'archived' : 'active');
    setFormIconStyle(prize.animation_style || 'gift');
    setFormImagePath(prize.image_path || '');
    setFormImageSettings(
      prize.image_settings ? { ...prize.image_settings } : { ...DEFAULT_PRIZE_IMAGE_SETTINGS }
    );
    setIsFormModalOpen(true);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFormImagePath(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSavePrize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;

    if (editingPrize && formStatus === 'archived' && isPrizeInActiveDraw(editingPrize.id)) {
      setFeedback({
        type: 'error',
        message: `Cannot archive "${editingPrize.name}" while it is involved in an active draw. Complete or cancel the active draw first.`,
      });
      return;
    }

    const confirmedCount = editingPrize
      ? drawStatsByPrize[editingPrize.id]?.confirmed ??
        Math.max(0, editingPrize.quantity - editingPrize.remaining_quantity)
      : 0;

    if (editingPrize && formQty < confirmedCount) {
      setFeedback({
        type: 'error',
        message: `Quantity (${formQty}) cannot be less than already-confirmed winners (${confirmedCount}).`,
      });
      return;
    }

    const payload: PrizeInput = {
      name: formName.trim(),
      description: formDesc.trim(),
      prize_tier: formTier,
      quantity: Math.max(1, Number(formQty) || 1),
      animation_style: formIconStyle,
      image_path: formImagePath.trim() || undefined,
      image_settings: formImagePath.trim() ? formImageSettings : undefined,
      display_order: Number.isFinite(Number(formOrder)) ? Number(formOrder) : prizes.length,
      status: formStatus,
    };

    setIsSavingPrize(true);
    try {
      const isEdit = Boolean(editingPrize);
      if (editingPrize) {
        await StorageService.updatePrize(editingPrize.id, payload);
      } else {
        const created = await StorageService.insertPrize(payload);
        setSelectedPrizeId(created.id);
      }
      setIsFormModalOpen(false);
      const updatedPrizes = await StorageService.getPrizes();
      await loadPrizeData();
      stageSync.publishPrizesUpdated(updatedPrizes, isEdit ? 'edit' : 'add');
      onPrizesChanged?.();

      setFeedback({
        type: 'success',
        message: isEdit
          ? 'Prize updated successfully. Projector updated.'
          : 'Prize added successfully. Projector updated.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsSavingPrize(false);
    }
  };

  const handleRequestDeletePrize = (prize: Prize, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (isPrizeInActiveDraw(prize.id)) {
      setFeedback({
        type: 'error',
        message: `Cannot delete or archive "${prize.name}" while an active draw is in progress or pending confirmation. Please complete or cancel the active draw first.`,
      });
      return;
    }
    setPrizeToDelete(prize);
  };

  const handleConfirmDeletePrize = async () => {
    if (!prizeToDelete) return;
    if (isPrizeInActiveDraw(prizeToDelete.id)) {
      setPrizeToDelete(null);
      setFeedback({
        type: 'error',
        message: `Cannot delete or archive "${prizeToDelete.name}" while an active draw is in progress. Please complete or cancel the active draw first.`,
      });
      return;
    }

    setIsDeleting(true);
    try {
      const res = await StorageService.deletePrizeWithOutcome(prizeToDelete.id);
      setPrizeToDelete(null);
      const updatedPrizes = await StorageService.getPrizes();
      await loadPrizeData();
      stageSync.publishPrizesUpdated(updatedPrizes, res.outcome);
      onPrizesChanged?.();

      setFeedback({
        type: 'success',
        message:
          res.outcome === 'archived'
            ? `"${res.prizeName}" archived (${res.preservedDrawsCount} historical draw record(s) preserved). Prize removed from the active showcase.`
            : 'Prize removed from the active showcase.',
      });
    } catch (err) {
      setPrizeToDelete(null);
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleToggleShowcaseStatus = async (prize: Prize, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const nextStatus: PrizeShowcaseStatus =
      prize.status === 'archived' ? 'active' : 'archived';
    if (nextStatus === 'archived' && isPrizeInActiveDraw(prize.id)) {
      setFeedback({
        type: 'error',
        message: `Cannot remove "${prize.name}" from showcase while an active draw is running.`,
      });
      return;
    }
    try {
      await StorageService.updatePrize(prize.id, {
        name: prize.name,
        description: prize.description,
        image_path: prize.image_path,
        image_settings: prize.image_settings,
        prize_tier: prize.prize_tier,
        quantity: prize.quantity,
        display_order: prize.display_order,
        animation_style: prize.animation_style,
        status: nextStatus,
      });
      const updatedPrizes = await StorageService.getPrizes();
      await loadPrizeData();
      stageSync.publishPrizesUpdated(updatedPrizes, 'status-toggle');
      onPrizesChanged?.();
      setFeedback({
        type: 'success',
        message:
          nextStatus === 'active'
            ? `"${prize.name}" restored to the active 3D Prize Orbit showcase.`
            : 'Prize removed from the active showcase.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleMovePrizeOrder = async (
    prizeId: string,
    direction: -1 | 1,
    e?: React.MouseEvent
  ) => {
    e?.stopPropagation();
    const currentList = [...activeShowcasePrizes];
    const idx = currentList.findIndex((p) => p.id === prizeId);
    if (idx === -1) return;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= currentList.length) return;

    const swapped = [...currentList];
    const [moved] = swapped.splice(idx, 1);
    swapped.splice(targetIdx, 0, moved);

    const orderedIds = [
      ...swapped.map((p) => p.id),
      ...archivedPrizes.map((p) => p.id),
    ];

    try {
      const updatedPrizes = await StorageService.reorderPrizes(orderedIds);
      await loadPrizeData();
      stageSync.publishPrizesUpdated(updatedPrizes, 'reorder');
      onPrizesChanged?.();
      setFeedback({
        type: 'success',
        message: 'Prize showcase order updated. Projector synchronized.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const deleteTargetStats = prizeToDelete
    ? drawStatsByPrize[prizeToDelete.id] || {
        total: Math.max(0, prizeToDelete.quantity - prizeToDelete.remaining_quantity),
        confirmed: Math.max(0, prizeToDelete.quantity - prizeToDelete.remaining_quantity),
        pending: 0,
      }
    : { total: 0, confirmed: 0, pending: 0 };

  const willArchiveInsteadOfDelete = deleteTargetStats.total > 0;

  return (
    <div className="space-y-3" data-testid="prize-selection-page">
      {/* Compact Header & Sync Telemetry */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="px-2.5 py-1 rounded bg-[#0D243D] border border-[#1B3654] text-xs flex items-center gap-1.5"
            data-testid="active-showcase-prizes-count"
          >
            <Award className="w-3.5 h-3.5 text-[#F5B942]" />
            <span className="text-[#9BAFC2]">Active Showcase:</span>
            <strong className="font-mono text-[#F5F8FC]">{activeShowcasePrizes.length}</strong>
          </div>

          <div
            data-testid="projector-prize-sync-badge"
            data-sync-state={syncStatus.state}
            className={`px-2.5 py-1 rounded border font-mono text-[11px] flex items-center gap-1.5 ${
              syncStatus.state === 'synced'
                ? 'bg-[#082B20] border-[#20B8A0]/45 text-[#5EEAD4]'
                : syncStatus.state === 'synchronizing'
                ? 'bg-[#092342] border-[#005BAC]/60 text-[#7CC4FA]'
                : syncStatus.state === 'failed'
                ? 'bg-[#2B1014] border-[#DC2626]/50 text-[#FCA5A5]'
                : 'bg-[#0D243D] border-[#1B3654] text-[#9BAFC2]'
            }`}
          >
            {syncStatus.state === 'synchronizing' ? (
              <RefreshCw className="w-3 h-3 animate-spin" />
            ) : (
              <Wifi className="w-3 h-3" />
            )}
            <span>
              {syncStatus.state === 'synced'
                ? 'PROJECTOR SYNCED'
                : syncStatus.state === 'synchronizing'
                ? 'SYNCHRONIZING...'
                : syncStatus.state === 'failed'
                ? 'SYNC FAILED'
                : 'PROJECTOR DISCONNECTED'}
            </span>
          </div>

          <div className="px-2.5 py-1 rounded bg-[#0D243D] border border-[#1B3654] text-xs flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[#20B8A0]" />
            <span className="text-[#9BAFC2]">Eligible Pool:</span>
            <strong className="font-mono text-[#F5F8FC]">
              {eligiblePoolCount.toLocaleString()}
            </strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {archivedPrizes.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<Archive className="w-3.5 h-3.5" />}
              onClick={() => setShowArchived((v) => !v)}
              data-testid="toggle-archived-prizes-btn"
            >
              {showArchived
                ? `Hide Archived (${archivedPrizes.length})`
                : `Show Archived (${archivedPrizes.length})`}
            </Button>
          )}

          {mode === 'management' && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={openCreateModal}
              data-testid="add-prize-btn"
            >
              Add Prize
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          data-testid="prize-feedback-banner"
          className={`px-3 py-2 rounded-md border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'error'
              ? 'bg-[#2B1014] border-[#DC2626]/50 text-[#FCA5A5]'
              : 'bg-[#082B20] border-[#007A53]/60 text-[#6EE7B7]'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* MODE 1: PRIZE MANAGEMENT TABLE */}
      {mode === 'management' ? (
        <Panel className="overflow-hidden">
          <PanelHeader
            title="Prize Catalog & 3D Orbit Order"
            subtitle="Configure prizes, showcase order, product images, and winner quantities synced live to projector."
            action={
              <Button
                variant="secondary"
                size="xs"
                onClick={openCreateModal}
                data-testid="add-prize-secondary-btn"
              >
                + New Prize
              </Button>
            }
          />
          {isLoading ? (
            <LoadingState label="Loading prize catalogue…" />
          ) : visiblePrizes.length === 0 ? (
            <EmptyState
              icon={<Award className="w-4 h-4" />}
              title="No active showcase prizes configured"
              description="Create a prize to populate the projector 3D Prize Orbit showcase."
              action={
                <Button variant="primary" size="sm" onClick={openCreateModal}>
                  Create First Prize
                </Button>
              }
            />
          ) : (
            <TableWrapper>
              <Table data-testid="prize-management-table">
                <thead>
                  <tr>
                    <Th className="w-20">Order</Th>
                    <Th className="w-20">Image</Th>
                    <Th>Prize & Description</Th>
                    <Th className="w-32">Tier</Th>
                    <Th className="w-24 text-right">Quantity</Th>
                    <Th className="w-24 text-right">Drawn</Th>
                    <Th className="w-24 text-right">Remaining</Th>
                    <Th className="w-32">Showcase</Th>
                    <Th className="w-32 text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {visiblePrizes.map((prize) => {
                    const isArchived = prize.status === 'archived';
                    const activeIdx = activeShowcasePrizes.findIndex((p) => p.id === prize.id);
                    const drawnCount = Math.max(0, prize.quantity - prize.remaining_quantity);
                    const tierMeta = getPrizeTierBadgeMeta(prize.prize_tier, allTiers);

                    return (
                      <tr
                        key={prize.id}
                        className={`hover:bg-[#112C4A]/50 transition-colors ${
                          isArchived ? 'opacity-65' : ''
                        }`}
                      >
                        <Td>
                          <div className="flex items-center gap-1">
                            <span className="font-mono text-xs text-[#9BAFC2] w-6">
                              #{prize.display_order + 1}
                            </span>
                            {!isArchived && (
                              <div className="flex items-center gap-0.5">
                                <Button
                                  type="button"
                                  variant="tertiary"
                                  size="xs"
                                  disabled={activeIdx <= 0}
                                  onClick={(e) => void handleMovePrizeOrder(prize.id, -1, e)}
                                  title="Move up"
                                  data-testid={`move-prize-up-${prize.id}`}
                                  className="px-1"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="tertiary"
                                  size="xs"
                                  disabled={
                                    activeIdx === -1 || activeIdx >= activeShowcasePrizes.length - 1
                                  }
                                  onClick={(e) => void handleMovePrizeOrder(prize.id, 1, e)}
                                  title="Move down"
                                  data-testid={`move-prize-down-${prize.id}`}
                                  className="px-1"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </Button>
                              </div>
                            )}
                          </div>
                        </Td>
                        <Td>
                          <div className="w-16 h-11 rounded overflow-hidden border border-[#1B3654] bg-[#071B32] flex-shrink-0">
                            <PrizeVisual
                              prize={prize}
                              className="w-full h-full border-0"
                              iconSize={22}
                            />
                          </div>
                        </Td>
                        <Td>
                          <div className="font-semibold text-[#F5F8FC]">{prize.name}</div>
                          <div className="text-[11px] text-[#9BAFC2] line-clamp-1 max-w-sm">
                            {prize.description || 'Official BCA × CitraLand Marathon 2026 prize.'}
                          </div>
                        </Td>
                        <Td>
                          <Badge tone={tierMeta.tone}>{tierMeta.label}</Badge>
                        </Td>
                        <Td className="text-right font-mono font-semibold text-[#F5F8FC]">
                          {prize.quantity}
                        </Td>
                        <Td className="text-right font-mono text-[#9BAFC2]">{drawnCount}</Td>
                        <Td className="text-right font-mono font-bold">
                          <span
                            className={
                              prize.remaining_quantity > 0 ? 'text-[#20B8A0]' : 'text-[#6D859E]'
                            }
                          >
                            {prize.remaining_quantity}
                          </span>
                        </Td>
                        <Td>
                          <Badge tone={isArchived ? 'neutral' : 'teal'}>
                            {isArchived ? 'Hidden' : 'In 3D Orbit'}
                          </Badge>
                        </Td>
                        <Td className="text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="tertiary"
                              size="xs"
                              onClick={(e) => void handleToggleShowcaseStatus(prize, e)}
                              title={isArchived ? 'Restore to 3D Orbit' : 'Hide from 3D Orbit'}
                              data-testid={`toggle-showcase-${prize.id}`}
                            >
                              {isArchived ? (
                                <Eye className="w-3.5 h-3.5 text-[#20B8A0]" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" />
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="tertiary"
                              size="xs"
                              onClick={(e) => openEditModal(prize, e)}
                              title="Edit prize"
                              data-testid={`edit-prize-${prize.id}`}
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="tertiary"
                              size="xs"
                              onClick={(e) => handleRequestDeletePrize(prize, e)}
                              title="Delete or archive prize"
                              data-testid={`delete-prize-${prize.id}`}
                              className="text-[#FCA5A5] hover:bg-[#2B1014]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
        </Panel>
      ) : (
        /* MODE 2: PRIZE SELECTION + PREPARE DRAW WORKSPACE */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left 8 Columns: Compact Prize Selection Cards */}
          <div className="lg:col-span-8">
            {isLoading ? (
              <LoadingState label="Loading selectable prizes…" />
            ) : visiblePrizes.length === 0 ? (
              <Panel>
                <EmptyState
                  icon={<Award className="w-4 h-4" />}
                  title="No active prizes available"
                  description="Add a prize before preparing a stage draw."
                  action={
                    <Button variant="primary" size="sm" onClick={openCreateModal}>
                      Add Prize
                    </Button>
                  }
                />
              </Panel>
            ) : (
              <div
                className="grid grid-cols-1 md:grid-cols-2 gap-3"
                data-testid="prize-cards-grid"
              >
                {visiblePrizes.map((prize) => {
                  const isSelected = prize.id === selectedPrizeId;
                  const isPrepared = prize.id === preparedPrizeId;
                  const drawnCount = Math.max(0, prize.quantity - prize.remaining_quantity);
                  const tierMeta = getPrizeTierBadgeMeta(prize.prize_tier, allTiers);
                  const statusMeta = getPrizeStatusBadge(prize);

                  return (
                    <div
                      key={prize.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setSelectedPrizeId(prize.id);
                        setFeedback(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedPrizeId(prize.id);
                        }
                      }}
                      data-testid={`prize-card-${prize.id}`}
                      className={`rounded-lg bg-[#0D243D] border transition-colors overflow-hidden text-left cursor-pointer flex gap-3 p-3 ${
                        isSelected
                          ? 'border-[#20B8A0] ring-1 ring-[#20B8A0]'
                          : 'border-[#1B3654] hover:border-[#2E5782]'
                      }`}
                    >
                      <div className="w-24 h-24 rounded-md overflow-hidden border border-[#1B3654] bg-[#071B32] flex-shrink-0">
                        <PrizeVisual prize={prize} className="w-full h-full border-0" iconSize={34} />
                      </div>

                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-1.5 mb-1">
                            <Badge tone={tierMeta.tone}>{tierMeta.label}</Badge>
                            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                          </div>
                          <h3 className="text-sm font-semibold text-[#F5F8FC] truncate">
                            {prize.name}
                          </h3>
                          <p className="text-[11px] text-[#9BAFC2] line-clamp-1 mt-0.5">
                            {prize.description || 'Official BCA × CitraLand Marathon 2026 award.'}
                          </p>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-[#142B47] text-[11px] font-mono">
                          <span className="text-[#9BAFC2]">
                            Total: <strong className="text-[#F5F8FC]">{prize.quantity}</strong> · Drawn:{' '}
                            <strong className="text-[#F5F8FC]">{drawnCount}</strong>
                          </span>
                          <span
                            className={`font-semibold ${
                              prize.remaining_quantity > 0 ? 'text-[#20B8A0]' : 'text-[#6D859E]'
                            }`}
                          >
                            {prize.remaining_quantity} left
                          </span>
                        </div>

                        {isPrepared && (
                          <div className="text-[10px] font-mono text-[#7CC4FA] flex items-center gap-1 mt-1">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>
                              {currentStageScene === 'DRAW_PREPARATION'
                                ? 'In Prize Preview'
                                : 'Prepared on Stage'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right 4 Columns: Selected Prize Details & Prepare Draw */}
          <aside className="lg:col-span-4 sticky top-4" data-testid="prize-detail-panel">
            <Panel className="overflow-hidden">
              <PanelHeader
                title="Selected Prize Summary"
                action={
                  selectedPrize && (
                    <Button
                      variant="tertiary"
                      size="xs"
                      onClick={(e) => openEditModal(selectedPrize, e)}
                    >
                      <Edit2 className="w-3 h-3" />
                      Edit
                    </Button>
                  )
                }
              />
              {selectedPrize ? (
                <div className="p-4 space-y-3.5">
                  <div className="aspect-[16/10] w-full rounded-md overflow-hidden border border-[#1B3654] bg-[#071B32]">
                    <PrizeVisual
                      prize={selectedPrize}
                      className="w-full h-full border-0"
                      iconSize={48}
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone={getPrizeTierBadgeMeta(selectedPrize.prize_tier, allTiers).tone}>
                        {getPrizeTierBadgeMeta(selectedPrize.prize_tier, allTiers).label}
                      </Badge>
                      <span className="font-mono text-[11px] text-[#9BAFC2]">
                        Order #{selectedPrize.display_order + 1}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-[#F5F8FC]">{selectedPrize.name}</h2>
                    <p className="text-xs text-[#9BAFC2] leading-relaxed">
                      {selectedPrize.description ||
                        'Official prize package for BCA × CitraLand Marathon 2026.'}
                    </p>
                  </div>

                  <div className="rounded-md bg-[#091D35] border border-[#1B3654] divide-y divide-[#142B47] text-xs">
                    <div className="px-3 py-2 flex items-center justify-between">
                      <span className="text-[#9BAFC2]">Total Quantity</span>
                      <span className="font-mono font-semibold text-[#F5F8FC]">
                        {selectedPrize.quantity}
                      </span>
                    </div>
                    <div className="px-3 py-2 flex items-center justify-between">
                      <span className="text-[#9BAFC2]">Remaining Winners</span>
                      <span
                        className={`font-mono font-bold ${
                          selectedPrize.remaining_quantity > 0
                            ? 'text-[#20B8A0]'
                            : 'text-[#F87171]'
                        }`}
                        data-testid="detail-remaining-qty"
                      >
                        {selectedPrize.remaining_quantity}
                      </span>
                    </div>
                    <div className="px-3 py-2 flex items-center justify-between">
                      <span className="text-[#9BAFC2]">Eligible Participants</span>
                      <span
                        className={`font-mono font-bold ${
                          eligiblePoolCount > 0 ? 'text-[#F5F8FC]' : 'text-[#F87171]'
                        }`}
                        data-testid="detail-eligible-count"
                      >
                        {eligiblePoolCount.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {mode === 'selection' && onChangeDrawMode && selectedPrize.remaining_quantity > 0 && (() => {
                    const maxBatch = Math.min(selectedPrize.remaining_quantity, eligiblePoolCount);
                    const safeQty = Math.max(2, Math.min(multiDrawQuantity, Math.max(2, maxBatch)));
                    return (
                      <div
                        className="rounded-md bg-[#091D35] border border-[#1B3654] p-2.5 space-y-2"
                        data-testid="prize-selection-draw-config"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-[#F5F8FC]">Draw Configuration</span>
                          <span className="text-[10px] font-mono text-[#20B8A0]">
                            Max Batch: {maxBatch}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => onChangeDrawMode('single')}
                            data-testid="config-mode-single"
                            className={`h-7 px-2 rounded text-[11px] font-medium transition-colors border cursor-pointer ${
                              drawMode === 'single'
                                ? 'bg-[#005BAC] border-[#1976D2] text-[#F5F8FC]'
                                : 'bg-[#071B32] border-[#1B3654] text-[#9BAFC2] hover:text-[#F5F8FC]'
                            }`}
                          >
                            Single Draw (1)
                          </button>
                          <button
                            type="button"
                            disabled={maxBatch < 2}
                            onClick={() => onChangeDrawMode('multiple')}
                            data-testid="config-mode-multiple"
                            className={`h-7 px-2 rounded text-[11px] font-medium transition-colors border ${
                              drawMode === 'multiple' && maxBatch >= 2
                                ? 'bg-[#007A53] border-[#20B8A0]/60 text-[#F5F8FC] cursor-pointer'
                                : maxBatch < 2
                                ? 'opacity-40 cursor-not-allowed bg-[#071B32] border-[#1B3654] text-[#6D859E]'
                                : 'bg-[#071B32] border-[#1B3654] text-[#9BAFC2] hover:text-[#F5F8FC] cursor-pointer'
                            }`}
                          >
                            Multiple Draw
                          </button>
                        </div>
                        {drawMode === 'multiple' && maxBatch >= 2 && onChangeMultiDrawQuantity && (
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#142B47]">
                            <span className="text-[11px] text-[#9BAFC2]">Winners per batch:</span>
                            <div className="flex items-center gap-1">
                              {[2, 3, 5, 10]
                                .filter((q) => q <= maxBatch)
                                .map((q) => (
                                  <Button
                                    key={q}
                                    type="button"
                                    size="xs"
                                    variant={safeQty === q ? 'warning' : 'secondary'}
                                    onClick={() => onChangeMultiDrawQuantity(q)}
                                  >
                                    {q}
                                  </Button>
                                ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    className="w-full font-semibold"
                    disabled={
                      selectedPrize.status === 'archived' ||
                      selectedPrize.remaining_quantity <= 0 ||
                      eligiblePoolCount <= 0
                    }
                    isLoading={isPreparing}
                    leftIcon={<Box className="w-4 h-4" />}
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                    onClick={handlePrepareSelectedDraw}
                    data-testid="prepare-draw-btn"
                  >
                    PREPARE DRAW
                  </Button>
                  <p className="text-[11px] text-[#7D95AD] text-center">
                    Opens the full-screen Prize Preview on the projector for review before starting the draw.
                  </p>
                </div>
              ) : (
                <EmptyState
                  icon={<Box className="w-4 h-4" />}
                  title="Select a Prize"
                  description="Choose a prize card to view details and prepare the stage."
                />
              )}
            </Panel>
          </aside>
        </div>
      )}

      {/* Add / Edit Prize Modal */}
      <Modal
        open={isFormModalOpen}
        title={editingPrize ? 'Edit Prize' : 'Add New Prize'}
        onClose={() => setIsFormModalOpen(false)}
        maxWidthClass="max-w-3xl"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsFormModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="prize-crud-form"
              variant="primary"
              size="sm"
              isLoading={isSavingPrize}
              data-testid="prize-form-submit"
            >
              {editingPrize ? 'Save Prize' : 'Create Prize'}
            </Button>
          </>
        }
      >
        <form id="prize-crud-form" onSubmit={handleSavePrize} className="space-y-3.5">
          <FormField label="Prize Name" required>
            <Input
              type="text"
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="e.g. Electric Car"
              data-testid="prize-form-name"
            />
          </FormField>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <FormField label="Prize Tier">
              <Select
                value={formTier}
                onChange={(e) => setFormTier(e.target.value as PrizeTier)}
                data-testid="prize-form-tier"
              >
                {(activeTiers.length > 0 ? activeTiers : allTiers)
                  .concat(
                    editingPrize &&
                      !activeTiers.some((t) => t.code === editingPrize.prize_tier)
                      ? allTiers.filter((t) => t.code === editingPrize.prize_tier)
                      : []
                  )
                  .map((t) => (
                    <option key={t.id} value={t.code}>
                      {t.label}
                    </option>
                  ))}
              </Select>
            </FormField>

            <FormField label="Winner Quantity" required>
              <Input
                type="number"
                min={
                  editingPrize
                    ? Math.max(
                        1,
                        drawStatsByPrize[editingPrize.id]?.confirmed ??
                          editingPrize.quantity - editingPrize.remaining_quantity
                      )
                    : 1
                }
                max={500}
                required
                value={formQty}
                onChange={(e) => setFormQty(Math.max(1, Number(e.target.value) || 1))}
                data-testid="prize-form-qty"
                className="font-mono"
              />
            </FormField>

            <FormField label="Order (0 = First)">
              <Input
                type="number"
                min={0}
                max={999}
                value={formOrder}
                onChange={(e) => setFormOrder(Math.max(0, Number(e.target.value) || 0))}
                data-testid="prize-form-order"
                className="font-mono"
              />
            </FormField>

            <FormField label="3D Showcase Status">
              <Select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as PrizeShowcaseStatus)}
                data-testid="prize-form-status"
              >
                <option value="active">Active in 3D Orbit</option>
                <option value="archived">Archived (Hidden)</option>
              </Select>
            </FormField>
          </div>

          <FormField label="Description">
            <Textarea
              rows={2}
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder="Displayed on operator console and 4K stage showcase"
              data-testid="prize-form-desc"
            />
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Fallback Vector Emblem">
              <Select
                value={formIconStyle}
                onChange={(e) => setFormIconStyle(e.target.value)}
              >
                {ICON_STYLES.map((ic) => (
                  <option key={ic.value} value={ic.value}>
                    {ic.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField label="High-Res Prize Image (Optional)">
              <div className="flex items-center gap-2">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="flex-1"
                  leftIcon={<Upload className="w-3.5 h-3.5" />}
                  onClick={() => imageInputRef.current?.click()}
                >
                  {formImagePath ? 'Replace Image' : 'Upload Image'}
                </Button>
                {formImagePath && (
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    onClick={() => setFormImagePath('')}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </FormField>
          </div>

          {formImagePath && (
            <PrizeImageAdjuster
              imageSrc={formImagePath}
              prizeName={formName || 'Preview Prize'}
              prizeTier={formTier}
              quantity={formQty}
              description={formDesc}
              settings={formImageSettings}
              onChange={setFormImageSettings}
              onRemoveImage={() => setFormImagePath('')}
            />
          )}
        </form>
      </Modal>

      {/* Delete / Archive Prize Confirmation */}
      <ConfirmModal
        open={Boolean(prizeToDelete)}
        title={
          willArchiveInsteadOfDelete
            ? 'Archive Prize (Preserve Winner History)'
            : 'Delete Prize'
        }
        description={
          prizeToDelete
            ? willArchiveInsteadOfDelete
              ? `"${prizeToDelete.name}" has ${deleteTargetStats.total} historical draw record(s). It will be archived and removed from the active 3D Prize Orbit showcase while preserving all historical winner records.`
              : `Permanently delete "${prizeToDelete.name}" from the database and remove its card from the projector's 3D Prize Orbit?`
            : ''
        }
        confirmLabel={willArchiveInsteadOfDelete ? 'Archive Prize' : 'Delete Prize'}
        variant="destructive"
        isBusy={isDeleting}
        onConfirm={handleConfirmDeletePrize}
        onCancel={() => setPrizeToDelete(null)}
      />
    </div>
  );
};
