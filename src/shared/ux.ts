export type EmptyResultKind =
  "empty-database" | "no-matches" | "non-candidates";

export const FOCUS_INNER_COLOR = "#17322d";
export const FOCUS_OUTER_COLOR = "#ffbf47";

export function emptyResultKind(
  totalCount: number,
  candidateCount: number,
  resultCount: number,
  candidatesOnly: boolean,
): EmptyResultKind | null {
  if (resultCount > 0) return null;
  if (totalCount === 0) return "empty-database";
  if (candidatesOnly && candidateCount === 0) return "non-candidates";
  return "no-matches";
}

export function nextTabIndex(
  key: string,
  currentIndex: number,
  count: number,
): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight":
      return (currentIndex + 1 + count) % count;
    case "ArrowLeft":
      return (currentIndex - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function trappedFocusIndex(
  key: string,
  activeIndex: number,
  count: number,
  shiftKey: boolean,
): number | null {
  if (key !== "Tab" || count <= 0) return null;
  if (activeIndex < 0 || activeIndex >= count) return shiftKey ? count - 1 : 0;
  if (shiftKey && activeIndex === 0) return count - 1;
  if (!shiftKey && activeIndex === count - 1) return 0;
  return null;
}

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return (
    0.2126 * channelLuminance(red) +
    0.7152 * channelLuminance(green) +
    0.0722 * channelLuminance(blue)
  );
}

export function contrastRatio(first: string, second: string): number {
  const light = Math.max(luminance(first), luminance(second));
  const dark = Math.min(luminance(first), luminance(second));
  return (light + 0.05) / (dark + 0.05);
}
