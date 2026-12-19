import type { YearComment, YearOverview, YearSnapshot } from "./supabase";

const FIRST_YEAR = 1700;
const LAST_YEAR = 2026;
const EXPECTED_OVERVIEW_ROWS = LAST_YEAR - FIRST_YEAR + 1;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function requiredInteger(
  value: unknown,
  min: number,
  max: number,
  label: string,
): number {
  const parsed = numeric(value);
  if (
    parsed === null ||
    !Number.isInteger(parsed) ||
    parsed < min ||
    parsed > max
  ) {
    throw new Error(`Community data returned an invalid ${label}.`);
  }
  return parsed;
}

function nullableScore(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  const parsed = numeric(value);
  if (parsed === null || parsed < 1 || parsed > 5) {
    throw new Error(`Community data returned an invalid ${label}.`);
  }
  return parsed;
}

export function parseYearOverview(value: unknown): YearOverview[] {
  if (!Array.isArray(value) || value.length !== EXPECTED_OVERVIEW_ROWS) {
    throw new Error("Community data is incomplete. Please retry in a moment.");
  }
  const rows = value.map((item): YearOverview => {
    if (!isRecord(item))
      throw new Error("Community data returned an invalid year row.");
    const year = requiredInteger(item.year, FIRST_YEAR, LAST_YEAR, "year");
    const vote_count = requiredInteger(
      item.vote_count,
      0,
      Number.MAX_SAFE_INTEGER,
      "vote count",
    );
    const comment_count = requiredInteger(
      item.comment_count,
      0,
      Number.MAX_SAFE_INTEGER,
      "comment count",
    );
    const avg_score = nullableScore(item.avg_score, "average score");
    let divisiveness: number | null = null;
    if (item.divisiveness !== null && item.divisiveness !== undefined) {
      divisiveness = numeric(item.divisiveness);
      if (divisiveness === null || divisiveness < 0 || divisiveness > 2.5) {
        throw new Error("Community data returned an invalid score spread.");
      }
    }
    let score_sum: number | null = null;
    if (item.score_sum !== null && item.score_sum !== undefined) {
      score_sum = numeric(item.score_sum);
      if (
        score_sum === null ||
        vote_count === 0 ||
        score_sum < vote_count ||
        score_sum > vote_count * 5
      ) {
        throw new Error("Community data returned an invalid score total.");
      }
    }
    if (vote_count === 0 && score_sum !== null)
      throw new Error("Community data returned a score total without votes.");
    if (vote_count >= 5 && (avg_score === null || divisiveness === null)) {
      throw new Error("Community data is missing an eligible year score.");
    }
    if (typeof item.voted !== "boolean")
      throw new Error("Community data returned an invalid vote marker.");
    if (vote_count < 5 && (avg_score !== null || divisiveness !== null)) {
      throw new Error(
        "Community data exposed a score before its minimum vote count.",
      );
    }
    return {
      year,
      avg_score,
      vote_count,
      comment_count,
      divisiveness,
      voted: item.voted,
      score_sum,
    };
  });
  rows.sort((a, b) => a.year - b.year);
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index].year !== FIRST_YEAR + index) {
      throw new Error("Community data has a missing or duplicate year.");
    }
  }
  return rows;
}

function parseComment(value: unknown): YearComment {
  if (!isRecord(value))
    throw new Error("Community data returned an invalid note.");
  if (typeof value.id !== "string" || value.id.length === 0)
    throw new Error("Community data returned an invalid note ID.");
  if (typeof value.body !== "string" || value.body.length > 280)
    throw new Error("Community data returned an invalid note body.");
  if (
    typeof value.created_at !== "string" ||
    Number.isNaN(Date.parse(value.created_at))
  )
    throw new Error("Community data returned an invalid note date.");
  if (typeof value.has_upvoted !== "boolean")
    throw new Error("Community data returned an invalid note reaction.");
  const upvotes = requiredInteger(
    value.upvotes,
    0,
    Number.MAX_SAFE_INTEGER,
    "note reaction count",
  );
  return {
    id: value.id,
    body: value.body,
    created_at: value.created_at,
    upvotes,
    has_upvoted: value.has_upvoted,
  };
}

export function parseYearSnapshot(
  value: unknown,
  expectedYear: number,
): YearSnapshot {
  if (!isRecord(value))
    throw new Error("Year details could not be read. Please retry.");
  const year = requiredInteger(value.year, FIRST_YEAR, LAST_YEAR, "year");
  if (year !== expectedYear)
    throw new Error("Year details did not match the selected year.");
  const vote_count = requiredInteger(
    value.vote_count,
    0,
    Number.MAX_SAFE_INTEGER,
    "vote count",
  );
  const avg_score = nullableScore(value.avg_score, "average score");
  if ((vote_count ?? 0) < 5 && avg_score !== null)
    throw new Error(
      "Year details exposed a score before its minimum vote count.",
    );
  const my_vote =
    value.my_vote === null
      ? null
      : requiredInteger(value.my_vote, 1, 5, "personal rating");
  if (
    typeof value.has_voted !== "boolean" ||
    typeof value.has_commented !== "boolean"
  )
    throw new Error("Year details returned invalid account markers.");
  if (value.has_voted !== (my_vote !== null))
    throw new Error("Year details returned inconsistent personal vote data.");
  if (!Array.isArray(value.monthly) || !Array.isArray(value.comments))
    throw new Error("Year details are incomplete. Please retry.");
  const seenMonths = new Set<number>();
  const monthly = value.monthly
    .map((entry) => {
      if (!isRecord(entry))
        throw new Error("Year details returned an invalid month.");
      const month = requiredInteger(entry.month, 1, 12, "month");
      if (seenMonths.has(month))
        throw new Error("Year details contain a duplicate month.");
      seenMonths.add(month);
      const monthVotes = requiredInteger(
        entry.vote_count,
        0,
        Number.MAX_SAFE_INTEGER,
        "monthly vote count",
      );
      const monthAverage = nullableScore(entry.avg_score, "monthly average");
      if ((monthVotes ?? 0) < 5 && monthAverage !== null)
        throw new Error(
          "Year details exposed a monthly score before its minimum vote count.",
        );
      const myMonthVote =
        entry.my_vote === null
          ? null
          : requiredInteger(entry.my_vote, 1, 5, "personal monthly rating");
      return {
        month,
        avg_score: monthAverage,
        vote_count: monthVotes,
        my_vote: myMonthVote,
      };
    })
    .sort((a, b) => a.month - b.month);
  const comments = value.comments.map(parseComment);
  return {
    year,
    avg_score,
    vote_count,
    my_vote,
    monthly,
    comments,
    has_voted: value.has_voted,
    has_commented: value.has_commented,
  };
}
