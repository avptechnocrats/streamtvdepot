import { useEffect } from "react";
import { Animated, Easing, StyleProp, StyleSheet, ViewStyle } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useAppForeground } from "@/hooks/useAppActive";
import { colors } from "@/theme/colors";

interface SkeletonBlockProps {
  style?: StyleProp<ViewStyle>;
}

const phase = new Animated.Value(0);
const opacity = phase.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.45, 0.9, 0.45] });
let users = 0;
let pulse: Animated.CompositeAnimation | undefined;

export function SkeletonBlock({ style }: SkeletonBlockProps) {
  const focused = useIsFocused();
  const active = useAppForeground();

  useEffect(() => {
    if (!focused || !active) return;
    if (++users === 1) {
      phase.setValue(0);
      pulse = Animated.loop(Animated.timing(phase, {
        toValue: 1,
        duration: 1400,
        easing: Easing.linear,
        isInteraction: false,
        useNativeDriver: true,
      }));
      pulse.start();
    }
    return () => {
      if (--users === 0) {
        pulse?.stop();
        pulse = undefined;
      }
    };
  }, [focused, active]);

  return <Animated.View style={[styles.base, style, { opacity: focused && active ? opacity : 0.45 }]} />;
}

const styles = StyleSheet.create({
  base: {
    backgroundColor: colors.surfaceMuted,
  },
});
