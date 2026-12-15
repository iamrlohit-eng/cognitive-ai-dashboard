import { useState } from 'react';
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';

interface LoginGateProps {
  onUnlock: () => void;
  onBack: () => void;
}

export default function LoginGate({ onUnlock, onBack }: LoginGateProps) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [acceptedDeletion, setAcceptedDeletion] = useState(false);

  const allChecked =
    isAuthenticated && acceptedTerms && acceptedPrivacy && acceptedDeletion;

  const checkedCount = [
    isAuthenticated,
    acceptedTerms,
    acceptedPrivacy,
    acceptedDeletion,
  ].filter(Boolean).length;

  const steps = [
    {
      id: 'gate-login',
      label: 'I have logged in',
      checked: isAuthenticated,
      onChange: setIsAuthenticated,
    },
    {
      id: 'gate-terms',
      label: 'I accept Terms of Service',
      checked: acceptedTerms,
      onChange: setAcceptedTerms,
    },
    {
      id: 'gate-privacy',
      label: 'I accept Privacy Policy',
      checked: acceptedPrivacy,
      onChange: setAcceptedPrivacy,
    },
    {
      id: 'gate-deletion',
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
                Complete all 4 verification steps to initialize the zero-retention workspace.
              </p>
            </div>
          </div>

          <div className="space-y-3 mb-6">
            {steps.map((step, index) => (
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
                    0{index + 1}.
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
                : 'Tick all 4 checkboxes to unlock workspace.'}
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
        <span>Volatile Erasure Protocol Active</span>
        <span>Session Isolation · Local Loopback</span>
      </footer>
    </div>
  );
}
