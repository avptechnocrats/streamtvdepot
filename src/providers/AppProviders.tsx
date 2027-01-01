import { PropsWithChildren } from "react";
import { NavigationContainer, DarkTheme } from "@react-navigation/native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StatusBar } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "@/theme/colors";
import { PosterRadiusContext, useThemePosterRadius } from "@/hooks/usePosterRadius";

const queryClient = new QueryClient();

const appTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.background,
    card: colors.backgroundElevated,
    text: colors.textPrimary,
    border: colors.border,
    primary: colors.primary,
  },
};

function PosterRadiusProvider({ children }: PropsWithChildren) {
  const radius = useThemePosterRadius();
  return <PosterRadiusContext.Provider value={radius}>{children}</PosterRadiusContext.Provider>;
}

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <NavigationContainer theme={appTheme}>
          <StatusBar barStyle="light-content" backgroundColor={colors.background} translucent={false} />
          <PosterRadiusProvider>{children}</PosterRadiusProvider>
        </NavigationContainer>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
