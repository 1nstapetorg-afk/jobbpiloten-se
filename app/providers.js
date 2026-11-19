'use client';

/**
 * Providers wrapper.
 * When Clerk keys are valid → wraps in ClerkProvider + QueryClientProvider.
 * When Clerk keys are invalid → wraps in DemoAuthProvider + QueryClientProvider.
 *
 * DemoAuthProvider provides a React Context that matches Clerk's useUser() shape,
 * so existing page components work without import changes.
 *
 * Also mounts the shadcn/Sonner <Toaster /> so any call to `toast.success(...)`
 * renders the floating toast notification anywhere in the app.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { ThemeProvider } from 'next-themes';
import { Toaster, toast } from '@/components/ui/sonner';
import InstallBanner from '@/components/InstallBanner';
import { BrowserProvider } from '@/lib/browser-store';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { setDemoSessionCookie, hasDemoSessionCookie } from '@/lib/auth-cookie';
import { isClerkConfiguredClient } from '@/lib/clerk-config';
import { LanguageProvider } from '@/components/LanguageProvider';
// Static import (see AuthProvider below). Importing the package is safe even
// in demo mode — we simply never render <ClerkProvider />. The previous
// dynamic `import('@clerk/nextjs')` inside an effect meant Clerk's context
// appeared one paint AFTER children mounted, so <SignIn />/<SignUp /> (which
// render as soon as their own effect resolves) crashed with "useSession can
// only be used within the <ClerkProvider /> component".
import { ClerkProvider, useUser as useClerkUser } from '@clerk/nextjs';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

// ---- Demo Auth Context (mirrors Clerk's useUser) ----
const DemoAuthContext = createContext({
  user: null,
  isLoaded: false,
  isSignedIn: false,
});

export const useDemoUser = () => useContext(DemoAuthContext);

function DemoAuthProvider({ children }) {
  const [state, setState] = useState({ user: null, isLoaded: false, isSignedIn: false });

  useEffect(() => {
    // Check if we have a demo user session (from sign-in form)
    const stored = localStorage.getItem('demoUser');
    if (stored) {
      try {
        const user = JSON.parse(stored);
        // Re-bootstrap the demo auth cookie from localStorage if it's
        // missing. The cookie (30-day TTL, see sign-in page) can be
        // wiped by browser privacy settings, dev tools, or expire on
        // a long gap between sessions — but localStorage is more
        // durable. Without this re-bootstrap, the next API call
        // would 401 (server reads the cookie only) and the dashboard
        // would redirect to /onboarding as if the profile were
        // missing, which looks like "lost my login". The Clerk
        // guard is critical: a Clerk-mode user with stale
        // `localStorage.demoUser` from a previous demo session must
        // NOT have the demo cookie re-bootstrapped — otherwise the
        // server would route them into demo data on top of their
        // real Clerk session. Uses the shared helper from
        // `lib/auth-cookie.js` so the TTL / SameSite / conditional
        // Secure flag stay in lock-step with the sign-in and
        // onboarding pages.
        if (!isClerkConfiguredClient() && !hasDemoSessionCookie()) {
          setDemoSessionCookie(user.id);
        }
        setState({ user, isLoaded: true, isSignedIn: true });
        return;
      } catch (e) {
        // ignore parse error
      }
    }

    // No demo user — still mark loaded so pages render (they'll redirect to sign-in)
    setState({ user: null, isLoaded: true, isSignedIn: false });
  }, []);

  return (
    <DemoAuthContext.Provider value={state}>
      {children}
    </DemoAuthContext.Provider>
  );
}

// ---- Clerk user bridge ----
// `hooks/useAuth.js` needs Clerk's user during RENDER. It used to call
// `mod.useUser()` from inside a promise callback (a dynamic import in an
// effect), which is an invalid hook call: React throws, the error was
// swallowed, and every Clerk-configured session was reported as SIGNED
// OUT to the client. The dashboard, the user menu and the extension
// auto-connect all read that state.
//
// Fix: call `useUser()` where it is legal — inside a component that only
// renders when <ClerkProvider /> is mounted — and publish the result on a
// context. `useClerkUserState()` then reads plain data, never a hook that
// depends on Clerk's runtime being present.
const ClerkUserContext = createContext({ user: null, isLoaded: false, isSignedIn: false });

export const useClerkUserState = () => useContext(ClerkUserContext);

function ClerkAuthBridge({ children }) {
  const { user, isLoaded, isSignedIn } = useClerkUser();
  const value = useMemo(
    () => ({ user: user || null, isLoaded: !!isLoaded, isSignedIn: !!isSignedIn }),
    [user, isLoaded, isSignedIn],
  );
  return <ClerkUserContext.Provider value={value}>{children}</ClerkUserContext.Provider>;
}

// ---- Clerk / demo auth wrapper ----
// `isClerkConfiguredClient()` reads NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, which
// Next.js inlines at build time — so this resolves to the SAME value on the
// server render and on the client. That lets us decide synchronously, which
// matters: a deferred decision left <ClerkProvider /> unmounted while
// <SignIn />/<SignUp /> were already rendering, throwing "useSession can only
// be used within the <ClerkProvider /> component".
const CLERK_CONFIGURED = isClerkConfiguredClient();

function ClerkAwareProvider({ children }) {
  if (CLERK_CONFIGURED) {
    return (
      <QueryClientProvider client={queryClient}>
        <ClerkProvider
          publishableKey={process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY}
          signInUrl={process.env.NEXT_PUBLIC_CLERK_SIGN_IN_URL || '/sign-in'}
          signUpUrl={process.env.NEXT_PUBLIC_CLERK_SIGN_UP_URL || '/sign-up'}
          signInFallbackRedirectUrl={process.env.NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL || '/dashboard'}
          signUpFallbackRedirectUrl={process.env.NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL || '/onboarding'}
        >
          <ClerkAuthBridge>{children}</ClerkAuthBridge>
        </ClerkProvider>
      </QueryClientProvider>
    );
  }

  // Clerk not configured — use demo auth
  return (
    <QueryClientProvider client={queryClient}>
      <DemoAuthProvider>{children}</DemoAuthProvider>
    </QueryClientProvider>
  );
}

// ---- Global observability bridge (Round-9 followup closure) ----
// 2026-07-12 — The /extension-auth popup page emits a window-scoped
// CustomEvent('jobbpiloten:tokenMinted', { detail: { source, ts,
// tokenPrefix, firstName } }) on every successful mint. Without a
// consumer the emit is invisible — only /settings showed a new
// connection on the next refresh. This bridge mounts ONE global
// listener that converts the event into a Sonner toast. The detail
// shape is privacy-safe by construction (tokenPrefix ≤ 8 hex chars,
// NO full bearer / email / profile serialised) — see the
// privacy-contract e2e test in tests/e2e/extension-auth-handshake.
//
// Why mount globally in Providers instead of in /settings:
//   • A user watching the dashboard can confirm the handshake
//     completed without navigating to /settings.
//   • Future surfaces (e.g. browser push notifications when the tab
//     is backgrounded) can hook the same event without touching
//     /extension-auth.
//
// SSR-safe: returns null. useEffect is no-op on the server because
// we early-return when typeof window === 'undefined'.
function TokenMintBridge() {
  useEffect(() => {
    if (typeof window === 'undefined') return
    function onTokenMinted(ev) {
      const detail = (ev && ev.detail) || {}
      // Defensive parsing: the popup-side emit is contract-locked by
      // the e2e suite, but a regression that breaks the contract
      // shouldn't throw inside the listener — we degrade to a generic
      // toast instead of white-screening the page.
      const rawFirstName = String(detail.firstName || 'Användare').slice(0, 50)
      const source = detail.source === 'extension-popup-auth' ? 'Popup' : 'Dashboard'
      const prefix = String(detail.tokenPrefix || '').slice(0, 8)
      const desc = prefix
        ? `${rawFirstName} — ansluten via ${source}. Tokenprefix: ${prefix}…`
        : `${rawFirstName} — ansluten via ${source}.`
      toast.success('JobbPiloten-tillägget anslutet ✓', {
        description: desc,
        duration: 4000,
      })
    }
    window.addEventListener('jobbpiloten:tokenMinted', onTokenMinted)
    return () => window.removeEventListener('jobbpiloten:tokenMinted', onTokenMinted)
  }, [])
  return null
}

export function Providers({ children, initialLocale }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
      {/* i18n — LanguageProvider sits ABOVE the auth/query providers so
          every surface (pages, DemoBanner, CookieConsent, toasts) can
          call useI18n(). initialLocale comes from the server layout
          (cookie → Accept-Language → 'sv'), keeping SSR and hydration
          in the same language. */}
      <LanguageProvider initialLocale={initialLocale}>
      {/* Round-94 followup (prefers-reduced-motion audit): MotionConfig
          reducedMotion="user" makes EVERY framer-motion component in the
          tree read the OS prefers-reduced-motion setting and drop
          transform/layout animations (opacity stays). Covers the
          dashboard stat-card stagger, onboarding step slides, settings
          header fades and InteractiveDemo without per-component hooks. */}
      <MotionConfig reducedMotion="user">
      <ClerkAwareProvider>
        {/* Sonner toast portal — renders floating notifications.
            Round-94: bottom-right placement + 8px stack gap. Sonner's
            default motion for bottom-right slides toasts in from the
            right and out to the right after `duration` (4s) or manual
            dismiss. richColors keeps the four types (success / error /
            info / warning) visually distinct with their default icons. */}
        <Toaster richColors position="bottom-right" closeButton gap={8} visibleToasts={4} duration={4000} />
        {/* Round-95 — in-app browser (mobile extension replacement). Mounted
            at the root so session/tab state survives the dashboard →
            /browser navigation when the user taps "Ansök i appen". */}
        <BrowserProvider>
          {children}
        </BrowserProvider>
        {/* Mounted globally so the PWA install prompt can appear on any
            page (landing, dashboard, sign-in, etc.). The component listens
            for `beforeinstallprompt` and only renders when the browser
            signals the site is installable. SSR-safe: returns null until
            the event fires on the client. */}
        <InstallBanner />
        {/* Round-9 observability bridge — converts the popup-side
            CustomEvent into a Sonner toast (visible anywhere in the
            app). Returns null; mounts a single addEventListener. */}
        <TokenMintBridge />
      </ClerkAwareProvider>
      </MotionConfig>
      </LanguageProvider>
    </ThemeProvider>
  );
}