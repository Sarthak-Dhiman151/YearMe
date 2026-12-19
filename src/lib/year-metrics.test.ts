import { describe, expect, it } from "vitest";
import type { YearOverview } from "./supabase";
import {
  buildHeadlines,
  getYearAtGridArrow,
  scoreColor,
  scoreLabel,
  scoreTextColor,
} from "./year-metrics";

function row(
  year: number,
  avg_score: number | null,
  vote_count: number = 5,
  divisiveness: number | null = null,
  comment_count = 0,
): YearOverview {
  return {
    year,
    avg_score,
    vote_count,
    divisiveness,
    comment_count,
    voted: false,
    score_sum: null,
  };
}

describe("continuous score color", () => {
  it("matches all requested score stops", () => {
    expect(scoreColor(1)).toBe("#7041a3");
    expect(scoreColor(1.8)).toBe("#c43e50");
    expect(scoreColor(2.6)).toBe("#e98842");
    expect(scoreColor(3.4)).toBe("#e9d65b");
    expect(scoreColor(4.2)).toBe("#a3cc75");
    expect(scoreColor(5)).toBe("#155c42");
  });

  it("perceptually interpolates between stops and clamps out-of-range values", () => {
    expect(scoreColor(1.4)).not.toBe(scoreColor(1));
    expect(scoreColor(1.4)).not.toBe(scoreColor(1.8));
    expect(scoreColor(0)).toBe(scoreColor(1));
    expect(scoreColor(6)).toBe(scoreColor(5));
    expect(scoreColor(null)).toBeNull();
    expect(scoreColor(Number.NaN)).toBeNull();
  });

  it("provides accessible contrast across the entire interpolated scale", () => {
    const luminance = (hex: string) => {
      const channel = (offset: number) => {
        const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
        return value <= 0.04045
          ? value / 12.92
          : ((value + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
    };
    for (let step = 0; step <= 400; step += 1) {
      const score = 1 + (4 * step) / 400;
      const fill = scoreColor(score)!;
      const text = scoreTextColor(score);
      const light = text === "#ffffff" ? 1 : 0;
      const darkLuminance = text === "#ffffff" ? 0 : luminance(text);
      const textLuminance = light ? 1 : darkLuminance;
      const ratio =
        (Math.max(luminance(fill), textLuminance) + 0.05) /
        (Math.min(luminance(fill), textLuminance) + 0.05);
      expect(ratio, `score ${score} fill ${fill} text ${text}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(scoreTextColor(null)).toBe("#ffffff");
  });
});

describe("score labels", () => {
  it.each([
    [4.5, "Peak"],
    [3.8, "Great"],
    [3, "Good"],
    [2.3, "Meh"],
    [1.6, "Rough"],
    [1.59, "Awful"],
  ])("maps %s to %s", (score, expected) => {
    expect(scoreLabel(score)).toBe(expected);
  });
});

describe("data-backed headlines", () => {
  it("returns no headline until an average meets the five-vote threshold", () => {
    expect(buildHeadlines([row(2026, null, 4)], 2026)).toEqual([]);
    expect(buildHeadlines([row(2026, null, 5)], 2026)).toEqual([]);
  });

  it("selects actual best and worst years and skips categories without data", () => {
    const headlines = buildHeadlines(
      [row(2001, 4.6), row(2002, 1.4), row(2026, 3.2, 4)],
      2026,
    );
    expect(headlines.map((headline) => headline.title)).toEqual([
      "2001 was Peak",
      "2002 was Awful",
    ]);
  });

  it("orders divisive, discussed, and current highlights from real aggregates", () => {
    const headlines = buildHeadlines(
      [
        row(1991, 3.2, 12, 1.8),
        row(2020, 2.8, 9, 0.7, 3),
        row(2026, 4.1, 7, 0.9, 1),
      ],
      2026,
    );
    expect(headlines.map((headline) => headline.kind)).toEqual([
      "best",
      "worst",
      "divisive",
      "discussed",
      "current",
    ]);
    expect(headlines[2].year).toBe(1991);
    expect(headlines[3].year).toBe(2020);
    expect(headlines[4].year).toBe(2026);
  });
});

describe("year grid keyboard movement", () => {
  const decades = Array.from({ length: 10 }, (_, index) => 2000 + index * 10);
  it("moves vertically by one year and horizontally by one decade", () => {
    expect(getYearAtGridArrow(2004, "ArrowDown", decades, 2000, 2026)).toBe(
      2005,
    );
    expect(getYearAtGridArrow(2014, "ArrowRight", decades, 2000, 2026)).toBe(
      2024,
    );
    expect(getYearAtGridArrow(2024, "ArrowLeft", decades, 2000, 2026)).toBe(
      2014,
    );
  });
  it("respects grid and selected-range edges", () => {
    expect(getYearAtGridArrow(2000, "ArrowUp", decades, 2000, 2026)).toBeNull();
    expect(
      getYearAtGridArrow(2026, "ArrowRight", decades, 2000, 2026),
    ).toBeNull();
    expect(
      getYearAtGridArrow(2026, "ArrowDown", decades, 2000, 2026),
    ).toBeNull();
    expect(getYearAtGridArrow(2024, "Enter", decades, 2000, 2026)).toBeNull();
  });
});
