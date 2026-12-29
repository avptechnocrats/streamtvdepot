import { useLayoutEffect } from "react";
import { NativeModules, Platform } from "react-native";
import Orientation from "react-native-orientation-locker";

const androidFullscreenOrientation = NativeModules.FullscreenOrientation as {
  enter: () => void;
  exit: () => void;
};

export function useFullscreenOrientation(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;
    if (Platform.OS === "android") androidFullscreenOrientation.enter();
    else Orientation.lockToLandscapeLeft();
    return () => {
      if (Platform.OS === "android") androidFullscreenOrientation.exit();
      else Orientation.unlockAllOrientations();
    };
  }, [active]);
}