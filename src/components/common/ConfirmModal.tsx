import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from './Button';

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'destructive' | 'primary' | 'warning';
  isBusy?: boolean;
  children?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'destructive',
  isBusy = false,
  children,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  const iconTone =
    variant === 'destructive'
      ? 'text-[#F87171]'
      : variant === 'warning'
      ? 'text-[#F5B942]'
      : 'text-[#20B8A0]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#030D1A]/80 p-4"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md max-h-[90vh] flex flex-col rounded-lg bg-[#0D243D] border border-[#1B3654] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 bg-[#071B32] border-b border-[#1B3654]">
          <div className="flex items-center gap-2">
            <AlertTriangle className={`w-4 h-4 flex-shrink-0 ${iconTone}`} />
            <h3 className="text-sm font-semibold text-[#F5F8FC]">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="text-[#9BAFC2] hover:text-[#F5F8FC] p-1 rounded hover:bg-[#133152] transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-4 space-y-3 overflow-y-auto">
          <p className="text-xs text-[#CBD8E6] leading-relaxed">{description}</p>
          {children}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 bg-[#071B32] border-t border-[#1B3654]">
          <Button type="button" variant="secondary" size="sm" onClick={onCancel} disabled={isBusy}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant}
            size="sm"
            onClick={onConfirm}
            isLoading={isBusy}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};
