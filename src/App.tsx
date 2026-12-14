import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  Heart,
  Info,
  LoaderCircle,
  MessageCircle,
  Shield,
  Scale,
  ThumbsUp,
  X,
} from "lucide-react";
import Turnstile from "./components/Turnstile";
import { containsProfanity } from "./lib/profanity";
import {
  ensureAnonymousSession,
  isSupabaseConfigured,
  readOverview,
  readSnapshot,
  submitToFunction,
  supabase,
  type YearComment,
  type YearOverview,
  type YearSnapshot,
} from "./lib/supabase";
import eventsSeed from "./data/events.seed.json";

const LAST_YEAR = 2026;
const YEAR_WINDOWS = [
  { start: 1700, end: 1799 },
  { start: 1800, end: 1899 },
  { start: 1900, end: 1999 },
  { start: 2000, end: 2026 },
] as const;
const decades = Array.from({ length: 33 }, (_, index) => 1700 + index * 10);
const lastDigits = Array.from({ length: 10 }, (_, digit) => digit);
const monthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const ratingChoices = [
  { score: 1, label: "Awful" },
  { score: 2, label: "Rough" },
  { score: 3, label: "Okay" },
  { score: 4, label: "Good" },
  { score: 5, label: "Peak" },
];
type SeedEvent = {
  year: number;
  events: { month: number; title: string; source: string }[];
};
const eventData = (eventsSeed as { years: SeedEvent[] }).years;

