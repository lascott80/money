import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Undo2, X } from 'lucide-react';

interface ToastState {
  id: number;
  message: string;
  onUndo?: () => Promise<void> | void;
}

interface UndoContextValue {
  showToast: (message: string, onUndo?: () => Promise<void> | void) => void;
}

const UndoContext = createContext<UndoContextValue | null>(null);

export function UndoProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const [undoing, setUndoing] = useState(false);
  const timerRef = useRef<number | null>(null);

  const dismiss = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (message: string, onUndo?: () => Promise<void> | void) => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }
      setToast({ id: Date.now(), message, onUndo });
      timerRef.current = window.setTimeout(() => {
        setToast(null);
        timerRef.current = null;
      }, 6500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleUndo = async () => {
    if (!toast?.onUndo || undoing) return;
    setUndoing(true);
    try {
      await toast.onUndo();
    } finally {
      setUndoing(false);
      dismiss();
    }
  };

  return (
    <UndoContext.Provider value={{ showToast }}>
      {children}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 w-full max-w-md pointer-events-none">
          <div className="pointer-events-auto flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#1E2952] dark:bg-slate-800 text-white shadow-xl border border-white/10 text-xs font-medium">
            <span className="truncate">{toast.message}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {toast.onUndo && (
                <button
                  onClick={handleUndo}
                  disabled={undoing}
                  className="px-2.5 py-1 rounded-lg bg-[#4E60FF] hover:bg-[#3F51EB] text-white font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-60"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  {undoing ? 'Undoing...' : 'Undo'}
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
