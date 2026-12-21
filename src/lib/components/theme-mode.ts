"use client";

import { useThemeModePreference } from "@openuidev/react-ui";
import { useEffect } from "react";

/**
 * The Light / Dark / System choice, shared by every route: it follows the
 * system theme until the sidebar toggle is first used, then remembers the
 * choice in localStorage.
 *
 * The resolved mode is mirrored onto <html> so the components' dark tokens and
 * the pages outside AgentInterface (such as /settings) follow the same mode.
 */
export function useThemeMode() {
  const { mode, setPreference } = useThemeModePreference();

  useEffect(() => {
    document.documentElement.setAttribute("data-openui-theme", mode);
  }, [mode]);

  return { mode, setPreference };
}
