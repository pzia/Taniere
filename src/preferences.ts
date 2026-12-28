export type ViewMode = "split" | "list" | "map" | "settings";

interface Preferences {
  view: ViewMode;
}

const KEY = "taniere.display-preferences.v1";

export function isMobileViewport(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 720px)").matches
  );
}

export function normalizeViewForViewport(
  view: ViewMode,
  mobile: boolean,
): ViewMode {
  return mobile && view === "split" ? "list" : view;
}

export function parseViewPreference(
  raw: string | null,
  mobile: boolean,
): ViewMode {
  const fallback = mobile ? "list" : "split";
  if (!raw) return fallback;
  try {
    const value = JSON.parse(raw) as Partial<Preferences> | null;
    const view = value?.view;
    if (
      !view ||
      !["split", "list", "map", "settings"].includes(view) ||
      view === "settings"
    )
      return fallback;
    return normalizeViewForViewport(view, mobile);
  } catch {
    return fallback;
  }
}

export function loadPreferences(mobile = isMobileViewport()): Preferences {
  try {
    return { view: parseViewPreference(localStorage.getItem(KEY), mobile) };
  } catch {
    return { view: parseViewPreference(null, mobile) };
  }
}

export function saveViewPreference(view: ViewMode): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ view } satisfies Preferences));
  } catch {
    return;
  }
}
