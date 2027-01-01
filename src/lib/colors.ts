// Balanced jewel-tone series palette designed for crisp legibility on soft porcelain surfaces.
const seriesColors = [
  '#2A59A2',
  '#1F7A68',
  '#B8741E',
  '#63529A',
  '#A63B5B',
  '#2A7494',
  '#4F7A42',
  '#A45638',
];

export function getSeriesColor(id: number) {
  return seriesColors[Math.max(0, id - 1) % seriesColors.length];
}
