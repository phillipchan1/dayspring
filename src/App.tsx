import { useEffect, useState } from 'react'
import { useSession } from './hooks/useSession'
import { useSettings } from './hooks/useSettings'
import { useSettingsSync } from './hooks/useSettingsSync'
import { useResolvedTheme } from './hooks/useResolvedTheme'
import { isLightTheme } from './lib/resolveTheme'
import { useSubscription } from './hooks/useSubscription'
import { applyEditorFace } from './lib/settings'
import { SignIn } from './components/SignIn'
import { JournalScreen } from './features/journal/JournalScreen'
import { UpdateToast } from './components/UpdateToast'
import { MediaNotice } from './components/MediaNotice'
import { FeedbackWidget } from './components/FeedbackWidget'
import { ErrorBoundary } from './components/ErrorBoundary'
import { AppNavigationProvider, useAppNavigation } from './context/AppNavigation'
import { GuestModeProvider } from './context/GuestMode'
import { WelcomeProvider } from './features/welcome/WelcomeProvider'
import { PaywallScreen } from './features/paywall/PaywallScreen'
import { LockedScreen } from './features/paywall/LockedScreen'
import { TrialWelcome } from './features/paywall/TrialWelcome'
import { TrialBanner } from './features/paywall/TrialBanner'
import { OnboardingFlow } from './features/onboarding/OnboardingFlow'
import { FirstLight } from './features/firstlight/FirstLight'
import { AppLockGate } from './features/applock/AppLockGate'
import { ONBOARDING_REQUIRE_CARD } from './features/onboarding/flags'
import { shouldHoldForProfile, trialDaysRemaining } from './lib/subscription'
import { APP_GRANTED_DISPLAY_CAP } from './features/paywall/valueCopy'
import { ensureProfile } from './lib/onboarding'
import {
  fenceCacheToOwner,
  purgeOnSignOut,
  readCacheOwner,
  scrubAccountRowsFromGuestCache,
} from './lib/localData'
import { getOrCreateGuestOwnerId } from './lib/guestOwner'
import { registerEntryDerive } from './lib/entryDerive'
import { maybeBackfillOnLoad } from './lib/processingClient'
import { SurfaceLoader } from './components/SurfaceLoader'
import { initApplePurchases, isAppleIapAvailable } from './lib/appleIap'
import { isMobileTauri } from './lib/platform'
import { syncNativeAppearance } from './lib/windowChrome'
import { track } from './lib/analytics'
import { setLocalOnlySync } from './lib/repo'
import { leftAccount, restartClaimed } from './lib/accountLeave'
import { readLastAuthProvider } from './lib/lastAuthProvider'
import { SignedOutNotice } from './features/journal/SignedOutNotice'

// localStorage key used by useHasSeenWelcome — set before WelcomeProvider
// mounts so the first-run flow is suppressed for users coming through checkout.
const LS_WELCOME_KEY = 'dayspring.has_seen_welcome'

