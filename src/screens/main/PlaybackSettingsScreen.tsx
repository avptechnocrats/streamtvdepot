import { Alert, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import Icon from "react-native-vector-icons/MaterialCommunityIcons";
import { BackTitleHeader } from "@/components/common/BackTitleHeader";
import { Screen } from "@/components/common/Screen";
import { RootStackParamList } from "@/navigation/types";
import { usePlayerStore } from "@/store/playerStore";
import { colors } from "@/theme/colors";

const qualityOptions = [
  { key: "auto", title: "Auto", description: "Best available quality for your connection" },
  { key: "standard", title: "Standard", description: "Up to 2.5 Mbps on adaptive streams" },
  { key: "saver", title: "Data saver", description: "Up to 800 Kbps on adaptive streams" },
] as const;

const switches = [
  { key: "autoplayNext", title: "Autoplay next episode", icon: "skip-next-outline" },
  { key: "previews", title: "Autoplay previews", icon: "movie-open-outline" },
  { key: "fillScreen", title: "Fill screen by default", icon: "fullscreen", description: "May crop the edges in landscape" },
] as const;

type Props = NativeStackScreenProps<RootStackParamList, "PlaybackSettings">;

export function PlaybackSettingsScreen({ navigation }: Props) {
  const settings = usePlayerStore(state => state.settings);
  const change = usePlayerStore(state => state.changeSettings);
  const reset = usePlayerStore(state => state.resetSettings);

  return (
    <Screen>
      <BackTitleHeader title="Video playback" subtitle="Settings for this device" onBack={() => navigation.goBack()} />
      <Text style={styles.heading}>Streaming quality</Text>
      <View style={styles.group} accessibilityRole="radiogroup">
        {qualityOptions.map(({ key, title, description }, index) => {
          const selected = key === settings.quality;
          return (
            <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: selected }}
              onPress={() => change({ quality: key })} style={[styles.row, index > 0 && styles.divider]}>
              <View style={styles.copy}>
                <Text style={styles.label}>{title}</Text>
                <Text style={styles.detail}>{description}</Text>
              </View>
              <Icon name={selected ? "radiobox-marked" : "radiobox-blank"} size={23} color={selected ? colors.primaryStrong : colors.textSecondary} />
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.heading}>Playback</Text>
      <View style={styles.group}>
        {switches.map((option, index) => (
          <View key={option.key} style={[styles.row, index > 0 && styles.divider]}>
            <Icon name={option.icon} size={22} color={colors.textSecondary} />
            <View style={styles.copy}>
              <Text style={styles.label}>{option.title}</Text>
              {"description" in option && <Text style={styles.detail}>{option.description}</Text>}
            </View>
            <Switch accessibilityLabel={option.title} value={settings[option.key]} trackColor={{ true: colors.primary, false: colors.border }}
              onValueChange={value => change({ [option.key]: value })} />
          </View>
        ))}
      </View>
      <Text style={styles.heading}>On-demand speed</Text>
      <View style={styles.speeds} accessibilityRole="radiogroup">
        {[0.75, 1, 1.25, 1.5, 2].map(speed => (
          <Pressable key={speed} accessibilityRole="radio" accessibilityLabel={`${speed} times speed`} accessibilityState={{ checked: settings.speed === speed }}
            style={[styles.speed, settings.speed === speed && styles.selected]} onPress={() => change({ speed })}>
            <Text style={[styles.speedText, settings.speed === speed && styles.active]}>{speed}x</Text>
          </Pressable>
        ))}
      </View>
      <Pressable accessibilityRole="button" style={styles.reset} onPress={() => Alert.alert("Reset playback settings?", "Your watch history will stay the same.", [
        { text: "Cancel", style: "cancel" }, { text: "Reset", onPress: reset },
      ])}>
        <Icon name="restore" size={19} color={colors.textSecondary} />
        <Text style={styles.detail}>Restore defaults</Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { color: colors.textPrimary, fontSize: 17, fontWeight: "800", marginTop: 24, marginBottom: 10 },
  group: { backgroundColor: colors.surface, borderRadius: 8, paddingHorizontal: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, minHeight: 60 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  copy: { flex: 1, gap: 4 },
  label: { color: colors.textPrimary, fontWeight: "600", fontSize: 15 },
  detail: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  speeds: { flexDirection: "row", backgroundColor: colors.surface, borderRadius: 8, padding: 4 },
  speed: { flex: 1, minHeight: 44, justifyContent: "center", alignItems: "center", borderRadius: 6 },
  speedText: { fontSize: 14, fontWeight: "700", color: colors.textSecondary },
  selected: { backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.primaryStrong },
  active: { color: colors.primaryStrong },
  reset: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6, minHeight: 52, marginTop: 12 },
});