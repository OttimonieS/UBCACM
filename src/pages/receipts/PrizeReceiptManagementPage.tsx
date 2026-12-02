import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  FileText,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  Printer,
  Edit3,
  Award,
  LogOut,
  RefreshCw,
  UserCheck,
  X,
  FileCheck,
  AlertTriangle,
  FileDown,
  PhoneCall,
} from 'lucide-react';
import { StorageService } from '@/services/storage';
import { realtimeClient } from '@/services/realtimeClient';
import { authService } from '@/services/auth';
import {
  ConnectionSettingsModal,
  ConnectionStatusPill,
  OfflineServerBanner,
} from '@/components/common/NetworkConnectionWidget';
import {
  StageBrandBackdrop,
  StageBrandLogos,
} from '@/components/common/StageBrandBackdrop';
import {
  exportReceiptPdf,
  formatIndonesianDateTime,
  getPrizeCategoryLabelId,
  getReceiptStatusLabelId,
  printReceiptViaIframe,
} from '@/utils/receiptPdf';
import type {
  DrawRecord,
  Prize,
  PrizeReceipt,
  WinnerCallStatus,
  WinnerReceiptStatus,
  OperatorRoute,
} from '@/types';

interface PrizeReceiptManagementPageProps {
  onNavigate?: (route: OperatorRoute) => void;
  onLogout?: () => void;
}

function mapReceiptErrorId(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  if (lower.includes('already been created') || lower.includes('already exists') || lower.includes('duplicate')) {
    return 'Tanda terima untuk hadiah dan pemenang ini sudah pernah dibuat. Silakan ubah tanda terima yang ada.';
  }
  if (lower.includes('skipped winner')) {
    return 'Tanda terima hadiah tidak dapat dibuat untuk pemenang yang berstatus Dilewati.';
  }
  if (lower.includes('draw not found')) {
    return 'Data hasil undian pemenang tidak ditemukan.';
  }
  return raw;
}

