import React from 'react';
import { CheckCircle2, Megaphone, SkipForward, Sparkles, XCircle } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Badge } from '@/components/ui';
import type { DrawRecord } from '@/types';

export interface ControlRoomMcVerificationPanelProps {
  activeRecords: DrawRecord[];
  selectedPrizeName?: string | null;
  skipReason: string;
  onChangeSkipReason: (value: string) => void;
  isBusy: boolean;
  onMarkWinnerPresent: (record: DrawRecord) => void;
  onConfirmAllPresent: () => void;
  onSkipWinner: (record: DrawRecord) => void;
}

export const ControlRoomMcVerificationPanel: React.FC<
  ControlRoomMcVerificationPanelProps
> = ({
  activeRecords,
  selectedPrizeName,
  skipReason,
  onChangeSkipReason,
  isBusy,
  onMarkWinnerPresent,
  onConfirmAllPresent,
  onSkipWinner,
}) => {
  if (activeRecords.length === 0) return null;

  const awaitingRecords = activeRecords.filter(
    (r) =>
      r.call_status !== 'skipped' &&
      (r.draw_status === 'pending_confirmation' ||
        (r.draw_status === 'confirmed' &&
          (r.call_status === 'pending_call' || r.call_status === 'called' || !r.call_status)))
  );
  const confirmedCount = activeRecords.filter(
    (r) => r.draw_status === 'confirmed' && r.call_status === 'confirmed'
  ).length;
  const skippedCount = activeRecords.filter((r) => r.call_status === 'skipped').length;
  const hasAwaiting = awaitingRecords.length > 0;

  return (
    <section
      data-testid="control-room-mc-panel"
      style={{
        background: hasAwaiting
          ? 'linear-gradient(160deg, rgba(20, 32, 6, 0.94), rgba(7, 25, 48, 0.97))'
          : 'linear-gradient(160deg, rgba(6, 34, 30, 0.94), rgba(5, 19, 39, 0.97))',
        border: hasAwaiting
          ? '1px solid rgba(245, 185, 66, 0.65)'
          : '1px solid rgba(16, 185, 129, 0.45)',
        borderRadius: '16px',
        padding: '16px 18px',
        boxShadow: hasAwaiting
          ? '0 14px 32px rgba(245, 158, 11, 0.18)'
          : '0 12px 28px rgba(16, 185, 129, 0.14)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          marginBottom: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
          <Megaphone
            size={18}
            style={{ color: hasAwaiting ? '#fbbf24' : '#34d399', flexShrink: 0 }}
          />
          <div>
            <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, color: '#f8fafc' }}>
              {hasAwaiting
                ? 'Pemanggilan MC — Verifikasi Kehadiran Pemenang'
                : 'Hasil Verifikasi MC'}
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: '#cbd5e1' }}>
              {hasAwaiting
                ? 'Panggil nomor BIB pemenang. Tekan "Pemenang" jika hadir untuk menampilkan ucapan Selamat, atau "Lewati" jika tidak ada.'
                : `${confirmedCount} Pemenang Hadir · ${skippedCount} Dilewati${
                    selectedPrizeName ? ` (${selectedPrizeName})` : ''
                  }`}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {hasAwaiting && awaitingRecords.length > 1 && (
            <Button
              variant="success"
              size="sm"
              leftIcon={<Sparkles size={14} />}
              disabled={isBusy}
              onClick={onConfirmAllPresent}
              data-testid="control-room-mc-confirm-all-btn"
            >
              Semua Pemenang ({awaitingRecords.length}) & Tampilkan Selamat
            </Button>
          )}
          <Badge tone={hasAwaiting ? 'gold' : 'green'}>
            {hasAwaiting ? `${awaitingRecords.length} Menunggu MC` : 'Selesai Diverifikasi'}
          </Badge>
        </div>
      </div>

      {hasAwaiting && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            marginBottom: '10px',
            padding: '8px 10px',
            borderRadius: '10px',
            background: 'rgba(2, 8, 20, 0.5)',
            border: '1px solid rgba(148, 163, 184, 0.16)',
          }}
        >
          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#94a3b8' }}>
            Alasan jika Lewati:
          </span>
          <input
            type="text"
            value={skipReason}
            onChange={(e) => onChangeSkipReason(e.target.value)}
            placeholder="Tidak hadir saat dipanggil MC"
            data-testid="control-room-mc-skip-reason"
            style={{
              flex: 1,
              minWidth: '200px',
              background: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid rgba(148, 163, 184, 0.25)',
              borderRadius: '8px',
              padding: '5px 10px',
              color: '#f8fafc',
              fontSize: '0.76rem',
            }}
          />
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {activeRecords.map((rec, idx) => {
          const isSkipped = rec.call_status === 'skipped';
          const isPresent = rec.draw_status === 'confirmed' && rec.call_status === 'confirmed';
          const isAwaiting = !isSkipped && !isPresent;

          return (
            <div
              key={rec.id}
              data-testid={`control-room-mc-row-${idx}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '12px',
                background: isPresent
                  ? 'rgba(6, 78, 59, 0.28)'
                  : isSkipped
                    ? 'rgba(127, 29, 29, 0.22)'
                    : 'rgba(2, 12, 27, 0.72)',
                border: isPresent
                  ? '1px solid rgba(16, 185, 129, 0.4)'
                  : isSkipped
                    ? '1px solid rgba(248, 113, 113, 0.35)'
                    : '1px solid rgba(245, 185, 66, 0.42)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                <span
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontWeight: 900,
                    fontSize: '1.05rem',
                    color: isSkipped ? '#fca5a5' : '#fbbf24',
                    background: 'rgba(15, 23, 42, 0.85)',
                    border: '1px solid rgba(245, 185, 66, 0.35)',
                    padding: '4px 10px',
                    borderRadius: '8px',
                    textDecoration: isSkipped ? 'line-through' : 'none',
                  }}
                >
                  #{rec.bib_number_snapshot}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#f8fafc' }}>
                    {rec.participant_name_snapshot}
                  </div>
                  <div style={{ fontSize: '0.73rem', color: '#94a3b8' }}>
                    {rec.category_snapshot} · {rec.prize_name}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {isAwaiting ? (
                  <>
                    <Button
                      variant="destructive"
                      size="sm"
                      leftIcon={<SkipForward size={14} />}
                      disabled={isBusy}
                      onClick={() => onSkipWinner(rec)}
                      data-testid={
                        idx === 0 ? 'control-room-mc-skip-btn' : `control-room-mc-skip-${idx}`
                      }
                    >
                      Lewati
                    </Button>
                    <Button
                      variant="success"
                      size="sm"
                      leftIcon={<CheckCircle2 size={14} />}
                      disabled={isBusy}
                      onClick={() => onMarkWinnerPresent(rec)}
                      data-testid={
                        idx === 0
                          ? 'control-room-mc-confirm-btn'
                          : `control-room-mc-confirm-${idx}`
                      }
                    >
                      Pemenang
                    </Button>
                  </>
                ) : isPresent ? (
                  <Badge tone="green">
                    <CheckCircle2 size={12} className="mr-1 inline" /> Pemenang Sah (Hadir)
                  </Badge>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <Badge tone="danger">
                      <XCircle size={12} className="mr-1 inline" /> Dilewati (Tidak Hadir)
                    </Badge>
                    <Button
                      variant="success"
                      size="xs"
                      leftIcon={<CheckCircle2 size={12} />}
                      disabled={isBusy}
                      onClick={() => onMarkWinnerPresent(rec)}
                      data-testid={`control-room-mc-undo-skip-${idx}`}
                    >
                      Jadikan Pemenang
                    </Button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
