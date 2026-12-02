import React from 'react';

const CONTROL_BASE =
  'w-full h-8 px-2.5 rounded-md bg-[#071B32] border border-[#1B3654] text-xs text-[#F5F8FC] placeholder:text-[#6B849E] focus:outline-none focus:border-[#20B8A0] focus:ring-1 focus:ring-[#20B8A0] transition-colors disabled:opacity-45 disabled:cursor-not-allowed';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  leftIcon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ leftIcon, className = '', ...rest }, ref) => {
    if (leftIcon) {
      return (
        <div className="relative flex items-center">
          <span className="absolute left-2.5 text-[#9BAFC2] pointer-events-none flex items-center">
            {leftIcon}
          </span>
          <input ref={ref} className={`${CONTROL_BASE} pl-8 ${className}`} {...rest} />
        </div>
      );
    }
    return <input ref={ref} className={`${CONTROL_BASE} ${className}`} {...rest} />;
  }
);
Input.displayName = 'Input';

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className = '', children, ...rest }, ref) => (
    <select ref={ref} className={`${CONTROL_BASE} cursor-pointer ${className}`} {...rest}>
      {children}
    </select>
  )
);
Select.displayName = 'Select';

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className = '', ...rest }, ref) => (
    <textarea
      ref={ref}
      className={`w-full px-2.5 py-2 rounded-md bg-[#071B32] border border-[#1B3654] text-xs text-[#F5F8FC] placeholder:text-[#6B849E] focus:outline-none focus:border-[#20B8A0] focus:ring-1 focus:ring-[#20B8A0] transition-colors disabled:opacity-45 ${className}`}
      {...rest}
    />
  )
);
Textarea.displayName = 'Textarea';

export interface FormFieldProps {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}

export const FormField: React.FC<FormFieldProps> = ({
  label,
  hint,
  error,
  required,
  htmlFor,
  children,
  className = '',
}) => (
  <div className={`space-y-1 ${className}`}>
    <label
      htmlFor={htmlFor}
      className="block text-[11px] font-medium text-[#9BAFC2] tracking-wide"
    >
      {label}
      {required && <span className="text-[#F87171] ml-0.5">*</span>}
    </label>
    {children}
    {error ? (
      <p className="text-[11px] text-[#FCA5A5]">{error}</p>
    ) : (
      hint && <p className="text-[11px] text-[#7D95AD]">{hint}</p>
    )}
  </div>
);

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  'aria-label'?: string;
  'data-testid'?: string;
}

export const Switch: React.FC<SwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  ...rest
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full border transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20B8A0] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
      checked
        ? 'bg-[#20B8A0] border-[#20B8A0]'
        : 'bg-[#071B32] border-[#264669]'
    }`}
    {...rest}
  >
    <span
      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#F5F8FC] transition-transform duration-150 ${
        checked ? 'translate-x-4.5' : 'translate-x-0.5'
      }`}
    />
  </button>
);

export interface SliderFieldProps {
  label: string;
  description?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (value: number) => void;
  testId?: string;
}

export const SliderField: React.FC<SliderFieldProps> = ({
  label,
  description,
  value,
  min,
  max,
  step,
  unit = '',
  onChange,
  testId,
}) => {
  return (
    <div className="p-3 rounded-md bg-[#091D35] border border-[#1B3654] space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-[#F5F8FC]">{label}</div>
          {description && (
            <p className="text-[11px] text-[#9BAFC2] leading-snug mt-0.5">{description}</p>
          )}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={(e) => {
              const parsed = parseFloat(e.target.value);
              if (!Number.isNaN(parsed)) onChange(parsed);
            }}
            data-testid={testId ? `${testId}-number` : undefined}
            className="w-16 h-7 px-1.5 rounded bg-[#071B32] border border-[#1B3654] text-right font-mono text-xs text-[#20B8A0] focus:outline-none focus:border-[#20B8A0]"
          />
          {unit && <span className="text-[11px] font-mono text-[#9BAFC2]">{unit}</span>}
        </div>
      </div>

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        data-testid={testId}
        className="w-full h-1.5 bg-[#071B32] rounded-full appearance-none cursor-pointer accent-[#20B8A0]"
      />

      <div className="flex justify-between text-[10px] font-mono text-[#7D95AD]">
        <span>
          {min}
          {unit}
        </span>
        <span>
          {max}
          {unit}
        </span>
      </div>
    </div>
  );
};
