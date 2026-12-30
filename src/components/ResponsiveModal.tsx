import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ResponsiveModalProps {
  opened: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  /** 'modal': centered dialog on tablet/desktop (sm+), bottom sheet on phone. 'drawer': right slide-over panel on tablet/desktop (sm+), bottom sheet on phone. */
  variant?: 'modal' | 'drawer';
  /** Align modal toward top on sm+ so iPadOS virtual keyboards don't cover form controls */
  alignTop?: boolean;
  headerRight?: React.ReactNode;
  bodyClassName?: string;
  children: React.ReactNode;
}

export function ResponsiveModal({
  opened,
  title,
  subtitle,
  onClose,
  maxWidthClass = 'sm:max-w-lg',
  variant = 'modal',
  alignTop = false,
  headerRight,
  bodyClassName,
  children,
}: ResponsiveModalProps) {
  useEffect(() => {
    if (!opened) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [opened, onClose]);

  if (!opened) return null;

  const isDrawer = variant === 'drawer';

  return (
    <div
      className={`fixed inset-0 z-50 flex ${
        isDrawer
          ? 'bg-black/30 items-end sm:items-stretch sm:justify-end'
          : alignTop
            ? 'bg-black/45 backdrop-blur-[2px] items-end sm:items-start justify-center sm:px-4 sm:pt-8 sm:pb-4'
            : 'bg-black/50 backdrop-blur-[2px] items-end sm:items-center justify-center sm:p-4'
      }`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full flex flex-col bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700/90 shadow-2xl overflow-hidden ${
          isDrawer
            ? 'max-h-[90vh] rounded-t-2xl sm:rounded-none sm:border-y-0 sm:border-r-0 sm:max-h-full sm:h-full sm:max-w-[390px]'
            : `${maxWidthClass} max-h-[92vh] sm:max-h-[88vh] rounded-t-2xl sm:rounded-2xl`
        }`}
      >
        {/* Modal / Sheet Header — extends navy seamlessly into iPad top safe area on drawers */}
        <div
          className={`shrink-0 bg-[#1E2952] dark:bg-[#131A33] text-white ${
            isDrawer ? 'sm:pt-[env(safe-area-inset-top,0px)]' : ''
          }`}
        >
          <div className="px-5 py-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-bold text-[15px] leading-tight truncate">{title}</h2>
              {subtitle && <div className="text-[11px] text-indigo-200/80 truncate mt-0.5">{subtitle}</div>}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {headerRight}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="p-1.5 rounded-lg text-indigo-200 hover:text-white hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Content */}
        <div
          className={`flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom,0px)] ${
            bodyClassName ?? ''
          }`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
