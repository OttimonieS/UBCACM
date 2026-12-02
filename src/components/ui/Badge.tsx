import React from 'react';

export type BadgeTone = 'neutral' | 'teal' | 'blue' | 'green' | 'gold' | 'danger';

export interface BadgeProps {
  tone?: BadgeTone;
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[#091D35] border-[#1B3654] text-[#9BAFC2]',
  teal: 'bg-[#092B29] border-[#20B8A0]/45 text-[#5EEAD4]',
  blue: 'bg-[#092342] border-[#005BAC]/60 text-[#7CC4FA]',
  green: 'bg-[#082B20] border-[#007A53]/60 text-[#6EE7B7]',
  gold: 'bg-[#261D09] border-[#F5B942]/50 text-[#F5B942]',
  danger: 'bg-[#2B1014] border-[#DC2626]/45 text-[#FCA5A5]',
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[#9BAFC2]',
  teal: 'bg-[#20B8A0]',
  blue: 'bg-[#3B9DF8]',
  green: 'bg-[#10B981]',
  gold: 'bg-[#F5B942]',
  danger: 'bg-[#EF4444]',
};

export const Badge: React.FC<BadgeProps> = ({
  tone = 'neutral',
  dot = false,
  children,
  className = '',
  ...rest
}) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-medium leading-tight whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
      {...rest}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${DOT_CLASSES[tone]}`} />}
      {children}
    </span>
  );
};
