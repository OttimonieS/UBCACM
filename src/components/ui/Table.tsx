import React from 'react';

export const TableWrapper: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  children,
  ...rest
}) => (
  <div className={`overflow-x-auto ${className}`} {...rest}>
    {children}
  </div>
);

export const Table: React.FC<React.TableHTMLAttributes<HTMLTableElement>> = ({
  className = '',
  children,
  ...rest
}) => (
  <table className={`w-full text-left border-collapse ${className}`} {...rest}>
    {children}
  </table>
);

export const Th: React.FC<React.ThHTMLAttributes<HTMLTableCellElement>> = ({
  className = '',
  children,
  ...rest
}) => (
  <th
    className={`px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#9BAFC2] bg-[#091D35] border-b border-[#1B3654] whitespace-nowrap ${className}`}
    {...rest}
  >
    {children}
  </th>
);

export const Td: React.FC<React.TdHTMLAttributes<HTMLTableCellElement>> = ({
  className = '',
  children,
  ...rest
}) => (
  <td
    className={`px-3 py-2 text-xs text-[#E2ECF7] border-b border-[#142B47] align-middle ${className}`}
    {...rest}
  >
    {children}
  </td>
);
