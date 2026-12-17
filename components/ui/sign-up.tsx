'use client';

import { cn } from '@/lib/utils';
import React, {
  Children,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Gem,
  Loader,
  Lock,
  Mail,
  PartyPopper,
  User,
  X,
} from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useInView,
  type Transition,
  type Variants,
} from 'motion/react';
import type {
  CreateTypes as ConfettiInstance,
  GlobalOptions as ConfettiGlobalOptions,
  Options as ConfettiOptions,
} from 'canvas-confetti';
import confetti from 'canvas-confetti';
import type { AuthUser } from '@/src/types';

type Api = { fire: (options?: ConfettiOptions) => void };
export type ConfettiRef = Api | null;

const Confetti = forwardRef<
  ConfettiRef,
  React.ComponentPropsWithRef<'canvas'> & {
    options?: ConfettiOptions;
    globalOptions?: ConfettiGlobalOptions;
    manualstart?: boolean;
  }
>((props, ref) => {
  const {
    options,
    globalOptions = { resize: true, useWorker: true },
    manualstart = false,
    ...rest
  } = props;
  const instanceRef = useRef<ConfettiInstance | null>(null);
  const canvasRef = useCallback(
    (node: HTMLCanvasElement | null) => {
      if (node !== null) {
        if (instanceRef.current) return;
        instanceRef.current = confetti.create(node, {
          ...globalOptions,
          resize: true,
        });
      } else if (instanceRef.current) {
        instanceRef.current.reset();
        instanceRef.current = null;
      }
    },
    [globalOptions]
  );
  const fire = useCallback(
    (opts = {}) => instanceRef.current?.({ ...options, ...opts }),
    [options]
  );
  const api = useMemo(() => ({ fire }), [fire]);
  useImperativeHandle(ref, () => api, [api]);
  useEffect(() => {
    if (!manualstart) fire();
  }, [manualstart, fire]);
  return <canvas ref={canvasRef} {...rest} />;
});
Confetti.displayName = 'Confetti';

type TextLoopProps = {
  children: React.ReactNode[];
  className?: string;
  interval?: number;
  transition?: Transition;
  variants?: Variants;
  onIndexChange?: (index: number) => void;
  stopOnEnd?: boolean;
};

