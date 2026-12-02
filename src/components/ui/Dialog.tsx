import React, { useState, useRef, useEffect } from 'react';
import { X, Loader2 } from 'lucide-react';

export interface ModalProps {
  open: boolean;
  title: React.ReactNode;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  title,
  subtitle,
  onClose,
  maxWidthClass = 'max-w-lg',
  footer,
  children,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#030D1A]/80 p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidthClass} max-h-[90vh] flex flex-col rounded-lg bg-[#0D243D] border border-[#1B3654] shadow-xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 bg-[#071B32] border-b border-[#1B3654] flex items-center justify-between gap-3 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#F5F8FC] truncate">{title}</h3>
            {subtitle && <p className="text-[11px] text-[#9BAFC2] truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#9BAFC2] hover:text-[#F5F8FC] p-1 rounded hover:bg-[#133152] transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1">{children}</div>

        {footer && (
          <div className="px-4 py-3 bg-[#071B32] border-t border-[#1B3654] flex items-center justify-end gap-2 flex-shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = '',
}) => (
  <div
    className={`py-8 px-4 text-center flex flex-col items-center justify-center gap-2 ${className}`}
  >
    {icon && (
      <div className="w-9 h-9 rounded-lg bg-[#091D35] border border-[#1B3654] flex items-center justify-center text-[#9BAFC2]">
        {icon}
      </div>
    )}
    <div className="text-xs font-semibold text-[#F5F8FC]">{title}</div>
    {description && <p className="text-[11px] text-[#9BAFC2] max-w-sm">{description}</p>}
    {action && <div className="mt-1">{action}</div>}
  </div>
);

export const LoadingState: React.FC<{ label?: string; className?: string }> = ({
  label = 'Loading data…',
  className = '',
}) => (
  <div className={`py-10 px-4 flex items-center justify-center gap-2 text-xs text-[#9BAFC2] ${className}`}>
    <Loader2 className="w-4 h-4 animate-spin text-[#20B8A0]" />
    <span>{label}</span>
  </div>
);

export interface DropdownOption {
  id: string;
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
  onSelect: () => void;
}

export interface DropdownMenuProps {
  trigger: React.ReactNode;
  items: DropdownOption[];
  align?: 'left' | 'right';
}

export const DropdownMenu: React.FC<DropdownMenuProps> = ({
  trigger,
  items,
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative inline-block" ref={rootRef}>
      <div onClick={() => setOpen((v) => !v)}>{trigger}</div>
      {open && (
        <div
          role="menu"
          className={`absolute z-40 mt-1 min-w-[168px] rounded-md bg-[#0D243D] border border-[#1B3654] shadow-lg py-1 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 transition-colors cursor-pointer ${
                item.danger
                  ? 'text-[#FCA5A5] hover:bg-[#2B1014]'
                  : 'text-[#F5F8FC] hover:bg-[#133152]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
