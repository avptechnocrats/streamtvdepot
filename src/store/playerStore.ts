import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export const qualityLimits = { auto: undefined, standard: 2_500_000, saver: 800_000 };

interface PlaybackSettings {
  quality: keyof typeof qualityLimits;
  speed: number;
  autoplayNext: boolean;
  previews: boolean;
  fillScreen: boolean;
}

const defaults: PlaybackSettings = {
  quality: "auto", speed: 1, autoplayNext: false, previews: true, fillScreen: true,
};

interface PlayerState {
  clearHistory: () => Promise<void>;
  settings: PlaybackSettings;
  changeSettings: (changes: Partial<PlaybackSettings>) => void;
  resetSettings: () => void;
  lastPlayedContentId: string | null;
  lastPositionSecondsByContentId: Record<string, number>;
  completedContentIds: Record<string, boolean>;
  setLastPlayed: (id: string) => void;
  setLastPositionSeconds: (id: string, seconds: number) => void;
  setContentCompleted: (id: string, completed: boolean) => void;
}

export const usePlayerStore = create<PlayerState>()(
  persist(
    (set) => ({
      clearHistory: async () => {
        set({ lastPlayedContentId: null, lastPositionSecondsByContentId: {}, completedContentIds: {} });
        const keys = await AsyncStorage.getAllKeys();
        const progress = keys.filter(key => key.startsWith("sv:progress:"));
        if (progress.length) await AsyncStorage.multiRemove(progress);
      },
      settings: defaults,
      changeSettings: (changes) => set(state => ({ settings: { ...state.settings, ...changes } })),
      resetSettings: () => set({ settings: defaults }),
      lastPlayedContentId: null,
      lastPositionSecondsByContentId: {},
      completedContentIds: {},
      setLastPlayed: (id) => set({ lastPlayedContentId: id }),
      setLastPositionSeconds: (id, seconds) =>
        set((state) => ({
          lastPositionSecondsByContentId: {
            ...state.lastPositionSecondsByContentId,
            [id]: seconds,
          },
        })),
      setContentCompleted: (id, completed) =>
        set((state) => ({
          completedContentIds: {
            ...state.completedContentIds,
            [id]: completed,
          },
        })),
    }),
    {
      name: "streamtv-player-state",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        settings: state.settings,
        lastPlayedContentId: state.lastPlayedContentId,
        lastPositionSecondsByContentId: state.lastPositionSecondsByContentId,
        completedContentIds: state.completedContentIds,
      }),
    },
  ),
);
