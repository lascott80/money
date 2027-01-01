import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Banknote,
  CreditCard,
  Home,
  Landmark,
  PiggyBank,
  Scale,
  TrendingUp,
} from 'lucide-react';
import type { AccountType } from '../lib/types';
import {
  failedLogoDomains,
  getLogoUrl,
  resolveAccountLogoDomain,
  resolvePayeeLogoDomain,
} from '../lib/brandLogos';

const SYSTEM_PAYEES = new Set(['Starting Balance', 'Reconciliation Balance Adjustment']);

const MONOGRAM_PALETTES = [
  'bg-[#e6effc] text-[#1f4b8f] ring-[#c8dbf7]',
  'bg-[#dff5ea] text-[#115e38] ring-[#b6e6cf]',
  'bg-[#eceeff] text-[#4338ca] ring-[#d2d7fc]',
  'bg-[#fef3c7] text-[#8a3d06] ring-[#f6dc8d]',
  'bg-[#ffe4e8] text-[#9f1239] ring-[#f9c2cc]',
  'bg-[#e0f2fe] text-[#075985] ring-[#bae6fd]',
  'bg-[#f3e8ff] text-[#6b21a8] ring-[#e3c8fc]',
  'bg-[#e7eef6] text-[#334155] ring-[#cfdbe8]',
];

function getMonogramTone(label: string): string {
  let hash = 0;
  for (let i = 0; i < label.length; i++) {
    hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  }
  return MONOGRAM_PALETTES[hash % MONOGRAM_PALETTES.length];
}

function getInitial(label: string): string {
  const clean = label.replace(/^[^a-zA-Z0-9]+/, '').trim();
  return (clean[0] || label[0] || '?').toUpperCase();
}

function useDomainImage(domain: string | null) {
  const [failed, setFailed] = useState(() => (domain ? failedLogoDomains.has(domain) : false));

  useEffect(() => {
    setFailed(domain ? failedLogoDomains.has(domain) : false);
  }, [domain]);

  const handleError = () => {
    if (domain) failedLogoDomains.add(domain);
    setFailed(true);
  };

  const src = domain && !failed ? getLogoUrl(domain) : null;
  return { src, handleError };
}

function renderAccountTypeIcon(type: AccountType, iconClass: string, onDark?: boolean) {
  if (onDark) {
    switch (type) {
      case 'checking':
        return <Landmark className={`${iconClass} text-sky-300`} />;
      case 'savings':
        return <PiggyBank className={`${iconClass} text-emerald-300`} />;
      case 'credit':
        return <CreditCard className={`${iconClass} text-indigo-300`} />;
      case 'cash':
        return <Banknote className={`${iconClass} text-teal-300`} />;
      case 'investment':
        return <TrendingUp className={`${iconClass} text-cyan-300`} />;
      case 'loan':
        return <Home className={`${iconClass} text-rose-300`} />;
      default:
        return <TrendingUp className={`${iconClass} text-amber-300`} />;
    }
  }
  switch (type) {
    case 'checking':
      return <Landmark className={`${iconClass} text-money-accent`} />;
    case 'savings':
      return <PiggyBank className={`${iconClass} text-emerald-600`} />;
    case 'credit':
      return <CreditCard className={`${iconClass} text-indigo-600`} />;
    case 'cash':
      return <Banknote className={`${iconClass} text-teal-600`} />;
    case 'investment':
      return <TrendingUp className={`${iconClass} text-sky-600`} />;
    case 'loan':
      return <Home className={`${iconClass} text-money-danger-ink`} />;
    default:
      return <TrendingUp className={`${iconClass} text-amber-600`} />;
  }
}

interface AccountLogoProps {
  name: string;
  type: AccountType;
  logoDomain?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  onDark?: boolean;
  className?: string;
}

