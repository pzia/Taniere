import type { ViewMode } from "../preferences";

interface ViewSwitcherProps {
  view: ViewMode;
  mobile: boolean;
  onChange: (view: ViewMode) => void;
}

export function ViewSwitcher({ view, mobile, onChange }: ViewSwitcherProps) {
  const options: Array<{ id: ViewMode; label: string }> = [
    ...(!mobile ? ([{ id: "split", label: "Liste + carte" }] as const) : []),
    { id: "list", label: "Liste" },
    { id: "map", label: "Carte" },
  ];
  return (
    <nav className="view-switcher" aria-label="Affichage">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={view === option.id ? "active" : ""}
          aria-pressed={view === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </nav>
  );
}
