import { createClient, type Session } from "@supabase/supabase-js";
import { parseYearOverview, parseYearSnapshot } from "./year-data";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const validUrl = (() => {
  if (!url || url.includes("YOUR_")) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" ||
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1"
    );
  } catch {
    return false;
  }
})();

export const isSupabaseConfigured = Boolean(
  validUrl && key && !key.includes("YOUR_"),
);
export const supabase = isSupabaseConfigured
  ? createClient(url!, key!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;
let anonymousSessionRequest: Promise<Session | null> | null = null;

export const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as
  string | undefined;

export type YearOverview = {
  year: number;
  avg_score: number | null;
  vote_count: number;
  comment_count: number;
  divisiveness: number | null;
  voted: boolean;
  score_sum: number | null;
};
export type YearComment = {
  id: string;
  body: string;
  created_at: string;
  upvotes: number;
  has_upvoted: boolean;
};
export type YearSnapshot = {
  year: number;
  avg_score: number | null;
  vote_count: number;
  my_vote: number | null;
  monthly: {
    month: number;
    avg_score: number | null;
    vote_count: number;
    my_vote: number | null;
  }[];
  comments: YearComment[];
  has_voted: boolean;
  has_commented: boolean;
};

export function ensureAnonymousSession(): Promise<Session | null> {
  if (!supabase) return Promise.resolve(null);
  if (anonymousSessionRequest) return anonymousSessionRequest;
  const request = Promise.resolve().then(async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session) return session;
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
      return data.session;
    } finally {
      if (anonymousSessionRequest === request) anonymousSessionRequest = null;
    }
  });
  anonymousSessionRequest = request;
  return request;
}

export async function readOverview(): Promise<YearOverview[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("get_year_overview");
  if (error) throw error;
  return parseYearOverview(data);
}

export async function readSnapshot(year: number): Promise<YearSnapshot | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("get_year_snapshot", {
    p_year: year,
  });
  if (error) throw error;
  return parseYearSnapshot(data, year);
}

export async function submitToFunction(
  name: string,
  payload: Record<string, unknown>,
  token: string,
) {
  if (!supabase) throw new Error("Connect Supabase first to send a rating.");
  const { data, error } = await supabase.functions.invoke(name, {
    body: { ...payload, turnstileToken: token },
  });
  if (error) {
    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === "function") {
      try {
        const response = (await context.json()) as { error?: string };
        if (response.error) throw new Error(response.error);
      } catch (detail) {
        if (
          detail instanceof Error &&
          detail.message !== "Unexpected end of JSON input"
        )
          throw detail;
      }
    }
    throw error;
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