export function AccountLogo({
  name,
  type,
  logoDomain,
  size = 'md',
  onDark = false,
  className = '',
}: AccountLogoProps) {
  const domain = resolveAccountLogoDomain(name, logoDomain);
  const { src, handleError } = useDomainImage(domain);

  const dims =
    size === 'xs'
      ? { box: 'h-5 w-5 rounded-md', pad: 'p-[2px]', icon: 'w-3 h-3' }
      : size === 'sm'
        ? { box: 'h-7 w-7 rounded-lg', pad: 'p-1', icon: 'w-3.5 h-3.5' }
        : size === 'lg'
          ? { box: 'h-10 w-10 rounded-xl', pad: 'p-1.5', icon: 'w-5 h-5' }
          : { box: 'h-8 w-8 rounded-lg', pad: 'p-1', icon: 'w-4 h-4' };

  if (src) {
    return (
      <div
        className={`${dims.box} ${dims.pad} shrink-0 flex items-center justify-center overflow-hidden ${
          onDark
            ? 'bg-white/95 ring-1 ring-white/20 shadow-2xs'
            : 'bg-white ring-1 ring-money-line/85 shadow-[0_1px_1px_rgba(15,25,43,0.05)]'
        } ${className}`}
      >
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={handleError}
          className="h-full w-full object-contain rounded-[3px]"
        />
      </div>
    );
  }

  return (
    <div
      className={`${dims.box} shrink-0 flex items-center justify-center ${
        onDark
          ? 'bg-white/10 ring-1 ring-white/10'
          : 'bg-money-inset ring-1 ring-money-line/70'
      } ${className}`}
    >
      {renderAccountTypeIcon(type, dims.icon, onDark)}
    </div>
  );
}

interface PayeeLogoProps {
  name: string;
  logoDomain?: string | null;
  isTransfer?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

export function PayeeLogo({
  name,
  logoDomain,
  isTransfer = false,
  size = 'sm',
  className = '',
}: PayeeLogoProps) {
  const isSystem = SYSTEM_PAYEES.has(name);
  const domain = !isTransfer && !isSystem ? resolvePayeeLogoDomain(name, logoDomain) : null;
  const { src, handleError } = useDomainImage(domain);

  const dims =
    size === 'xs'
      ? { box: 'h-6 w-6 rounded-md', pad: 'p-[3px]', icon: 'w-3 h-3', text: 'text-[10px]' }
      : size === 'md'
        ? { box: 'h-9 w-9 rounded-xl', pad: 'p-1.5', icon: 'w-4 h-4', text: 'text-xs' }
        : { box: 'h-7 w-7 rounded-lg', pad: 'p-1', icon: 'w-3.5 h-3.5', text: 'text-[11px]' };

  if (isTransfer) {
    return (
      <div
        className={`${dims.box} shrink-0 flex items-center justify-center bg-money-accent-soft text-money-accent ring-1 ring-inset ring-money-focus/20 ${className}`}
      >
        <ArrowLeftRight className={dims.icon} />
      </div>
    );
  }

  if (isSystem) {
    return (
      <div
        className={`${dims.box} shrink-0 flex items-center justify-center bg-money-inset text-money-muted ring-1 ring-inset ring-money-line/80 ${className}`}
      >
        <Scale className={dims.icon} />
      </div>
    );
  }

  if (src) {
    return (
      <div
        className={`${dims.box} ${dims.pad} shrink-0 flex items-center justify-center overflow-hidden bg-white ring-1 ring-money-line/85 shadow-[0_1px_1px_rgba(15,25,43,0.05)] ${className}`}
      >
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={handleError}
          className="h-full w-full object-contain rounded-[3px]"
        />
      </div>
    );
  }

  const label = name.trim() || '?';
  return (
    <div
      className={`${dims.box} shrink-0 flex items-center justify-center font-bold ring-1 ring-inset ${dims.text} ${getMonogramTone(label)} ${className}`}
    >
      {getInitial(label)}
    </div>
  );
}
