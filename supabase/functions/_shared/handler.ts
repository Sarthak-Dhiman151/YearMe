import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

type Action = "submit-vote" | "submit-comment" | "comment-action";
type JsonBody = Record<string, unknown> & { turnstileToken?: unknown };
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

function cleanText(value: unknown, max: number) {
  return typeof value === "string" && value.length <= max ? value.trim() : "";
}
function isInt(value: unknown, low: number, high: number): value is number {
  return (
    Number.isInteger(value) && Number(value) >= low && Number(value) <= high
  );
}
function profanity(value: string) {
  const normalized = value
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^a-z0-9]+/g, " ");
  return /(^| )(fuck|shit|bitch|asshole|cunt|motherfucker)( |$)/.test(
    normalized,
  );
}
function uuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}
function ipFromRequest(request: Request) {
  // Only held in memory for HMAC calculation; it is never returned, logged, or persisted.
  const raw =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  return raw.slice(0, 128);
}
async function fingerprint(request: Request) {
  const secret = Deno.env.get("RATE_LIMIT_HMAC_SECRET");
  if (!secret) throw new Error("Server rate-limit secret is not configured.");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(ipFromRequest(request)),
  );
  return Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function validateTurnstile(token: string) {
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret)
    return { ok: false, error: "Turnstile is not configured on the server." };
  const response = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      // Deliberately omit remoteip: the visitor IP is not sent on to another service.
      body: new URLSearchParams({ secret, response: token }),
    },
  );
  if (!response.ok)
    return {
      ok: false,
      error: "Could not verify the security check. Please try again.",
    };
  const result = (await response.json()) as {
    success?: boolean;
    hostname?: string;
  };
  if (!result.success)
    return {
      ok: false,
      error: "Security check expired or failed. Please try again.",
    };
  const allowed = (Deno.env.get("TURNSTILE_ALLOWED_HOSTNAMES") ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  const hostname = (result.hostname ?? "").toLowerCase();
  if (allowed.length === 0)
    return {
      ok: false,
      error: "Turnstile hostname allowlist is not configured on the server.",
    };
  if (!allowed.includes(hostname))
    return {
      ok: false,
      error: "This site is not allowed to submit from this hostname.",
    };
  return { ok: true, error: "" };
}

function createAdmin(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key)
    throw new Error("Supabase Edge Function secrets are missing.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function handle(request: Request, action: Action) {
  if (request.method === "OPTIONS")
    return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST")
    return json({ error: "Method not allowed." }, 405);
  let body: JsonBody;
  try {
    body = (await request.json()) as JsonBody;
  } catch {
    return json({ error: "Invalid JSON request." }, 400);
  }
  const token = cleanText(body.turnstileToken, 4096);
  if (!token) return json({ error: "Complete the security check first." }, 400);

  const authHeader = request.headers.get("Authorization") ?? "";
  const jwt = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!jwt) return json({ error: "Anonymous sign-in is required." }, 401);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey)
    return json(
      { error: "Supabase Edge Function environment is incomplete." },
      500,
    );

  try {
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authError } =
      await authClient.auth.getUser(jwt);
    if (authError || !userData.user || userData.user.is_anonymous !== true)
      return json(
        {
          error:
            "Your anonymous session could not be verified. Refresh and try again.",
        },
        401,
      );

    const captcha = await validateTurnstile(token);
    if (!captcha.ok) return json({ error: captcha.error }, 403);

    const admin = createAdmin();
    const ipFingerprint = await fingerprint(request);
    const { data: allowed, error: limitError } = await admin.rpc(
      "consume_rate_limit",
      {
        p_user_id: userData.user.id,
        p_ip_fingerprint: ipFingerprint,
        p_action: action,
      },
    );
    if (limitError) {
      console.error("rate limit check failed", limitError.message);
      return json(
        {
          error:
            "Could not check the submission limit. Please try again shortly.",
        },
        503,
      );
    }
    if (allowed !== true)
      return json(
        {
          error:
            "That’s a lot of activity in a short time. Please pause a moment and try again.",
        },
        429,
      );

    let result;
    if (action === "submit-vote") {
      const year = body.year;
      const score = body.score;
      if (!isInt(year, 1700, 2026) || !isInt(score, 1, 5))
        return json(
          {
            error: "Choose a year from 1700 to 2026 and a score from 1 to 5.",
          },
          400,
        );
      if (body.month === undefined || body.month === null) {
        result = await admin.rpc("insert_year_vote", {
          p_user_id: userData.user.id,
          p_year: year,
          p_score: score,
        });
      } else {
        if (!isInt(body.month, 1, 12))
          return json({ error: "Choose a valid month." }, 400);
        result = await admin.rpc("insert_month_vote", {
          p_user_id: userData.user.id,
          p_year: year,
          p_month: body.month,
          p_score: score,
        });
      }
    } else if (action === "submit-comment") {
      const year = body.year;
      const text = cleanText(body.body, 280);
      if (!isInt(year, 1700, 2026) || text.length < 1)
        return json(
          { error: "Comments must contain 1 to 280 characters." },
          400,
        );
      if (profanity(text))
        return json(
          { error: "Please edit the language in your comment." },
          400,
        );
      result = await admin.rpc("insert_year_comment", {
        p_user_id: userData.user.id,
        p_year: year,
        p_body: text,
      });
    } else {
      const commentId = body.commentId;
      const kind = body.action;
      if (!uuid(commentId) || (kind !== "upvote" && kind !== "report"))
        return json({ error: "Choose a valid comment action." }, 400);
      result = await admin.rpc("insert_comment_action", {
        p_user_id: userData.user.id,
        p_comment_id: commentId,
        p_action: kind,
      });
    }
    if (result.error) {
      if (result.error.code === "23505")
        return json(
          {
            error:
              action === "submit-comment"
                ? "You have already left a note for this year."
                : "This account has already submitted that item.",
          },
          409,
        );
      if (result.error.message.includes("Future months"))
        return json({ error: "Future months cannot be rated." }, 400);
      if (result.error.message.includes("Rate this year"))
        return json({ error: result.error.message }, 403);
      if (result.error.message.includes("language"))
        return json({ error: result.error.message }, 400);
      console.error(
        "submission failed",
        result.error.code,
        result.error.message,
      );
      return json(
        { error: "Your submission could not be saved. Please try again." },
        400,
      );
    }
    return json({ ok: true });
  } catch (error) {
    console.error(
      "edge function error",
      error instanceof Error ? error.message : "unknown",
    );
    return json(
      {
        error:
          error instanceof Error ? error.message : "Unexpected server error.",
      },
      500,
    );
  }
}
