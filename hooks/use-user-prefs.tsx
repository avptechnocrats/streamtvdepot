"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { DEFAULT_PREFS, prefsToCssVars } from "@/lib/theme-prefs";

export interface UserPrefs {
    accentColor: "gold" | "cyan" | "orange" | "green" | "purple" | "rose";
    radius: "sharp" | "rounded";
    radiusSize: number;
    bannerStyle: "static" | "slider" | "video";
    cardStyle: "default" | "detailed";
}

function applyPrefs(prefs: UserPrefs) {
    const root = document.documentElement;
    for (const [name, value] of Object.entries(prefsToCssVars(prefs))) root.style.setProperty(name, value);
    root.setAttribute("data-radius", prefs.radius);
}

interface UserPrefsContextType {
    prefs: UserPrefs;
    setPrefs: (patch: Partial<UserPrefs>) => void;
    /** True once the API-loaded settings have been applied (or the request failed). */
    prefsReady: boolean;
    markPrefsReady: () => void;
}

const UserPrefsContext = createContext<UserPrefsContextType>({
    prefs: DEFAULT_PREFS,
    setPrefs: () => { },
    prefsReady: false,
    markPrefsReady: () => { },
});

export function UserPrefsProvider({ children, initialPrefs }: { children: React.ReactNode; initialPrefs?: Partial<UserPrefs> }) {
    const [prefs, setState] = useState<UserPrefs>(() => ({ ...DEFAULT_PREFS, ...initialPrefs }));
    const prefsRef = useRef(prefs);
    const [prefsReady, setPrefsReady] = useState(Boolean(initialPrefs));

    useEffect(() => {
        // Without server data, useThemeSettings() replaces these once the API responds.
        applyPrefs(prefsRef.current);
    }, []);

    const setPrefs = (patch: Partial<UserPrefs>) => {
        const next = { ...prefsRef.current, ...patch };
        prefsRef.current = next;
        setState(next);
        applyPrefs(next);
    };

    const markPrefsReady = () => setPrefsReady(true);

    return (
        <UserPrefsContext.Provider value={{ prefs, setPrefs, prefsReady, markPrefsReady }}>
            {children}
        </UserPrefsContext.Provider>
    );
}

export function useUserPrefs() {
    return useContext(UserPrefsContext);
}