function toLocalDateTimeInput(isoOrStr?: string | null): string {
  const dt = isoOrStr ? new Date(isoOrStr) : new Date();
  if (Number.isNaN(dt.getTime())) {
    return isoOrStr ? isoOrStr.slice(0, 16) : '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export const PrizeReceiptManagementPage: React.FC<PrizeReceiptManagementPageProps> = ({
  onNavigate,
  onLogout,
}) => {
  const currentUser = authService.getCurrentUser();
  const [connModalOpen, setConnModalOpen] = useState(false);
  const [draws, setDraws] = useState<DrawRecord[]>([]);
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [receipts, setReceipts] = useState<PrizeReceipt[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter & Tab
  const [activeTab, setActiveTab] = useState<'queue' | 'receipts'>('queue');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPrizeFilter, setSelectedPrizeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Modal & Notifikasi
  const [selectedDrawForReceipt, setSelectedDrawForReceipt] = useState<DrawRecord | null>(null);
  const [editingReceipt, setEditingReceipt] = useState<PrizeReceipt | null>(null);
  const [printReceiptData, setPrintReceiptData] = useState<PrizeReceipt | null>(null);
  const [exportedPdfPreview, setExportedPdfPreview] = useState<{
    fileName: string;
    blobUrl: string;
  } | null>(null);
  const [modalViewMode, setModalViewMode] = useState<'html' | 'pdf'>('html');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (exportedPdfPreview?.blobUrl) {
        URL.revokeObjectURL(exportedPdfPreview.blobUrl);
      }
    };
  }, [exportedPdfPreview]);

  // Formulir Tanda Terima
  const [formData, setFormData] = useState({
    recipientName: '',
    recipientIdCard: '',
    handoverDate: toLocalDateTimeInput(),
    authorizedStaff: currentUser?.full_name || 'Petugas Tanda Terima Hadiah',
    status: 'issued' as WinnerReceiptStatus,
    notes: '',
    recipientSignature: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [fetchedDraws, fetchedPrizes, fetchedReceipts] = await Promise.all([
        StorageService.getDrawHistory(),
        StorageService.getPrizes(),
        StorageService.getReceipts(),
      ]);
      setDraws(fetchedDraws);
      setPrizes(fetchedPrizes);
      setReceipts(fetchedReceipts);
    } catch (err) {
      console.error('Gagal memuat data pengelolaan tanda terima:', err);
      setErrorMsg('Gagal memuat data tanda terima hadiah. Silakan muat ulang.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    realtimeClient.connect(currentUser?.role || 'receipt_officer');
    return realtimeClient.subscribeMany(
      [
        'winner.confirmed',
        'winner.called',
        'winner.skipped',
        'winner.invalidated',
        'draw.completed',
        'receipt.created',
        'receipt.issued',
        'receipt.handed_over',
        'prize.updated',
        '__reconnected__',
      ],
      () => {
        void loadData();
      }
    );
  }, [loadData, currentUser?.role]);

  // Indeks tanda terima berdasarkan draw_id
  const receiptByDrawId = useMemo(() => {
    const map = new Map<string, PrizeReceipt>();
    receipts.forEach((r) => map.set(r.draw_id, r));
    return map;
  }, [receipts]);

  // Indeks hadiah berdasarkan prize_id
  const prizeMap = useMemo(() => {
    const map = new Map<string, Prize>();
    prizes.forEach((p) => map.set(p.id, p));
    return map;
  }, [prizes]);

  // Pemenang yang berhak menerima hadiah: terkonfirmasi dan BUKAN berstatus Dilewati
  const eligibleWinners = useMemo(() => {
    return draws.filter((d) => {
      if (d.call_status === 'skipped') return false;
      return d.draw_status === 'confirmed';
    });
  }, [draws]);

  // Antrean pemenang yang disaring
  const filteredQueue = useMemo(() => {
    return eligibleWinners.filter((d) => {
      const p = prizeMap.get(d.prize_id);
      const bib = d.bib_number_snapshot || d.bib_number || '';
      const name = d.participant_name_snapshot || d.participant_name || '';
      const matchesSearch =
        bib.toLowerCase().includes(searchQuery.toLowerCase()) ||
        name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (p?.name || '').toLowerCase().includes(searchQuery.toLowerCase());

      const matchesPrize = selectedPrizeFilter === 'ALL' || d.prize_id === selectedPrizeFilter;

      const hasReceipt = receiptByDrawId.has(d.id);
      const currentReceipt = receiptByDrawId.get(d.id);

      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'pending' && !hasReceipt) ||
        (currentReceipt && currentReceipt.status === statusFilter);

      return matchesSearch && matchesPrize && matchesStatus;
    });
  }, [eligibleWinners, searchQuery, selectedPrizeFilter, statusFilter, prizeMap, receiptByDrawId]);

  // Riwayat tanda terima yang disaring
  const filteredReceipts = useMemo(() => {
    return receipts.filter((r) => {
      const matchesSearch =
        r.receipt_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.bib_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.participant_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.prize_name.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesStatus = statusFilter === 'ALL' || r.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [receipts, searchQuery, statusFilter]);

  // Statistik
  const stats = useMemo(() => {
    const totalEligible = eligibleWinners.length;
    const issued = receipts.filter((r) => r.status === 'issued').length;
    const handedOver = receipts.filter((r) => r.status === 'handed_over').length;
    const pending = totalEligible - (issued + handedOver);
    return { totalEligible, issued, handedOver, pending: Math.max(0, pending) };
  }, [eligibleWinners, receipts]);

  const handleOpenCreateReceipt = (draw: DrawRecord) => {
    // Cegah pembuatan tanda terima ganda untuk undian yang sama
    const existing = receiptByDrawId.get(draw.id);
    if (existing) {
      handleOpenEditReceipt(existing);
      return;
    }

    if (draw.call_status === 'skipped') {
      setErrorMsg('Tanda terima hadiah tidak dapat dibuat untuk pemenang yang berstatus Dilewati.');
      return;
    }

    const winnerName = draw.participant_name_snapshot || draw.participant_name || '';
    setSelectedDrawForReceipt(draw);
    setEditingReceipt(null);
    setFormData({
      recipientName: winnerName,
      recipientIdCard: '',
      handoverDate: toLocalDateTimeInput(),
      authorizedStaff: currentUser?.full_name || 'Petugas Tanda Terima Hadiah',
      status: 'issued',
      notes: '',
      recipientSignature: winnerName,
    });
    setErrorMsg(null);
  };

  const handleOpenEditReceipt = (receipt: PrizeReceipt) => {
    setEditingReceipt(receipt);
    setSelectedDrawForReceipt(null);
    setFormData({
      recipientName: receipt.participant_name,
      recipientIdCard: receipt.recipient_id_card || '',
      handoverDate: receipt.handover_date
        ? toLocalDateTimeInput(receipt.handover_date)
        : toLocalDateTimeInput(null),
      authorizedStaff: receipt.authorized_staff,
      status: receipt.status,
      notes: receipt.notes || '',
      recipientSignature: receipt.recipient_signature || receipt.participant_name,
    });
    setErrorMsg(null);
  };

  const handleSaveReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    try {
      if (editingReceipt) {
        const cleanStaff = formData.authorizedStaff.trim() || editingReceipt.authorized_staff;
        const cleanRecipient = formData.recipientName.trim() || editingReceipt.participant_name;
        const isoHandover = formData.handoverDate
          ? new Date(formData.handoverDate).toISOString()
          : editingReceipt.handover_date;

        await StorageService.updateReceipt(
          editingReceipt.id,
          formData.status,
          formData.notes,
          formData.recipientSignature,
          cleanStaff,
          {
            authorized_staff: cleanStaff,
            participant_name: cleanRecipient,
            recipient_id_card: formData.recipientIdCard,
            handover_date: isoHandover,
          }
        );
        setSuccessMsg(`Tanda terima ${editingReceipt.receipt_number} berhasil diperbarui.`);
      } else if (selectedDrawForReceipt) {
        if (selectedDrawForReceipt.call_status === 'skipped') {
          setErrorMsg('Pemenang berstatus Dilewati tidak berhak menerima tanda terima hadiah.');
          return;
        }
        if (receiptByDrawId.has(selectedDrawForReceipt.id)) {
          setErrorMsg('Tanda terima untuk hadiah dan pemenang ini sudah pernah dibuat.');
          return;
        }

        const prize = prizeMap.get(selectedDrawForReceipt.prize_id);
        const bibNum =
          selectedDrawForReceipt.bib_number_snapshot || selectedDrawForReceipt.bib_number || '';
        const winnerName =
          selectedDrawForReceipt.participant_name_snapshot ||
          selectedDrawForReceipt.participant_name ||
          '';

        await StorageService.createReceipt({
          draw_id: selectedDrawForReceipt.id,
          event_name: 'BCA x CitraLand Marathon 2026',
          participant_name: formData.recipientName || winnerName,
          bib_number: bibNum,
          prize_name: prize?.name || 'Hadiah Marathon',
          prize_category: prize?.prize_tier || 'regular',
          status: formData.status,
          recipient_id_card: formData.recipientIdCard,
          handover_date: new Date(formData.handoverDate).toISOString(),
          authorized_staff: formData.authorizedStaff,
          notes: formData.notes,
          recipient_signature: formData.recipientSignature,
          staff_signature: formData.authorizedStaff,
        });

        setSuccessMsg('Tanda terima hadiah berhasil dibuat dan didaftarkan.');
      }

      setSelectedDrawForReceipt(null);
      setEditingReceipt(null);
      await loadData();
    } catch (err) {
      console.error('Gagal menyimpan tanda terima:', err);
      setErrorMsg(mapReceiptErrorId(err, 'Gagal menyimpan tanda terima hadiah.'));
    }
  };

  const closePrintModal = () => {
    setPrintReceiptData(null);
    setModalViewMode('html');
    setExportedPdfPreview(null);
  };

  const handlePrint = (receipt: PrizeReceipt) => {
    setExportedPdfPreview(null);
    setModalViewMode('html');
    setPrintReceiptData(receipt);
  };

  const handlePrintExecute = async () => {
    if (!printReceiptData) return;
    setIsPrinting(true);
    try {
      await printReceiptViaIframe(printReceiptData);
    } catch (err) {
      console.error('Gagal mencetak tanda terima:', err);
      window.print();
    } finally {
      setIsPrinting(false);
    }
  };

  const handleExportPdf = async (receipt: PrizeReceipt) => {
    setIsExportingPdf(true);
    try {
      const result = await exportReceiptPdf(receipt);
      setPrintReceiptData(receipt);
      setExportedPdfPreview({ fileName: result.fileName, blobUrl: result.blobUrl });
      setModalViewMode('pdf');
      setSuccessMsg(`Dokumen PDF "${result.fileName}" berhasil diekspor ke folder Downloads.`);
    } catch (err) {
      console.error('Gagal mengekspor PDF tanda terima:', err);
      setErrorMsg('Gagal mengekspor dokumen PDF tanda terima.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleLogout = () => {
    if (onLogout) {
      onLogout();
    } else {
      authService.logout();
      if (onNavigate) {
        onNavigate('/login');
      }
    }
  };

  const renderCallStatusBadge = (status?: WinnerCallStatus) => {
    if (status === 'called') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#261D09] text-[#F5B942] border border-[#F5B942]/35">
          <Clock className="w-3 h-3 mr-1" />
          Sudah Dipanggil
        </span>
      );
    }
    if (status === 'pending_call' || !status) {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#09213D] text-[#6CB4F5] border border-[#005BAC]/50">
          <PhoneCall className="w-3 h-3 mr-1" />
          Menunggu Pemanggilan
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#07261C] text-[#20B8A0] border border-[#007A53]/50">
        <CheckCircle2 className="w-3 h-3 mr-1" />
        Terverifikasi
      </span>
    );
  };

  const renderReceiptStatusBadge = (status: WinnerReceiptStatus) => {
    const colorClass =
      status === 'handed_over'
        ? 'bg-[#07261C] text-[#20B8A0] border border-[#007A53]/50'
        : status === 'issued'
        ? 'bg-[#09213D] text-[#6CB4F5] border border-[#005BAC]/50'
        : 'bg-[#261D09] text-[#F5B942] border border-[#F5B942]/35';

    return (
      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${colorClass}`}>
        {getReceiptStatusLabelId(status)}
      </span>
    );
  };

  return (
    <div
      className="relative min-h-screen bg-[#002236] text-[#F5F8FC] flex flex-col font-sans select-none"
      data-testid="receipt-desk-page"
    >
      {/* Stage-identical Rectangle.png + Background_Image.png backdrop (hidden when printing) */}
      <StageBrandBackdrop position="fixed" className="no-print" />

      {/* Pengaturan Cetak Dokumen */}
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #printable-receipt, #printable-receipt * {
            visibility: visible;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #printable-receipt {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            background: white !important;
            color: black !important;
            padding: 36px !important;
            box-shadow: none !important;
            border: none !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      {/* Bilah Navigasi Atas */}
      <header className="no-print relative overflow-hidden bg-[#04182C]/88 backdrop-blur-md border-b border-[#1B3654]/85 px-6 py-3.5 sticky top-0 z-30 flex flex-wrap items-center justify-between gap-4">
        <div className="relative z-10 flex items-center gap-4">
          <StageBrandLogos size="md" />
          <span className="hidden sm:block w-px h-7 bg-white/20" aria-hidden="true" />
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold tracking-wide text-[#F5F8FC]">
                BCA × CITRALAND MARATHON 2026
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-[#09213D]/90 text-[#6CB4F5] border border-[#005BAC]/50 font-mono font-semibold">
                TANDA TERIMA HADIAH
              </span>
            </div>
            <h1 className="text-base font-bold text-[#F5F8FC] tracking-wide uppercase">
              PENGELOLAAN TANDA TERIMA HADIAH
            </h1>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-3">
          {currentUser?.role === 'crm_operator' && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/operator/participants')}
              className="text-xs text-[#20B8A0] hover:text-[#F5F8FC] px-3 py-1.5 rounded-md border border-[#1B3654] bg-[#091D35] hover:border-[#20B8A0]/60 transition-colors cursor-pointer"
            >
              Kembali ke Operator CRM
            </button>
          )}

          <ConnectionStatusPill onClick={() => setConnModalOpen(true)} />

          <div className="text-right">
            <p className="text-xs font-semibold text-[#F5F8FC]">
              {currentUser?.full_name || 'Petugas Tanda Terima Hadiah'}
            </p>
            <p className="text-[11px] text-[#20B8A0] font-mono">
              {currentUser?.role === 'crm_operator'
                ? 'Operator CRM'
                : 'Petugas Tanda Terima Hadiah'}
            </p>
          </div>

          <button
            type="button"
            onClick={loadData}
            title="Muat ulang data"
            aria-label="Muat ulang data"
            className="p-2 rounded-md bg-[#091D35] hover:bg-[#132E4D] text-[#9BAFC2] hover:text-[#F5F8FC] transition-colors border border-[#1B3654] cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#20B8A0]' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-950/40 hover:bg-red-900/60 text-red-300 border border-red-500/35 text-xs font-medium transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </header>

      <div className="no-print relative z-10">
        <OfflineServerBanner
          onOpenSettings={() => setConnModalOpen(true)}
          onRetry={() => void loadData()}
        />
      </div>
      <ConnectionSettingsModal
        open={connModalOpen}
        onClose={() => setConnModalOpen(false)}
        onConnected={() => void loadData()}
      />

      {/* Konten Utama */}
      <main className="no-print relative z-10 flex-1 p-5 max-w-7xl w-full mx-auto space-y-5">
        {/* Notifikasi Kesalahan & Keberhasilan */}
        {errorMsg && (
          <div className="bg-red-950/80 border border-red-500/50 rounded-lg p-3.5 flex items-center justify-between text-red-200">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <p className="text-sm">{errorMsg}</p>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-red-300 hover:text-white cursor-pointer"
              aria-label="Tutup pesan kesalahan"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {successMsg && (
          <div className="bg-[#07261C] border border-[#007A53]/60 rounded-lg p-3.5 flex items-center justify-between text-[#F5F8FC]">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#20B8A0] shrink-0" />
              <p className="text-sm">{successMsg}</p>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMsg(null)}
              className="text-[#9BAFC2] hover:text-white cursor-pointer"
              aria-label="Tutup notifikasi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Kartu Statistik */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-[#0D243D] border border-[#1B3654] rounded-lg p-3.5 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#09213D] border border-[#005BAC]/50 flex items-center justify-center text-[#6CB4F5]">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-[#9BAFC2] font-medium">Pemenang yang Berhak</p>
              <p className="text-2xl font-bold font-mono text-[#F5F8FC]">{stats.totalEligible}</p>
            </div>
          </div>

          <div className="bg-[#0D243D] border border-[#1B3654] rounded-lg p-3.5 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#261D09] border border-[#F5B942]/40 flex items-center justify-center text-[#F5B942]">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-[#9BAFC2] font-medium">Menunggu Tanda Terima</p>
              <p className="text-2xl font-bold font-mono text-[#F5B942]">{stats.pending}</p>
            </div>
          </div>

          <div className="bg-[#0D243D] border border-[#1B3654] rounded-lg p-3.5 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#09213D] border border-[#005BAC]/50 flex items-center justify-center text-[#6CB4F5]">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-[#9BAFC2] font-medium">Diterbitkan</p>
              <p className="text-2xl font-bold font-mono text-[#6CB4F5]">{stats.issued}</p>
            </div>
          </div>

          <div className="bg-[#0D243D] border border-[#1B3654] rounded-lg p-3.5 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#07261C] border border-[#007A53]/50 flex items-center justify-center text-[#20B8A0]">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-[#9BAFC2] font-medium">Sudah Diserahkan</p>
              <p className="text-2xl font-bold font-mono text-[#20B8A0]">{stats.handedOver}</p>
            </div>
          </div>
        </div>

        {/* Panel Kontrol, Tab & Pencarian */}
        <div className="bg-[#0D243D] border border-[#1B3654] rounded-lg p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Tab Tampilan */}
            <div className="flex flex-wrap items-center gap-1.5 bg-[#091D35] p-1 rounded-md border border-[#1B3654]">
              <button
                type="button"
                onClick={() => setActiveTab('queue')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === 'queue'
                    ? 'bg-[#005BAC] text-[#F5F8FC]'
                    : 'text-[#9BAFC2] hover:text-[#F5F8FC]'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Daftar Pemenang yang Berhak</span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#071B32] text-[#F5F8FC]">
                  {eligibleWinners.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('receipts')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === 'receipts'
                    ? 'bg-[#005BAC] text-[#F5F8FC]'
                    : 'text-[#9BAFC2] hover:text-[#F5F8FC]'
                }`}
              >
                <FileCheck className="w-3.5 h-3.5" />
                <span>Riwayat Penyerahan Hadiah</span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#071B32] text-[#F5F8FC]">
                  {receipts.length}
                </span>
              </button>
            </div>

            {/* Saringan Status */}
            <div className="flex items-center gap-2.5">
              <span className="text-xs text-[#9BAFC2] font-semibold uppercase tracking-wider">
                Status:
              </span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Saring berdasarkan status tanda terima"
                className="bg-[#091D35] border border-[#1B3654] rounded-md px-3 py-1.5 text-xs text-[#F5F8FC] focus:outline-none focus:border-[#20B8A0]"
              >
                <option value="ALL">Semua Status</option>
                <option value="pending">Menunggu</option>
                <option value="draft">Draf</option>
                <option value="issued">Diterbitkan</option>
                <option value="handed_over">Sudah Diserahkan</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Kotak Pencarian */}
            <div className="relative md:col-span-2">
              <Search className="w-4 h-4 text-[#9BAFC2] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Cari berdasarkan Nomor Dada, Nama Penerima, Nama Hadiah, atau Nomor Tanda Terima..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Cari pemenang atau tanda terima"
                className="w-full bg-[#091D35] border border-[#1B3654] rounded-md pl-9 pr-3 py-2 text-xs text-[#F5F8FC] placeholder-[#6D859E] focus:outline-none focus:border-[#20B8A0]"
              />
            </div>

            {/* Saringan Hadiah */}
            <div className="relative">
              <Filter className="w-4 h-4 text-[#9BAFC2] absolute left-3 top-1/2 -translate-y-1/2" />
              <select
                value={selectedPrizeFilter}
                onChange={(e) => setSelectedPrizeFilter(e.target.value)}
                aria-label="Saring berdasarkan kategori hadiah"
                className="w-full bg-[#091D35] border border-[#1B3654] rounded-md pl-9 pr-3 py-2 text-xs text-[#F5F8FC] focus:outline-none focus:border-[#20B8A0] appearance-none"
              >
                <option value="ALL">Semua Hadiah</option>
                {prizes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({getPrizeCategoryLabelId(p.prize_tier)})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Tab 1: Daftar Pemenang yang Berhak */}
        {activeTab === 'queue' && (
          <div className="bg-[#0D243D] border border-[#1B3654] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1B3654] flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#F5F8FC] flex items-center gap-2">
                  <Award className="w-4 h-4 text-[#20B8A0]" />
                  <span>Daftar Pemenang yang Berhak Menerima Hadiah</span>
                </h2>
                <p className="text-xs text-[#9BAFC2]">
                  Hanya pemenang terkonfirmasi yang tidak berstatus Dilewati yang dapat diproses
                  untuk penerbitan tanda terima resmi.
                </p>
              </div>
              <span className="text-xs text-[#9BAFC2] font-mono whitespace-nowrap">
                Menampilkan {filteredQueue.length} data
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="bg-[#091D35] text-[11px] uppercase tracking-wider text-[#9BAFC2] border-b border-[#1B3654] font-semibold">
                    <th className="py-3 px-4">Nomor Dada</th>
                    <th className="py-3 px-4">Penerima Hadiah</th>
                    <th className="py-3 px-4">Nama Hadiah</th>
                    <th className="py-3 px-4">Status Pemanggilan</th>
                    <th className="py-3 px-4">Status Tanda Terima</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1B3654] font-sans">
                  {filteredQueue.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-[#9BAFC2]">
                        {loading ? (
                          <div className="flex flex-col items-center gap-2">
                            <RefreshCw className="w-6 h-6 animate-spin text-[#20B8A0]" />
                            <p className="text-xs">Memuat daftar pemenang yang berhak...</p>
                          </div>
                        ) : (
                          <div>
                            <FileCheck className="w-9 h-9 mx-auto text-[#6D859E] mb-2 opacity-60" />
                            <p className="text-sm font-medium text-[#F5F8FC]">
                              Tidak ada pemenang yang memenuhi kriteria saringan
                            </p>
                            <p className="text-xs text-[#9BAFC2] mt-1">
                              Coba bersihkan filter atau ubah kata kunci pencarian
                            </p>
                          </div>
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredQueue.map((draw) => {
                      const prize = prizeMap.get(draw.prize_id);
                      const receipt = receiptByDrawId.get(draw.id);
                      const bibNum = draw.bib_number_snapshot || draw.bib_number || '';
                      const winnerName =
                        draw.participant_name_snapshot || draw.participant_name || '';

                      return (
                        <tr key={draw.id} className="hover:bg-[#132E4D]/60 transition-colors">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-mono font-bold text-[#20B8A0] bg-[#091D35] border border-[#1B3654] px-2.5 py-1 rounded text-xs">
                              {bibNum}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-semibold text-[#F5F8FC]">{winnerName}</td>
                          <td className="py-3 px-4">
                            <div
                              className={`font-medium text-xs ${
                                prize?.prize_tier === 'grand' ? 'text-[#F5B942]' : 'text-[#F5F8FC]'
                              }`}
                            >
                              {prize?.name || draw.prize_name || 'Hadiah Marathon'}
                            </div>
                            <div className="text-[11px] text-[#9BAFC2] font-mono">
                              {getPrizeCategoryLabelId(prize?.prize_tier)}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {renderCallStatusBadge(draw.call_status)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {receipt ? (
                              renderReceiptStatusBadge(receipt.status)
                            ) : (
                              <span className="text-xs text-[#9BAFC2] italic">Menunggu</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {receipt ? (
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handlePrint(receipt)}
                                  title="Cetak Tanda Terima"
                                  aria-label="Cetak Tanda Terima"
                                  className="p-1.5 rounded-md bg-[#091D35] hover:bg-[#132E4D] text-[#20B8A0] border border-[#1B3654] transition-colors cursor-pointer"
                                >
                                  <Printer className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleExportPdf(receipt)}
                                  title="Ekspor PDF"
                                  aria-label="Ekspor PDF"
                                  className="p-1.5 rounded-md bg-[#091D35] hover:bg-[#132E4D] text-[#6CB4F5] border border-[#1B3654] transition-colors cursor-pointer"
                                >
                                  <FileDown className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditReceipt(receipt)}
                                  className="px-2.5 py-1.5 rounded-md bg-[#005BAC] hover:bg-[#0B6BC2] text-[#F5F8FC] font-semibold text-xs transition-colors flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Ubah</span>
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpenCreateReceipt(draw)}
                                className="px-3 py-1.5 rounded-md bg-[#007A53] hover:bg-[#059466] text-[#F5F8FC] font-semibold text-xs transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                <span>Buat Tanda Terima</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Riwayat Penyerahan Hadiah */}
        {activeTab === 'receipts' && (
          <div className="bg-[#0D243D] border border-[#1B3654] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1B3654] flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#F5F8FC] flex items-center gap-2">
                  <FileCheck className="w-4 h-4 text-[#20B8A0]" />
                  <span>Riwayat Penyerahan Hadiah</span>
                </h2>
                <p className="text-xs text-[#9BAFC2]">
                  Arsip seluruh tanda terima hadiah resmi, tanggal serah terima, dan tanda tangan.
                </p>
              </div>
              <span className="text-xs text-[#9BAFC2] font-mono whitespace-nowrap">
                Total Tanda Terima: {filteredReceipts.length}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="bg-[#091D35] text-[11px] uppercase tracking-wider text-[#9BAFC2] border-b border-[#1B3654] font-semibold">
                    <th className="py-3 px-4">Nomor Tanda Terima</th>
                    <th className="py-3 px-4">Nomor Dada & Penerima</th>
                    <th className="py-3 px-4">Nama Hadiah & Kategori</th>
                    <th className="py-3 px-4">Tanggal Penyerahan</th>
                    <th className="py-3 px-4">Petugas Penyerah</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1B3654] font-sans">
                  {filteredReceipts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-[#9BAFC2]">
                        <FileText className="w-9 h-9 mx-auto text-[#6D859E] mb-2 opacity-60" />
                        <p className="text-sm font-medium text-[#F5F8FC]">
                          Belum ada tanda terima yang diterbitkan
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredReceipts.map((r) => (
                      <tr key={r.id} className="hover:bg-[#132E4D]/60 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-[#20B8A0] text-xs whitespace-nowrap">
                          {r.receipt_number}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#F5F8FC]">{r.participant_name}</div>
                          <div className="text-xs font-mono text-[#6CB4F5]">
                            Nomor Dada #{r.bib_number}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-[#F5F8FC] font-medium text-xs">{r.prize_name}</div>
                          <div className="text-[11px] text-[#9BAFC2] font-mono">
                            {getPrizeCategoryLabelId(r.prize_category)}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#9BAFC2]">
                          {r.handover_date ? formatIndonesianDateTime(r.handover_date) : 'Menunggu'}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#F5F8FC]">{r.authorized_staff}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {renderReceiptStatusBadge(r.status)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePrint(r)}
                              title="Cetak Tanda Terima"
                              aria-label="Cetak Tanda Terima"
                              className="p-1.5 rounded-md bg-[#091D35] hover:bg-[#132E4D] text-[#20B8A0] border border-[#1B3654] transition-colors cursor-pointer"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportPdf(r)}
                              title="Ekspor PDF"
                              aria-label="Ekspor PDF"
                              className="p-1.5 rounded-md bg-[#091D35] hover:bg-[#132E4D] text-[#6CB4F5] border border-[#1B3654] transition-colors cursor-pointer"
                            >
                              <FileDown className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEditReceipt(r)}
                              className="px-2.5 py-1.5 rounded-md bg-[#005BAC] hover:bg-[#0B6BC2] text-[#F5F8FC] font-semibold text-xs transition-colors cursor-pointer"
                            >
                              Ubah
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Modal Buat / Ubah Tanda Terima */}
      {(selectedDrawForReceipt || editingReceipt) && (
        <div className="no-print fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0D243D] border border-[#1B3654] rounded-lg max-w-2xl w-full p-5 space-y-5 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#1B3654] pb-3.5">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#091D35] border border-[#20B8A0]/40 flex items-center justify-center text-[#20B8A0]">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#F5F8FC]">
                    {editingReceipt
                      ? `Ubah Tanda Terima: ${editingReceipt.receipt_number}`
                      : 'Buat Tanda Terima Hadiah Resmi'}
                  </h3>
                  <p className="text-xs text-[#9BAFC2]">
                    Dokumentasi Penyerahan Hadiah BCA × CitraLand Marathon 2026
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedDrawForReceipt(null);
                  setEditingReceipt(null);
                }}
                className="text-[#9BAFC2] hover:text-[#F5F8FC] cursor-pointer"
                aria-label="Tutup formulir"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveReceipt} className="space-y-4">
              {/* Ringkasan Hadiah & Penerima */}
              <div className="bg-[#091D35] border border-[#1B3654] rounded-md p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-[#9BAFC2] uppercase font-semibold">
                    Nomor Dada & Penerima:
                  </span>
                  <p className="text-[#F5F8FC] font-bold text-sm mt-0.5">
                    {editingReceipt
                      ? `Nomor Dada #${editingReceipt.bib_number} — ${editingReceipt.participant_name}`
                      : `Nomor Dada #${
                          selectedDrawForReceipt?.bib_number_snapshot ||
                          selectedDrawForReceipt?.bib_number
                        } — ${
                          selectedDrawForReceipt?.participant_name_snapshot ||
                          selectedDrawForReceipt?.participant_name
                        }`}
                  </p>
                </div>
                <div>
                  <span className="text-[#9BAFC2] uppercase font-semibold">Nama Hadiah:</span>
                  <p className="text-[#20B8A0] font-bold text-sm mt-0.5">
                    {editingReceipt
                      ? editingReceipt.prize_name
                      : prizeMap.get(selectedDrawForReceipt?.prize_id || '')?.name ||
                        'Hadiah Marathon'}
                  </p>
                </div>
              </div>

              {/* Bidang Formulir */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#F5F8FC] mb-1.5">
                    Penerima Hadiah (Nama Lengkap)
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.recipientName}
                    onChange={(e) => setFormData({ ...formData, recipientName: e.target.value })}
                    className="w-full bg-[#091D35] border border-[#1B3654] rounded-md px-3 py-2 text-xs text-[#F5F8FC] focus:outline-none focus:border-[#20B8A0]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#F5F8FC] mb-1.5">
                    Nomor Identitas (KTP / Paspor)
                  </label>
                  <input
                    type="text"
                    placeholder="mis. 3578012345670001"
                    value={formData.recipientIdCard}
                    onChange={(e) => setFormData({ ...formData, recipientIdCard: e.target.value })}
                    className="w-full bg-[#091D35] border border-[#1B3654] rounded-md px-3 py-2 text-xs text-[#F5F8FC] placeholder-[#6D859E] focus:outline-none focus:border-[#20B8A0]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#F5F8FC] mb-1.5">
                    Tanggal Penyerahan
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={formData.handoverDate}
                    onChange={(e) => setFormData({ ...formData, handoverDate: e.target.value })}
                    className="w-full bg-[#091D35] border border-[#1B3654] rounded-md px-3 py-2 text-xs text-[#F5F8FC] focus:outline-none focus:border-[#20B8A0]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#F5F8FC] mb-1.5">
                    Petugas Penyerah
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.authorizedStaff}
                    onChange={(e) => setFormData({ ...formData, authorizedStaff: e.target.value })}
                    className="w-full bg-[#091D35] border border-[#1B3654] rounded-md px-3 py-2 text-xs text-[#F5F8FC] focus:outline-none focus:border-[#20B8A0]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#F5F8FC] mb-1.5">
                    Status Tanda Terima
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({ ...formData, status: e.target.value as WinnerReceiptStatus })
                    }
                    className="w-full bg-[#091D35] border border-[#1B3654] rounded-md px-3 py-2 text-xs text-[#F5F8FC] focus:outline-none focus:border-[#20B8A0]"
                  >
                    <option value="draft">Draf (Persiapan)</option>
                    <option value="issued">Diterbitkan (Siap Diserahkan)</option>
                    <option value="handed_over">Sudah Diserahkan (Selesai)</option>
                    <option value="pending">Menunggu</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#F5F8FC] mb-1.5">
                    Tanda Tangan Penerima
                  </label>
                  <input
                    type="text"
                    placeholder="Ketik nama lengkap penerima sebagai pengesahan digital"
                    value={formData.recipientSignature}
                    onChange={(e) =>
                      setFormData({ ...formData, recipientSignature: e.target.value })
                    }
                    className="w-full bg-[#091D35] border border-[#1B3654] rounded-md px-3 py-2 text-xs text-[#F5F8FC] placeholder-[#6D859E] focus:outline-none focus:border-[#20B8A0]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#F5F8FC] mb-1.5">
                  Catatan & Keterangan
                </label>
                <textarea
                  rows={2}
                  placeholder="Catatan tambahan mengenai kondisi barang, nomor seri, atau kelengkapan dokumen..."
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full bg-[#091D35] border border-[#1B3654] rounded-md px-3 py-2 text-xs text-[#F5F8FC] placeholder-[#6D859E] focus:outline-none focus:border-[#20B8A0]"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#1B3654]">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDrawForReceipt(null);
                    setEditingReceipt(null);
                  }}
                  className="px-4 py-2 rounded-md bg-[#091D35] hover:bg-[#132E4D] border border-[#1B3654] text-[#9BAFC2] hover:text-[#F5F8FC] text-xs font-semibold transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-md bg-[#005BAC] hover:bg-[#0B6BC2] text-[#F5F8FC] text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <FileCheck className="w-4 h-4" />
                  <span>{editingReceipt ? 'Simpan Perubahan' : 'Buat Tanda Terima'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Pratinjau & Cetak Dokumen Tanda Terima */}
      {printReceiptData && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D243D] border border-[#1B3654] rounded-lg max-w-4xl w-full p-5 shadow-2xl space-y-4 max-h-[95vh] overflow-y-auto">
            <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1B3654]">
              <h4 className="text-sm font-bold text-[#F5F8FC] flex items-center gap-2">
                <Printer className="w-4 h-4 text-[#20B8A0]" />
                <span>Pratinjau Dokumen Tanda Terima Hadiah</span>
              </h4>
              <div className="flex flex-wrap items-center gap-2">
                {exportedPdfPreview && (
                  <div className="inline-flex rounded-md border border-[#1B3654] bg-[#071B32] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setModalViewMode('html')}
                      className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                        modalViewMode === 'html'
                          ? 'bg-[#20B8A0] text-[#071B32] font-bold'
                          : 'text-[#9BAFC2] hover:text-white'
                      }`}
                    >
                      Pratinjau Cetak
                    </button>
                    <button
                      type="button"
                      onClick={() => setModalViewMode('pdf')}
                      className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                        modalViewMode === 'pdf'
                          ? 'bg-[#005BAC] text-white font-bold'
                          : 'text-[#9BAFC2] hover:text-white'
                      }`}
                    >
                      Pratinjau File PDF
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={() => void handleExportPdf(printReceiptData)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#005BAC] hover:bg-[#0B6BC2] text-[#F5F8FC] font-semibold text-xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>{isExportingPdf ? 'Membuat PDF...' : 'Ekspor PDF'}</span>
                </button>
                <button
                  type="button"
                  disabled={isPrinting}
                  onClick={() => void handlePrintExecute()}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#007A53] hover:bg-[#059466] text-[#F5F8FC] font-semibold text-xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{isPrinting ? 'Menyiapkan Cetak...' : 'Cetak Tanda Terima'}</span>
                </button>
                <button
                  type="button"
                  onClick={closePrintModal}
                  className="p-1.5 rounded-md bg-[#091D35] hover:bg-[#132E4D] border border-[#1B3654] text-[#9BAFC2] hover:text-[#F5F8FC] cursor-pointer"
                  aria-label="Tutup pratinjau dokumen"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {exportedPdfPreview && (
              <div className="no-print flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-md border border-[#20B8A0]/40 bg-[#09292D] text-xs text-[#D5F7F0]">
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#20B8A0] shrink-0" />
                  <span>
                    PDF berhasil dibuat &amp; diunduh:{' '}
                    <strong className="font-mono text-white">{exportedPdfPreview.fileName}</strong>
                  </span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.open(exportedPdfPreview.blobUrl, '_blank', 'noopener')}
                    className="px-2.5 py-1 rounded bg-[#005BAC] hover:bg-[#0B6BC2] text-white font-semibold cursor-pointer"
                  >
                    Buka PDF di Tab Baru
                  </button>
                  <a
                    href={exportedPdfPreview.blobUrl}
                    download={exportedPdfPreview.fileName}
                    className="px-2.5 py-1 rounded bg-[#0D243D] border border-[#1B3654] hover:border-[#20B8A0] text-[#F5F8FC] font-semibold"
                  >
                    Unduh Ulang
                  </a>
                </div>
              </div>
            )}

            {modalViewMode === 'pdf' && exportedPdfPreview ? (
              <div className="no-print bg-white rounded-lg border border-slate-300 overflow-hidden shadow-lg">
                <iframe
                  src={exportedPdfPreview.blobUrl}
                  title={`Pratinjau PDF ${exportedPdfPreview.fileName}`}
                  className="w-full h-[70vh] border-0 bg-white"
                />
              </div>
            ) : (
              /* Dokumen Resmi Bahasa Indonesia (Dicetak via printReceiptViaIframe) */
              <div
                id="printable-receipt"
                className="bg-white text-slate-900 p-8 rounded-lg border border-slate-300 font-sans shadow-lg space-y-6"
              >
              {/* Kop Dokumen */}
              <div className="flex items-center justify-between border-b-2 border-slate-900 pb-4">
                <div>
                  <div
                    className="inline-flex items-center gap-3 bg-[#071B32] px-3.5 py-2 rounded-md border border-[#1B3654]"
                    style={{
                      WebkitPrintColorAdjust: "exact",
                      printColorAdjust: "exact",
                    }}
                  >
                    <img
                      src="/assets/brand-welcome/BCA_Logo.png"
                      alt="BCA"
                      className="h-7 w-auto object-contain"
                    />
                    <span className="text-[#9BAFC2] text-sm font-semibold">
                      ×
                    </span>
                    <img
                      src="/assets/brand-welcome/Citraland_Logo.png"
                      alt="CitraLand"
                      className="h-8 w-auto object-contain"
                    />
                  </div>
                  <p className="text-xs font-bold uppercase tracking-widest text-slate-600 mt-1.5">
                    BCA × CITRALAND MARATHON 2026 • DOKUMEN RESMI SERAH TERIMA
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500 font-bold">
                    Nomor Tanda Terima
                  </div>
                  <div className="text-lg font-black font-mono text-slate-900 tracking-wide">
                    {printReceiptData.receipt_number}
                  </div>
                  <div className="text-[11px] text-slate-600 font-semibold">
                    STATUS: {getReceiptStatusLabelId(printReceiptData.status).toUpperCase()}
                  </div>
                </div>
              </div>

              {/* Judul Dokumen */}
              <div className="text-center py-1">
                <h2 className="text-xl font-black uppercase tracking-wide text-slate-900">
                  TANDA TERIMA PENYERAHAN HADIAH
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Dokumen resmi ini menyatakan bahwa hadiah kegiatan telah diserahkan dan diterima
                  oleh pemenang yang sah.
                </p>
              </div>

              {/* Informasi Kegiatan */}
              <div className="border border-slate-300 rounded-md overflow-hidden text-xs">
                <div className="bg-slate-100 px-4 py-2 font-bold text-slate-800 uppercase tracking-wider border-b border-slate-300">
                  Informasi Kegiatan
                </div>
                <div className="grid grid-cols-2 divide-x divide-slate-300 px-4 py-3 gap-4">
                  <div>
                    <span className="text-slate-500 font-semibold uppercase text-[10px] block">
                      Nama Kegiatan:
                    </span>
                    <span className="font-bold text-slate-900">
                      {printReceiptData.event_name || 'BCA × CitraLand Marathon 2026'}
                    </span>
                  </div>
                  <div className="pl-4">
                    <span className="text-slate-500 font-semibold uppercase text-[10px] block">
                      Nomor Tanda Terima:
                    </span>
                    <span className="font-mono font-bold text-slate-900">
                      {printReceiptData.receipt_number}
                    </span>
                  </div>
                </div>
              </div>

              {/* Data Penerima */}
              <div className="border border-slate-300 rounded-md overflow-hidden text-xs">
                <div className="bg-slate-100 px-4 py-2 font-bold text-slate-800 uppercase tracking-wider border-b border-slate-300">
                  Data Penerima Hadiah
                </div>
                <div className="grid grid-cols-2 divide-x divide-slate-300 p-4 gap-4">
                  <div className="space-y-2.5">
                    <div>
                      <span className="text-slate-500 font-semibold uppercase text-[10px] block">
                        Nama Penerima:
                      </span>
                      <span className="font-bold text-sm text-slate-900">
                        {printReceiptData.participant_name}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-semibold uppercase text-[10px] block">
                        Nomor Dada:
                      </span>
                      <span className="font-mono font-black text-base text-blue-800">
                        BIB #{printReceiptData.bib_number}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2.5 pl-4">
                    <div>
                      <span className="text-slate-500 font-semibold uppercase text-[10px] block">
                        Nomor Identitas (KTP / Paspor):
                      </span>
                      <span className="font-medium text-slate-800">
                        {printReceiptData.recipient_id_card || 'Diverifikasi saat penyerahan'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-semibold uppercase text-[10px] block">
                        Tanggal Penyerahan:
                      </span>
                      <span className="font-medium text-slate-800">
                        {formatIndonesianDateTime(printReceiptData.handover_date)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Rincian Hadiah */}
              <div className="border border-slate-300 rounded-md overflow-hidden text-xs">
                <div className="bg-slate-100 px-4 py-2 font-bold text-slate-800 uppercase tracking-wider border-b border-slate-300">
                  Rincian Hadiah
                </div>
                <div className="p-4 grid grid-cols-2 gap-4">
                  <div>
                    <span className="text-slate-500 font-semibold uppercase text-[10px] block">
                      Nama Hadiah:
                    </span>
                    <span className="font-black text-base text-slate-900">
                      {printReceiptData.prize_name}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-semibold uppercase text-[10px] block">
                      Kategori Hadiah:
                    </span>
                    <span className="font-bold text-slate-800">
                      {getPrizeCategoryLabelId(printReceiptData.prize_category)}
                    </span>
                  </div>
                  {printReceiptData.notes && (
                    <div className="col-span-2 pt-2 border-t border-slate-200">
                      <span className="text-slate-500 font-semibold uppercase text-[10px] block">
                        Catatan / Keterangan:
                      </span>
                      <p className="text-slate-700 italic">{printReceiptData.notes}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Tanda Tangan */}
              <div className="grid grid-cols-2 gap-8 pt-6">
                <div className="border border-dashed border-slate-300 rounded-lg p-4 text-center">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-12">
                    Penerima Hadiah
                  </p>
                  <div className="border-b border-slate-400 pb-1 mb-1 font-semibold text-slate-900 text-sm">
                    {printReceiptData.recipient_signature || printReceiptData.participant_name}
                  </div>
                  <p className="text-[10px] text-slate-500">Tanda Tangan Penerima / Pemenang Sah</p>
                </div>

                <div className="border border-dashed border-slate-300 rounded-lg p-4 text-center">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-12">
                    Petugas Penyerah
                  </p>
                  <div className="border-b border-slate-400 pb-1 mb-1 font-semibold text-slate-900 text-sm">
                    {printReceiptData.authorized_staff}
                  </div>
                  <p className="text-[10px] text-slate-500">Panitia BCA × CitraLand Marathon 2026</p>
                </div>
              </div>

              {/* Catatan Penutup */}
              <div className="text-[10px] text-slate-500 text-center border-t border-slate-200 pt-3">
                Dokumen resmi diterbitkan oleh Panitia Penyelenggara BCA × CitraLand Marathon 2026.
                Dokumen ini sah tanpa mengurangi keabsahan pencatatan sistem undian resmi.
              </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