export function App() {
  const { session, loading } = useSession()

  // Leaving an account restarts the app — see lib/accountLeave.ts. `account`
  // is the last account this run was signed in as; once the session is no
  // longer that account, nothing more is rendered from it and nothing new is
  // mounted over its cache.
  const userId = session?.user.id ?? null
  const [account, setAccount] = useState<string | null>(userId)
  const left = leftAccount(account, userId)
  if (!left && account !== userId) setAccount(userId)
  useEffect(() => {
    if (!left) return
    // Account deletion scrubs more (flags too) and reloads itself.
    if (restartClaimed()) return
    void (async () => {
      try {
        await purgeOnSignOut()
      } catch {
        /* the boot fence scrubs again after the reload */
      }
      window.location.reload()
    })()
  }, [left])

  const { settings } = useSettings()
  const resolvedTheme = useResolvedTheme(settings)

  useEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-theme', resolvedTheme)
    // Family attribute: the single hook light-vs-dark chrome keys off of, so
    // every light palette gets light treatment (and vice versa) without each
    // surface needing to know the specific theme id.
    root.setAttribute('data-appearance', isLightTheme(resolvedTheme) ? 'light' : 'dark')
    root.style.colorScheme = isLightTheme(resolvedTheme) ? 'light' : 'dark'
    // Mobile status-bar / PWA chrome tracks the resolved surface color.
    const themeColor = getComputedStyle(root).getPropertyValue('--bg-elevated').trim()
    if (themeColor) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor)
    // The OS's own chrome in the same voice: the Mac window's appearance; on
    // iOS the status bar, keyboard, selection handles and pre-paint ground.
    syncNativeAppearance(isLightTheme(resolvedTheme) ? 'light' : 'dark', settings.appearance === 'auto')
    // The reader's own numbers go into the *base* vars; themes.css multiplies
    // them by the voice's --font-scale / --line-height-scale. A voice adjusts
    // the slider's value rather than overruling it, so 24px stays 24px in Dawn
    // and lands near 17px in Plainsong, where a mono face at 24px pushed the
    // writing line off a phone screen (usePracticeInsertion.ts:322-329).
    root.style.setProperty('--editor-font-size-base', `${settings.fontSize}px`)
    root.style.setProperty('--editor-line-height-base', String(settings.lineHeight))
    root.style.setProperty('--editor-max-width', `${settings.maxWidth}rem`)
    // The face, and a hand-picked face's own scale. See applyEditorFace.
    applyEditorFace(root, settings)
  }, [
    resolvedTheme,
    settings.appearance,
    settings.fontSize,
    settings.lineHeight,
    settings.maxWidth,
    settings.editorFont,
    settings.editorFontAuto,
    settings.editorFontExtra,
    settings.voice,
  ])

  // UpdateToast sits above every auth branch so a signed-out, guest, locked,
  // paywalled, or loading app still hears about a newer build. The poll itself
  // starts at boot in main.tsx; this is only the prompt.
  const toast = <UpdateToast />
  // The line that says why a video was not kept: a clip can be dropped onto any
  // editor, so it sits beside the update toast, above every branch.
  const notice = <MediaNotice />

  if (loading) {
    return <><div className="app-shell"><SurfaceLoader /></div>{toast}{notice}</>
  }

  if (left) {
    return <><div className="app-shell"><SurfaceLoader /></div>{toast}{notice}</>
  }

  if (!session) {
    // Guideline 5.1.1(v): writing is not account-based. Cold launch without a
    // session reaches the journal on this device. Sign-in is asked only for
    // sync, backup, subscribe, restore, and the server-backed surfaces.
    return (
      <>
        <AppNavigationProvider>
          <GuestApp />
        </AppNavigationProvider>
        {toast}
        {notice}
      </>
    )
  }

  // The optional app lock. Above AuthenticatedApp on purpose: it needs the owner
  // id to know whose PIN to ask for, the theme effect above has already run so it
  // paints in the user's palette, and sitting here means onboarding, the paywall
  // and billing are behind it too — not just the editor. It renders the lock
  // screen INSTEAD of its children, so JournalScreen never mounts and never
  // reads the cache while the lock is up.
  return (
    <>
      <AppLockGate ownerId={session.user.id}>
        <AppNavigationProvider>
          <AuthenticatedApp userEmail={session.user.email ?? ''} ownerId={session.user.id} />
        </AppNavigationProvider>
      </AppLockGate>
      {toast}
      {notice}
    </>
  )
}

/**
 * Local-only journal. No paywall, no LockedScreen, no onboarding, no profile
 * fetch. The guest owner id is device-stable and prefixed so fencing a later
 * sign-in claims this cache instead of mixing it with another account.
 */