export function TextLoop({
  children,
  className,
  interval = 2,
  transition = { duration: 0.3 },
  variants,
  onIndexChange,
  stopOnEnd = false,
}: TextLoopProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const items = Children.toArray(children);

  useEffect(() => {
    const intervalMs = interval * 1000;
    const timer = setInterval(() => {
      setCurrentIndex((current) => {
        if (stopOnEnd && current === items.length - 1) {
          clearInterval(timer);
          return current;
        }
        const next = (current + 1) % items.length;
        onIndexChange?.(next);
        return next;
      });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [items.length, interval, onIndexChange, stopOnEnd]);

  const motionVariants: Variants = {
    initial: { y: 20, opacity: 0 },
    animate: { y: 0, opacity: 1 },
    exit: { y: -20, opacity: 0 },
  };

  return (
    <div className={cn('relative inline-block whitespace-nowrap', className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={currentIndex}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={transition}
          variants={variants || motionVariants}
        >
          {items[currentIndex]}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

interface BlurFadeProps {
  children: React.ReactNode;
  className?: string;
  variant?: { hidden: { y: number }; visible: { y: number } };
  duration?: number;
  delay?: number;
  yOffset?: number;
  inView?: boolean;
  blur?: string;
}

function BlurFade({
  children,
  className,
  variant,
  duration = 0.4,
  delay = 0,
  yOffset = 6,
  inView = true,
  blur = '6px',
}: BlurFadeProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const inViewResult = useInView(ref, { once: true });
  const isInView = !inView || inViewResult;
  const defaultVariants: Variants = {
    hidden: { y: yOffset, opacity: 0, filter: `blur(${blur})` },
    visible: { y: 0, opacity: 1, filter: 'blur(0px)' },
  };
  const combinedVariants = variant || defaultVariants;
  return (
    <motion.div
      ref={ref}
      initial="hidden"
      animate={isInView ? 'visible' : 'hidden'}
      exit="hidden"
      variants={combinedVariants}
      transition={{ delay: 0.04 + delay, duration, ease: 'easeOut' }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

const glassButtonVariants = cva(
  'relative isolate all-unset cursor-pointer rounded-full transition-all',
  {
    variants: {
      size: {
        default: 'text-base font-medium',
        sm: 'text-sm font-medium',
        lg: 'text-lg font-medium',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: { size: 'default' },
  }
);

const glassButtonTextVariants = cva(
  'glass-button-text relative block select-none tracking-tight',
  {
    variants: {
      size: {
        default: 'px-6 py-3.5',
        sm: 'px-4 py-2',
        lg: 'px-8 py-4',
        icon: 'flex h-10 w-10 items-center justify-center',
      },
    },
    defaultVariants: { size: 'default' },
  }
);

export interface GlassButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof glassButtonVariants> {
  contentClassName?: string;
}

const GlassButton = React.forwardRef<HTMLButtonElement, GlassButtonProps>(
  ({ className, children, size, contentClassName, onClick, type = 'button', disabled, ...props }, ref) => {
    const handleWrapperClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (disabled) return;
      const button = e.currentTarget.querySelector('button');
      // Only forward clicks on the outer wrapper padding; clicks inside <button> already bubble naturally
      if (button && !button.contains(e.target as Node)) {
        button.click();
      }
    };
    return (
      <div
        className={cn(
          'glass-button-wrap rounded-full relative',
          disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer',
          className
        )}
        onClick={handleWrapperClick}
      >
        <button
          type={type}
          disabled={disabled}
          className={cn('glass-button relative z-10', glassButtonVariants({ size }))}
          ref={ref}
          onClick={onClick}
          {...props}
        >
          <span className={cn(glassButtonTextVariants({ size }), contentClassName)}>
            {children}
          </span>
        </button>
        <div className="glass-button-shadow rounded-full pointer-events-none" />
      </div>
    );
  }
);
GlassButton.displayName = 'GlassButton';

const GradientBackground = () => (
  <>
    <style>{`
      @keyframes float1 { 0% { transform: translate(0, 0); } 50% { transform: translate(-10px, 10px); } 100% { transform: translate(0, 0); } }
      @keyframes float2 { 0% { transform: translate(0, 0); } 50% { transform: translate(10px, -10px); } 100% { transform: translate(0, 0); } }
    `}</style>
    <svg
      width="100%"
      height="100%"
      viewBox="0 0 800 600"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="xMidYMid slice"
      className="absolute top-0 left-0 w-full h-full opacity-55"
    >
      <defs>
        <linearGradient id="rev_grad1" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" style={{ stopColor: 'var(--color-primary)', stopOpacity: 0.38 }} />
          <stop offset="100%" style={{ stopColor: 'var(--color-chart-3)', stopOpacity: 0.3 }} />
        </linearGradient>
        <linearGradient id="rev_grad2" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" style={{ stopColor: 'var(--color-chart-4)', stopOpacity: 0.5 }} />
          <stop offset="50%" style={{ stopColor: 'var(--color-accent)', stopOpacity: 0.45 }} />
          <stop offset="100%" style={{ stopColor: 'var(--color-chart-1)', stopOpacity: 0.28 }} />
        </linearGradient>
        <radialGradient id="rev_grad3" cx="50%" cy="50%" r="50%">
          <stop offset="0%" style={{ stopColor: 'var(--color-chart-5)', stopOpacity: 0.35 }} />
          <stop offset="100%" style={{ stopColor: 'var(--color-chart-4)', stopOpacity: 0.15 }} />
        </radialGradient>
        <filter id="rev_blur1" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="40" />
        </filter>
        <filter id="rev_blur2" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="30" />
        </filter>
        <filter id="rev_blur3" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="50" />
        </filter>
      </defs>
      <g style={{ animation: 'float1 20s ease-in-out infinite' }}>
        <ellipse
          cx="200"
          cy="500"
          rx="250"
          ry="180"
          fill="url(#rev_grad1)"
          filter="url(#rev_blur1)"
          transform="rotate(-30 200 500)"
        />
        <rect
          x="500"
          y="100"
          width="300"
          height="250"
          rx="80"
          fill="url(#rev_grad2)"
          filter="url(#rev_blur2)"
          transform="rotate(15 650 225)"
        />
      </g>
      <g style={{ animation: 'float2 25s ease-in-out infinite' }}>
        <circle
          cx="650"
          cy="450"
          r="150"
          fill="url(#rev_grad3)"
          filter="url(#rev_blur3)"
          opacity="0.7"
        />
        <ellipse
          cx="50"
          cy="150"
          rx="180"
          ry="120"
          fill="var(--color-chart-4)"
          filter="url(#rev_blur2)"
          opacity="0.65"
        />
      </g>
    </svg>
  </>
);

const GoogleIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg {...props} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" className="w-5 h-5">
    <g fillRule="evenodd" fill="none">
      <g fillRule="nonzero" transform="translate(3, 2)">
        <path
          fill="#4285F4"
          d="M57.8123233,30.1515267 C57.8123233,27.7263183 57.6155321,25.9565533 57.1896408,24.1212666 L29.4960833,24.1212666 L29.4960833,35.0674653 L45.7515771,35.0674653 C45.4239683,37.7877475 43.6542033,41.8844383 39.7213169,44.6372555 L39.6661883,45.0037254 L48.4223791,51.7870338 L49.0290201,51.8475849 C54.6004021,46.7020943 57.8123233,39.1313952 57.8123233,30.1515267"
        />
        <path
          fill="#34A853"
          d="M29.4960833,58.9921667 C37.4599129,58.9921667 44.1456164,56.3701671 49.0290201,51.8475849 L39.7213169,44.6372555 C37.2305867,46.3742596 33.887622,47.5868638 29.4960833,47.5868638 C21.6960582,47.5868638 15.0758763,42.4415991 12.7159637,35.3297782 L12.3700541,35.3591501 L3.26524241,42.4054492 L3.14617358,42.736447 C7.9965904,52.3717589 17.959737,58.9921667 29.4960833,58.9921667"
        />
        <path
          fill="#FBBC05"
          d="M12.7159637,35.3297782 C12.0932812,33.4944915 11.7329116,31.5279353 11.7329116,29.4960833 C11.7329116,27.4640054 12.0932812,25.4976752 12.6832029,23.6623884 L12.6667095,23.2715173 L3.44779955,16.1120237 L3.14617358,16.2554937 C1.14708246,20.2539019 0,24.7439491 0,29.4960833 C0,34.2482175 1.14708246,38.7380388 3.14617358,42.736447 L12.7159637,35.3297782"
        />
        <path
          fill="#EB4335"
          d="M29.4960833,11.4050769 C35.0347044,11.4050769 38.7707997,13.7975244 40.9011602,15.7968415 L49.2255853,7.66898166 C44.1130815,2.91684746 37.4599129,0 29.4960833,0 C17.959737,0 7.9965904,6.62018183 3.14617358,16.2554937 L12.6832029,23.6623884 C15.0758763,16.5505675 21.6960582,11.4050769 29.4960833,11.4050769"
        />
      </g>
    </g>
  </svg>
);

const modalSteps = [
  {
    message: 'Verifying credentials...',
    icon: <Loader className="w-12 h-12 text-[#FF6A00] animate-spin" />,
  },
  {
    message: 'Securing session...',
    icon: <Loader className="w-12 h-12 text-[#FF6A00] animate-spin" />,
  },
  {
    message: 'Finalizing...',
    icon: <Loader className="w-12 h-12 text-[#FF6A00] animate-spin" />,
  },
  {
    message: 'Welcome Aboard!',
    icon: <PartyPopper className="w-12 h-12 text-[#047857]" />,
  },
];
const TEXT_LOOP_INTERVAL = 1.2;

const DefaultLogo = () => (
  <div className="bg-[#FF6A00] text-white rounded-md p-1.5">
    <Gem className="h-4 w-4" />
  </div>
);

export type AuthMode = 'signin' | 'signup' | 'forgot' | 'reset';
type AuthStep = 'email' | 'password' | 'confirmPassword';

export interface AuthComponentProps {
  logo?: React.ReactNode;
  brandName?: string;
  initialMode?: AuthMode;
  googleConnecting?: boolean;
  externalError?: string | null;
  externalNotice?: string | null;
  supabaseConfigured?: boolean;
  supabaseConfigError?: string;
  redirectUri?: string;
  onBack?: () => void;
  onClearExternalError?: () => void;
  onGoogleSignIn?: () => Promise<void> | void;
  onEmailSignIn?: (
    email: string,
    password: string
  ) => Promise<{
    ok: boolean;
    unconfirmed?: boolean;
    invalidCredentials?: boolean;
    user?: AuthUser | null;
    error?: string;
  }>;
  onEmailSignUp?: (
    email: string,
    password: string,
    fullName?: string
  ) => Promise<{
    ok: boolean;
    user?: AuthUser | null;
    unconfirmed?: boolean;
    invalidCredentials?: boolean;
    message?: string;
    error?: string;
  }>;
  onResendConfirmation?: (
    email: string
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onForgotPassword?: (
    email: string
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onResetPassword?: (
    newPassword: string
  ) => Promise<{
    ok: boolean;
    authenticated?: boolean;
    user?: AuthUser | null;
    message?: string;
    error?: string;
  }>;
  onAuthSuccess?: (user: AuthUser) => void;
}

const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const AuthComponent = ({
  logo = <DefaultLogo />,
  brandName = 'Cognitive AI',
  initialMode = 'signin',
  googleConnecting = false,
  externalError = null,
  externalNotice = null,
  supabaseConfigured = true,
  supabaseConfigError,
  redirectUri,
  onBack,
  onClearExternalError,
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onResendConfirmation,
  onForgotPassword,
  onResetPassword,
  onAuthSuccess,
}: AuthComponentProps) => {
  const [authMode, setAuthMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [authStep, setAuthStep] = useState<AuthStep>('email');
  const [modalStatus, setModalStatus] = useState<
    'closed' | 'loading' | 'error' | 'success' | 'info'
  >('closed');
  const [modalMessage, setModalMessage] = useState('');
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(
    null
  );
  const [resendingConfirmation, setResendingConfirmation] = useState(false);
  const [invalidCredsError, setInvalidCredsError] = useState(false);
  const confettiRef = useRef<ConfettiRef>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    setAuthMode(initialMode);
    if (initialMode === 'reset') {
      setAuthStep('password');
      setPassword('');
      setConfirmPassword('');
    }
  }, [initialMode]);

  const isEmailValid = VALID_EMAIL_REGEX.test(email.trim());
  const isPasswordValid = password.length >= 6;
  const isConfirmPasswordValid = confirmPassword.length >= 6;

  const passwordInputRef = useRef<HTMLInputElement>(null);
  const confirmPasswordInputRef = useRef<HTMLInputElement>(null);

  const fireSideCanons = () => {
    const fire = confettiRef.current?.fire;
    if (fire) {
      const defaults = { startVelocity: 30, spread: 360, ticks: 60, zIndex: 100 };
      const particleCount = 50;
      fire({ ...defaults, particleCount, origin: { x: 0, y: 1 }, angle: 60 });
      fire({ ...defaults, particleCount, origin: { x: 1, y: 1 }, angle: 120 });
    }
  };

  const switchMode = (nextMode: AuthMode) => {
    onClearExternalError?.();
    setAuthMode(nextMode);
    setAuthStep(nextMode === 'reset' ? 'password' : 'email');
    setPassword('');
    setConfirmPassword('');
    setModalStatus('closed');
    setModalMessage('');
    setInvalidCredsError(false);
    if (nextMode !== 'signin') {
      setPendingConfirmationEmail(null);
    }
    if (nextMode === 'forgot' || nextMode === 'reset') {
      setFullName('');
    }
  };

  const runSignIn = async () => {
    if (submittingRef.current || !isEmailValid || !isPasswordValid) return;
    submittingRef.current = true;
    onClearExternalError?.();
    setInvalidCredsError(false);
    setModalStatus('loading');

    try {
      if (!onEmailSignIn) {
        setTimeout(() => {
          fireSideCanons();
          setModalStatus('success');
        }, 1500);
        return;
      }

      const normalizedEmail = email.trim().toLowerCase();
      const result = await onEmailSignIn(normalizedEmail, password);
      if (!result.ok) {
        if (result.unconfirmed) {
          setPendingConfirmationEmail(normalizedEmail);
        }
        if (result.invalidCredentials) {
          setInvalidCredsError(true);
        }
        setModalMessage(result.error || 'Invalid email or password.');
        setModalStatus('error');
        return;
      }

      setPendingConfirmationEmail(null);
      setInvalidCredsError(false);
      fireSideCanons();
      setModalStatus('success');
      if (result.user) {
        setTimeout(() => {
          onAuthSuccess?.(result.user as AuthUser);
        }, 900);
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const runSignUp = async () => {
    if (submittingRef.current || !isEmailValid || !isPasswordValid) return;
    if (password !== confirmPassword) {
      setModalMessage('Passwords do not match!');
      setModalStatus('error');
      return;
    }

    submittingRef.current = true;
    onClearExternalError?.();
    setInvalidCredsError(false);
    setModalStatus('loading');

    try {
      if (!onEmailSignUp) {
        const totalDuration = (modalSteps.length - 1) * TEXT_LOOP_INTERVAL * 1000;
        setTimeout(() => {
          fireSideCanons();
          setModalStatus('success');
        }, totalDuration);
        return;
      }

      const normalizedEmail = email.trim().toLowerCase();
      const result = await onEmailSignUp(
        normalizedEmail,
        password,
        fullName.trim() || undefined
      );
      if (!result.ok) {
        if (result.unconfirmed) {
          setPendingConfirmationEmail(normalizedEmail);
        }
        if (result.invalidCredentials) {
          setInvalidCredsError(true);
        }
        setModalMessage(result.error || 'Unable to create account.');
        setModalStatus('error');
        return;
      }

      setPendingConfirmationEmail(null);
      setInvalidCredsError(false);
      fireSideCanons();
      setModalStatus('success');
      if (result.user) {
        setTimeout(() => {
          onAuthSuccess?.(result.user as AuthUser);
        }, 550);
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const runResendConfirmation = async (targetEmail?: string) => {
    const emailToSend = (targetEmail || pendingConfirmationEmail || email).trim().toLowerCase();
    if (!VALID_EMAIL_REGEX.test(emailToSend) || resendingConfirmation || !onResendConfirmation) {
      return;
    }
    setResendingConfirmation(true);
    try {
      const result = await onResendConfirmation(emailToSend);
      if (!result.ok) {
        setModalMessage(result.error || 'Unable to resend confirmation email.');
        setModalStatus('error');
        return;
      }
      setPendingConfirmationEmail(emailToSend);
      setModalMessage(
        result.message || `Confirmation email resent to ${emailToSend}. Check your inbox.`
      );
      setModalStatus('info');
    } finally {
      setResendingConfirmation(false);
    }
  };

  const runForgotPassword = async () => {
    if (submittingRef.current) return;
    if (!isEmailValid) {
      setModalMessage('Please enter a valid Google or email address first.');
      setModalStatus('error');
      return;
    }

    submittingRef.current = true;
    onClearExternalError?.();
    setModalStatus('loading');

    try {
      if (!onForgotPassword) {
        setTimeout(() => {
          setModalMessage(`Password reset link sent to ${email.trim()}.`);
          setModalStatus('info');
        }, 800);
        return;
      }

      const result = await onForgotPassword(email.trim().toLowerCase());
      if (!result.ok) {
        setModalMessage(result.error || 'Unable to send reset email.');
        setModalStatus('error');
        return;
      }

      setModalMessage(
        result.message || `Password reset instructions sent to ${email.trim()}.`
      );
      setModalStatus('info');
    } finally {
      submittingRef.current = false;
    }
  };

  const runResetPassword = async () => {
    if (submittingRef.current || !isPasswordValid) return;
    if (password !== confirmPassword) {
      setModalMessage('Passwords do not match!');
      setModalStatus('error');
      return;
    }

    submittingRef.current = true;
    onClearExternalError?.();
    setModalStatus('loading');

    try {
      if (!onResetPassword) {
        setModalMessage('Password recovery handler is unavailable.');
        setModalStatus('error');
        return;
      }

      const result = await onResetPassword(password);
      if (!result.ok) {
        setModalMessage(result.error || 'Unable to update password.');
        setModalStatus('error');
        return;
      }

      if (result.authenticated && result.user) {
        fireSideCanons();
        setModalStatus('success');
        setTimeout(() => {
          onAuthSuccess?.(result.user as AuthUser);
        }, 900);
        return;
      }

      setAuthMode('signin');
      setAuthStep('email');
      setPassword('');
      setConfirmPassword('');
      setModalMessage(
        result.message || 'Password updated successfully. Sign in with your new password.'
      );
      setModalStatus('info');
    } finally {
      submittingRef.current = false;
    }
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modalStatus !== 'closed' || submittingRef.current) return;

    if (authMode === 'forgot') {
      await runForgotPassword();
      return;
    }

    if (authMode === 'reset') {
      await runResetPassword();
      return;
    }

    if (authMode === 'signin') {
      if (authStep === 'email') {
        if (isEmailValid) setAuthStep('password');
      } else if (authStep === 'password') {
        await runSignIn();
      }
      return;
    }

    // authMode === 'signup'
    if (authStep === 'email') {
      if (isEmailValid) setAuthStep('password');
    } else if (authStep === 'password') {
      if (isPasswordValid) setAuthStep('confirmPassword');
    } else if (authStep === 'confirmPassword') {
      await runSignUp();
    }
  };

  const handleProgressStep = async () => {
    if (modalStatus !== 'closed' || submittingRef.current) return;

    if (authMode === 'forgot') {
      await runForgotPassword();
      return;
    }

    if (authMode === 'reset') {
      await runResetPassword();
      return;
    }

    if (authStep === 'email') {
      if (isEmailValid) setAuthStep('password');
    } else if (authStep === 'password') {
      if (authMode === 'signin') {
        await runSignIn();
      } else if (isPasswordValid) {
        setAuthStep('confirmPassword');
      }
    } else if (authStep === 'confirmPassword' && authMode === 'signup') {
      await runSignUp();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleProgressStep();
    }
  };

  const handleGoBack = () => {
    if (authStep === 'confirmPassword') {
      setAuthStep('password');
      setConfirmPassword('');
    } else if (authStep === 'password') {
      setAuthStep('email');
    } else if (authMode === 'forgot' || authMode === 'reset') {
      switchMode('signin');
    }
  };

  const closeModal = () => {
    setModalStatus('closed');
    setModalMessage('');
    setInvalidCredsError(false);
  };

  useEffect(() => {
    if (authStep === 'password') {
      const t = setTimeout(() => passwordInputRef.current?.focus(), 350);
      return () => clearTimeout(t);
    }
    if (authStep === 'confirmPassword') {
      const t = setTimeout(() => confirmPasswordInputRef.current?.focus(), 350);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [authStep]);

  const titleText =
    authMode === 'forgot'
      ? 'Reset password'
      : authMode === 'reset'
        ? 'Set new password'
        : authStep === 'confirmPassword'
          ? 'One Last Step'
          : authStep === 'password'
            ? authMode === 'signin'
              ? 'Enter password'
              : 'Create your password'
            : authMode === 'signin'
              ? 'Welcome back'
              : 'Get started with Us';

  const subtitleText =
    authMode === 'forgot'
      ? 'Enter your valid Google or email ID to receive a reset link.'
      : authMode === 'reset'
        ? 'Choose a strong password (min 6 characters) for your account.'
        : authStep === 'confirmPassword'
          ? 'Confirm your password to complete sign up.'
          : authStep === 'password'
            ? authMode === 'signin'
              ? `Signing in as ${email.trim()}`
              : 'Your password must be at least 6 characters long.'
            : 'Continue with Google or your email ID';

  return (
    <div className="bg-[#FAFAFA] min-h-screen w-full flex flex-col relative overflow-x-hidden">
      <style>{`
        input[type="password"]::-ms-reveal, input[type="password"]::-ms-clear { display: none !important; }
        input[type="password"]::-webkit-credentials-auto-fill-button, input[type="password"]::-webkit-strong-password-auto-fill-button { display: none !important; }
        @property --angle-1 { syntax: "<angle>"; inherits: false; initial-value: -75deg; }
        @property --angle-2 { syntax: "<angle>"; inherits: false; initial-value: -45deg; }
        .glass-button-wrap { --anim-time: 400ms; --anim-ease: cubic-bezier(0.25, 1, 0.5, 1); --border-width: 1.5px; position: relative; z-index: 2; transform-style: preserve-3d; transition: transform var(--anim-time) var(--anim-ease); }
        .glass-button-shadow { --shadow-cutoff-fix: 1.5em; position: absolute; width: calc(100% + var(--shadow-cutoff-fix)); height: calc(100% + var(--shadow-cutoff-fix)); top: calc(0% - var(--shadow-cutoff-fix) / 2); left: calc(0% - var(--shadow-cutoff-fix) / 2); filter: blur(8px); transition: filter var(--anim-time) var(--anim-ease); pointer-events: none; z-index: 0; opacity: 0.45; }
        .glass-button { -webkit-tap-highlight-color: transparent; backdrop-filter: blur(8px); transition: all var(--anim-time) var(--anim-ease); background: linear-gradient(-75deg, rgba(255,255,255,0.72), rgba(255,255,255,0.92), rgba(255,255,255,0.72)); box-shadow: inset 0 1px 1px rgba(255,255,255,0.9), 0 4px 14px -4px rgba(5,5,5,0.12), 0 0 0 1px rgba(23,23,23,0.08); }
        .glass-button:hover { transform: scale(0.985); box-shadow: inset 0 1px 1px rgba(255,255,255,1), 0 6px 18px -4px rgba(255,106,0,0.22), 0 0 0 1px rgba(255,106,0,0.35); }
        .glass-button-text { color: #050505; transition: all var(--anim-time) var(--anim-ease); }
        .glass-input-wrap { position: relative; z-index: 2; border-radius: 9999px; }
        .glass-input { display: flex; position: relative; width: 100%; min-height: 48px; align-items: center; gap: 0.4rem; border-radius: 9999px; padding: 0.25rem; backdrop-filter: blur(10px); transition: all 300ms cubic-bezier(0.25, 1, 0.5, 1); background: rgba(255, 255, 255, 0.88); box-shadow: inset 0 1px 2px rgba(255,255,255,0.9), 0 6px 20px -6px rgba(5,5,5,0.12), 0 0 0 1px rgba(23,23,23,0.1); }
        .glass-input-wrap:focus-within .glass-input { background: #ffffff; box-shadow: inset 0 1px 2px rgba(255,255,255,1), 0 8px 24px -6px rgba(255,106,0,0.2), 0 0 0 1.5px #ff6a00; }
      `}</style>

      <Confetti
        ref={confettiRef}
        manualstart
        className="fixed top-0 left-0 w-full h-full pointer-events-none z-[999]"
      />

      {/* Modal Feedback */}
      <AnimatePresence>
        {modalStatus !== 'closed' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              className="relative bg-white border border-[#EBEBEB] rounded-2xl p-7 w-full max-w-sm flex flex-col items-center text-center gap-4 shadow-2xl"
            >
              {modalStatus !== 'loading' && (
                <button
                  type="button"
                  onClick={closeModal}
                  className="absolute top-3 right-3 p-1 text-[#737373] hover:text-[#050505] transition-colors cursor-pointer"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              {modalStatus === 'error' && (
                <>
                  <AlertCircle className="w-11 h-11 text-[#DC2626]" />
                  <p className="text-sm font-medium text-[#050505]">{modalMessage}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                    {pendingConfirmationEmail && onResendConfirmation && (
                      <button
                        type="button"
                        disabled={resendingConfirmation}
                        onClick={() => void runResendConfirmation(pendingConfirmationEmail)}
                        className="stitch-cta-orange px-4 py-2 rounded-full text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                      >
                        {resendingConfirmation ? 'Sending...' : 'Resend confirmation'}
                      </button>
                    )}
                    {invalidCredsError && onGoogleSignIn && (
                      <button
                        type="button"
                        onClick={() => {
                          closeModal();
                          void onGoogleSignIn();
                        }}
                        className="px-3.5 py-2 rounded-full border border-[#D4D4D4] bg-[#FAFAFA] hover:border-[#FF6A00] text-xs font-semibold text-[#262626] cursor-pointer"
                      >
                        Continue with Google
                      </button>
                    )}
                    {invalidCredsError && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="px-3.5 py-2 rounded-full border border-[#D4D4D4] bg-[#FAFAFA] hover:border-[#FF6A00] text-xs font-semibold text-[#262626] cursor-pointer"
                      >
                        Reset password
                      </button>
                    )}
                    <GlassButton onClick={closeModal} size="sm">
                      Try Again
                    </GlassButton>
                  </div>
                </>
              )}

              {modalStatus === 'info' && (
                <>
                  <CheckCircle2 className="w-11 h-11 text-[#047857]" />
                  <p className="text-sm font-medium text-[#050505]">{modalMessage}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                    {pendingConfirmationEmail && onResendConfirmation && (
                      <button
                        type="button"
                        disabled={resendingConfirmation}
                        onClick={() => void runResendConfirmation(pendingConfirmationEmail)}
                        className="px-4 py-2 rounded-full border border-[#D4D4D4] bg-[#FAFAFA] hover:border-[#FF6A00] text-xs font-semibold text-[#262626] cursor-pointer disabled:opacity-50"
                      >
                        {resendingConfirmation ? 'Resending...' : 'Resend email'}
                      </button>
                    )}
                    <GlassButton onClick={closeModal} size="sm">
                      Continue
                    </GlassButton>
                  </div>
                </>
              )}

              {modalStatus === 'loading' && (
                <TextLoop interval={TEXT_LOOP_INTERVAL} stopOnEnd>
                  {modalSteps.slice(0, -1).map((step, i) => (
                    <div key={i} className="flex flex-col items-center gap-3">
                      {step.icon}
                      <p className="text-base font-medium text-[#050505]">
                        {step.message}
                      </p>
                    </div>
                  ))}
                </TextLoop>
              )}

              {modalStatus === 'success' && (
                <div className="flex flex-col items-center gap-3">
                  {modalSteps[modalSteps.length - 1].icon}
                  <p className="text-base font-semibold text-[#050505]">
                    {modalSteps[modalSteps.length - 1].message}
                  </p>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Bar */}
      <header className="relative z-20 h-[56px] px-4 sm:px-8 flex items-center justify-between border-b border-[#EBEBEB]/80 bg-white/80 backdrop-blur-sm">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#666666] hover:text-[#050505] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Overview</span>
          </button>
        ) : (
          <div />
        )}

        <div className="flex items-center gap-2">
          {logo}
          <span className="text-sm font-bold text-[#050505]">{brandName}</span>
        </div>

        <span className="font-mono-terminal text-[11px] text-[#737373] hidden sm:inline">
          SUPABASE AUTH
        </span>
      </header>

      {/* Main Auth Stage */}
      <div className="flex w-full flex-1 items-center justify-center relative overflow-hidden py-10 px-4">
        <div className="stitch-dot-grid absolute inset-0 pointer-events-none" />
        <div className="absolute inset-0 z-0 pointer-events-none">
          <GradientBackground />
        </div>

        <fieldset
          disabled={modalStatus !== 'closed'}
          className="relative z-10 flex flex-col items-center gap-6 w-full max-w-[340px] mx-auto"
        >
          {/* Mode Switcher Tabs (Sign In | Sign Up) */}
          {authMode !== 'forgot' && authMode !== 'reset' && (
            <div className="inline-flex items-center gap-1 p-1 rounded-full bg-white/85 border border-[#EBEBEB] shadow-xs backdrop-blur-sm">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className={cn(
                  'px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer',
                  authMode === 'signin'
                    ? 'bg-[#171717] text-white'
                    : 'text-[#666666] hover:text-[#050505]'
                )}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={cn(
                  'px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer',
                  authMode === 'signup'
                    ? 'stitch-cta-orange text-white'
                    : 'text-[#666666] hover:text-[#050505]'
                )}
              >
                Sign Up
              </button>
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={`${authMode}-${authStep}`}
              initial={{ y: 6, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="w-full flex flex-col items-center gap-3 text-center"
            >
              <BlurFade delay={0.05} className="w-full">
                <h1 className="font-serif font-light text-4xl sm:text-5xl tracking-tight text-[#050505]">
                  {titleText}
                </h1>
              </BlurFade>
              <BlurFade delay={0.1}>
                <p className="text-xs sm:text-sm font-medium text-[#666666]">
                  {subtitleText}
                </p>
              </BlurFade>

              {authStep === 'email' && authMode !== 'forgot' && authMode !== 'reset' && (
                <>
                  <BlurFade delay={0.15} className="w-full flex justify-center pt-1">
                    <GlassButton
                      type="button"
                      onClick={() => onGoogleSignIn?.()}
                      disabled={googleConnecting}
                      contentClassName="flex items-center justify-center gap-2.5 px-6 py-2.5"
                      size="sm"
                    >
                      <GoogleIcon />
                      <span className="font-semibold text-[#050505] text-xs sm:text-sm">
                        {googleConnecting ? 'Connecting...' : 'Continue with Google'}
                      </span>
                    </GlassButton>
                  </BlurFade>

                  <BlurFade delay={0.2} className="w-full">
                    <div className="flex items-center w-full gap-2.5 py-1">
                      <hr className="w-full border-[#D4D4D4]" />
                      <span className="text-[11px] font-semibold text-[#737373] shrink-0">
                        OR
                      </span>
                      <hr className="w-full border-[#D4D4D4]" />
                    </div>
                  </BlurFade>
                </>
              )}
            </motion.div>
          </AnimatePresence>

          {/* External / OAuth Error Alert */}
          {externalError && (
            <div
              role="alert"
              className="w-full rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{externalError}</span>
            </div>
          )}

          {/* Friendly External Verification / Redirect Notice */}
          {externalNotice && !externalError && (
            <div
              role="status"
              className="w-full rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-2.5 text-xs text-[#065F46] flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#047857]" />
              <span>{externalNotice}</span>
            </div>
          )}

          {/* Pending Email Confirmation Helper Banner */}
          {pendingConfirmationEmail && onResendConfirmation && authMode === 'signin' && (
            <div className="w-full rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-2.5 text-xs text-[#065F46] flex items-center justify-between gap-2">
              <span className="leading-snug">
                Confirm <strong>{pendingConfirmationEmail}</strong> via your inbox before signing in.
              </span>
              <button
                type="button"
                disabled={resendingConfirmation}
                onClick={() => void runResendConfirmation(pendingConfirmationEmail)}
                className="shrink-0 font-semibold text-[#047857] underline hover:text-[#065F46] cursor-pointer disabled:opacity-50"
              >
                {resendingConfirmation ? 'Sending...' : 'Resend'}
              </button>
            </div>
          )}

          {/* Setup Notice when Supabase Env Vars Not Yet Added */}
          {!supabaseConfigured && (
            <div className="w-full rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[11px] text-[#92400E] space-y-1">
              <div className="font-semibold">
                {supabaseConfigError || 'Add in Settings > Secrets to enable live login:'}
              </div>
              <div className="font-mono-terminal text-[10px]">
                SUPABASE_URL &amp; SUPABASE_PUBLISHABLE_KEY
              </div>
              {redirectUri && (
                <div className="text-[10px] break-all">
                  Callback:{' '}
                  <span className="font-mono-terminal font-semibold">
                    {redirectUri}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Progressive Glass Form */}
          <form onSubmit={handleFinalSubmit} className="w-full space-y-4">
            {authMode === 'reset' ? (
              <div className="w-full space-y-4">
                <div className="relative w-full">
                  <label className="block text-[11px] text-[#525252] font-semibold mb-1.5 ml-3">
                    New Password
                  </label>
                  <div className="glass-input-wrap w-full">
                    <div className="glass-input">
                      <div className="relative z-10 flex-shrink-0 flex items-center justify-center w-10 pl-2">
                        <Lock className="h-4 w-4 text-[#525252] flex-shrink-0" />
                      </div>
                      <input
                        ref={passwordInputRef}
                        type={showPassword ? 'text' : 'password'}
                        placeholder="New password (min 6 chars)"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="relative z-10 h-10 w-0 flex-grow bg-transparent text-sm text-[#050505] placeholder:text-[#888888] focus:outline-none pr-2"
                      />
                    </div>
                  </div>
                </div>

                <div className="relative w-full">
                  <label className="block text-[11px] text-[#525252] font-semibold mb-1.5 ml-3">
                    Confirm New Password
                  </label>
                  <div className="glass-input-wrap w-full">
                    <div className="glass-input">
                      <div className="relative z-10 flex-shrink-0 flex items-center justify-center w-10 pl-2">
                        <Lock className="h-4 w-4 text-[#525252] flex-shrink-0" />
                      </div>
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        placeholder="Confirm new password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="relative z-10 h-10 w-0 flex-grow bg-transparent text-sm text-[#050505] placeholder:text-[#888888] focus:outline-none pr-2"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!isPasswordValid || !isConfirmPasswordValid}
                  className="w-full stitch-cta-orange py-2.5 rounded-full text-xs sm:text-sm font-semibold text-white cursor-pointer disabled:opacity-45"
                >
                  Save New Password
                </button>

                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="inline-flex items-center gap-1.5 px-2 text-xs text-[#666666] hover:text-[#050505] transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign In</span>
                </button>
              </div>
            ) : authStep !== 'confirmPassword' ? (
              <div className="w-full space-y-4">
                {/* Email Field */}
                <div className="relative w-full">
                  {authStep === 'password' && (
                    <label className="block text-[11px] text-[#525252] font-semibold mb-1.5 ml-3">
                      Google / Email ID
                    </label>
                  )}
                  <div className="glass-input-wrap w-full">
                    <div className="glass-input">
                      <div
                        className={cn(
                          'relative z-10 flex-shrink-0 flex items-center justify-center overflow-hidden transition-all duration-300',
                          email.length > 26 && authStep === 'email' ? 'w-0 px-0' : 'w-10 pl-2'
                        )}
                      >
                        <Mail className="h-4 w-4 text-[#525252] flex-shrink-0" />
                      </div>
                      <input
                        type="email"
                        placeholder="you@gmail.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onKeyDown={handleKeyDown}
                        disabled={authStep === 'password'}
                        className={cn(
                          'relative z-10 h-10 w-0 flex-grow bg-transparent text-sm text-[#050505] placeholder:text-[#888888] focus:outline-none',
                          authStep === 'email' && isEmailValid ? 'pr-1' : 'pr-3'
                        )}
                      />
                      {authStep === 'email' && isEmailValid && (
                        <div className="relative z-10 flex-shrink-0 pr-0.5">
                          <GlassButton
                            type="button"
                            onClick={() => void handleProgressStep()}
                            size="icon"
                            aria-label="Continue with email"
                            contentClassName="text-[#050505]"
                          >
                            <ArrowRight className="w-4 h-4" />
                          </GlassButton>
                        </div>
                      )}
                    </div>
                  </div>
                  {email.length > 0 && !isEmailValid && authStep === 'email' && (
                    <p className="text-[11px] text-[#B45309] mt-1.5 ml-3">
                      Enter a valid email address (e.g., name@gmail.com).
                    </p>
                  )}
                </div>

                {authStep === 'email' && authMode === 'signup' && (
                  <div className="relative w-full">
                    <div className="glass-input-wrap w-full">
                      <div className="glass-input">
                        <div className="relative z-10 flex-shrink-0 flex items-center justify-center w-10 pl-2">
                          <User className="h-4 w-4 text-[#525252] flex-shrink-0" />
                        </div>
                        <input
                          type="text"
                          placeholder="Full name (optional)"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          onKeyDown={handleKeyDown}
                          maxLength={100}
                          className="relative z-10 h-10 w-0 flex-grow bg-transparent text-sm text-[#050505] placeholder:text-[#888888] focus:outline-none pr-3"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {authStep === 'email' && authMode !== 'forgot' && (
                  <button
                    type="button"
                    onClick={() => void handleProgressStep()}
                    disabled={!isEmailValid}
                    className="w-full py-2.5 rounded-full text-xs sm:text-sm font-semibold bg-[#171717] text-white hover:bg-[#262626] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Continue with Email
                  </button>
                )}

                {/* Password Field (Sign In or Sign Up) */}
                {authStep === 'password' && authMode !== 'forgot' && (
                  <BlurFade delay={0.05} className="w-full space-y-3">
                    <div className="relative w-full">
                      <label className="block text-[11px] text-[#525252] font-semibold mb-1.5 ml-3">
                        Password
                      </label>
                      <div className="glass-input-wrap w-full">
                        <div className="glass-input">
                          <div className="relative z-10 flex-shrink-0 flex items-center justify-center w-10 pl-2">
                            {isPasswordValid ? (
                              <button
                                type="button"
                                aria-label="Toggle password visibility"
                                onClick={() => setShowPassword(!showPassword)}
                                className="text-[#525252] hover:text-[#050505] transition-colors p-1.5 rounded-full cursor-pointer"
                              >
                                {showPassword ? (
                                  <EyeOff className="w-4 h-4" />
                                ) : (
                                  <Eye className="w-4 h-4" />
                                )}
                              </button>
                            ) : (
                              <Lock className="h-4 w-4 text-[#525252] flex-shrink-0" />
                            )}
                          </div>
                          <input
                            ref={passwordInputRef}
                            type={showPassword ? 'text' : 'password'}
                            placeholder="Password (min 6 chars)"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            onKeyDown={handleKeyDown}
                            className="relative z-10 h-10 w-0 flex-grow bg-transparent text-sm text-[#050505] placeholder:text-[#888888] focus:outline-none"
                          />
                          {isPasswordValid && (
                            <div className="relative z-10 flex-shrink-0 pr-0.5">
                              <GlassButton
                                type="button"
                                onClick={() => void handleProgressStep()}
                                size="icon"
                                aria-label="Submit password"
                                contentClassName="text-[#050505]"
                              >
                                <ArrowRight className="w-4 h-4" />
                              </GlassButton>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleProgressStep()}
                      disabled={!isPasswordValid}
                      className="w-full stitch-cta-orange py-2.5 rounded-full text-xs sm:text-sm font-semibold text-white cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {authMode === 'signin' ? 'Sign In' : 'Next: Confirm Password'}
                    </button>

                    <div className="flex items-center justify-between px-2 pt-1">
                      <button
                        type="button"
                        onClick={handleGoBack}
                        className="inline-flex items-center gap-1.5 text-xs text-[#666666] hover:text-[#050505] transition-colors cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Go back</span>
                      </button>

                      {authMode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-semibold text-[#FF6A00] hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                  </BlurFade>
                )}

                {/* Forgot Password Action Row */}
                {authMode === 'forgot' && (
                  <div className="flex items-center justify-between px-2">
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="inline-flex items-center gap-1.5 text-xs text-[#666666] hover:text-[#050505] transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Sign In</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void runForgotPassword()}
                      disabled={!isEmailValid}
                      className="stitch-cta-orange px-4 py-1.5 rounded-full text-xs font-semibold text-white cursor-pointer disabled:opacity-45"
                    >
                      Send Reset Link
                    </button>
                  </div>
                )}

                {/* Direct Forgot Password Shortcut on Sign In Email Step */}
                {authMode === 'signin' && authStep === 'email' && (
                  <div className="flex items-center justify-between px-3 text-xs text-[#666666]">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="font-medium text-[#525252] hover:text-[#FF6A00] transition-colors cursor-pointer"
                    >
                      Forgot password?
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('signup')}
                      className="font-semibold text-[#FF6A00] hover:underline cursor-pointer"
                    >
                      Create account
                    </button>
                  </div>
                )}

                {authMode === 'signup' && authStep === 'email' && (
                  <div className="text-center text-xs text-[#666666]">
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="font-semibold text-[#FF6A00] hover:underline cursor-pointer"
                    >
                      Sign In
                    </button>
                  </div>
                )}
              </div>
            ) : (
              /* Confirm Password Field (Sign Up Step 3) */
              <BlurFade delay={0.05} className="w-full space-y-3">
                <div className="relative w-full">
                  <label className="block text-[11px] text-[#525252] font-semibold mb-1.5 ml-3">
                    Confirm Password
                  </label>
                  <div className="glass-input-wrap w-full">
                    <div className="glass-input">
                      <div className="relative z-10 flex-shrink-0 flex items-center justify-center w-10 pl-2">
                        {isConfirmPasswordValid ? (
                          <button
                            type="button"
                            aria-label="Toggle confirm password visibility"
                            onClick={() =>
                              setShowConfirmPassword(!showConfirmPassword)
                            }
                            className="text-[#525252] hover:text-[#050505] transition-colors p-1.5 rounded-full cursor-pointer"
                          >
                            {showConfirmPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        ) : (
                          <Lock className="h-4 w-4 text-[#525252] flex-shrink-0" />
                        )}
                      </div>
                      <input
                        ref={confirmPasswordInputRef}
                        type={showConfirmPassword ? 'text' : 'password'}
                        placeholder="Confirm Password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="relative z-10 h-10 w-0 flex-grow bg-transparent text-sm text-[#050505] placeholder:text-[#888888] focus:outline-none"
                      />
                      {isConfirmPasswordValid && (
                        <div className="relative z-10 flex-shrink-0 pr-0.5">
                          <GlassButton
                            type="submit"
                            size="icon"
                            aria-label="Finish sign-up"
                            contentClassName="text-[#050505]"
                          >
                            <ArrowRight className="w-4 h-4" />
                          </GlassButton>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!isConfirmPasswordValid}
                  className="w-full stitch-cta-orange py-2.5 rounded-full text-xs sm:text-sm font-semibold text-white cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  Create Account
                </button>

                <button
                  type="button"
                  onClick={handleGoBack}
                  className="inline-flex items-center gap-1.5 px-2 text-xs text-[#666666] hover:text-[#050505] transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Go back</span>
                </button>
              </BlurFade>
            )}
          </form>
        </fieldset>
      </div>
    </div>
  );
};

export default AuthComponent;
