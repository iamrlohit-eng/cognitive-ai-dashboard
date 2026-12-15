import { ArrowDown, ArrowRight, ShieldCheck } from 'lucide-react';
import { CinematicFooter } from '@/components/ui/motion-footer';

interface TitlePageProps {
  backendOnline: boolean;
  onEnterEntryPage: () => void;
  onSkipToGate: () => void;
}

export default function TitlePage({
  backendOnline,
  onEnterEntryPage,
  onSkipToGate,
}: TitlePageProps) {
  const scrollToCurtain = () => {
    const el = document.getElementById('title-curtain');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  };

  return (
    <div className="title-curtain-theme min-h-screen bg-[#FAFAFA] text-[#050505]">
      {/* Opening Cover Stage (sits above the GSAP curtain reveal) */}
      <main className="relative z-10 min-h-[112vh] bg-[#FAFAFA] flex flex-col justify-between px-5 sm:px-10 py-6 sm:py-8 overflow-hidden">
        <div
          aria-hidden="true"
          className="stitch-dot-grid absolute inset-0 pointer-events-none"
        />

        {/* Subtle Warm Orange Radial Accent */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[18%] left-1/2 -translate-x-1/2 w-[72vw] max-w-[760px] h-[340px] rounded-full bg-[#FF6A00]/10 blur-[140px]"
        />

        {/* Minimal Top Header */}
        <header className="relative z-10 max-w-[1280px] w-full mx-auto flex items-center justify-between gap-6">
          <div className="flex items-center gap-2.5 text-sm font-bold tracking-tight text-[#050505] whitespace-nowrap">
            <ShieldCheck className="w-4 h-4 text-[#FF6A00] shrink-0" />
            <span>Cognitive AI</span>
          </div>

          <button
            type="button"
            onClick={onEnterEntryPage}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-[#E2E2E2] bg-white text-xs font-semibold text-[#050505] hover:border-[#FF6A00] transition-colors cursor-pointer whitespace-nowrap shadow-xs"
          >
            <span>Enter Entry Page</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </header>

        {/* Center Opening Title Composition */}
        <section className="relative z-10 max-w-3xl mx-auto text-center py-16 sm:py-24 space-y-6">
          <p className="text-xs font-semibold tracking-[0.2em] uppercase text-[#FF6A00]">
            Private · Grounded · Zero-Retention
          </p>

          <h1
            className="text-4xl sm:text-6xl lg:text-7xl font-extrabold tracking-tight text-[#050505] leading-[1.04]"
            style={{ textWrap: 'balance' }}
          >
            Cognitive AI Dashboard
          </h1>

          <p className="mx-auto max-w-xl text-sm sm:text-base text-[#666666] leading-relaxed">
            Scrub sensitive PII and credentials locally before inference, inspect
            host files in volatile memory, and run grounded queries on loopback{' '}
            <span className="font-mono-terminal text-[#050505] font-medium tabular-nums">
              127.0.0.1:8000
            </span>
            .
          </p>

          <div className="pt-3 flex flex-wrap items-center justify-center gap-3.5">
            <button
              type="button"
              onClick={scrollToCurtain}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-full border border-[#E2E2E2] bg-white text-xs sm:text-sm font-semibold text-[#050505] hover:border-[#FF6A00] transition-colors cursor-pointer whitespace-nowrap shadow-xs"
            >
              <span>Reveal Title Curtain</span>
              <ArrowDown className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onEnterEntryPage}
              className="stitch-cta-orange inline-flex items-center gap-2 px-6 py-3 rounded-full text-xs sm:text-sm font-semibold text-white transition-all duration-150 cursor-pointer whitespace-nowrap"
            >
              <span>Enter Entry Page</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>

        {/* Bottom Scroll Cue */}
        <div className="relative z-10 max-w-[1280px] w-full mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-[#EBEBEB] text-xs text-[#666666]">
          <span className="font-mono-terminal tabular-nums">
            Backend Status:{' '}
            <span className="text-[#047857] font-semibold">
              {backendOnline ? 'ONLINE · 127.0.0.1:8000' : 'ONLINE · LOCAL READY'}
            </span>
          </span>

          <button
            type="button"
            onClick={scrollToCurtain}
            className="inline-flex items-center gap-2 text-[#050505] hover:text-[#FF6A00] transition-colors cursor-pointer whitespace-nowrap font-medium"
          >
            <span>Scroll down to reveal</span>
            <ArrowDown className="w-3.5 h-3.5 animate-bounce" />
          </button>
        </div>
      </main>

      {/* GSAP ScrollTrigger Curtain Title Reveal before Entry Page */}
      <CinematicFooter
        className="z-20"
        brandText="COGNITIVE AI"
        giantText="COGNITIVE"
        headline="Ready to enter?"
        subtitle="Proceed to the interactive 3D entry overview, inspect the local redaction pipeline, and launch the zero-retention workspace."
        primaryCtaLabel="Enter Entry Page"
        secondaryCtaLabel="Security Gate"
        onEnterEntryPage={onEnterEntryPage}
        onSkipToGate={onSkipToGate}
      />
    </div>
  );
}
