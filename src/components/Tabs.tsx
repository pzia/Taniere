import type { KeyboardEvent, ReactNode } from "react";
import { nextTabIndex } from "../shared/ux";

export interface TabItem<T extends string> {
  id: T;
  label: ReactNode;
}

export function tabId(prefix: string, id: string): string {
  return `${prefix}-${id}-tab`;
}

export function tabPanelId(prefix: string): string {
  return `${prefix}-panel`;
}

interface TabsProps<T extends string> {
  idPrefix: string;
  label: string;
  items: Array<TabItem<T>>;
  value: T;
  onChange: (id: T) => void;
}

export function Tabs<T extends string>({
  idPrefix,
  label,
  items,
  value,
  onChange,
}: TabsProps<T>) {
  const keyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = nextTabIndex(event.key, index, items.length);
    if (next === null) return;
    const item = items[next];
    if (!item) return;
    event.preventDefault();
    onChange(item.id);
    const tabs =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]',
      );
    tabs?.[next]?.focus();
  };

  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((item, index) => (
        <button
          key={item.id}
          id={tabId(idPrefix, item.id)}
          type="button"
          role="tab"
          aria-selected={value === item.id}
          aria-controls={tabPanelId(idPrefix)}
          tabIndex={value === item.id ? 0 : -1}
          className={value === item.id ? "active" : ""}
          onClick={() => onChange(item.id)}
          onKeyDown={(event) => keyDown(event, index)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
