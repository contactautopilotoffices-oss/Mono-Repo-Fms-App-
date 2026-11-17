import { create } from 'zustand';

interface SessionGuardState {
  isSessionExpired: boolean;
  expiredAt: number | null;
  triggerSessionExpired: () => void;
  resetSessionExpired: () => void;
}

export const useSessionGuardStore = create<SessionGuardState>((set) => ({
  isSessionExpired: false,
  expiredAt: null,
  triggerSessionExpired: () =>
    set((state) => {
      // Prevent repeated triggers within 5 seconds
      if (state.isSessionExpired && state.expiredAt && Date.now() - state.expiredAt < 5000) {
        return state;
      }
      return { isSessionExpired: true, expiredAt: Date.now() };
    }),
  resetSessionExpired: () => set({ isSessionExpired: false, expiredAt: null }),
}));

export function useSessionGuard() {
  const isSessionExpired = useSessionGuardStore((s) => s.isSessionExpired);
  const triggerSessionExpired = useSessionGuardStore((s) => s.triggerSessionExpired);
  const resetSessionExpired = useSessionGuardStore((s) => s.resetSessionExpired);

  return {
    isSessionExpired,
    triggerSessionExpired,
    resetSessionExpired,
  };
}
