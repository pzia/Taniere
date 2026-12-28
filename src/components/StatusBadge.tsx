import { accessibleStatusColor } from "../shared/colors";

export function StatusBadge({
  label,
  color,
}: {
  label: string;
  color: string;
}) {
  const accessibleColor = accessibleStatusColor(color);
  return (
    <span className="status-badge" data-status-color={color}>
      <span
        className="status-dot"
        aria-hidden="true"
        style={{ backgroundColor: accessibleColor }}
      />
      <span>{label}</span>
    </span>
  );
}
