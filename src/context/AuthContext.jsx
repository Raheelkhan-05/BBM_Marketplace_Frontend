import { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import { supabase } from "../utils/supabaseClient.js";
import { fetchMe } from "../utils/api.js";
import posthog from "../lib/posthog.js";
import { readImpersonation, saveImpersonation, leaveImpersonation } from "../utils/impersonation.js";

const AuthContext = createContext(null);
const DEV_TOKEN_KEY = "bbm_dev_bypass_token";
const AUTH_TOKEN_KEY = "bbm_auth_token";
const ROLE_HINT_KEY = "bbm_role_hint";

// ---- Role hint -------------------------------------------------------------
// A tiny, token-keyed flag ("is this session a salesperson?") written whenever the
// profile loads. It is ONLY used for routing, so a salesperson is sent to /sales on
// the very first render, without waiting for /auth/me and without ever painting Home.
// It is not a cached profile; the real profile is always fetched fresh.
const hintKey = (token) => (token ? String(token).slice(-24) : null);

function readSalesHint(token) {
  if (!token) return null;
  try {
    const raw = localStorage.getItem(ROLE_HINT_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    return c?.k === hintKey(token) ? !!c.s : null;
  } catch { return null; }
}
function readTasksHint(token) {
  try {
    const c = JSON.parse(localStorage.getItem(ROLE_HINT_KEY));
    return !!token && c?.k === hintKey(token) && !!c.t;
  } catch { return false; }
}
function writeSalesHint(token, isSales, isTasks) {
  try { localStorage.setItem(ROLE_HINT_KEY, JSON.stringify({ k: hintKey(token), s: !!isSales, t: !!isTasks })); } catch { /* private mode */ }
}
function clearSalesHint() {
  try { localStorage.removeItem(ROLE_HINT_KEY); } catch { /* private mode */ }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Reads whichever session token is stored, synchronously, so "is this person
// logged in" is known on the first render.
// An admin "act as user" session (sessionStorage, this tab only) always wins.
function readStoredSession() {
  if (typeof window === "undefined") return null;
  const imp = readImpersonation();
  if (imp) return { access_token: imp.token, impersonating: true };
  const authToken = localStorage.getItem(AUTH_TOKEN_KEY);
  if (authToken) return { access_token: authToken };
  const devToken = localStorage.getItem(DEV_TOKEN_KEY);
  if (devToken) return { access_token: devToken, dev_bypass: true };
  return null;
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readStoredSession);
  const [profile, setProfile] = useState(null);
  // true / false / null (unknown) — see the role hint notes above.
  const [salesHint, setSalesHint] = useState(() => readSalesHint(readStoredSession()?.access_token));
  const [impersonation, setImpersonation] = useState(() => readImpersonation()?.meta ?? null);
  const identifiedUserIdRef = useRef(null);

  const [profileLoading, setProfileLoading] = useState(!!session);

  const resyncRef = useRef(new Set());

  const registerResyncHandler = useCallback((callback) => {
    resyncRef.current.add(callback);
    return () => resyncRef.current.delete(callback);
  }, []);

  const runResync = useCallback(() => {
    resyncRef.current.forEach((cb) => {
      try { cb(); } catch (e) { console.error("[AuthContext] resync handler threw:", e); }
    });
  }, []);

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible") runResync();
    }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [runResync]);

  // Loads /auth/me and RETURNS the profile (or null), so callers such as the login page
  // can route on the result immediately.
  //
  // Only a *definitive* 401 ends the session (and is re-confirmed once first).
  // Network failures, timeouts and 5xx never log anyone out and never wipe a
  // profile that is already loaded.
  const loadProfile = useCallback(async (token, attempt = 0) => {
    if (!token) {
      setProfile(null);
      return null;
    }
    try {
      const res = await fetchMe(token);
      if (res?.success) {
        const next = {
          ...res.profile,
          seller_status: res.seller_status,
          businessProfile: res.businessProfile,
          shop_slug: res.businessProfile?.shop_slug ?? res.shop_slug ?? null,
          notificationChannel: res.notificationChannel,
          // TEAM: null for a solo company; { id, role, isAdmin, actorId } when the account has a team.
          team: res.team ?? null,
        };
        setProfile(next);
        const isSales = next.team?.role === "salesperson";
        writeSalesHint(token, isSales, next.team?.role === "custom");
        setSalesHint(isSales);
        return next;
      }
      if (res?.status === 401) {
        // Confirm once before ending the session, in case of a one-off server hiccup.
        if (attempt < 1) {
          await sleep(600);
          return loadProfile(token, attempt + 1);
        }
        if (readImpersonation()?.token === token) { leaveImpersonation("/home"); return null; }
        await clearSession();
        return null;
      }
    } catch {
      /* fall through to retry */
    }
    if (attempt < 3) {
      await sleep(500 * (attempt + 1));
      return loadProfile(token, attempt + 1);
    }
    // Out of retries (offline / server down): keep the session and any profile already loaded.
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearSession = useCallback(async () => {
    if (readImpersonation()) { leaveImpersonation("/home"); return; }
    posthog?.reset();
    identifiedUserIdRef.current = null;
    localStorage.removeItem(DEV_TOKEN_KEY);
    localStorage.removeItem(AUTH_TOKEN_KEY);
    clearSalesHint();
    setSalesHint(null);
    setSession(null);
    setProfile(null);
    await supabase.auth.signOut().catch(() => { });
  }, []);

  const signOut = useCallback(async () => {
    if (readImpersonation()) { leaveImpersonation("/home"); return; }
    posthog?.reset();
    identifiedUserIdRef.current = null;
    localStorage.removeItem(DEV_TOKEN_KEY);
    localStorage.removeItem(AUTH_TOKEN_KEY);
    clearSalesHint();
    setSalesHint(null);
    await supabase.auth.signOut().catch(() => { });
    setSession(null);
    setProfile(null);
  }, []);

  const setDevSession = useCallback((token) => {
    localStorage.setItem(DEV_TOKEN_KEY, token);
    localStorage.setItem(AUTH_TOKEN_KEY, token);
    setSession({ access_token: token, dev_bypass: true });
    return loadProfile(token);
  }, [loadProfile]);

  // After OTP verify / onboarding / joining a team. Resolves WITH the loaded profile
  // (null if it couldn't be loaded), so the caller can pick the right destination.
  const setAuthSession = useCallback((token) => {
    localStorage.setItem(AUTH_TOKEN_KEY, token);
    setSession({ access_token: token });
    return loadProfile(token);
  }, [loadProfile]);

  const startImpersonation = useCallback((token, meta) => {
    saveImpersonation(token, meta);
    setImpersonation(meta);
    setProfile(null);
    setSalesHint(null);
    setSession({ access_token: token, impersonating: true });
    return loadProfile(token);
  }, [loadProfile]);

  useEffect(() => {
    if (impersonation) return;
    const distinctId = profile?.id ? String(profile.id) : null;

    if (!distinctId) {
      if (identifiedUserIdRef.current) {
        posthog?.reset();
        identifiedUserIdRef.current = null;
      }
      return;
    }

    if (identifiedUserIdRef.current === distinctId) return;
    if (identifiedUserIdRef.current) posthog?.reset();

    posthog?.identify(distinctId, {
      ...(profile.email ? { email: profile.email } : {}),
      ...(profile.team?.role ? { role: profile.team.role } : {}),
    });
    identifiedUserIdRef.current = distinctId;
  }, [profile, impersonation]);

  useEffect(() => {
    let mounted = true;

    async function init() {
      if (session?.access_token) {
        await loadProfile(session.access_token);
      }
      if (mounted) setProfileLoading(false);
    }
    init();

    // Login here is our own OTP JWT, not Supabase auth. A background Supabase event must
    // never replace that token (a Supabase token fails our JWT check and looks like an
    // "expired session"). Only accept a Supabase session if we hold no custom token at all.
    const { data: sub } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (event === "INITIAL_SESSION") return;
      if (readImpersonation()) return;
      if (localStorage.getItem(AUTH_TOKEN_KEY) || localStorage.getItem(DEV_TOKEN_KEY)) return;
      if (newSession?.access_token) {
        localStorage.setItem(AUTH_TOKEN_KEY, newSession.access_token);
        setSession(newSession);
        loadProfile(newSession.access_token);
      } else {
        setSession(null);
        setProfile(null);
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Slow / offline start: if we hold a token but the profile never loaded, try again
  // as soon as the device is back online or the tab becomes visible. No logout involved.
  useEffect(() => {
    if (!session?.access_token || profile) return;
    const retry = () => {
      if (document.visibilityState === "visible") loadProfile(session.access_token);
    };
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [session, profile, loadProfile]);

  const isLoggedIn = !!session?.access_token;
  // Real profile wins; until it arrives, fall back to the hint so routing is instant.
  const isSalesperson = profile ? profile.team?.role === "salesperson" : salesHint === true;
  const isTasksOnly = profile ? profile.team?.role === "custom" : readTasksHint(session?.access_token);
  // Do we know enough about the role to render a marketplace page safely?
  const roleResolved = !session?.access_token || !!profile || salesHint !== null || !profileLoading;

  return (
    <AuthContext.Provider
      value={{
        session,
        token: session?.access_token,
        profile,
        initializing: profileLoading,
        isLoggedIn,
        isTasksOnly,
        effectiveLoggedIn: isLoggedIn,
        isImpersonating: !!impersonation,
        impersonation,
        startImpersonation,
        // TEAM
        isTeamMember: !!profile?.team && !profile.team.isAdmin,
        isSalesperson,
        roleResolved,
        isTeamAdmin: !profile?.team || !!profile.team.isAdmin,
        signOut,
        clearSession,
        setDevSession,
        setAuthSession,
        registerResyncHandler,
        refreshProfile: () => loadProfile(session?.access_token),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}