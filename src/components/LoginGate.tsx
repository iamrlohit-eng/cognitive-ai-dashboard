import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Lock,
  LogOut,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { AuthComponent } from '@/components/ui/sign-up';
import {
  exchangeGoogleCode,
  getAuthStatus,
  getGoogleAuthUrl,
  logoutAuth,
  pollGoogleFlow,
  requestPasswordReset,
  resendConfirmationEmail,
  resetPasswordWithToken,
  setMemorySessionToken,
  signInWithEmail,
  signUpWithEmail,
} from '../services/api';
import type { AuthStatus, AuthUser } from '../types';

interface LoginGateProps {
  authUser: AuthUser | null;
  recoveryToken?: string | null;
  initialAuthError?: string | null;
  initialAuthNotice?: string | null;
  onClearRecoveryToken?: () => void;
  onAuthChange: (user: AuthUser | null) => void;
  onUnlock: () => void;
  onBack: () => void;
}

export default function LoginGate({
  authUser,
  recoveryToken = null,
  initialAuthError = null,
  initialAuthNotice = null,
  onClearRecoveryToken,
  onAuthChange,
  onUnlock,
  onBack,
}: LoginGateProps) {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(initialAuthError);
  const [authNotice, setAuthNotice] = useState<string | null>(initialAuthNotice);

  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [acceptedDeletion, setAcceptedDeletion] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const connectingRef = useRef(false);
  const pendingFlowIdRef = useRef<string | null>(null);
  const pendingPollTokenRef = useRef<string | null>(null);
  const prefetchedOAuthRef = useRef<{
    url: string;
    startUrl?: string;
    flowId: string;
    pollToken?: string;
    fetchedAt: number;
  } | null>(null);

  useEffect(() => {
    if (initialAuthError) {
      setAuthError(initialAuthError);
    }
  }, [initialAuthError]);

  useEffect(() => {
    if (initialAuthNotice) {
      setAuthNotice(initialAuthNotice);
    }
  }, [initialAuthNotice]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    const status = await getAuthStatus();
    setAuthStatus(status);
    onAuthChange(status.authenticated ? status.user : null);
    return status;
  }, [onAuthChange]);

  const prefetchGoogleOAuth = useCallback(async () => {
    const res = await getGoogleAuthUrl();
    if (res.ok && res.url && res.flowId) {
      prefetchedOAuthRef.current = {
        url: res.url,
        startUrl: res.startUrl,
        flowId: res.flowId,
        pollToken: res.pollToken,
        fetchedAt: Date.now(),
      };
    }
  }, []);

  useEffect(() => {
    void refreshAuthStatus().then((status) => {
      if (status.configured && !status.authenticated) {
        void prefetchGoogleOAuth();
      }
    });
  }, [refreshAuthStatus, prefetchGoogleOAuth]);

  const handleOAuthPayload = useCallback(
    (payload: {
      type?: string;
      sessionToken?: string;
      code?: string;
      error?: string;
    }) => {
      if (!connectingRef.current) return;

      if (payload?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        try {
          popupRef.current?.close();
        } catch {
          // Ignore cross-origin close restrictions
        }
        popupRef.current = null;
        pendingFlowIdRef.current = null;
        pendingPollTokenRef.current = null;
        connectingRef.current = false;
        setConnecting(false);
        setAuthError(null);
        if (typeof payload.sessionToken === 'string') {
          setMemorySessionToken(payload.sessionToken);
        }
        void refreshAuthStatus();
      } else if (payload?.type === 'OAUTH_PKCE_CODE') {
        stopPolling();
        try {
          popupRef.current?.close();
        } catch {
          // Ignore cross-origin close restrictions
        }
        popupRef.current = null;
        const code = typeof payload.code === 'string' ? payload.code : '';
        const flowId = pendingFlowIdRef.current || '';
        pendingFlowIdRef.current = null;
        pendingPollTokenRef.current = null;

        if (!code || !flowId) {
          connectingRef.current = false;
          setConnecting(false);
          setAuthError('OAuth verification session expired. Please try Google sign-in again.');
          void prefetchGoogleOAuth();
          return;
        }

        void exchangeGoogleCode(code, flowId).then((res) => {
          connectingRef.current = false;
          setConnecting(false);
          if (!res.ok || !res.user) {
            setAuthError(res.error || 'Google authentication failed.');
            void prefetchGoogleOAuth();
            return;
          }
          setAuthError(null);
          onAuthChange(res.user);
        });
      } else if (payload?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        try {
          popupRef.current?.close();
        } catch {
          // Ignore cross-origin close restrictions
        }
        popupRef.current = null;
        pendingFlowIdRef.current = null;
        pendingPollTokenRef.current = null;
        connectingRef.current = false;
        setConnecting(false);
        setAuthError(
          typeof payload.error === 'string'
            ? payload.error
            : 'Google authentication failed.'
        );
        void prefetchGoogleOAuth();
      }
    },
    [onAuthChange, prefetchGoogleOAuth, refreshAuthStatus, stopPolling]
  );

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      handleOAuthPayload(event.data);
    };

    window.addEventListener('message', handleMessage);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('cognitive_ai_oauth');
        bc.onmessage = (event: MessageEvent) => {
          handleOAuthPayload(event.data);
        };
      } catch {
        bc = null;
      }
    }

    return () => {
      window.removeEventListener('message', handleMessage);
      bc?.close();
      stopPolling();
    };
  }, [handleOAuthPayload, stopPolling]);

  const handleGoogleSignIn = async () => {
    if (connectingRef.current) return;
    connectingRef.current = true;
    setAuthError(null);
    setConnecting(true);

    let oauthUrl: string | undefined;
    let startUrl: string | undefined;
    let flowId: string | undefined;
    let pollToken: string | undefined;

    const cached = prefetchedOAuthRef.current;
    if (cached && Date.now() - cached.fetchedAt < 2 * 60 * 1000) {
      oauthUrl = cached.url;
      startUrl = cached.startUrl;
      flowId = cached.flowId;
      pollToken = cached.pollToken;
      prefetchedOAuthRef.current = null;
    } else {
      const result = await getGoogleAuthUrl();
      if (!result.ok || !result.url) {
        connectingRef.current = false;
        setConnecting(false);
        setAuthError(result.error || 'Unable to start Google sign-in.');
        return;
      }
      oauthUrl = result.url;
      startUrl = result.startUrl;
      flowId = result.flowId;
      pollToken = result.pollToken;
    }

    pendingFlowIdRef.current = flowId ?? null;
    pendingPollTokenRef.current = pollToken ?? null;
    if (typeof window !== 'undefined' && flowId) {
      try {
        window.sessionStorage.setItem('sb_pending_flow_id', flowId);
      } catch {
        // Ignore restricted storage in sandboxed iframes
      }
    }

    const popup = window.open(
      startUrl || oauthUrl,
      'supabase_google_oauth',
      'width=540,height=680'
    );
    if (!popup) {
      connectingRef.current = false;
      setConnecting(false);
      pendingFlowIdRef.current = null;
      pendingPollTokenRef.current = null;
      setAuthError(
        'Popups were blocked by your browser. Please allow popups for this site and try again.'
      );
      void prefetchGoogleOAuth();
      return;
    }

    popupRef.current = popup;
    stopPolling();
    let pollInFlight = false;
    pollTimerRef.current = window.setInterval(async () => {
      if (pollInFlight || !connectingRef.current) return;
      pollInFlight = true;
      try {
        const activeFlowId = pendingFlowIdRef.current;
        const activePollToken = pendingPollTokenRef.current;
        if (activeFlowId && activePollToken) {
          const pollRes = await pollGoogleFlow(activeFlowId, activePollToken);
          if (pollRes.completed) {
            stopPolling();
            try {
              popupRef.current?.close();
            } catch {
              // Ignore cross-origin close restrictions
            }
            popupRef.current = null;
            pendingFlowIdRef.current = null;
            pendingPollTokenRef.current = null;
            connectingRef.current = false;
            setConnecting(false);
            if (pollRes.authenticated && pollRes.user) {
              setAuthError(null);
              onAuthChange(pollRes.user);
            } else {
              setAuthError(pollRes.error || 'Google authentication failed.');
              void prefetchGoogleOAuth();
            }
            return;
          }
        }

        if (popup.closed) {
          stopPolling();
          popupRef.current = null;
          pendingFlowIdRef.current = null;
          pendingPollTokenRef.current = null;
          connectingRef.current = false;
          setConnecting(false);
          await refreshAuthStatus();
          void prefetchGoogleOAuth();
        }
      } finally {
        pollInFlight = false;
      }
    }, 750);
  };

  const handleSignOut = async () => {
    await logoutAuth();
    onAuthChange(null);
    setAcceptedTerms(false);
    setAcceptedPrivacy(false);
    setAcceptedDeletion(false);
    await refreshAuthStatus();
    void prefetchGoogleOAuth();
  };

  const callbackUrl =
    authStatus?.redirectUri ||
    (typeof window !== 'undefined'
      ? `${window.location.origin}/auth/callback`
      : '/auth/callback');

  // Render full-page Glassmorphic Auth UI when not yet signed in
  if (!authUser) {
    return (
      <AuthComponent
        brandName="Cognitive AI"
        logo={
          <div className="bg-[#FF6A00] text-white rounded-lg p-1.5 shadow-xs">
            <Shield className="w-4 h-4" />
          </div>
        }
        initialMode={recoveryToken ? 'reset' : 'signin'}
        googleConnecting={connecting}
        externalError={authError}
        externalNotice={authNotice}
        supabaseConfigured={authStatus ? authStatus.configured : true}
        supabaseConfigError={authStatus?.error}
        redirectUri={callbackUrl}
        onBack={onBack}
        onClearExternalError={() => {
          setAuthError(null);
          setAuthNotice(null);
        }}
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={async (email, password) => {
          setAuthError(null);
          const res = await signInWithEmail(email, password);
          if (res.ok && res.user) {
            return { ok: true, user: res.user };
          }
          return {
            ok: false,
            unconfirmed: res.unconfirmed,
            invalidCredentials: res.invalidCredentials,
            error: res.error || 'Sign-in failed.',
          };
        }}
        onEmailSignUp={async (email, password, fullName) => {
          setAuthError(null);
          const res = await signUpWithEmail(email, password, fullName);
          return res;
        }}
        onResendConfirmation={async (email) => {
          setAuthError(null);
          return resendConfirmationEmail(email);
        }}
        onForgotPassword={async (email) => {
          setAuthError(null);
          return requestPasswordReset(email);
        }}
        onResetPassword={async (newPassword) => {
          setAuthError(null);
          if (!recoveryToken) {
            return {
              ok: false,
              error: 'Password recovery token is missing. Request a new reset link.',
            };
          }
          const res = await resetPasswordWithToken(recoveryToken, newPassword);
          if (res.ok) {
            onClearRecoveryToken?.();
          }
          return res;
        }}
        onAuthSuccess={(user) => {
          onAuthChange(user);
        }}
      />
    );
  }

  // Once signed in, complete the 3 zero-retention security policy confirmations
  const allChecked = acceptedTerms && acceptedPrivacy && acceptedDeletion;
  const checkedCount = [
    true,
    acceptedTerms,
    acceptedPrivacy,
    acceptedDeletion,
  ].filter(Boolean).length;

  const checkboxSteps = [
    {
      id: 'gate-terms',
      num: '02',
      label: 'I accept Terms of Service',
      checked: acceptedTerms,
      onChange: setAcceptedTerms,
    },
    {
      id: 'gate-privacy',
      num: '03',
      label: 'I accept Privacy Policy',
      checked: acceptedPrivacy,
      onChange: setAcceptedPrivacy,
    },
    {
      id: 'gate-deletion',
      num: '04',
      label: 'I accept Data will be deleted after session (Volatile Erasure)',
      checked: acceptedDeletion,
      onChange: setAcceptedDeletion,
    },
  ];

  return (
    <div className="relative min-h-screen w-full bg-[#FAFAFA] text-[#050505] flex flex-col justify-between overflow-y-auto">
      <div
        aria-hidden="true"
        className="stitch-dot-grid absolute inset-0 pointer-events-none"
      />

      {/* Top Bar */}
      <header className="relative z-10 h-[56px] border-b border-[#EBEBEB] bg-white/90 backdrop-blur-sm px-4 sm:px-8 flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-[#666666] hover:text-[#050505] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Overview</span>
        </button>
        <span className="font-mono-terminal text-xs font-semibold text-[#666666] tabular-nums">
          GATE PROGRESS: {checkedCount}/4
        </span>
      </header>

      {/* Center Verification Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-xl rounded-[20px] border border-[#EBEBEB] bg-white p-6 sm:p-8 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.08)]">
          <div className="flex items-start gap-3.5 pb-5 mb-6 border-b border-[#EBEBEB]">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                allChecked
                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                  : 'bg-[#FFF7ED] border-[#FED7AA] text-[#FF6A00]'
              }`}
            >
              {allChecked ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#050505]">
                COGNITIVE AI - SECURE ACCESS
              </h1>
              <p className="text-xs sm:text-sm text-[#666666] mt-1">
                Account verified. Accept the zero-retention security policies to
                initialize the workspace.
              </p>
            </div>
          </div>

          <div className="space-y-3 mb-6">
            {/* Step 01: Authenticated User */}
            <div className="p-3.5 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5 min-w-0">
                {authUser.avatarUrl && !avatarLoadError ? (
                  <img
                    src={authUser.avatarUrl}
                    alt={authUser.fullName || authUser.name}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarLoadError(true)}
                    className="w-8 h-8 rounded-full object-cover border border-[#A7F3D0] shrink-0"
                  />
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-[#047857] shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-semibold text-[#050505]">
                    {authUser.fullName || authUser.name}{' '}
                    <span className="text-[11px] font-normal text-[#047857]">
                      ({authUser.provider === 'google' ? 'Google' : 'Email'} Verified)
                    </span>
                  </div>
                  <div className="text-[11px] text-[#047857] font-mono-terminal truncate mt-0.5">
                    {authUser.email}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#A7F3D0] bg-white hover:border-[#047857] text-[11px] font-semibold text-[#047857] transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3 h-3" />
                <span>Sign out</span>
              </button>
            </div>

            {/* Steps 02-04: Compliance Checkboxes */}
            {checkboxSteps.map((step) => (
              <label
                key={step.id}
                htmlFor={step.id}
                className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                  step.checked
                    ? 'border-[#FF6A00] bg-[#FFF7ED] text-[#050505]'
                    : 'border-[#EBEBEB] bg-[#FAFAFA] text-[#262626] hover:border-[#D4D4D4]'
                }`}
              >
                <input
                  id={step.id}
                  type="checkbox"
                  checked={step.checked}
                  onChange={(e) => step.onChange(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#FF6A00] cursor-pointer shrink-0"
                />
                <span className="text-xs sm:text-sm leading-snug font-medium">
                  <span className="font-mono-terminal text-[#888888] mr-2 tabular-nums">
                    {step.num}.
                  </span>
                  {step.label}
                </span>
              </label>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-5 border-t border-[#EBEBEB]">
            <p
              className={`text-xs font-medium ${
                allChecked ? 'text-[#047857]' : 'text-[#B45309]'
              }`}
            >
              {allChecked
                ? 'All security checks satisfied. Ready to launch.'
                : 'Tick all 3 policy checkboxes to unlock workspace.'}
            </p>

            <button
              type="button"
              disabled={!allChecked}
              onClick={onUnlock}
              className={`px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${
                allChecked
                  ? 'stitch-cta-orange text-white cursor-pointer'
                  : 'bg-[#F4F4F5] text-[#A3A3A3] border border-[#E5E5E5] cursor-not-allowed'
              }`}
            >
              Enter Workspace
            </button>
          </div>
        </div>
      </main>

      <footer className="relative z-10 h-11 border-t border-[#EBEBEB] bg-white px-4 sm:px-8 flex items-center justify-between text-xs text-[#666666]">
        <span>Supabase Auth Active</span>
        <span>Session Isolation · Volatile Erasure</span>
      </footer>
    </div>
  );
}
