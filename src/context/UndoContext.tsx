import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Undo2, X } from 'lucide-react';

interface UndoEntry {
  id: number;
  message: string;
  onUndo: () => Promise<void> | void;
}

interface ToastState {
  id: number;
  message: string;
  onUndo?: () => Promise<void> | void;
}

interface UndoContextValue {
  showToast: (message: string, onUndo?: () => Promise<void> | void) => void;
  canUndo: boolean;
  undoCount: number;
  lastUndoLabel: string | null;
  triggerUndo: () => Promise<void>;
}

const UndoContext = createContext<UndoContextValue | null>(null);

export function UndoProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const [stack, setStack] = useState<UndoEntry[]>([]);
  const [undoing, setUndoing] = useState(false);
  const timerRef = useRef<number | null>(null);

  const dismiss = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showTransientMessage = useCallback((message: string, onUndo?: () => Promise<void> | void) => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
    }
    setToast({ id: Date.now(), message, onUndo });
    timerRef.current = window.setTimeout(() => {
      setToast(null);
      timerRef.current = null;
    }, 6500);
  }, []);

  const showToast = useCallback(
    (message: string, onUndo?: () => Promise<void> | void) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      if (onUndo) {
        setStack((prev) => [...prev.slice(-19), { id, message, onUndo }]);
      }
      showTransientMessage(message, onUndo);
    },
    [showTransientMessage]
  );

  const triggerUndo = useCallback(async () => {
    if (undoing || stack.length === 0) return;
    const latest = stack[stack.length - 1];
    setStack((prev) => prev.slice(0, -1));
    setUndoing(true);
    try {
      await latest.onUndo();
      showTransientMessage(`Undid: ${latest.message}`);
    } finally {
      setUndoing(false);
    }
  }, [undoing, stack, showTransientMessage]);

  // Global Cmd+Z / Ctrl+Z session undo shortcut when not inside a text input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      if (e.key.toLowerCase() !== 'z') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (stack.length > 0 && !undoing) {
        e.preventDefault();
        void triggerUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stack.length, undoing, triggerUndo]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleToastUndo = async () => {
    if (undoing) return;
    if (stack.length > 0) {
      await triggerUndo();
      return;
    }
    if (!toast?.onUndo) return;
    setUndoing(true);
    try {
      await toast.onUndo();
    } finally {
      setUndoing(false);
      dismiss();
    }
  };

  return (
    <UndoContext.Provider
      value={{
        showToast,
        canUndo: stack.length > 0,
        undoCount: stack.length,
        lastUndoLabel: stack.length > 0 ? stack[stack.length - 1].message : null,
        triggerUndo,
      }}
    >
      {children}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 w-full max-w-md pointer-events-none">
          <div className="pointer-events-auto flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-money-navy dark:bg-slate-800 text-white shadow-xl border border-white/10 text-xs font-medium">
            <span className="truncate">{toast.message}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {toast.onUndo && (
                <button
                  onClick={handleToastUndo}
                  disabled={undoing}
                  className="px-2.5 py-1 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-60"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>{undoing ? 'Undoing...' : 'Undo'}</span>
                  {stack.length > 1 && (
                    <span className="px-1 rounded bg-white/20 text-[10px] tabular-nums">
                      {stack.length}
                    </span>
                  )}
                </button>
              )}
              <button
                onClick={dismiss}
                className="p-1 rounded-lg text-indigo-200 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </UndoContext.Provider>
  );
}

export function useUndo() {
  const ctx = useContext(UndoContext);
  if (!ctx) throw new Error('useUndo must be used within UndoProvider');
  return ctx;
}