function GuestApp() {
  const [initReady, setInitReady] = useState(false)
  const [signInOpen, setSignInOpen] = useState(false)
  const ownerId = getOrCreateGuestOwnerId()
  // This device has signed in before, so this guest is almost certainly its
  // owner, signed out — say so (SignedOutNotice.tsx).
  const [hadAccount] = useState(() => readLastAuthProvider() !== null)
  const [noticeDismissed, setNoticeDismissed] = useState(false)

  useEffect(() => {
    let alive = true
    registerEntryDerive()
    setLocalOnlySync(true)
    try {
      localStorage.setItem(LS_WELCOME_KEY, 'true')
    } catch {
      /* ignore */
    }
    void (async () => {
      try {
        await fenceCacheToOwner(ownerId)
        // An account's pages have no business in a guest's cache, whatever
        // the owner marker says — see scrubAccountRowsFromGuestCache.
        await scrubAccountRowsFromGuestCache()
      } catch {
        /* idb unavailable — proceed */
      }
      if (alive) setInitReady(true)
    })()
    return () => {
      alive = false
      setLocalOnlySync(false)
    }
  }, [ownerId])

  if (!initReady) {
    return (
      <div className="app-shell">
        <SurfaceLoader />
      </div>
    )
  }

  return (
    <GuestModeProvider requestSignIn={() => setSignInOpen(true)}>
      <WelcomeProvider>
        {hadAccount && !noticeDismissed && !signInOpen && (
          <SignedOutNotice
            onSignIn={() => setSignInOpen(true)}
            onDismiss={() => setNoticeDismissed(true)}
          />
        )}
        <SurfaceErrorBoundary>
          <JournalScreen userEmail="" featureFlags={[]} />
        </SurfaceErrorBoundary>
        {signInOpen && (
          <SignIn
            onDismiss={() => setSignInOpen(false)}
            reason="account"
          />
        )}
      </WelcomeProvider>
    </GuestModeProvider>
  )
}

// Three-state machine for post-checkout flow.
// 'idle'    → normal app
// 'waiting' → just returned from Stripe, polling for webhook to fire
// 'ready'   → webhook confirmed, show "You're in!" screen
// 'stalled' → paid, but the webhook hasn't landed within ~30s. Never leave this
//             one as a silent spinner: the user's card has been charged.
type CheckoutState = 'idle' | 'waiting' | 'ready' | 'stalled'

