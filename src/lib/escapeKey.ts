// macOS Safari in Full-Screen mode swallows `keydown` events for the Escape key
// (WebKit Bug 175452 / 220194) and only dispatches `keyup`.
// By importing this module at app startup, its top-level capture-phase `keyup` listener
// runs before every component listener: whenever an Escape keystroke was already handled
// on `keydown`, its subsequent `keyup` is suppressed so nested layers (e.g. a combobox
// inside a modal or inline row) never double-close on key release.

let escapeHandledOnKeyDown = false;
let escapeResetTimer: number | null = null;

export function isEscapeEvent(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'keyCode'>
): boolean {
  return e.key === 'Escape' || e.key === 'Esc' || e.code === 'Escape' || e.keyCode === 27;
}

export function markEscapeHandledOnKeyDown(): void {
  escapeHandledOnKeyDown = true;
  if (escapeResetTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(escapeResetTimer);
  }
  if (typeof window !== 'undefined') {
    escapeResetTimer = window.setTimeout(() => {
      escapeHandledOnKeyDown = false;
      escapeResetTimer = null;
    }, 1000);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener(
    'keyup',
    (e: KeyboardEvent) => {
      if (!isEscapeEvent(e)) return;
      if (escapeHandledOnKeyDown) {
        escapeHandledOnKeyDown = false;
        if (escapeResetTimer !== null) {
          window.clearTimeout(escapeResetTimer);
          escapeResetTimer = null;
        }
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    true
  );
}
