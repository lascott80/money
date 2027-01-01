import { useCallback, useSyncExternalStore } from 'react';

function useWorkspaceMedia(query: string) {
  const subscribe = useCallback((onChange: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);

  const getSnapshot = useCallback(() => window.matchMedia(query).matches, [query]);
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

export function useTabletWorkspace() {
  return useWorkspaceMedia('(min-width: 700px)');
}

export function useWideWorkspace() {
  return useWorkspaceMedia('(min-width: 1024px)');
}

export function useDesktopWorkspace() {
  return useWorkspaceMedia('(min-width: 1280px) and (pointer: fine)');
}
