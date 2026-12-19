import { describe, expect, it } from "vitest";
import { parseYearOverview, parseYearSnapshot } from "./year-data";

function emptyOverview(): Record<string, unknown>[] {
  return Array.from({ length: 327 }, (_, index) => ({
    year: 1700 + index,
    avg_score: null,
    vote_count: 0,
    comment_count: 0,
    divisiveness: null,
    voted: false,
    score_sum: null,
  }));
}

describe("overview response validation", () => {
  it("accepts the complete history and keeps sparse years scoreless", () => {
    const data = emptyOverview();
    data[326] = {
      year: 2026,
      avg_score: 4.2,
      vote_count: 5,
      comment_count: 0,
      divisiveness: 0.4,
      voted: true,
      score_sum: 21,
    };
    const parsed = parseYearOverview(data);
    expect(parsed).toHaveLength(327);
    expect(parsed[0].year).toBe(1700);
    expect(parsed.at(-1)?.avg_score).toBe(4.2);
  });

  it("rejects incomplete, duplicate, and privacy-threshold-violating aggregates", () => {
    expect(() => parseYearOverview(emptyOverview().slice(1))).toThrow(
      /incomplete/i,
    );
    const duplicate = emptyOverview();
    duplicate[2].year = duplicate[1].year;
    expect(() => parseYearOverview(duplicate)).toThrow(/missing or duplicate/i);
    const exposed = emptyOverview();
    exposed[10] = { ...exposed[10], vote_count: 4, avg_score: 3.8 };
    expect(() => parseYearOverview(exposed)).toThrow(/minimum vote count/i);
  });
});

describe("year detail response validation", () => {
  const valid = {
    year: 2020,
    avg_score: null,
    vote_count: 4,
    my_vote: 3,
    monthly: [{ month: 1, avg_score: null, vote_count: 0, my_vote: null }],
    comments: [],
    has_voted: true,
    has_commented: false,
  };

  it("accepts a valid sparse year snapshot and preserves personal vote", () => {
    expect(parseYearSnapshot(valid, 2020)).toMatchObject({
      year: 2020,
      vote_count: 4,
      my_vote: 3,
      has_voted: true,
    });
  });

  it("rejects cross-year and score-threshold inconsistencies", () => {
    expect(() => parseYearSnapshot(valid, 2019)).toThrow(/selected year/i);
    expect(() => parseYearSnapshot({ ...valid, avg_score: 4.1 }, 2020)).toThrow(
      /minimum vote count/i,
    );
    expect(() =>
      parseYearSnapshot({ ...valid, has_voted: false }, 2020),
    ).toThrow(/inconsistent personal vote/i);
  });
});
