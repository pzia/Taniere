export type ViewMode = "split" | "list" | "map" | "settings";

interface Preferences {
  view: ViewMode;
}

const KEY = "taniere.display-preferences.v1";

export function loadPreferences(): Preferences {
  try {
    const value = JSON.parse(
      localStorage.getItem(KEY) ?? "null",
    ) as Partial<Preferences> | null;
    return {
      view:
        value?.view && ["split", "list", "map", "settings"].includes(value.view)
          ? value.view
          : "split",
    };
  } catch {
    return { view: "split" };
  }
}

export function saveViewPreference(view: ViewMode): void {
  localStorage.setItem(KEY, JSON.stringify({ view } satisfies Preferences));
}
