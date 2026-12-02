import React from 'react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'success'
  | 'warning'
  | 'destructive'
  | 'tertiary';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#005BAC] text-[#F5F8FC] border border-[#0B72C9] hover:bg-[#0069C7] active:bg-[#004A8C]',
  secondary:
    'bg-[#0D243D] text-[#F5F8FC] border border-[#234366] hover:bg-[#133152] hover:border-[#2E5782] active:bg-[#0A1E33]',
  success:
    'bg-[#007A53] text-[#F5F8FC] border border-[#20B8A0]/50 hover:bg-[#008E61] active:bg-[#006444]',
  warning:
    'bg-[#F5B942] text-[#071B32] border border-[#F5B942] hover:bg-[#F7C55E] active:bg-[#E0A32B] font-semibold',
  destructive:
    'bg-[#991B1B] text-[#F5F8FC] border border-[#DC2626]/60 hover:bg-[#B91C1C] active:bg-[#7F1D1D]',
  tertiary:
    'bg-transparent text-[#9BAFC2] border border-transparent hover:bg-[#112B47] hover:text-[#F5F8FC]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-[11px] gap-1.5 rounded',
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-md',
  md: 'h-9 px-3.5 text-xs gap-2 rounded-md',
  lg: 'h-10 px-4.5 text-sm gap-2 rounded-md',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  isLoading = false,
  leftIcon,
  rightIcon,
  disabled,
  className = '',
  children,
  ...rest
}) => {
  const isDisabled = Boolean(disabled || isLoading);

  return (
    <button
      disabled={isDisabled}
      className={`inline-flex items-center justify-center font-medium tracking-normal transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20B8A0] focus-visible:ring-offset-1 focus-visible:ring-offset-[#071B32] select-none ${
        VARIANT_CLASSES[variant]
      } ${SIZE_CLASSES[size]} ${
        isDisabled ? 'opacity-40 cursor-not-allowed pointer-events-none' : 'cursor-pointer'
      } ${className}`}
      {...rest}
    >
      {isLoading ? (
        <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
      ) : (
        leftIcon && <span className="flex-shrink-0">{leftIcon}</span>
      )}
      <span>{children}</span>
      {!isLoading && rightIcon && <span className="flex-shrink-0">{rightIcon}</span>}
    </button>
  );
};
