"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { LANGS, langMeta, localeOf, t as translate, type Lang, type Theme } from "./messages";

export { LANGS, langMeta, localeOf };
export type { Lang, Theme };

const LANG_KEY = "coupon.lang";
const THEME_KEY = "coupon.theme";
/** One-time move of returning users onto the light design; a dark pick made after this sticks. */
const THEME_MIGRATED = "coupon.theme.v2";

function isLang(v: string | null): v is Lang {
  return !!v && LANGS.some((l) => l.id === v);
}
function isTheme(v: string | null): v is Theme {
  return v === "dark" || v === "light" || v === "system";
}

/** Stoq Finance ships a white theme and a black theme. "system" follows the device. */
export function resolveTheme(theme: Theme): "light" | "dark" {
  if (theme === "light" || theme === "dark") return theme;
  try { return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"; } catch { return "dark"; }
}

export function applyLang(lang: Lang) {
  const de = document.documentElement;
  const meta = langMeta(lang);
  de.lang = lang;
  de.dir = meta.dir;
  try { localStorage.setItem(LANG_KEY, lang); } catch {}
}

export function applyTheme(theme: Theme) {
  const mode = resolveTheme(theme);
  const de = document.documentElement;
  de.classList.toggle("light", mode === "light");
  de.setAttribute("data-theme", mode);
  try { localStorage.setItem(THEME_KEY, theme); } catch {}
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", mode === "light" ? "#ffffff" : "#000000"));
}

type Ctx = {
  lang: Lang;
  theme: Theme;
  mode: "light" | "dark";
  t: (key: string, vars?: Record<string, string | number>) => string;
  setLang: (l: Lang) => void;
  setTheme: (t: Theme) => void;
};

const I18nCtx = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  const [theme, setThemeState] = useState<Theme>("system");
  const [mode, setMode] = useState<"light" | "dark">("dark");

  useEffect(() => {
    let l: Lang = "en";
    let th: Theme = "system";
    try {
      const storedL = localStorage.getItem(LANG_KEY);
      if (!localStorage.getItem(THEME_KEY) && !localStorage.getItem(THEME_MIGRATED)) {
        localStorage.setItem(THEME_KEY, "system");
      } else if (!localStorage.getItem(THEME_MIGRATED)) {
        localStorage.setItem(THEME_MIGRATED, "1");
      }
      const storedT = localStorage.getItem(THEME_KEY);
      if (isLang(storedL)) l = storedL;
      if (isTheme(storedT)) th = storedT;
    } catch {}
    setLangState(l);
    setThemeState(th);
    setMode(resolveTheme(th));
    applyLang(l);
    applyTheme(th);
  }, []);

  useEffect(() => {
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const on = () => { setMode(resolveTheme("system")); applyTheme("system"); };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [theme]);

  const setLang = useCallback((l: Lang) => { setLangState(l); applyLang(l); }, []);
  const setThemePref = useCallback((th: Theme) => { setThemeState(th); setMode(resolveTheme(th)); applyTheme(th); }, []);
  const t = useCallback((key: string, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
  const value = useMemo(() => ({ lang, theme, mode, t, setLang, setTheme: setThemePref }), [lang, theme, mode, t, setLang, setThemePref]);
  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>;
}

export function useI18n(): Ctx {
  const c = useContext(I18nCtx);
  if (c) return c;
  return {
    lang: "en",
    theme: "dark",
    mode: "dark",
    t: (key, vars) => translate("en", key, vars),
    setLang: () => {},
    setTheme: () => {},
  };
}
