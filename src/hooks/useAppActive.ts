import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

function subscribe(notify: () => void) {
  const subscription = AppState.addEventListener("change", notify);
  return () => subscription.remove();
}

function isActive() {
  return AppState.currentState === "active";
}

function isForeground() {
  return AppState.currentState !== "background";
}

export function useAppActive() {
  return useSyncExternalStore(subscribe, isActive);
}

// iOS reports "inactive" during launch and under Control Center.
export function useAppForeground() {
  return useSyncExternalStore(subscribe, isForeground);
}