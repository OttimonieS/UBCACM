import React, { useRef, useState } from 'react';
import { Award, Edit2, Eye, EyeOff, Maximize2, Plus, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { PrizeVisual } from '@/components/common/PrizeVisual';
import { PrizeImageAdjuster } from '@/components/operator/PrizeImageAdjuster';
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
import { superAdminApi, type AdminPrizeSummary } from '@/services/superAdminApi';
import {
  DEFAULT_PRIZE_IMAGE_SETTINGS,
  type DrawRecord,
  type PrizeImageSettings,
  type PrizeShowcaseStatus,
  type PrizeTier,
  type PrizeTierDefinition,
} from '@/types';
import { DEFAULT_PRIZE_TIERS } from '@/utils/prizeTierCatalog';
import { AdminPrizeTiersPanel } from './AdminPrizeTiersPanel';
import {
  FeedbackBanner,
  formatDateTime,
  getPrizeTierBadgeMeta,
  type FeedbackState,
} from './adminShared';

interface AdminPrizesSectionProps {
  prizes: AdminPrizeSummary[];
  prizeTiers: PrizeTierDefinition[];
  onChanged: () => Promise<void>;
}

const ICON_STYLES = [
  { value: 'car', label: 'Electric Vehicle' },
  { value: 'plane', label: 'Travel / Runcation' },
  { value: 'phone', label: 'Smartphone / Tech' },
  { value: 'watch', label: 'Running Watch' },
  { value: 'shoe', label: 'Carbon Shoes' },
  { value: 'voucher', label: 'Reward Voucher' },
  { value: 'gift', label: 'Marathon Gift Box' },
];

export const AdminPrizesSection: React.FC<AdminPrizesSectionProps> = ({
  prizes,
  prizeTiers,
  onChanged,
}) => {
  const sortedTiers = [...(prizeTiers.length > 0 ? prizeTiers : DEFAULT_PRIZE_TIERS)].sort(
    (a, b) => a.display_order - b.display_order || a.label.localeCompare(b.label)
  );
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [tierFilter, setTierFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminPrizeSummary | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tier, setTier] = useState<PrizeTier>('lucky');
  const [quantity, setQuantity] = useState(1);
  const [displayOrder, setDisplayOrder] = useState(0);
  const [status, setStatus] = useState<PrizeShowcaseStatus>('active');
  const [iconStyle, setIconStyle] = useState('gift');
  const [imagePath, setImagePath] = useState('');
  const [imageSettings, setImageSettings] = useState<PrizeImageSettings>({
    ...DEFAULT_PRIZE_IMAGE_SETTINGS,
  });
  const [isSaving, setIsSaving] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // Full image & card preview modal
  const [previewTarget, setPreviewTarget] = useState<AdminPrizeSummary | null>(null);

  // Associated winners modal
  const [winnersTarget, setWinnersTarget] = useState<AdminPrizeSummary | null>(null);
  const [prizeWinners, setPrizeWinners] = useState<DrawRecord[]>([]);
  const [isLoadingWinners, setIsLoadingWinners] = useState(false);

  // Delete / Archive confirm
  const [deleteTarget, setDeleteTarget] = useState<AdminPrizeSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const filteredPrizes = prizes.filter((p) => {
    if (tierFilter !== 'ALL' && p.prize_tier !== tierFilter) return false;
    const pStatus = p.status || 'active';
    if (statusFilter !== 'ALL' && pStatus !== statusFilter) return false;
    return true;
  });

  const selectableTiers = sortedTiers.filter(
    (t) => t.is_active || t.code === tier || editing?.prize_tier === t.code
  );

  const openCreateModal = () => {
    const nextOrder =
      prizes.length > 0 ? Math.max(...prizes.map((p) => Number(p.display_order) || 0)) + 1 : 0;
    const defaultTier =
      sortedTiers.find((t) => t.is_active && t.code === 'lucky')?.code ||
      sortedTiers.find((t) => t.is_active)?.code ||
      sortedTiers[0]?.code ||
      'lucky';
    setEditing(null);
    setName('');
    setDescription('');
    setTier(defaultTier);
    setQuantity(1);
    setDisplayOrder(nextOrder);
    setStatus('active');
    setIconStyle('gift');
    setImagePath('');
    setImageSettings({ ...DEFAULT_PRIZE_IMAGE_SETTINGS });
    setFormOpen(true);
  };

  const openEditModal = (prize: AdminPrizeSummary) => {
    setEditing(prize);
    setName(prize.name);
    setDescription(prize.description || '');
    setTier(prize.prize_tier);
    setQuantity(prize.quantity);
    setDisplayOrder(prize.display_order);
    setStatus((prize.status as PrizeShowcaseStatus) || 'active');
    setIconStyle(prize.animation_style || 'gift');
    setImagePath(prize.image_path || '');
    setImageSettings(
      prize.image_settings
        ? { ...DEFAULT_PRIZE_IMAGE_SETTINGS, ...prize.image_settings }
        : { ...DEFAULT_PRIZE_IMAGE_SETTINGS }
    );
    setFormOpen(true);
  };

  const handleClearImage = () => {
    setImagePath('');
    setImageSettings({ ...DEFAULT_PRIZE_IMAGE_SETTINGS });
    if (imageInputRef.current) {
      imageInputRef.current.value = '';
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImagePath(reader.result);
        setImageSettings({ ...DEFAULT_PRIZE_IMAGE_SETTINGS });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSavePrize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFeedback({ type: 'error', message: 'Prize name is required.' });
      return;
    }

    if (editing && quantity < editing.distributed_quantity) {
      setFeedback({
        type: 'error',
        message: `Quantity (${quantity}) cannot be less than already-distributed prizes (${editing.distributed_quantity}).`,
      });
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        prize_tier: tier,
        quantity: Math.max(1, Number(quantity) || 1),
        display_order: Number(displayOrder) || 0,
        status,
        animation_style: iconStyle,
        image_path: imagePath.trim() || undefined,
        image_settings: imagePath.trim() ? imageSettings : undefined,
      };

      if (editing) {
        await superAdminApi.updatePrize(editing.id, payload);
        setFeedback({
          type: 'success',
          message: `Updated "${payload.name}". Historical draw winner snapshots remain preserved.`,
        });
      } else {
        await superAdminApi.createPrize(payload);
        setFeedback({ type: 'success', message: `Created prize "${payload.name}".` });
      }
      setFormOpen(false);
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save prize.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickToggleStatus = async (prize: AdminPrizeSummary) => {
    const current = (prize.status as PrizeShowcaseStatus) || 'active';
    const nextStatus: PrizeShowcaseStatus = current === 'active' ? 'disabled' : 'active';
    try {
      await superAdminApi.updatePrize(prize.id, {
        name: prize.name,
        description: prize.description || '',
        prize_tier: prize.prize_tier,
        quantity: prize.quantity,
        display_order: prize.display_order,
        status: nextStatus,
        animation_style: prize.animation_style || 'gift',
        image_path: prize.image_path,
        image_settings: prize.image_settings,
      });
      setFeedback({
        type: 'success',
        message: `Prize "${prize.name}" set to ${nextStatus}.`,
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to toggle prize status.',
      });
    }
  };

  const openWinnersModal = async (prize: AdminPrizeSummary) => {
    setWinnersTarget(prize);
    setPrizeWinners([]);
    setIsLoadingWinners(true);
    try {
      const res = await superAdminApi.getWinners();
      setPrizeWinners(res.winners.filter((w) => w.prize_id === prize.id));
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load winners for prize.',
      });
    } finally {
      setIsLoadingWinners(false);
    }
  };

  const handleDeleteOrArchive = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await superAdminApi.deletePrize(deleteTarget.id);
      setFeedback({
        type: 'success',
        message:
          res.outcome === 'archived'
            ? `"${deleteTarget.name}" has ${res.preservedDrawsCount} draw record(s) and was archived cleanly to preserve winner history.`
            : `"${deleteTarget.name}" permanently deleted.`,
      });
      setDeleteTarget(null);
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete or archive prize.',
      });
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <AdminPrizeTiersPanel prizeTiers={sortedTiers} onChanged={onChanged} />

      <Panel>
        <PanelHeader
          title="Prize Inventory & History Preservation"
          subtitle="Manage stock, availability status, tier classification, and winner links without mutating historical snapshots"
          action={
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={openCreateModal}
            >
              Add Prize
            </Button>
          }
        />
        <PanelBody className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
            <Select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
              data-testid="admin-prize-tier-filter"
            >
              <option value="ALL">All Prize Tiers ({prizes.length})</option>
              {sortedTiers.map((t) => (
                <option key={t.id} value={t.code}>
                  {t.label}
                  {!t.is_active ? ' (Disabled)' : ''}
                </option>
              ))}
            </Select>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">All Statuses</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
              <option value="archived">Archived</option>
            </Select>
          </div>

          {filteredPrizes.length === 0 ? (
            <EmptyState
              title="No matching prizes"
              description="Adjust your tier/status filter or add a new prize."
            />
          ) : (
            <TableWrapper>
              <Table>
                <thead>
                  <tr>
                    <Th>Order</Th>
                    <Th>Prize</Th>
                    <Th>Tier</Th>
                    <Th>Total Qty</Th>
                    <Th>Distributed</Th>
                    <Th>Remaining</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPrizes.map((p) => {
                    const pStatus = (p.status as PrizeShowcaseStatus) || 'active';
                    const tierMeta = getPrizeTierBadgeMeta(p.prize_tier, prizeTiers);
                    return (
                      <tr key={p.id} className="border-t border-[#152D49]">
                        <Td className="font-mono text-xs text-[#9BAFC2]">{p.display_order}</Td>
                        <Td>
                          <div className="flex items-center gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() => setPreviewTarget(p)}
                              title="Click to preview prize image in full size"
                              data-testid={`admin-prize-thumb-${p.id}`}
                              className="group relative w-20 h-14 rounded-lg bg-[#04101E] border border-[#1B3654] hover:border-[#20B8A0]/70 flex items-center justify-center shrink-0 overflow-hidden transition-colors cursor-pointer"
                            >
                              <PrizeVisual prize={p} iconSize={24} className="w-full h-full border-0" />
                              <span className="absolute inset-0 bg-[#030D1A]/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <Maximize2 className="w-4 h-4 text-[#F5F8FC]" />
                              </span>
                            </button>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#F5F8FC] truncate">
                                {p.name}
                              </div>
                              <div className="text-[11px] text-[#8EA6BF] font-mono">
                                ID: {p.id.slice(0, 8)}
                                {p.description ? ` · ${p.description.slice(0, 42)}` : ''}
                              </div>
                            </div>
                          </div>
                        </Td>
                        <Td>
                          <Badge tone={tierMeta.tone}>{tierMeta.label}</Badge>
                        </Td>
                        <Td className="font-mono text-xs text-[#F5F8FC]">{p.quantity}</Td>
                        <Td className="font-mono text-xs text-amber-300">
                          {p.distributed_quantity}
                          {p.pending_draw_count > 0 && (
                            <span className="ml-1 text-[10px] text-[#9BAFC2]">
                              ({p.pending_draw_count} pending)
                            </span>
                          )}
                        </Td>
                        <Td className="font-mono text-xs text-[#5EEAD4]">
                          {p.remaining_quantity}
                        </Td>
                        <Td>
                          <Badge
                            tone={
                              pStatus === 'active'
                                ? 'teal'
                                : pStatus === 'disabled'
                                  ? 'gold'
                                  : 'neutral'
                            }
                          >
                            {pStatus.toUpperCase()}
                          </Badge>
                        </Td>
                        <Td className="text-right">
                          <div className="inline-flex items-center gap-1 justify-end">
                            <Button
                              variant="tertiary"
                              size="xs"
                              onClick={() => setPreviewTarget(p)}
                              title="Preview prize image & card"
                              data-testid={`admin-preview-prize-${p.id}`}
                            >
                              <Maximize2 className="w-3.5 h-3.5 text-[#20B8A0]" />
                            </Button>
                            <Button
                              variant="tertiary"
                              size="xs"
                              onClick={() => void openWinnersModal(p)}
                              title="View associated winners"
                            >
                              <Award className="w-3.5 h-3.5 text-amber-300" />
                            </Button>
                            {pStatus !== 'archived' && (
                              <Button
                                variant="tertiary"
                                size="xs"
                                onClick={() => void handleQuickToggleStatus(p)}
                                title={
                                  pStatus === 'active' ? 'Disable prize from draw queue' : 'Activate prize'
                                }
                              >
                                {pStatus === 'active' ? (
                                  <EyeOff className="w-3.5 h-3.5 text-[#9BAFC2]" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5 text-[#5EEAD4]" />
                                )}
                              </Button>
                            )}
                            <Button
                              variant="tertiary"
                              size="xs"
                              onClick={() => openEditModal(p)}
                              title="Edit prize"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="tertiary"
                              size="xs"
                              onClick={() => setDeleteTarget(p)}
                              title="Delete or Archive prize"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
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

      {/* Create / Edit Prize Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Prize: ${editing.name}` : 'Create Prize'}
        subtitle="Updating a prize name or tier preserves historical draws.prize_name_snapshot."
        maxWidthClass={imagePath ? 'max-w-3xl' : 'max-w-lg'}
      >
        <form onSubmit={handleSavePrize} className="space-y-3.5">
          <FormField label="Prize Name" htmlFor="admin-prize-name" required>
            <Input
              id="admin-prize-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. GPS Sports Smartwatch"
              required
            />
          </FormField>

          <FormField label="Description" htmlFor="admin-prize-desc">
            <Textarea
              id="admin-prize-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Sponsor details or prize specifications"
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Tier" htmlFor="admin-prize-tier" required>
              <Select
                id="admin-prize-tier"
                value={tier}
                onChange={(e) => setTier(e.target.value as PrizeTier)}
                data-testid="admin-prize-tier-select"
              >
                {selectableTiers.map((t) => (
                  <option key={t.id} value={t.code}>
                    {t.label}
                    {!t.is_active ? ' (Disabled)' : ''}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField label="Status" htmlFor="admin-prize-status" required>
              <Select
                id="admin-prize-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as PrizeShowcaseStatus)}
              >
                <option value="active">Active (In Draw Pool)</option>
                <option value="disabled">Disabled (Hidden from Pool)</option>
                <option value="archived">Archived</option>
              </Select>
            </FormField>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <FormField label="Total Quantity" htmlFor="admin-prize-qty" required>
              <Input
                id="admin-prize-qty"
                type="number"
                min={editing ? Math.max(1, editing.distributed_quantity) : 1}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
              />
            </FormField>

            <FormField label="Display Order" htmlFor="admin-prize-order">
              <Input
                id="admin-prize-order"
                type="number"
                value={displayOrder}
                onChange={(e) => setDisplayOrder(Number(e.target.value) || 0)}
              />
            </FormField>

            <FormField label="Fallback Icon" htmlFor="admin-prize-icon">
              <Select
                id="admin-prize-icon"
                value={iconStyle}
                onChange={(e) => setIconStyle(e.target.value)}
              >
                {ICON_STYLES.map((st) => (
                  <option key={st.value} value={st.value}>
                    {st.label}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <FormField label="High-Res Prize Image (Optional)" htmlFor="admin-prize-img">
            <div className="flex items-center gap-2">
              <input
                ref={imageInputRef}
                id="admin-prize-img"
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
                data-testid="admin-prize-image-input"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="flex-1"
                leftIcon={<Upload className="w-3.5 h-3.5" />}
                onClick={() => imageInputRef.current?.click()}
                data-testid="admin-prize-upload-btn"
              >
                {imagePath ? 'Replace Image' : 'Upload Image'}
              </Button>
              {imagePath && (
                <Button
                  type="button"
                  variant="tertiary"
                  size="sm"
                  onClick={handleClearImage}
                  data-testid="admin-prize-clear-image-btn"
                >
                  Clear
                </Button>
              )}
            </div>
          </FormField>

          {imagePath && (
            <div data-testid="admin-prize-image-adjuster">
              <PrizeImageAdjuster
                imageSrc={imagePath}
                prizeName={name || 'Preview Prize'}
                prizeTier={tier}
                quantity={quantity}
                description={description}
                settings={imageSettings}
                onChange={setImageSettings}
                onRemoveImage={handleClearImage}
              />
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={isSaving}>
              {editing ? 'Save Prize Changes' : 'Create Prize'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Full Prize Image & Card Preview Modal */}
      <Modal
        open={Boolean(previewTarget)}
        onClose={() => setPreviewTarget(null)}
        title={previewTarget ? `Prize Preview: ${previewTarget.name}` : 'Prize Preview'}
        subtitle="Full-size visual inspection (Stage Card framing & uploaded artwork)"
        maxWidthClass="max-w-2xl"
      >
        {previewTarget && (
          <div className="space-y-4" data-testid="admin-prize-preview-modal">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge tone={getPrizeTierBadgeMeta(previewTarget.prize_tier, prizeTiers).tone}>
                {getPrizeTierBadgeMeta(previewTarget.prize_tier, prizeTiers).label}
              </Badge>
              <span className="text-xs font-mono text-[#9BAFC2]">
                Qty: <strong className="text-[#F5F8FC]">{previewTarget.quantity}</strong> ·
                Remaining:{' '}
                <strong className="text-[#5EEAD4]">{previewTarget.remaining_quantity}</strong>
              </span>
            </div>

            <div className="w-full h-72 sm:h-80 rounded-xl border border-[#1B3654] bg-[#04101E] overflow-hidden flex items-center justify-center p-3">
              <PrizeVisual
                prize={previewTarget}
                iconSize={84}
                className="w-full h-full border-0"
              />
            </div>

            {previewTarget.description && (
              <p className="text-xs text-[#C7D6E6] leading-relaxed">
                {previewTarget.description}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#152D49]">
              <span className="text-[11px] font-mono text-[#8EA6BF]">
                {previewTarget.image_path
                  ? `Fit: ${(previewTarget.image_settings?.fit || DEFAULT_PRIZE_IMAGE_SETTINGS.fit).toUpperCase()} · Scale: ${Math.round((previewTarget.image_settings?.scale ?? 1) * 100)}%`
                  : `Vector Emblem: ${previewTarget.animation_style || 'gift'} (No custom image uploaded)`}
              </span>
              <div className="flex items-center gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setPreviewTarget(null)}>
                  Close
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={<Edit2 className="w-3.5 h-3.5" />}
                  onClick={() => {
                    const target = previewTarget;
                    setPreviewTarget(null);
                    openEditModal(target);
                  }}
                  data-testid="admin-preview-edit-btn"
                >
                  Edit & Adjust Image
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Associated Winners Modal */}
      <Modal
        open={Boolean(winnersTarget)}
        onClose={() => setWinnersTarget(null)}
        title={`Associated Winners: ${winnersTarget?.name || ''}`}
        subtitle={`Distributed: ${winnersTarget?.distributed_quantity ?? 0} / ${winnersTarget?.quantity ?? 0}`}
        maxWidthClass="max-w-3xl"
      >
        {isLoadingWinners ? (
          <div className="py-10 text-center text-xs text-[#9BAFC2]">Loading winner ledger...</div>
        ) : prizeWinners.length === 0 ? (
          <EmptyState
            title="No draw records for this prize yet"
            description="Draw results assigned to this prize appear here."
          />
        ) : (
          <TableWrapper>
            <Table>
              <thead>
                <tr>
                  <Th>Bib</Th>
                  <Th>Winner Name</Th>
                  <Th>Category</Th>
                  <Th>Draw Status</Th>
                  <Th>Receipt</Th>
                  <Th>Drawn At</Th>
                </tr>
              </thead>
              <tbody>
                {prizeWinners.map((w) => (
                  <tr key={w.id} className="border-t border-[#152D49]">
                    <Td className="font-mono text-xs text-amber-300">{w.bib_number_snapshot}</Td>
                    <Td className="text-xs font-medium text-[#F5F8FC]">
                      {w.participant_name_snapshot}
                    </Td>
                    <Td className="text-xs text-[#9BAFC2]">{w.category_snapshot}</Td>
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
                    <Td className="text-xs text-[#9BAFC2]">{w.receipt_status || '—'}</Td>
                    <Td className="text-[11px] text-[#9BAFC2]">{formatDateTime(w.drawn_at)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrapper>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Remove "${deleteTarget?.name || ''}"?`}
        description="If this prize has existing draw or winner records, the server will safely archive it instead of deleting, preserving all historical draw snapshots. Prizes with zero draws are permanently deleted."
        confirmLabel={
          (deleteTarget?.total_draw_count || 0) > 0 ? 'Archive Prize Safely' : 'Delete Prize'
        }
        variant="destructive"
        isBusy={isDeleting}
        onConfirm={() => void handleDeleteOrArchive()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
