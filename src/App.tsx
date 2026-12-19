import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Moon,
  Shield,
  Scale,
  Sun,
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
import {
  buildHeadlines,
  getYearAtGridArrow,
  scoreColor,
  scoreTextColor,
} from "./lib/year-metrics";

const LAST_YEAR = 2026;
const YEAR_WINDOWS = [
  { start: 1700, end: 1799 },
  { start: 1800, end: 1899 },
  { start: 1900, end: 1999 },
  { start: 2000, end: 2026 },
] as const;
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
  { score: 1, label: "Awful", emoji: "😞" },
  { score: 2, label: "Rough", emoji: "🙁" },
  { score: 3, label: "Okay", emoji: "😐" },
  { score: 4, label: "Good", emoji: "🙂" },
  { score: 5, label: "Peak", emoji: "😄" },
];
type ExploreTab = "best" | "rough" | "divisive" | "discussed" | "about";
type SeedEvent = {
  year: number;
  events: { month: number; title: string; source: string }[];
};
const eventData = (eventsSeed as { years: SeedEvent[] }).years;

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
  const [exploreOpen, setExploreOpen] = useState(false);
  const [exploreTab, setExploreTab] = useState<ExploreTab>("best");
  const [lightTheme, setLightTheme] = useState(() => {
    try {
      return localStorage.getItem("yearme-theme") === "light";
    } catch {
      return false;
    }
  });
  const [headlineIndex, setHeadlineIndex] = useState(0);
  const [headlinePaused, setHeadlinePaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [hoveredTile, setHoveredTile] = useState<{
    year: number;
    event?: SeedEvent["events"][number];
    average: number | null;
    votes: number;
    left: number;
    top: number;
    below: boolean;
  } | null>(null);
  const quickAttempt = useRef(false);
  const refreshInFlight = useRef<Promise<void> | null>(null);

  const refresh = useCallback((): Promise<void> => {
    if (!supabase) {
      setOverviewLoading(false);
      return Promise.resolve();
    }
    if (refreshInFlight.current) return refreshInFlight.current;
    setOverviewLoading(true);
    const request = Promise.resolve().then(async () => {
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
        refreshInFlight.current = null;
      }
    });
    refreshInFlight.current = request;
    return request;
  }, []);

  useEffect(() => {
    let active = true;
    if (!supabase) {
      setOverviewLoading(false);
      return;
    }
    ensureAnonymousSession()
      .then(() => {
        if (!active) return;
        setSessionReady(true);
        void refresh();
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Could not connect to the community service.",
        );
        setOverviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refresh]);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("yearme-theme", lightTheme ? "light" : "dark");
    } catch {
      // The theme still works for the current visit when storage is unavailable.
    }
  }, [lightTheme]);

  useEffect(() => {
    if (!supabase) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60_000);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisible);
    };
  }, [refresh]);

  const byYear = useMemo(
    () => new Map(overview.map((row) => [row.year, row])),
    [overview],
  );
  const selectedWindow =
    YEAR_WINDOWS.find((range) => range.start === windowStart) ??
    YEAR_WINDOWS.at(-1)!;
  const visibleDecades = Array.from(
    { length: 10 },
    (_, index) => selectedWindow.start + index * 10,
  );
  const firstFocusYear =
    focusedGridYear >= selectedWindow.start &&
    focusedGridYear <= selectedWindow.end
      ? focusedGridYear
      : selectedWindow.start;

  const moveGridFocus = (
    year: number,
    key: string,
    event: React.KeyboardEvent<HTMLButtonElement>,
  ) => {
    const target = getYearAtGridArrow(
      year,
      key,
      visibleDecades,
      selectedWindow.start,
      selectedWindow.end,
    );
    if (target === null) return;
    event.preventDefault();
    setFocusedGridYear(target);
    requestAnimationFrame(() => gridTileRefs.current.get(target)?.focus());
  };

  const ranked = useMemo(() => {
    const scored = overview.filter(
      (item) => item.avg_score !== null && (item.vote_count ?? 0) >= 5,
    );
    const best = [...scored]
      .sort(
        (a, b) =>
          (b.avg_score ?? -Infinity) - (a.avg_score ?? -Infinity) ||
          (b.vote_count ?? 0) - (a.vote_count ?? 0) ||
          a.year - b.year,
      )
      .slice(0, 3);
    const worst = [...scored]
      .sort(
        (a, b) =>
          (a.avg_score ?? Infinity) - (b.avg_score ?? Infinity) ||
          (b.vote_count ?? 0) - (a.vote_count ?? 0) ||
          a.year - b.year,
      )
      .slice(0, 3);
    const divisive = [...scored]
      .filter((item) => item.divisiveness !== null)
      .sort(
        (a, b) =>
          (b.divisiveness ?? -Infinity) - (a.divisiveness ?? -Infinity) ||
          (b.vote_count ?? 0) - (a.vote_count ?? 0) ||
          a.year - b.year,
      )
      .slice(0, 3);
    const discussed = [...overview]
      .filter((item) => item.comment_count > 0)
      .sort(
        (a, b) =>
          b.comment_count - a.comment_count ||
          (b.vote_count ?? 0) - (a.vote_count ?? 0) ||
          a.year - b.year,
      )
      .slice(0, 3);
    return { best, worst, divisive, discussed };
  }, [overview]);
  const headlines = useMemo(
    () => buildHeadlines(overview, LAST_YEAR),
    [overview],
  );
  const qualifyingVotesExist = ranked.best.length > 0;
  const activeHeadline =
    qualifyingVotesExist && headlines.length > 0
      ? headlines[headlineIndex % headlines.length]
      : null;

  useEffect(() => {
    if (
      reducedMotion ||
      headlinePaused ||
      headlines.length < 2 ||
      !qualifyingVotesExist
    )
      return;
    const timer = window.setInterval(
      () => setHeadlineIndex((index) => (index + 1) % headlines.length),
      4000,
    );
    return () => window.clearInterval(timer);
  }, [headlines.length, headlinePaused, qualifyingVotesExist, reducedMotion]);
  useEffect(() => {
    setHeadlineIndex((index) =>
      headlines.length ? index % headlines.length : 0,
    );
  }, [headlines.length]);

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
      setQuickCaptcha((value) => value + 1);
      await refresh();
    } catch (error) {
      setQuickError(
        error instanceof Error
          ? error.message
          : "Your rating could not be sent. Please try again.",
      );
      setQuickToken("");
      setQuickCaptcha((value) => value + 1);
    } finally {
      quickAttempt.current = false;
      setQuickSending(false);
    }
  }, [quickScore, quickToken, refresh, sessionReady]);
  useEffect(() => {
    if (quickScore && quickToken && sessionReady && !quickDone && !quickSending)
      void submitQuick();
  }, [
    quickDone,
    quickScore,
    quickSending,
    quickToken,
    sessionReady,
    submitQuick,
  ]);

  const showTileTooltip = (
    year: number,
    event: SeedEvent["events"][number] | undefined,
    average: number | null,
    votes: number,
    tile: HTMLButtonElement,
  ) => {
    const rect = tile.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 24);
    const left = Math.max(
      12,
      Math.min(
        window.innerWidth - width - 12,
        rect.left + rect.width / 2 - width / 2,
      ),
    );
    const below = rect.top < 150;
    setHoveredTile({
      year,
      event,
      average,
      votes,
      left,
      top: below ? rect.bottom + 8 : rect.top - 8,
      below,
    });
  };
  const openYear = (year: number) => {
    const range = YEAR_WINDOWS.find(
      (candidate) => year >= candidate.start && year <= candidate.end,
    );
    if (range) setWindowStart(range.start);
    setHoveredTile(null);
    setSelectedYear(year);
  };
  const toggleHeadlinePause = () => setHeadlinePaused((paused) => !paused);
  const footerActions = (
    <div className="footer-actions">
      {!isSupabaseConfigured && (
        <span className="connection-status">
          <i /> Preview · voting offline
        </span>
      )}
      {loadError && (
        <button
          className="footer-action"
          type="button"
          onClick={() => void refresh()}
          aria-label="Retry loading community data"
        >
          <AlertCircle size={14} /> Retry
        </button>
      )}
      <button
        className="footer-action"
        type="button"
        onClick={() => {
          setExploreTab("best");
          setExploreOpen(true);
        }}
      >
        <MessageCircle size={14} /> Explore
      </button>
      <button
        className="theme-toggle"
        type="button"
        onClick={() => setLightTheme((value) => !value)}
        aria-label={`Switch to ${lightTheme ? "dark" : "light"} theme`}
        aria-pressed={lightTheme}
        title={`Switch to ${lightTheme ? "dark" : "light"} theme`}
      >
        {lightTheme ? <Moon size={15} /> : <Sun size={15} />}
      </button>
    </div>
  );

  return (
    <div className={`app-shell dark-app${lightTheme ? " light-theme" : ""}`}>
      <main className="dashboard-stage">
        <section
          className="hero-row"
          aria-label="YearMe community highlights and 2026 rating"
        >
          <div className="dashboard-intro">
            <div className="intro-kicker">REAL PEOPLE · 1700–2026</div>
            <div className="headline-layout">
              <h1 className="rotating-headline">
                <button
                  className="headline-button"
                  type="button"
                  onClick={() => openYear(activeHeadline?.year ?? LAST_YEAR)}
                  aria-label={
                    activeHeadline
                      ? `Open ${activeHeadline.year}: ${activeHeadline.title}`
                      : "Rate 2026 to help find the peak year"
                  }
                >
                  <span
                    className="headline-title"
                    key={activeHeadline?.id ?? "empty-headline"}
                  >
                    {activeHeadline?.title ??
                      (loadError
                        ? "Community scores unavailable"
                        : overviewLoading
                          ? "Finding the year's story…"
                          : "Which year was Peak?")}
                  </span>
                  <span className="headline-detail">
                    {activeHeadline?.detail ??
                      (loadError
                        ? "Could not verify live scores · retry when your connection is restored"
                        : overviewLoading
                          ? "Checking real community votes…"
                          : !isSupabaseConfigured
                            ? "Preview only · connect the community service to start voting"
                            : "No qualifying scores yet · rate 2026 to start the story")}
                  </span>
                </button>
              </h1>
              {headlines.length > 1 && !reducedMotion && (
                <button
                  className="headline-pause"
                  type="button"
                  onClick={toggleHeadlinePause}
                  aria-label={
                    headlinePaused
                      ? "Resume headline rotation"
                      : "Pause headline rotation"
                  }
                  title={headlinePaused ? "Resume rotation" : "Pause rotation"}
                >
                  {headlinePaused ? "Resume" : "Pause"}
                </button>
              )}
            </div>
          </div>
          <section
            className="quick-rate-bar"
            aria-label="Quick rating for 2026"
          >
            <div className="quick-rate-copy">
              <span>2026</span>
              <b>
                {quickDone || byYear.get(LAST_YEAR)?.voted
                  ? "Your rating is in"
                  : "Your take"}
              </b>
            </div>
            {quickDone || byYear.get(LAST_YEAR)?.voted ? (
              <div className="quick-complete">
                <Check size={15} /> Recorded
              </div>
            ) : (
              <div
                className="quick-rate-scale"
                role="group"
                aria-label="Rate 2026 from one to five"
              >
                {ratingChoices.map(({ score, label, emoji }) => (
                  <button
                    key={score}
                    type="button"
                    className={quickScore === score ? "selected" : ""}
                    onClick={() => {
                      setQuickScore(score);
                      setQuickError("");
                    }}
                    aria-pressed={quickScore === score}
                    aria-label={`${score} of 5, ${label}`}
                    title={`${score} of 5 — ${label}`}
                  >
                    <span aria-hidden="true" className="quick-rating-emoji">
                      {emoji}
                    </span>
                    <span className="quick-rating-number">{score}</span>
                  </button>
                ))}
              </div>
            )}
            {quickScore !== null &&
              !quickDone &&
              !byYear.get(LAST_YEAR)?.voted && (
                <div className="quick-submit-area">
                  {!isSupabaseConfigured ? (
                    <div className="inline-notice">
                      <Info size={14} /> Supabase and Turnstile are needed to
                      save votes.
                    </div>
                  ) : (
                    <>
                      <Turnstile
                        key={quickCaptcha}
                        onToken={onQuickToken}
                        theme={lightTheme ? "light" : "dark"}
                      />
                      <p className="quick-submit-hint">
                        Complete the check to submit {quickScore}/5.
                      </p>
                    </>
                  )}
                  {quickSending && (
                    <p className="quick-submit-hint">
                      <LoaderCircle size={13} className="spin" /> Saving vote…
                    </p>
                  )}
                  {quickError && <p className="error-text">{quickError}</p>}
                </div>
              )}
          </section>
        </section>

        <section className="heatmap-panel" aria-label="Year ratings heatmap">
          <nav
            className="year-window-tabs"
            aria-label="Choose a 100-year range"
          >
            {YEAR_WINDOWS.map((window) => (
              <button
                key={window.start}
                type="button"
                className={windowStart === window.start ? "is-active" : ""}
                aria-pressed={windowStart === window.start}
                onClick={() => {
                  setWindowStart(window.start);
                  setHoveredTile(null);
                }}
              >
                {window.start}–{window.end}
              </button>
            ))}
          </nav>
          <div
            className="year-grid"
            role="grid"
            aria-label={`Year ratings from ${selectedWindow.start} to ${selectedWindow.end}`}
          >
            {Array.from({ length: 10 }, (_, digit) => (
              <div className="year-grid-row" role="row" key={digit}>
                {visibleDecades.map((decade) => {
                  const year = decade + digit;
                  if (year < selectedWindow.start || year > selectedWindow.end)
                    return (
                      <span
                        className="year-grid-blank"
                        role="gridcell"
                        aria-hidden="true"
                        key={decade}
                      />
                    );
                  const row = byYear.get(year);
                  const votes = row?.vote_count ?? 0;
                  const average = votes >= 5 ? (row?.avg_score ?? null) : null;
                  const rated = Boolean(row?.voted);
                  const event = eventData.find((item) => item.year === year)
                    ?.events[0];
                  const tileColor = scoreColor(average);
                  return (
                    <button
                      key={year}
                      ref={(node) => {
                        if (node) gridTileRefs.current.set(year, node);
                        else gridTileRefs.current.delete(year);
                      }}
                      type="button"
                      role="gridcell"
                      tabIndex={firstFocusYear === year ? 0 : -1}
                      className={`year-tile${average === null ? " is-unrated" : ""}${rated ? " is-rated" : ""}${year === LAST_YEAR ? " is-current" : ""}${year === ranked.best[0]?.year ? " is-top-rated" : ""}${year === selectedYear ? " is-selected" : ""}`}
                      style={
                        average === null
                          ? undefined
                          : {
                              backgroundColor: tileColor ?? undefined,
                              color: scoreTextColor(average),
                            }
                      }
                      onFocus={(focusEvent) => {
                        setFocusedGridYear(year);
                        showTileTooltip(
                          year,
                          event,
                          average,
                          votes,
                          focusEvent.currentTarget,
                        );
                      }}
                      onBlur={() => setHoveredTile(null)}
                      onPointerEnter={(pointerEvent) => {
                        if (pointerEvent.pointerType !== "touch")
                          showTileTooltip(
                            year,
                            event,
                            average,
                            votes,
                            pointerEvent.currentTarget,
                          );
                      }}
                      onPointerLeave={() => setHoveredTile(null)}
                      onKeyDown={(keyEvent) =>
                        moveGridFocus(year, keyEvent.key, keyEvent)
                      }
                      onClick={() => openYear(year)}
                      aria-label={`${year}${average === null ? `, ${votes} votes, average hidden until five votes` : `, average ${average.toFixed(1)} out of 5`}${rated ? ", you rated this year" : ""}${event ? `, event: ${event.title}` : ""}`}
                      aria-describedby={
                        hoveredTile?.year === year ? "year-tooltip" : undefined
                      }
                    >
                      <span className="tile-year">{year}</span>
                      <span className="tile-score" aria-hidden="true">
                        {average === null ? "?" : average.toFixed(1)}
                      </span>
                      {rated && (
                        <Check
                          className="tile-rated-check"
                          size={12}
                          aria-label="You rated this year"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div
            className="heatmap-legend"
            aria-label="Continuous average score color scale"
          >
            <span>Hard year</span>
            <i aria-hidden="true" />
            <span>Good year</span>
            <span className="legend-threshold">? fewer than 5 votes</span>
          </div>
        </section>

        <footer className="dashboard-footer">
          <span className="footer-principle">
            <Shield size={13} /> Anonymous · real votes only
          </span>
          <span className="footer-data-note">
            {overviewLoading
              ? "Updating community data…"
              : loadError
                ? "Community data temporarily unavailable"
                : "Averages appear after 5 votes"}
          </span>
          {footerActions}
        </footer>
      </main>

      {hoveredTile && (
        <div
          id="year-tooltip"
          className={`year-tooltip${hoveredTile.below ? " is-below" : ""}`}
          role="tooltip"
          style={{ left: hoveredTile.left, top: hoveredTile.top }}
        >
          <div className="tooltip-head">
            <span>{hoveredTile.year} · YEAR SPOTLIGHT</span>
            <b>
              {hoveredTile.average !== null
                ? `${hoveredTile.average.toFixed(1)} / 5`
                : hoveredTile.votes > 0
                  ? `Hidden · ${hoveredTile.votes} votes`
                  : "Unrated"}
            </b>
          </div>
          {hoveredTile.event ? (
            <p>{hoveredTile.event.title}</p>
          ) : (
            <p>
              {hoveredTile.average !== null
                ? "Community score is based on real votes."
                : "The average stays hidden until this year has five votes."}
            </p>
          )}
          {hoveredTile.event && (
            <a
              href={hoveredTile.event.source}
              target="_blank"
              rel="noreferrer"
              onPointerDown={(event) => event.preventDefault()}
            >
              Read source <ChevronRight size={12} />
            </a>
          )}
        </div>
      )}

      {exploreOpen && (
        <ExploreModal
          tab={exploreTab}
          onTab={setExploreTab}
          onClose={() => setExploreOpen(false)}
          ranked={ranked}
          loading={overviewLoading}
          onOpenYear={(year) => {
            setExploreOpen(false);
            openYear(year);
          }}
        />
      )}
      {selectedYear !== null && (
        <YearPanel
          key={selectedYear}
          year={selectedYear}
          theme={lightTheme ? "light" : "dark"}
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

type ExploreModalProps = {
  tab: ExploreTab;
  onTab: (tab: ExploreTab) => void;
  onClose: () => void;
  ranked: {
    best: YearOverview[];
    worst: YearOverview[];
    divisive: YearOverview[];
    discussed: YearOverview[];
  };
  loading: boolean;
  onOpenYear: (year: number) => void;
};

function ExploreModal({
  tab,
  onTab,
  onClose,
  ranked,
  loading,
  onOpenYear,
}: ExploreModalProps) {
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const closeHandler = useRef(onClose);
  closeHandler.current = onClose;
  const tabs: { id: ExploreTab; label: string }[] = [
    { id: "best", label: "Best years" },
    { id: "rough", label: "Rough years" },
    { id: "divisive", label: "Most divisive" },
    { id: "discussed", label: "Most discussed" },
    { id: "about", label: "About" },
  ];

  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    requestAnimationFrame(() => closeRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeHandler.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((node) => node.getClientRects().length > 0);
      if (!focusable.length) return;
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
    window.addEventListener("keydown", onKeyDown);
    document.body.classList.add("dialog-open");
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("dialog-open");
      opener?.focus();
    };
  }, []);

  const listConfig: Record<
    Exclude<ExploreTab, "about">,
    {
      title: string;
      subtitle: string;
      icon: React.ReactNode;
      className: string;
      rows: YearOverview[];
      empty: string;
      discussion?: boolean;
    }
  > = {
    best: {
      title: "Best years",
      subtitle: "HIGHEST AVERAGE · 5+ VOTES",
      icon: <ArrowUpRight size={16} />,
      className: "best",
      rows: ranked.best,
      empty: "No years have five votes yet.",
    },
    rough: {
      title: "Rough years",
      subtitle: "LOWEST AVERAGE · 5+ VOTES",
      icon: <ArrowDownRight size={16} />,
      className: "worst",
      rows: ranked.worst,
      empty: "No years have five votes yet.",
    },
    divisive: {
      title: "Most divisive",
      subtitle: "HIGHEST SCORE SPREAD",
      icon: <Scale size={16} />,
      className: "divisive",
      rows: ranked.divisive,
      empty: "A year needs five votes before its score spread is shown.",
    },
    discussed: {
      title: "Most discussed",
      subtitle: "COMMUNITY NOTES",
      icon: <MessageCircle size={16} />,
      className: "discussed",
      rows: ranked.discussed,
      empty: "No community notes have been shared yet.",
      discussion: true,
    },
  };
  const config = tab === "about" ? null : listConfig[tab];

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="explore-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="explore-title"
        ref={dialogRef}
      >
        <header className="explore-modal-header">
          <div>
            <span className="modal-kicker">YEARME COMMUNITY</span>
            <h2 id="explore-title">Explore the years</h2>
          </div>
          <button
            ref={closeRef}
            className="modal-close"
            type="button"
            onClick={onClose}
            aria-label="Close Explore"
          >
            <X size={18} />
          </button>
        </header>
        <div
          className="explore-tabs"
          role="tablist"
          aria-label="Community views"
        >
          {tabs.map((item) => (
            <button
              key={item.id}
              id={`explore-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls="explore-panel"
              tabIndex={tab === item.id ? 0 : -1}
              className={tab === item.id ? "is-active" : ""}
              onClick={() => onTab(item.id)}
              onKeyDown={(event) => {
                if (
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const index = tabs.findIndex(
                  (candidate) => candidate.id === tab,
                );
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? tabs.length - 1
                      : (index +
                          (event.key === "ArrowRight" ? 1 : -1) +
                          tabs.length) %
                        tabs.length;
                onTab(tabs[next].id);
                requestAnimationFrame(() =>
                  document
                    .getElementById(`explore-tab-${tabs[next].id}`)
                    ?.focus(),
                );
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div
          className="explore-tab-panel"
          id="explore-panel"
          role="tabpanel"
          aria-labelledby={`explore-tab-${tab}`}
        >
          {config ? (
            <RankingCard
              title={config.title}
              subtitle={config.subtitle}
              icon={config.icon}
              className={config.className}
              rows={config.rows}
              empty={
                loading ? "Loading verified community data…" : config.empty
              }
              onOpen={onOpenYear}
              discussion={config.discussion}
            />
          ) : (
            <div className="about-content">
              <h3>A yearbook written by the people who lived it.</h3>
              <p>
                YearMe collects anonymous 1–5 ratings and short memories for
                years from 1700 onward. Every score is based on real community
                votes—never generated examples.
              </p>
              <ul>
                <li>
                  Per-year averages appear only after at least five votes.
                </li>
                <li>
                  Your vote is anonymous and does not require an account or
                  signup.
                </li>
                <li>
                  Historical event notes are included only when a source is
                  provided.
                </li>
              </ul>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function YearPanel({
  year,
  theme,
  overview,
  onClose,
  onChanged,
}: {
  year: number;
  theme: "light" | "dark";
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
                    ? (scoreColor(avg) ?? undefined)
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
          {loading ? (
            <div className="comments-state">
              <LoaderCircle size={14} className="spin" /> Checking your
              anonymous vote…
            </div>
          ) : snapshot?.my_vote ? (
            <div className="already-voted">
              <Check size={17} /> You rated {year} a <b>{snapshot.my_vote}/5</b>
              . One voice, one vote.
            </div>
          ) : voted ? (
            <div className="already-voted">
              <Check size={17} /> Your rating for {year} is recorded. Your exact
              choice is not available right now.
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
                    <Turnstile
                      key={`vote-${captchaKey}`}
                      onToken={onToken}
                      theme={theme}
                    />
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
                  disabled={loading}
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
                          theme={theme}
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
          {loading ? (
            <div className="comments-state">
              <LoaderCircle size={14} className="spin" /> Checking whether notes
              are available…
            </div>
          ) : !canComment ? (
            <div className="comment-lock">
              <Shield size={16} />
              <span>
                Cast your year rating to leave a note. One comment per person,
                per year.
              </span>
            </div>
          ) : null}
          {!loading && canComment && snapshot?.has_commented && (
            <div className="already-voted comment-thanks">
              <Check size={16} /> You’ve already shared a note for this year.
              Thanks for adding your perspective.
            </div>
          )}
          {!loading && canComment && !snapshot?.has_commented && (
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
                      theme={theme}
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
          {error && (
            <div className="panel-error" role="alert">
              <span className="error-text">{error}</span>
              <button
                className="cancel-action"
                type="button"
                onClick={() => void refreshSnapshot()}
              >
                Retry
              </button>
            </div>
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
                      type="button"
                      disabled={item.has_upvoted}
                      aria-pressed={item.has_upvoted}
                      onClick={() => {
                        setAction({ id: item.id, type: "upvote" });
                        setMessage("");
                      }}
                    >
                      <ThumbsUp size={13} />
                      {item.has_upvoted ? "Marked helpful" : "Helpful"}
                      <span>{item.upvotes}</span>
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
                        theme={theme}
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
