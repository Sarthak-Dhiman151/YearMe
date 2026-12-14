import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(
  url && key && !url.includes("YOUR_") && !key.includes("YOUR_"),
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
export const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as
  string | undefined;

export type YearOverview = {
  year: number;
  avg_score: number | null;
  vote_count: number | null;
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
  vote_count: number | null;
  my_vote: number | null;
  monthly: {
    month: number;
    avg_score: number | null;
    vote_count: number | null;
    my_vote: number | null;
  }[];
  comments: YearComment[];
  has_voted: boolean;
  has_commented: boolean;
};

export async function ensureAnonymousSession() {
  if (!supabase) return null;
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session) return session;
  const { data, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  return data.session;
}

export async function readOverview(): Promise<YearOverview[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("get_year_overview");
  if (error) throw error;
  return (data ?? []) as YearOverview[];
}

export async function readSnapshot(year: number): Promise<YearSnapshot | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("get_year_snapshot", {
    p_year: year,
  });
  if (error) throw error;
  return data as YearSnapshot;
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
