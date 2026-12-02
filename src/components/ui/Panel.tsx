import React from 'react';

export interface PanelProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: 'default' | 'recessed' | 'shell';
}

export const Panel: React.FC<PanelProps> = ({
  tone = 'default',
  className = '',
  children,
  ...rest
}) => {
  const bg =
    tone === 'recessed'
      ? 'bg-[#091D35]'
      : tone === 'shell'
      ? 'bg-[#071B32]'
      : 'bg-[#0D243D]';

  return (
    <div
      className={`${bg} border border-[#1B3654] rounded-lg ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
};

export interface PanelHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export const PanelHeader: React.FC<PanelHeaderProps> = ({
  title,
  subtitle,
  action,
  className = '',
}) => (
  <div
    className={`px-4 py-2.5 border-b border-[#1B3654] flex items-center justify-between gap-3 ${className}`}
  >
    <div className="min-w-0">
      <div className="text-xs font-semibold text-[#F5F8FC] tracking-wide flex items-center gap-2">
        {title}
      </div>
      {subtitle && <p className="text-[11px] text-[#9BAFC2] mt-0.5 truncate">{subtitle}</p>}
    </div>
    {action && <div className="flex items-center gap-2 flex-shrink-0">{action}</div>}
  </div>
);

export const PanelBody: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  children,
  ...rest
}) => (
  <div className={`p-4 ${className}`} {...rest}>
    {children}
  </div>
);
