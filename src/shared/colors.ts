export const ACCESSIBLE_TEXT_CONTRAST = 4.5;
export const DEFAULT_STATUS_COLOR = "#17322d";

type Rgb = [number, number, number];

function rgb(hex: string): Rgb | null {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!match) return null;
  const value = match[1]!;
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function hex(value: Rgb): string {
  return `#${value
    .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
    .join("")}`;
}

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(value: Rgb): number {
  return (
    0.2126 * channelLuminance(value[0]) +
    0.7152 * channelLuminance(value[1]) +
    0.0722 * channelLuminance(value[2])
  );
}

export function contrastRatio(first: string, second: string): number {
  const firstRgb = rgb(first);
  const secondRgb = rgb(second);
  if (!firstRgb || !secondRgb) return 1;
  const light = Math.max(luminance(firstRgb), luminance(secondRgb));
  const dark = Math.min(luminance(firstRgb), luminance(secondRgb));
  return (light + 0.05) / (dark + 0.05);
}

export function normalizeColor(value: string): string | null {
  const color = rgb(value);
  return color ? hex(color) : null;
}

export function accessibleStatusColor(
  value: string,
  background = "#ffffff",
  minimum = ACCESSIBLE_TEXT_CONTRAST,
): string {
  const original = rgb(value);
  if (!original) return DEFAULT_STATUS_COLOR;
  if (contrastRatio(value, background) >= minimum)
    return normalizeColor(value)!;
  let candidate = original;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    candidate = candidate.map((channel) => channel * 0.95) as Rgb;
    const normalized = hex(candidate);
    if (contrastRatio(normalized, background) >= minimum) return normalized;
  }
  return DEFAULT_STATUS_COLOR;
}
