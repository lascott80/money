import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { isEscapeEvent, markEscapeHandledOnKeyDown } from '../lib/escapeKey';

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
  inline?: boolean;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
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
  inline = false,
  headerRight,
  footer,
  bodyClassName,
  children,
}: ResponsiveModalProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startY: number; startTime: number; active: boolean } | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!opened) {
      setDragOffsetY(0);
      setIsDragging(false);
      dragRef.current = null;
    }
  }, [opened]);

  useEffect(() => {
    const viewport = window.visualViewport;
    const overlay = overlayRef.current;
    if (!opened || inline || !viewport || !overlay) return;

    // Mobile keyboards can shrink the visual viewport without resizing fixed elements.
    const syncViewport = () => {
      const constrained = viewport.scale === 1 && viewport.height < window.innerHeight;
      overlay.style.top = constrained ? `${viewport.offsetTop}px` : '';
      overlay.style.height = constrained ? `${viewport.height}px` : '';
      if (!constrained && (window.scrollY !== 0 || window.scrollX !== 0)) {
        window.scrollTo(0, 0);
      }
    };

    syncViewport();
    viewport.addEventListener('resize', syncViewport);
    viewport.addEventListener('scroll', syncViewport);
    return () => {
      viewport.removeEventListener('resize', syncViewport);
      viewport.removeEventListener('scroll', syncViewport);
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };
  }, [opened, inline]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!opened || inline || !dialog) return;
    const finePointer = window.matchMedia('(pointer: fine)').matches;
    const previousFocus = document.activeElement;
    if (finePointer && !dialog.contains(previousFocus)) {
      dialog.focus({ preventScroll: true });
    }

    return () => {
      if (
        finePointer &&
        previousFocus instanceof HTMLElement &&
        !dialog.contains(previousFocus) &&
        previousFocus.isConnected
      ) {
        previousFocus.focus({ preventScroll: true });
      }
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };
  }, [opened, inline]);

  useEffect(() => {
    if (!opened) return;
    const matchesScope = (e: KeyboardEvent) =>
      !inline || Boolean(dialogRef.current?.contains(e.target as Node));
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEscapeEvent(e) && matchesScope(e)) {
        markEscapeHandledOnKeyDown();
        onClose();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (isEscapeEvent(e) && matchesScope(e)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [opened, inline, onClose]);

  if (!opened) return null;

  const isDrawer = variant === 'drawer';

  const panel = (
    <section
      ref={dialogRef}
      tabIndex={inline ? undefined : -1}
      role={inline ? undefined : 'dialog'}
      aria-modal={inline ? undefined : true}
      aria-labelledby={titleId}
      onClick={(e) => e.stopPropagation()}
      style={
        !inline && dragOffsetY > 0
          ? {
              transform: `translateY(${dragOffsetY}px)`,
              transition: isDragging ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            }
          : undefined
      }
      className={`w-full flex flex-col outline-none bg-money-paper border border-money-line shadow-2xl overflow-hidden ${
        inline
          ? 'money-panel h-full min-h-0 border-y-0 border-r-0 shadow-none'
          : isDrawer
            ? 'money-sheet-right-in max-h-[95%] rounded-t-3xl sm:rounded-none sm:border-y-0 sm:border-r-0 sm:max-h-full sm:h-full sm:max-w-[390px]'
            : `money-modal-in ${maxWidthClass} max-h-[95%] sm:max-h-[88%] rounded-t-3xl sm:rounded-2xl`
      }`}
    >
      <div
        onTouchStart={(e) => {
          if (inline || window.innerWidth >= 640) return;
          const t = e.touches[0];
          if (!t) return;
          dragRef.current = { startY: t.clientY, startTime: Date.now(), active: false };
        }}
        onTouchMove={(e) => {
          const st = dragRef.current;
          const t = e.touches[0];
          if (!st || !t) return;
          const dy = t.clientY - st.startY;
          if (dy > 6) {
            st.active = true;
            setIsDragging(true);
            setDragOffsetY(dy);
          } else if (st.active && dy <= 0) {
            setDragOffsetY(0);
          }
        }}
        onTouchEnd={() => {
          const st = dragRef.current;
          dragRef.current = null;
          setIsDragging(false);
          if (!st || !st.active) {
            setDragOffsetY(0);
            return;
          }
          const dt = Math.max(1, Date.now() - st.startTime);
          const velocity = dragOffsetY / dt;
          if (dragOffsetY > 88 || (dragOffsetY > 36 && velocity > 0.45)) {
            setDragOffsetY(0);
            onClose();
          } else {
            setDragOffsetY(0);
          }
        }}
        onTouchCancel={() => {
          dragRef.current = null;
          setIsDragging(false);
          setDragOffsetY(0);
        }}
        className={`shrink-0 bg-money-inset text-money-ink border-b border-money-line select-none ${
          isDrawer && !inline ? 'sm:pt-[env(safe-area-inset-top,0px)]' : ''
        }`}
      >
        {!inline && (
          <div aria-hidden="true" className="pt-2 pb-0.5 flex justify-center sm:hidden">
            <span className="h-1 w-9 rounded-full bg-money-line" />
          </div>
        )}
        <div className="px-4 py-2 flex items-center justify-between gap-3 sm:px-5">
          <div className="min-w-0">
            <h2 id={titleId} className="font-bold text-base leading-tight text-money-ink truncate">
              {title}
            </h2>
            {subtitle && <div className="text-xs text-money-muted truncate mt-0.5">{subtitle}</div>}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {headerRight}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="grid size-10 place-items-center rounded-xl text-money-muted hover:bg-money-paper hover:text-money-ink transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Content */}
      <div
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${footer ? '' : 'pb-[env(safe-area-inset-bottom,0px)]'} ${
          bodyClassName ?? ''
        }`}
      >
        {children}
      </div>
      {footer && (
        <div className="bg-money-inset shrink-0 border-t border-money-line px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
          {footer}
        </div>
      )}
    </section>
  );

  if (inline) return panel;

  return (
    <div
      ref={overlayRef}
      className={`money-backdrop-in fixed inset-0 z-50 flex ${
        isDrawer
          ? 'bg-black/35 backdrop-blur-[2px] items-end sm:items-stretch sm:justify-end'
          : alignTop
            ? 'bg-black/45 backdrop-blur-[2px] items-end sm:items-start justify-center sm:px-4 sm:pt-8 sm:pb-4'
            : 'bg-black/50 backdrop-blur-[2px] items-end sm:items-center justify-center sm:p-4'
      }`}
      onClick={onClose}
    >
      {panel}
    </div>
  );
}
