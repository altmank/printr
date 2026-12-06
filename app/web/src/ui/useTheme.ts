import { useEffect, useState } from 'react';
import { useMediaQuery } from './useMediaQuery';

export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'p1l.theme';

/** Resolves the theme preference, writes it to <html data-theme>, persists the choice. */
export function useTheme(): { pref: ThemePref; theme: 'light' | 'dark'; setPref: (p: ThemePref) => void } {
  const [pref, setPrefState] = useState<ThemePref>(() => {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  });
  const osDark = useMediaQuery('(prefers-color-scheme: dark)');
  const theme = pref === 'system' ? (osDark ? 'dark' : 'light') : pref;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]:not([media])')?.remove();
  }, [theme]);

  const setPref = (p: ThemePref) => {
    setPrefState(p);
    if (p === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  };
  return { pref, theme, setPref };
}
