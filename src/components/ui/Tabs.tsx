import React from 'react';

export interface TabOption<T extends string = string> {
  id: T;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  badge?: string | number;
}

export interface TabsProps<T extends string = string> {
  items: TabOption<T>[];
  activeId: T;
  onChange: (id: T) => void;
  className?: string;
}

export function Tabs<T extends string = string>({
  items,
  activeId,
  onChange,
  className = '',
}: TabsProps<T>) {
  return (
    <div
      role="tablist"
      className={`flex items-center gap-1 border-b border-[#1B3654] overflow-x-auto ${className}`}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            data-testid={`tab-${item.id}`}
            className={`relative px-3 py-2 text-xs font-medium whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer focus:outline-none focus-visible:text-[#20B8A0] ${
              active
                ? 'text-[#20B8A0]'
                : 'text-[#9BAFC2] hover:text-[#F5F8FC]'
            }`}
          >
            {Icon && <Icon className="w-3.5 h-3.5" />}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                  active
                    ? 'bg-[#20B8A0]/15 text-[#20B8A0]'
                    : 'bg-[#091D35] text-[#9BAFC2]'
                }`}
              >
                {item.badge}
              </span>
            )}
            {active && (
              <span className="absolute left-0 right-0 bottom-0 h-0.5 bg-[#20B8A0]" />
            )}
          </button>
        );
      })}
    </div>
  );
}
