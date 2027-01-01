import { useEffect, useState } from "react";
import { useIsFocused } from "@react-navigation/native";
import { useAppForeground } from "@/hooks/useAppActive";

export function useGuideClock() {
  const focused = useIsFocused();
  const foreground = useAppForeground();
  const active = focused && foreground;
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(new Date());
    tick();
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, [active]);

  return { now, active };
}