const ratingBands = [
  {
    key: "awesome",
    label: "Awesome",
    range: "4.5–5.0",
    min: 4.5,
    color: "#195640",
    text: "#fff",
  },
  {
    key: "great",
    label: "Great",
    range: "3.8–4.4",
    min: 3.8,
    color: "#83bb78",
    text: "#17251b",
  },
  {
    key: "good",
    label: "Good",
    range: "3.0–3.7",
    min: 3.0,
    color: "#ead85d",
    text: "#242116",
  },
  {
    key: "average",
    label: "Average",
    range: "2.3–2.9",
    min: 2.3,
    color: "#efa052",
    text: "#2b2119",
  },
  {
    key: "bad",
    label: "Bad",
    range: "1.6–2.2",
    min: 1.6,
    color: "#bd4147",
    text: "#fff",
  },
  {
    key: "garbage",
    label: "Garbage",
    range: "1.0–1.5",
    min: 1.0,
    color: "#613c8e",
    text: "#fff",
  },
] as const;
function ratingBand(score: number) {
  return ratingBands.find((band) => score >= band.min) ?? ratingBands.at(-1)!;
}
function scoreColor(score: number | null) {
  return score === null || !Number.isFinite(score)
    ? "transparent"
    : ratingBand(score).color;
}
function scoreTextColor(score: number | null) {
  return score === null || !Number.isFinite(score)
    ? "#fff"
    : ratingBand(score).text;
}
function shortScore(value: number | null) {
  return value === null ? "—" : value.toFixed(1);
}
function relativeDate(date: string) {
  const days = Math.max(
    0,
    Math.floor((Date.now() - new Date(date).getTime()) / 86400000),
  );
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return new Date(date).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function App() {
  const [overview, setOverview] = useState<YearOverview[]>([]);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [windowStart, setWindowStart] = useState(2000);
  const [focusedGridYear, setFocusedGridYear] = useState(2026);
  const gridTileRefs = useRef(new Map<number, HTMLButtonElement>());
  const [sessionReady, setSessionReady] = useState(false);
  const [quickScore, setQuickScore] = useState<number | null>(null);
  const [quickToken, setQuickToken] = useState("");
  const [quickCaptcha, setQuickCaptcha] = useState(0);
  const [quickSending, setQuickSending] = useState(false);
  const [quickError, setQuickError] = useState("");
  const [quickDone, setQuickDone] = useState(false);
  const quickAttempt = useRef(false);
  const location = useLocation();

  useEffect(() => {
    const target = location.pathname.slice(1);
    if (!target || target === "/") return;
    window.requestAnimationFrame(() =>
      document.getElementById(target)?.scrollIntoView({ behavior: "smooth" }),
    );
  }, [location.pathname]);

  const refresh = useCallback(async () => {
    if (!supabase) {
      setOverviewLoading(false);
      return;
    }
    try {
      const rows = await readOverview();
      setOverview(rows);
      setLoadError("");
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "Could not load year data.",
      );
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    if (!supabase) {
      setOverviewLoading(false);
      return;
    }
    ensureAnonymousSession()
      .then(() => {
        if (!alive) return;
        setSessionReady(true);
        void refresh();
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Could not connect to Supabase.",
        );
        setOverviewLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [refresh]);

  const byYear = useMemo(
    () => new Map(overview.map((row) => [row.year, row])),
    [overview],
  );
  const selectedWindow =
    YEAR_WINDOWS.find((window) => window.start === windowStart) ??
    YEAR_WINDOWS.at(-1)!;
  const firstVisibleDecade = Math.floor(selectedWindow.start / 10) * 10;
  // Keep every range on the same ten-decade chart; the latest range leaves
  // future years blank rather than compressing the years that have occurred.
  const visibleDecades = Array.from(
    { length: 10 },
    (_, index) => firstVisibleDecade + index * 10,
  );
  const initialFocusYear =
    focusedGridYear >= selectedWindow.start &&
    focusedGridYear <= selectedWindow.end
      ? focusedGridYear
      : selectedWindow.start;
  const moveGridFocus = (
    year: number,
    key: string,
    event: React.KeyboardEvent<HTMLButtonElement>,
  ) => {
    const column = visibleDecades.indexOf(Math.floor(year / 10) * 10);
    const digit = year % 10;
    let target: number | undefined;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      const delta = key === "ArrowRight" ? 1 : -1;
      for (
        let nextColumn = column + delta;
        nextColumn >= 0 && nextColumn < visibleDecades.length;
        nextColumn += delta
      ) {
        const candidate = visibleDecades[nextColumn] + digit;
        if (
          candidate >= selectedWindow.start &&
          candidate <= selectedWindow.end
        ) {
          target = candidate;
          break;
        }
      }
    } else if (key === "ArrowUp" || key === "ArrowDown") {
      const delta = key === "ArrowDown" ? 1 : -1;
      for (
        let nextDigit = digit + delta;
        nextDigit >= 0 && nextDigit <= 9;
        nextDigit += delta
      ) {
        const candidate = visibleDecades[column] + nextDigit;
        if (
          candidate >= selectedWindow.start &&
          candidate <= selectedWindow.end
        ) {
          target = candidate;
          break;
        }
      }
    }
    if (target === undefined) return;
    event.preventDefault();
    setFocusedGridYear(target);
    requestAnimationFrame(() => gridTileRefs.current.get(target!)?.focus());
  };
  const decadeAverages = useMemo(
    () =>
      new Map(
        decades.map((decade) => {
          const rows = overview.filter(
            (item) => item.year >= decade && item.year < decade + 10,
          );
          const votes = rows.reduce(
            (total, item) => total + (item.vote_count ?? 0),
            0,
          );
          const scoreTotal = rows.reduce(
            (total, item) => total + Number(item.score_sum ?? 0),
            0,
          );
          return [
            decade,
            {
              votes,
              average: votes
                ? Math.round((scoreTotal / votes) * 10) / 10
                : null,
            },
          ] as const;
        }),
      ),
    [overview],
  );
  const hasCommunityData = useMemo(
    () =>
      overview.some(
        (row) => (row.vote_count ?? 0) > 0 || row.comment_count > 0,
      ),
    [overview],
  );
  const ranked = useMemo(() => {
    const scored = overview.filter(
      (item) =>
        item.avg_score !== null &&
        item.vote_count !== null &&
        item.vote_count >= 5,
    );
    const best = [...scored]
      .sort((a, b) => (b.avg_score ?? 0) - (a.avg_score ?? 0))
      .slice(0, 3);
    const worst = [...scored]
      .sort((a, b) => (a.avg_score ?? 11) - (b.avg_score ?? 11))
      .slice(0, 3);
    const divisive = [...scored]
      .filter((item) => item.divisiveness !== null)
      .sort((a, b) => (b.divisiveness ?? 0) - (a.divisiveness ?? 0))
      .slice(0, 3);
    const discussed = [...overview]
      .filter((item) => item.comment_count > 0)
      .sort((a, b) => b.comment_count - a.comment_count)
      .slice(0, 3);
    return { best, worst, divisive, discussed };
  }, [overview]);

  const hasVisibleRankings = Object.values(ranked).some(
    (items) => items.length > 0,
  );
  const onQuickToken = useCallback((value: string) => setQuickToken(value), []);
  const submitQuick = useCallback(async () => {
    if (
      !quickScore ||
      !quickToken ||
      !supabase ||
      !sessionReady ||
      quickAttempt.current
    )
      return;
    quickAttempt.current = true;
    setQuickSending(true);
    setQuickError("");
    try {
      await submitToFunction(
        "submit-vote",
        { year: LAST_YEAR, score: quickScore },
        quickToken,
      );
      setQuickDone(true);
      setQuickScore(null);
      setQuickToken("");
      setQuickCaptcha((n) => n + 1);
      await refresh();
    } catch (error) {
      setQuickError(
        error instanceof Error
          ? error.message
          : "Your vote could not be sent. Please try again.",
      );
      setQuickToken("");
      setQuickCaptcha((n) => n + 1);
    } finally {
      quickAttempt.current = false;
      setQuickSending(false);
    }
  }, [quickScore, quickToken, refresh, sessionReady]);

  useEffect(() => {
    if (
      quickScore &&
      quickToken &&
      sessionReady &&
      !quickDone &&
      !quickSending
    ) {
      void submitQuick();
    }
  }, [
    quickDone,
    quickScore,
    quickSending,
    quickToken,
    sessionReady,
    submitQuick,
  ]);

  return (
    <div className="app-shell dark-app">
      <main id="home" className="dashboard-stage">
        {!isSupabaseConfigured && (
          <div className="connection-pill">
            <span /> PREVIEW MODE · COMMUNITY DATA NOT CONNECTED
          </div>
        )}
        {loadError && isSupabaseConfigured && (
          <button
            className="connection-pill connection-error"
            onClick={() => {
              setOverviewLoading(true);
              void refresh();
            }}
          >
            <AlertCircle size={13} /> Couldn’t load community data · Retry
          </button>
        )}

        <section className="dashboard-intro">
          <div className="intro-kicker">Years from 1700</div>
          <h1>Was it a good year?</h1>
          <p>Rate a year, add a memory, and compare real community votes.</p>
        </section>

        <section className="quick-rate-bar" aria-label="Quick rating for 2026">
          <div className="quick-rate-copy">
            <span>Rate 2026</span>
            <b>
              {quickDone || byYear.get(LAST_YEAR)?.voted
                ? "2026 rated"
                : "How’s 2026?"}
            </b>
          </div>
          {quickDone || byYear.get(LAST_YEAR)?.voted ? (
            <div className="quick-complete">
              <Check size={15} /> Your voice is in
            </div>
          ) : (
            <>
              <div
                className="quick-rate-scale"
                role="group"
                aria-label="Rate 2026 from one to five"
              >
                {ratingChoices.map(({ score, label }) => (
                  <button
                    key={score}
                    className={quickScore === score ? "selected" : ""}
                    onClick={() => {
                      setQuickScore(score);
                      setQuickError("");
                    }}
                    aria-pressed={quickScore === score}
                    title={`${score} of 5 — ${label}`}
                  >
                    <span className="rating-choice-label">
                      {score} · {label}
                    </span>
                  </button>
                ))}
              </div>
              <div className="quick-rate-endpoints">
                <span>ROUGH</span>
                <span>PEAK</span>
              </div>
              {quickScore !== null && (
                <div className="quick-submit-area dark-submit-popover">
                  {!isSupabaseConfigured && (
                    <div className="inline-notice">
                      <Info size={14} /> Supabase + Turnstile setup is needed to
                      save ratings.
                    </div>
                  )}
                  {isSupabaseConfigured && (
                    <>
                      <Turnstile key={quickCaptcha} onToken={onQuickToken} />
                      <p className="quick-submit-hint">
                        Verify once and your {quickScore}/5 rating sends
                        automatically.
                      </p>
                    </>
                  )}
                  {quickSending && (
                    <p className="quick-submit-hint">
                      <LoaderCircle className="spin" size={13} /> Sending your
                      rating…
                    </p>
                  )}
                  {quickError && <p className="error-text">{quickError}</p>}
                </div>
              )}
            </>
          )}
          <button
            className="quick-see-year"
            onClick={() => setSelectedYear(2026)}
          >
            Explore 2026
          </button>
        </section>

        <section
          className="dark-heatmap-card"
          id="years"
          aria-label="Year ratings by decade and final digit"
        >
          <div
            className="year-window-bar"
            role="group"
            aria-label="Choose a year range"
          >
            {YEAR_WINDOWS.map((window) => (
              <button
                key={window.start}
                type="button"
                className={windowStart === window.start ? "is-selected" : ""}
                aria-pressed={windowStart === window.start}
                onClick={() => setWindowStart(window.start)}
              >
                {window.start}–{window.end}
              </button>
            ))}
          </div>
          <div className="rating-legend" aria-label="Year rating colors">
            {ratingBands.map((band) => (
              <span className="rating-legend-item" key={band.key}>
                <i className={`rating-swatch rating-${band.key}`} />
                <b>{band.label}</b>
                <small>{band.range}</small>
              </span>
            ))}
          </div>
          <div
            className="episode-chart"
            style={
              { "--decade-count": visibleDecades.length } as React.CSSProperties
            }
            role="grid"
            aria-label={`Year ratings ${selectedWindow.start} to ${selectedWindow.end}, arranged by decade and final digit`}
          >
            <div className="episode-grid-row episode-grid-header" role="row">
              <span className="episode-axis-label" role="columnheader">
                Digit
              </span>
              {visibleDecades.map((decade) => (
                <span
                  key={decade}
                  className="episode-decade-heading"
                  role="columnheader"
                  aria-hidden={decade > selectedWindow.end}
                >
                  {decade <= selectedWindow.end ? `${decade}s` : ""}
                </span>
              ))}
            </div>
            {lastDigits.map((digit) => (
              <div className="episode-grid-row" role="row" key={digit}>
                <span className="episode-axis-spacer" aria-hidden="true" />
                {visibleDecades.map((decade) => {
                  const year = decade + digit;
                  if (year < selectedWindow.start || year > selectedWindow.end)
                    return (
                      <span
                        className="episode-blank"
                        role="gridcell"
                        aria-hidden="true"
                        key={decade}
                      />
                    );
                  const rowData = byYear.get(year);
                  const votes = rowData?.vote_count ?? 0;
                  const average =
                    votes >= 5 ? (rowData?.avg_score ?? null) : null;
                  const ratedByMe = Boolean(rowData?.voted);
                  const band = average === null ? null : ratingBand(average);
                  const event = eventData.find((item) => item.year === year)
                    ?.events[0];
                  return (
                    <button
                      type="button"
                      role="gridcell"
                      key={decade}
                      tabIndex={initialFocusYear === year ? 0 : -1}
                      ref={(node) => {
                        if (node) gridTileRefs.current.set(year, node);
                        else gridTileRefs.current.delete(year);
                      }}
                      onFocus={() => setFocusedGridYear(year)}
                      onKeyDown={(event) =>
                        moveGridFocus(year, event.key, event)
                      }
                      className={`episode-tile ${average === null ? "too-few" : `rating-${band?.key}`} ${ratedByMe ? "is-rated" : ""} ${year === LAST_YEAR ? "is-current" : ""} ${decade === visibleDecades[0] ? "at-first-decade" : ""} ${decade === visibleDecades.at(-1) ? "at-last-decade" : ""}`}
                      style={
                        average === null
                          ? undefined
                          : {
                              backgroundColor: scoreColor(average),
                              color: scoreTextColor(average),
                            }
                      }
                      onClick={() => setSelectedYear(year)}
                      aria-label={`${year}${average === null ? `, ${votes} votes, fewer than five so no average shown` : `, average ${average.toFixed(1)} out of 5`}${ratedByMe ? ", you rated this year" : ""}`}
                    >
                      <span className="episode-year">{year}</span>
                      <span className="episode-score">
                        {average === null ? "?" : average.toFixed(1)}
                      </span>
                      {ratedByMe && (
                        <Check
                          className="episode-rated-mark"
                          size={8}
                          aria-label="You rated this year"
                        />
                      )}
                      <span className="tile-tooltip" role="tooltip">
                        <b>{year}</b>
                        <span>
                          {event ? event.title : "No verified event added yet."}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
            <div className="episode-grid-row episode-average-row" role="row">
              <span className="episode-average-label" role="rowheader">
                AVG
              </span>
              {visibleDecades.map((decade) => {
                if (decade > selectedWindow.end) {
                  return (
                    <span
                      key={decade}
                      className="episode-blank"
                      role="gridcell"
                      aria-hidden="true"
                    />
                  );
                }
                const decadeAverage =
                  decadeAverages.get(decade)?.average ?? null;
                return (
                  <span
                    key={decade}
                    role="gridcell"
                    className={`episode-average-score ${decadeAverage === null ? "is-empty" : `rating-${ratingBand(decadeAverage).key}`}`}
                    style={
                      decadeAverage === null
                        ? undefined
                        : {
                            backgroundColor: scoreColor(decadeAverage),
                            color: scoreTextColor(decadeAverage),
                          }
                    }
                    title={
                      decadeAverage === null
                        ? "No votes in this decade"
                        : `Decade average ${decadeAverage.toFixed(1)} from real votes`
                    }
                  >
                    {decadeAverage === null ? "—" : decadeAverage.toFixed(1)}
                  </span>
                );
              })}
            </div>
          </div>
          <div className="dark-map-footer">
            <span>
              ? means fewer than 5 votes · outlines mark your ratings or 2026
            </span>
            <span>
              {overviewLoading ? (
                <>
                  <LoaderCircle size={12} className="spin" /> Checking ratings…
                </>
              ) : (
                "Cell scores need 5 votes · decade averages use every real vote"
              )}
            </span>
          </div>
        </section>

        {!hasVisibleRankings ? (
          <section
            className="first-rate-strip"
            id="rankings"
            aria-label="Be the first to rate a year"
          >
            {overviewLoading ? (
              <>
                <LoaderCircle size={14} className="spin" /> Checking the
                community…
              </>
            ) : (
              <>
                <b>
                  {hasCommunityData
                    ? "Rate a year to unlock rankings"
                    : "Be the first to rate"}
                </b>
                <button onClick={() => setSelectedYear(1947)}>1947</button>
                <span className="first-rate-separator">,</span>
                <button onClick={() => setSelectedYear(1991)}>1991</button>
                <span className="first-rate-separator">or</span>
                <button onClick={() => setSelectedYear(2020)}>2020</button>
                <span className="first-rate-note">pick one to start</span>
              </>
            )}
          </section>
        ) : (
          <section
            className="ranking-grid compact-rankings"
            id="rankings"
            aria-label="Community year rankings"
          >
            <RankingCard
              title="Best years"
              subtitle="TOP RATED"
              icon={<ArrowUpRight size={15} />}
              className="best"
              rows={ranked.best}
              empty={overviewLoading ? "Checking…" : "Waiting for enough votes"}
              onOpen={setSelectedYear}
            />
            <RankingCard
              title="Rough years"
              subtitle="LOWEST SCORES"
              icon={<ArrowDownRight size={15} />}
              className="worst"
              rows={ranked.worst}
              empty={overviewLoading ? "Checking…" : "No scores yet"}
              onOpen={setSelectedYear}
            />
            <RankingCard
              title="Most divisive"
              subtitle="LOVE / HATE"
              icon={<Scale size={15} />}
              className="divisive"
              rows={ranked.divisive}
              empty={overviewLoading ? "Checking…" : "Still finding the split"}
              onOpen={setSelectedYear}
            />
            <RankingCard
              title="Most discussed"
              subtitle="COMMUNITY"
              icon={<MessageCircle size={15} />}
              className="discussed"
              rows={ranked.discussed}
              empty={overviewLoading ? "Checking…" : "No notes yet"}
              onOpen={setSelectedYear}
              discussion
            />
          </section>
        )}
        <footer className="dashboard-footer" id="about">
          <span>
            <Shield size={13} /> Anonymous by design
          </span>
          <span className="footer-divider">·</span>
          <span>Real voices only. No invented ratings or events.</span>
          <button id="community" onClick={() => setSelectedYear(2026)}>
            Add your voice
          </button>
        </footer>
      </main>

      {selectedYear !== null && (
        <YearPanel
          year={selectedYear}
          overview={byYear.get(selectedYear)}
          onClose={() => setSelectedYear(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function RankingCard({
  title,
  subtitle,
  icon,
  className,
  rows,
  empty,
  onOpen,
  discussion = false,
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  className: string;
  rows: YearOverview[];
  empty: string;
  onOpen: (year: number) => void;
  discussion?: boolean;
}) {
  return (
    <article className={`ranking-card ${className}`}>
      <div className="ranking-card-head">
        <span className="ranking-icon">{icon}</span>
        <span className="ranking-subtitle">{subtitle}</span>
      </div>
      <h3>{title}</h3>
      {rows.length ? (
        <ol className="ranking-list">
          {rows.map((row, index) => (
            <li key={row.year}>
              <button onClick={() => onOpen(row.year)}>
                <span className="rank-number">0{index + 1}</span>
                <span className="rank-year">{row.year}</span>
                <span className="rank-score">
                  {discussion ? (
                    <>
                      <MessageCircle size={13} />
                      {row.comment_count}
                    </>
                  ) : (
                    `${shortScore(row.avg_score)}${row.avg_score !== null ? "/5" : ""}`
                  )}
                </span>
                <ChevronRight size={15} className="rank-chevron" />
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <div className="ranking-empty">{empty}</div>
      )}
      <div className="ranking-card-foot">
        {rows.length > 0
          ? `${rows.length} ${discussion ? "years in the conversation" : "community rated"}`
          : "Waiting for the first voices"}
      </div>
    </article>
  );
}

function YearPanel({
  year,
  overview,
  onClose,
  onChanged,
}: {
  year: number;
  overview?: YearOverview;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [snapshot, setSnapshot] = useState<YearSnapshot | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState("");
  const [score, setScore] = useState<number | null>(null);
  const [monthScore, setMonthScore] = useState<number | null>(null);
  const [activeMonth, setActiveMonth] = useState<number | null>(null);
  const [token, setToken] = useState("");
  const [captchaKey, setCaptchaKey] = useState(0);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [comment, setComment] = useState("");
  const [alive, setAlive] = useState<string | null>(null);
  const [action, setAction] = useState<{
    id: string;
    type: "upvote" | "report";
  } | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const thisYear = new Date().getFullYear();
  const latestMonth = year === thisYear ? new Date().getMonth() + 1 : 12;
  const eventList = eventData.find((item) => item.year === year)?.events ?? [];

  const refreshSnapshot = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      await ensureAnonymousSession();
      const data = await readSnapshot(year);
      setSnapshot(data);
      if (data?.my_vote) setScore(data.my_vote);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load this year.",
      );
    } finally {
      setLoading(false);
    }
  }, [year]);
  useEffect(() => {
    void refreshSnapshot();
  }, [refreshSnapshot]);
  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    requestAnimationFrame(() => closeButtonRef.current?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable.at(-1)!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    document.body.classList.add("panel-open");
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.classList.remove("panel-open");
      opener?.focus();
    };
  }, []);

  const onToken = useCallback((value: string) => setToken(value), []);
  const submit = async (
    kind: "year" | "month" | "comment" | "upvote" | "report",
  ) => {
    if (!token || !supabase) return;
    if (
      kind === "comment" &&
      (!comment.trim() || comment.length > 280 || containsProfanity(comment))
    )
      return;
    setSending(true);
    setMessage("");
    setError("");
    try {
      if (kind === "year") {
        await submitToFunction("submit-vote", { year, score }, token);
        setMessage("Your rating is in. Thank you!");
      } else if (kind === "month") {
        await submitToFunction(
          "submit-vote",
          { year, month: activeMonth, score: monthScore },
          token,
        );
        setMessage(
          `${monthNames[(activeMonth ?? 1) - 1]} added to the timeline.`,
        );
        setMonthScore(null);
      } else if (kind === "comment") {
        await submitToFunction(
          "submit-comment",
          { year, body: comment.trim() },
          token,
        );
        setComment("");
        setMessage("Your note is up. Thanks for sharing it thoughtfully.");
      } else if (action) {
        await submitToFunction(
          "comment-action",
          { commentId: action.id, action: action.type },
          token,
        );
        setMessage(
          action.type === "upvote"
            ? "You found this helpful."
            : "Thanks. The comment has been reported for review.",
        );
        setAction(null);
      }
      setToken("");
      setCaptchaKey((n) => n + 1);
      await refreshSnapshot();
      await onChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "That didn’t go through. Please try again.",
      );
      setToken("");
      setCaptchaKey((n) => n + 1);
    } finally {
      setSending(false);
    }
  };

  const voted = snapshot?.has_voted ?? Boolean(overview?.voted);
  const avg = snapshot?.avg_score ?? overview?.avg_score ?? null;
  const count = snapshot?.vote_count ?? overview?.vote_count ?? null;
  const currentMonthData = snapshot?.monthly ?? [];
  const commentRows: YearComment[] = snapshot?.comments ?? [];
  const selectedMonth = activeMonth
    ? currentMonthData.find((item) => item.month === activeMonth)
    : undefined;
  const canComment = voted;
  const commentBlocked = containsProfanity(comment);

  return (
    <div
      className="panel-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        ref={dialogRef}
        className="year-panel"
        aria-label={`${year} year details`}
        role="dialog"
        aria-modal="true"
      >
        <div className="panel-topline">
          <button
            ref={closeButtonRef}
            className="close-button"
            onClick={onClose}
            aria-label="Close year details"
          >
            <X size={19} />
          </button>
        </div>
        <div className="panel-year-title">
          <div>
            <span className="panel-context">
              {year === LAST_YEAR
                ? "CURRENT YEAR"
                : `${Math.floor(year / 10) * 10}s`}
            </span>
            <h2>{year}</h2>
          </div>
          <span className="year-stamp">
            No.
            <br />
            <b>{String(year).slice(-2)}</b>
          </span>
        </div>
        <div className="score-panel">
          <div className="score-top">
            <span>COMMUNITY SCORE</span>
            <span className="score-private">
              <Shield size={12} /> REAL COMMUNITY VOTES
            </span>
          </div>
          <div className="score-main">
            <strong>
              {avg !== null && avg !== undefined ? shortScore(avg) : "—"}
            </strong>
            <span>/ 5</span>
            <div className="vote-count">
              {count !== null && count !== undefined && count < 5
                ? `Not enough votes yet · ${count} vote${count === 1 ? "" : "s"}`
                : `${count ?? 0} community votes`}
            </div>
          </div>
          <div className="score-meter">
            <span
              style={{
                width:
                  avg !== null && avg !== undefined ? `${avg * 20}%` : "0%",
                background:
                  avg !== null && avg !== undefined
                    ? scoreColor(avg)
                    : undefined,
              }}
            />
          </div>
        </div>

        <section className="panel-section vote-section">
          <div className="panel-section-title">
            <span className="section-icon">
              <Heart size={15} />
            </span>
            <div>
              <h3>What’s your take?</h3>
              <p>Your first rating stays yours. One vote per year.</p>
            </div>
          </div>
          {snapshot?.my_vote ? (
            <div className="already-voted">
              <Check size={17} /> You rated {year} a <b>{snapshot.my_vote}/5</b>
              . One voice, one vote.
            </div>
          ) : (
            <>
              <div className="panel-rating-scale">
                {ratingChoices.map(({ score: n, label }) => (
                  <button
                    key={n}
                    className={score === n ? "is-selected" : ""}
                    onClick={() => setScore(n)}
                    aria-label={`${n} of 5 — ${label}`}
                    aria-pressed={score === n}
                    title={`${n}/5 · ${label}`}
                  >
                    <strong>{n}</strong>
                  </button>
                ))}
              </div>
              <div className="panel-rating-ends">
                <span>Rough</span>
                <span>Peak</span>
              </div>
              {isSupabaseConfigured && (
                <>
                  {score && (
                    <Turnstile key={`vote-${captchaKey}`} onToken={onToken} />
                  )}
                  <button
                    disabled={!score || !token || sending}
                    className="button button-primary panel-submit"
                    onClick={() => void submit("year")}
                  >
                    {sending ? (
                      <LoaderCircle size={15} className="spin" />
                    ) : null}{" "}
                    Cast my rating
                  </button>
                </>
              )}
              {!isSupabaseConfigured && (
                <div className="inline-notice">
                  <Info size={15} /> Set up Supabase to submit a real rating.
                </div>
              )}
            </>
          )}
        </section>

        <section className="panel-section month-section">
          <div className="panel-section-title">
            <span className="section-icon calendar-icon">
              <CalendarDays size={15} />
            </span>
            <div>
              <h3>One year, twelve little chapters.</h3>
              <p>Optional monthly ratings · available months only</p>
            </div>
          </div>
          <div className="month-strip">
            {monthNames.slice(0, latestMonth).map((month, i) => {
              const number = i + 1;
              const vote = currentMonthData.find((m) => m.month === number);
              return (
                <button
                  key={month}
                  className={`${activeMonth === number ? "active" : ""} ${vote?.my_vote ? "month-voted" : ""}`}
                  onClick={() => {
                    setActiveMonth(number);
                    setMonthScore(vote?.my_vote ?? null);
                    setMessage("");
                  }}
                  aria-label={`${month}${vote?.my_vote ? ` rated ${vote.my_vote}` : ""}`}
                >
                  {month.slice(0, 1)}
                  <span>
                    {vote?.my_vote ? <Check size={10} /> : month.slice(1, 2)}
                  </span>
                </button>
              );
            })}
          </div>
          {activeMonth && (
            <div className="month-editor">
              <div className="month-editor-head">
                <b>
                  {monthNames[activeMonth - 1]} {year}
                </b>
                {selectedMonth?.my_vote ? (
                  <span className="muted">
                    Already rated {selectedMonth.my_vote}/5
                  </span>
                ) : (
                  <span className="muted">How was this month?</span>
                )}
              </div>
              {!selectedMonth?.my_vote && (
                <>
                  <div className="mini-scale">
                    {ratingChoices.map(({ score: n, label }) => (
                      <button
                        key={n}
                        className={monthScore === n ? "is-selected" : ""}
                        onClick={() => setMonthScore(n)}
                        aria-label={`${n} of 5 — ${label}`}
                        title={`${n}/5 · ${label}`}
                      >
                        <strong>{n}</strong>
                      </button>
                    ))}
                  </div>
                  {isSupabaseConfigured && (
                    <>
                      {monthScore && (
                        <Turnstile
                          key={`month-${captchaKey}`}
                          onToken={onToken}
                        />
                      )}
                      <button
                        className="button button-secondary mini-submit"
                        disabled={!monthScore || !token || sending}
                        onClick={() => void submit("month")}
                      >
                        Save monthly rating
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </section>

        <section className="panel-section events-section">
          <div className="panel-section-title">
            <span className="section-icon">
              <CalendarDays size={15} />
            </span>
            <div>
              <h3>A few moments from {year}</h3>
              <p>Historical notes, carefully sourced.</p>
            </div>
          </div>
          {eventList.length ? (
            <ul className="event-list">
              {eventList.map((item, index) => (
                <li key={`${item.month}-${index}`}>
                  <span className="event-month">
                    {monthNames[item.month - 1] ?? "—"}
                  </span>
                  <div>
                    <b>{item.title}</b>
                    <a href={item.source} target="_blank" rel="noreferrer">
                      View source
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty-events">
              <Info size={15} /> No verified events added yet. Historical notes
              will appear here once sourced.
            </div>
          )}
        </section>

        <section className="panel-section alive-section">
          <div className="panel-section-title">
            <span className="section-icon">
              <Clock3 size={15} />
            </span>
            <div>
              <h3>Were you alive then?</h3>
              <p>A little context for your perspective. Just for this visit.</p>
            </div>
          </div>
          <div className="alive-options">
            {["Yes", "No", "Not sure"].map((option) => (
              <button
                className={alive === option ? "chosen" : ""}
                key={option}
                onClick={() => setAlive(option)}
              >
                {alive === option && <Check size={12} />}
                {option}
              </button>
            ))}
          </div>
        </section>

        <section className="panel-section comments-section">
          <div className="panel-section-title">
            <span className="section-icon comment-icon">
              <MessageCircle size={15} />
            </span>
            <div>
              <h3>The year in your words</h3>
              <p>
                {overview?.comment_count ?? commentRows.length}{" "}
                {(overview?.comment_count ?? commentRows.length) === 1
                  ? "thought"
                  : "thoughts"}{" "}
                from the community
              </p>
            </div>
          </div>
          {!canComment && (
            <div className="comment-lock">
              <Shield size={16} />
              <span>
                Cast your year rating to leave a note. One comment per person,
                per year.
              </span>
            </div>
          )}
          {canComment && snapshot?.has_commented && (
            <div className="already-voted comment-thanks">
              <Check size={16} /> You’ve already shared a note for this year.
              Thanks for adding your perspective.
            </div>
          )}
          {canComment && !snapshot?.has_commented && (
            <div className="comment-compose">
              <label className="comment-label" htmlFor="year-note">
                Your memory
              </label>
              <textarea
                id="year-note"
                value={comment}
                onChange={(e) => setComment(e.target.value.slice(0, 280))}
                placeholder="What do you remember? Keep it kind…"
                maxLength={280}
              />
              <div className="compose-bottom">
                <span className={comment.length > 250 ? "near-limit" : ""}>
                  {comment.length}/280
                </span>
                {commentBlocked && (
                  <span className="error-text">
                    Please edit the language before posting.
                  </span>
                )}
              </div>
              {isSupabaseConfigured && (
                <>
                  {comment.trim() && (
                    <Turnstile
                      key={`comment-${captchaKey}`}
                      onToken={onToken}
                    />
                  )}
                  <button
                    className="button button-primary comment-submit"
                    disabled={
                      !comment.trim() || commentBlocked || !token || sending
                    }
                    onClick={() => void submit("comment")}
                  >
                    {sending ? "Posting…" : "Post note"}
                  </button>
                </>
              )}
            </div>
          )}
          {message && (
            <p className="success-text">
              <Check size={14} /> {message}
            </p>
          )}
          {(error || !isSupabaseConfigured) && error && (
            <p className="error-text">{error}</p>
          )}
          {loading ? (
            <div className="comments-state">
              <LoaderCircle className="spin" size={16} /> Loading notes…
            </div>
          ) : commentRows.length ? (
            <div className="comment-list">
              {commentRows.map((item) => (
                <article className="comment-item" key={item.id}>
                  <div className="comment-meta">
                    <span className="comment-avatar">Y</span>
                    <span>Yearmate</span>
                    <span className="comment-dot">·</span>
                    <span>{relativeDate(item.created_at)}</span>
                  </div>
                  <p>{item.body}</p>
                  <div className="comment-actions">
                    <button
                      onClick={() => {
                        setAction({ id: item.id, type: "upvote" });
                        setMessage("");
                      }}
                    >
                      <ThumbsUp size={13} /> Helpful <span>{item.upvotes}</span>
                    </button>
                    <button
                      onClick={() => {
                        setAction({ id: item.id, type: "report" });
                        setMessage("");
                      }}
                    >
                      Report
                    </button>
                  </div>
                  {action?.id === item.id && isSupabaseConfigured && (
                    <div className="comment-action-confirm">
                      <span>
                        {action.type === "report"
                          ? "Report this note for review?"
                          : "Mark this note as helpful?"}
                      </span>
                      <Turnstile
                        key={`action-${captchaKey}`}
                        onToken={onToken}
                      />
                      <button
                        className="button button-secondary"
                        disabled={!token || sending}
                        onClick={() => void submit(action.type)}
                      >
                        {action.type === "report" ? "Send report" : "Confirm"}
                      </button>
                      <button
                        className="cancel-action"
                        onClick={() => setAction(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="comments-state">
              <MessageCircle size={16} /> No notes yet. A year is more
              interesting with your voice in it.
            </div>
          )}
        </section>
        <div className="panel-bottom-note">
          <Shield size={14} /> Anonymous. Thoughtful. One person, one vote.
        </div>
      </aside>
    </div>
  );
}