function AuthenticatedApp({ userEmail, ownerId }: { userEmail: string; ownerId: string }) {
  useSettingsSync() // pull remote settings on login, push changes on edit
  const { subscription, entitled, featureFlags, loading, unreachable, refetch } = useSubscription()

  // Initialize the account once on entry. initReady only gates on the privacy
  // fence (fast for a returning user — no network) so a cached entitlement can
  // paint the journal immediately. ensureProfile — which grants the 14-day
  // reverse trial for a brand-new user and is otherwise an idempotent no-op —
  // plus a refetch must finish before we show paywall/locked/onboarding.
  // The first profile select can return an empty row; treating that as "no
  // plan" flashed the subscribe screen at paying users on login.
  //
  // When the cache already belongs to this account the fence is a no-op, so
  // skip the loader frame entirely. The journal then mounts in this very
  // commit, and child effects run before ours — so the sync hooks the effect
  // below sets up are set here first (both idempotent).
  const [initReady, setInitReady] = useState(() => {
    if (readCacheOwner() !== ownerId) return false
    registerEntryDerive()
    setLocalOnlySync(false)
    return true
  })
  const [profileReady, setProfileReady] = useState(false)
  useEffect(() => {
    let alive = true
    // Before anything can flush: `derive` ops drain as no-ops without this.
    registerEntryDerive()
    setLocalOnlySync(false)
    void (async () => {
      // Privacy fence FIRST — scrub any other owner's cached content before the
      // journal (and its sync) ever reads the cache. A prior guest journal on
      // this device is claimed (not purged) — see planFence.
      try {
        await fenceCacheToOwner(ownerId)
      } catch { /* idb unavailable — proceed */ }
      if (!alive) return
      setInitReady(true)

      void (async () => {
        try {
          await ensureProfile()
        } catch { /* offline / not-yet-migrated — fall through to refetch */ }
        if (!alive) return
        await refetch()
        if (alive) setProfileReady(true)
      })()

      // Catch-up backfill for accounts with history but no processing yet.
      void maybeBackfillOnLoad()

      // StoreKit out-of-band updates (Ask to Buy, renewals) → re-verify + refetch.
      if (isAppleIapAvailable()) {
        void initApplePurchases(() => {
          if (alive) void refetch()
        })
      }
    })()
    return () => { alive = false }
  }, [refetch, ownerId])

  const [bannerDismissed, setBannerDismissed] = useState(false)

  const [checkoutState, setCheckoutState] = useState<CheckoutState>(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('checkout') === 'success') {
      // Clean the URL immediately so a refresh doesn't re-trigger.
      window.history.replaceState({}, '', window.location.pathname)
      return 'waiting'
    }
    return 'idle'
  })

  // Poll after checkout until the Stripe webhook updates the subscription.
  useEffect(() => {
    if (checkoutState !== 'waiting') return
    if (loading) return

    if (subscription && subscription.plan !== 'none') {
      setCheckoutState('ready')
      return
    }

    // Webhook not yet fired — poll every 2s, then stop and SAY SO. Silently
    // clearing the interval left "Setting up your account…" on screen forever
    // for anyone whose webhook was slow or failed: they had paid, and the app
    // gave them a spinner with no way out.
    let attempts = 0
    const id = setInterval(() => {
      attempts++
      if (attempts > 15) {
        clearInterval(id)
        track('entitlement_stalled')
        setCheckoutState('stalled')
        return
      }
      void refetch()
    }, 2000)

    return () => clearInterval(id)
  }, [checkoutState, loading, subscription?.plan, refetch])

  function handleTrialWelcomeDismiss() {
    // Mark welcome seen before WelcomeProvider mounts, so the first-run
    // flow is suppressed — TrialWelcome already served that purpose.
    try { localStorage.setItem(LS_WELCOME_KEY, 'true') } catch { /* ignore */ }
    setCheckoutState('idle')
  }

  if (loading || !initReady || shouldHoldForProfile(entitled, profileReady)) {
    return <div className="app-shell"><SurfaceLoader /></div>
  }

  // We have never managed to read this account's plan. Do not fall through to
  // the paywall — telling a paying subscriber their trial ended because their
  // wifi dropped is a lie, and every button on that screen would fail too.
  if (unreachable && !subscription?.onboarded_at) {
    return (
      <div className="center-screen" style={{ flexDirection: 'column', gap: '1rem' }}>
        <p style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', color: 'var(--text-dim)', fontSize: '1rem', textAlign: 'center', maxWidth: '26rem' }}>
          We couldn’t reach your account. Your journal is safe — this is just the
          connection.
        </p>
        <button className="btn" onClick={() => void refetch()}>
          Try again
        </button>
      </div>
    )
  }

  // Waiting for the Stripe webhook — subscription hasn't updated yet.
  if (checkoutState === 'waiting') {
    return (
      <div className="center-screen">
        <p style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', color: 'var(--text-dim)', fontSize: '1rem' }}>
          Setting up your account…
        </p>
      </div>
    )
  }

  // Paid, but the webhook is late. They have been charged, so this must offer a
  // way forward rather than spinning: Stripe replays failed webhooks, and the
  // refresh below picks it up the moment it lands.
  if (checkoutState === 'stalled' && !entitled) {
    return (
      <div className="center-screen" style={{ flexDirection: 'column', gap: '1rem', padding: '1.5rem' }}>
        <p style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', color: 'var(--text-dim)', fontSize: '1rem', textAlign: 'center', maxWidth: '28rem' }}>
          Your payment went through, but we’re still hearing back from Stripe. This
          usually clears within a minute or two — nothing was lost.
        </p>
        <button className="btn" onClick={() => void refetch()}>
          Check again
        </button>
        <button className="btn btn--ghost" onClick={() => setCheckoutState('idle')}>
          Continue anyway
        </button>
      </div>
    )
  }

  // ONBOARDING_REQUIRE_CARD (card-first) only: a brand-new account with no plan
  // sees the trial/Checkout step BEFORE Welcome. In the default app-managed model
  // ensureProfile() has already granted the trial, so plan is never 'none' here.
  // Never enable card-first on iOS — App Store requires StoreKit IAP.
  if (
    ONBOARDING_REQUIRE_CARD &&
    !isMobileTauri() &&
    (!subscription || subscription.plan === 'none')
  ) {
    return <PaywallScreen onPurchased={refetch} />
  }

  // First-run: route into the welcome / import flow ahead of the editor,
  // regardless of entry count. Completing either path (or "Skip for now") stamps
  // onboarded_at, so it never reappears. Nothing here gates on entitlement — the
  // whole flow runs inside the already-active trial. The localStorage flag is a
  // belt-and-braces guard so an offline existing user is never misrouted here.
  const onboarded =
    subscription?.onboarded_at != null || hasLocalWelcomeFlag()
  if (!onboarded) {
    return <OnboardingFlow onFinish={refetch} />
  }

  // Entitled but trial/payment lapsed — show locked screen.
  if (!entitled || !subscription) {
    return (
      <LockedScreen
        plan={subscription?.plan ?? 'none'}
        subscription={subscription}
        canExtend={
          subscription?.plan === 'trialing' && !subscription.featureFlags.includes('trial_extended')
        }
        userEmail={userEmail}
        onRefetch={refetch}
      />
    )
  }

  // Post-checkout celebration — shown once after returning from Stripe.
  if (checkoutState === 'ready') {
    const variant = subscription.plan === 'trialing' ? 'trial' : 'resubscribed'
    return <TrialWelcome variant={variant} onDismiss={handleTrialWelcomeDismiss} />
  }

  // Full app — WelcomeProvider only mounts once the user is entitled. The trial
  // banner appears ONLY here (never during onboarding), dismissible per session.
  // A leftover year-long trial_ends_at must not paint "359 days remaining".
  const showTrialBanner =
    subscription.plan === 'trialing' &&
    !bannerDismissed &&
    trialDaysRemaining(subscription) <= APP_GRANTED_DISPLAY_CAP
  return (
    <WelcomeProvider>
      {showTrialBanner && (
        <TrialBanner
          subscription={subscription}
          onDismiss={() => setBannerDismissed(true)}
          onPurchased={refetch}
        />
      )}
      <SurfaceErrorBoundary>
        <JournalScreen userEmail={userEmail} featureFlags={featureFlags} />
      </SurfaceErrorBoundary>
      {/* Mounted only here — never over onboarding, the paywall or the locked
          screen. Decides once, at mount, so it can never open mid-session
          (PRINCIPLE 3). Renders nothing when there is nothing to announce. */}
      <FirstLight />
      <FeedbackWidget featureFlags={featureFlags} />
    </WelcomeProvider>
  )
}

/**
 * Thin wrapper so the ErrorBoundary can call useAppNavigation (class components
 * can't use hooks directly). On "Go Home" it navigates back to the journal
 * surface without a full page reload, preserving any outbox state.
 */
function SurfaceErrorBoundary({ children }: { children: React.ReactNode }) {
  const { state, go } = useAppNavigation()
  const goHome = () =>
    go(
      {
        surface: 'journal',
        entryId: null,
        settings: null,
        help: false,
        scriptureBook: null,
        scriptureVerse: null,
        entryReturn: null,
        ascentAltitude: 0,
        ascentOffset: 0,
        ascentSeat: null,
        ascentDrill: null,
      },
      { replace: true },
    )
  return (
    <ErrorBoundary variant="surface" surface={state.surface} onGoHome={goHome}>
      {children}
    </ErrorBoundary>
  )
}

/** True when this device has already recorded the first-run flow as seen. */
function hasLocalWelcomeFlag(): boolean {
  try {
    return localStorage.getItem(LS_WELCOME_KEY) === 'true'
  } catch {
    return false
  }
}
