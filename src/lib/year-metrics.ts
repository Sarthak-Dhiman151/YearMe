import type { YearOverview } from "./supabase";

export const SCORE_STOPS = [
  { score: 1, color: "#7041a3" },
  { score: 1.8, color: "#c43e50" },
  { score: 2.6, color: "#e98842" },
  { score: 3.4, color: "#e9d65b" },
  { score: 4.2, color: "#a3cc75" },
  { score: 5, color: "#155c42" },
] as const;

function hexToOklab(hex: string): [number, number, number] {
  const linear = (offset: number) => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const r = linear(1);
  const g = linear(3);
  const b = linear(5);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToHex([L, a, b]: [number, number, number]): string {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  const encoded = (value: number) => {
    const bounded = Math.max(0, Math.min(1, value));
    const srgb =
      bounded <= 0.0031308
        ? 12.92 * bounded
        : 1.055 * bounded ** (1 / 2.4) - 0.055;
    return Math.round(srgb * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${encoded(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)}${encoded(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)}${encoded(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)}`;
}

export function scoreColor(score: number | null | undefined): string | null {
  if (score === null || score === undefined || !Number.isFinite(score))
    return null;
  const bounded = Math.max(1, Math.min(5, score));
  const upperIndex = SCORE_STOPS.findIndex((stop) => stop.score >= bounded);
  if (upperIndex <= 0) return SCORE_STOPS[0].color;
  const lower = SCORE_STOPS[upperIndex - 1];
  const upper = SCORE_STOPS[upperIndex];
  const amount = (bounded - lower.score) / (upper.score - lower.score);
  const from = hexToOklab(lower.color);
  const to = hexToOklab(upper.color);
  return oklabToHex([
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
  ]);
}

function luminance(hex: string): number {
  const linear = (offset: number) => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
}

export function scoreTextColor(
  score: number | null | undefined,
): "#000000" | "#ffffff" {
  const fill = scoreColor(score);
  if (!fill) return "#ffffff";
  const lightContrast = 1.05 / (luminance(fill) + 0.05);
  const darkContrast = (luminance(fill) + 0.05) / (luminance("#000000") + 0.05);
  return darkContrast >= lightContrast ? "#000000" : "#ffffff";
}

export function scoreLabel(score: number): string {
  if (score >= 4.5) return "Peak";
  if (score >= 3.8) return "Great";
  if (score >= 3.0) return "Good";
  if (score >= 2.3) return "Meh";
  if (score >= 1.6) return "Rough";
  return "Awful";
}

export function getYearAtGridArrow(
  year: number,
  key: string,
  decadeColumns: number[],
  rangeStart: number,
  rangeEnd: number,
): number | null {
  const column = decadeColumns.indexOf(Math.floor(year / 10) * 10);
  if (column < 0 || year < rangeStart || year > rangeEnd) return null;
  const digit = year % 10;
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const step = key === "ArrowRight" ? 1 : -1;
    for (
      let nextColumn = column + step;
      nextColumn >= 0 && nextColumn < decadeColumns.length;
      nextColumn += step
    ) {
      const candidate = decadeColumns[nextColumn] + digit;
      if (candidate >= rangeStart && candidate <= rangeEnd) return candidate;
    }
  }
  if (key === "ArrowUp" || key === "ArrowDown") {
    const step = key === "ArrowDown" ? 1 : -1;
    for (
      let nextDigit = digit + step;
      nextDigit >= 0 && nextDigit <= 9;
      nextDigit += step
    ) {
      const candidate = decadeColumns[column] + nextDigit;
      if (candidate >= rangeStart && candidate <= rangeEnd) return candidate;
    }
  }
  return null;
}

export type Headline = {
  id: string;
  year: number;
  title: string;
  detail: string;
  kind: "best" | "worst" | "divisive" | "discussed" | "current";
};

export function buildHeadlines(
  rows: YearOverview[],
  currentYear: number,
): Headline[] {
  const rated = rows.filter(
    (row) =>
      row.vote_count !== null && row.vote_count >= 5 && row.avg_score !== null,
  );
  if (rated.length === 0) return [];

  const byScoreThenVotes = (a: YearOverview, b: YearOverview) =>
    (b.avg_score ?? -Infinity) - (a.avg_score ?? -Infinity) ||
    (b.vote_count ?? 0) - (a.vote_count ?? 0) ||
    a.year - b.year;
  const best = [...rated].sort(byScoreThenVotes)[0];
  const worst = [...rated].sort(
    (a, b) =>
      (a.avg_score ?? Infinity) - (b.avg_score ?? Infinity) ||
      (b.vote_count ?? 0) - (a.vote_count ?? 0) ||
      a.year - b.year,
  )[0];
  const headlines: Headline[] = [
    {
      id: `best-${best.year}`,
      year: best.year,
      title: `${best.year} was ${scoreLabel(best.avg_score!)}`,
      detail: `${best.avg_score!.toFixed(1)} average · ${best.vote_count} votes`,
      kind: "best",
    },
  ];

  if (worst.year !== best.year) {
    headlines.push({
      id: `worst-${worst.year}`,
      year: worst.year,
      title: `${worst.year} was ${scoreLabel(worst.avg_score!)}`,
      detail: `${worst.avg_score!.toFixed(1)} average · ${worst.vote_count} votes`,
      kind: "worst",
    });
  }

  const divisive = rated
    .filter((row) => row.divisiveness !== null)
    .sort(
      (a, b) =>
        (b.divisiveness ?? -Infinity) - (a.divisiveness ?? -Infinity) ||
        (b.vote_count ?? 0) - (a.vote_count ?? 0) ||
        a.year - b.year,
    )[0];
  if (divisive) {
    headlines.push({
      id: `divisive-${divisive.year}`,
      year: divisive.year,
      title: `${divisive.year} split the room`,
      detail: `${divisive.divisiveness!.toFixed(2)} standard deviation · ${divisive.vote_count} votes`,
      kind: "divisive",
    });
  }

  const discussed = rows
    .filter((row) => row.comment_count > 0)
    .sort(
      (a, b) =>
        b.comment_count - a.comment_count ||
        (b.vote_count ?? 0) - (a.vote_count ?? 0) ||
        a.year - b.year,
    )[0];
  if (discussed) {
    headlines.push({
      id: `discussed-${discussed.year}`,
      year: discussed.year,
      title: `${discussed.year} got everyone talking`,
      detail: `${discussed.comment_count} ${discussed.comment_count === 1 ? "comment" : "comments"}`,
      kind: "discussed",
    });
  }

  const current = rated.find((row) => row.year === currentYear);
  if (current) {
    headlines.push({
      id: `current-${currentYear}`,
      year: currentYear,
      title: `${currentYear} is ${scoreLabel(current.avg_score!)} so far`,
      detail: `${current.avg_score!.toFixed(1)} live average · ${current.vote_count} votes`,
      kind: "current",
    });
  }
  return headlines;
}
