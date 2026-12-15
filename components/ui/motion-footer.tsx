"use client";

import * as React from "react";
import { useEffect, useRef } from "react";
import { ArrowRight, ArrowUp, ShieldCheck } from "lucide-react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { cn } from "@/lib/utils";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

const STYLES = `
.cinematic-footer-wrapper {
  font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  -webkit-font-smoothing: antialiased;

  --pill-bg-1: color-mix(in oklch, var(--foreground) 4%, transparent);
  --pill-bg-2: color-mix(in oklch, var(--foreground) 1.5%, transparent);
  --pill-shadow: color-mix(in oklch, var(--background) 50%, transparent);
  --pill-highlight: color-mix(in oklch, var(--foreground) 12%, transparent);
  --pill-inset-shadow: color-mix(in oklch, var(--background) 80%, transparent);
  --pill-border: color-mix(in oklch, var(--foreground) 12%, transparent);

  --pill-bg-1-hover: color-mix(in oklch, var(--foreground) 9%, transparent);
  --pill-bg-2-hover: color-mix(in oklch, var(--foreground) 3%, transparent);
  --pill-border-hover: color-mix(in oklch, var(--primary) 45%, transparent);
  --pill-shadow-hover: color-mix(in oklch, var(--primary) 18%, transparent);
}

@keyframes marquee-scroll-track {
  0% { transform: translateX(0); }
  100% { transform: translateX(-50%); }
}

.animate-marquee-scroll {
  animation: marquee-scroll-track 22s linear infinite;
}

.animate-marquee-logos {
  animation: marquee-scroll-track 30s linear infinite;
  will-change: transform;
}

.animate-marquee-scroll:hover,
.animate-marquee-logos:hover {
  animation-play-state: paused;
}

.glass-pill-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background: linear-gradient(180deg, var(--pill-bg-1) 0%, var(--pill-bg-2) 100%);
  box-shadow:
    0 8px 32px 0 var(--pill-shadow),
    inset 0 1px 0 0 var(--pill-highlight),
    inset 0 -1px 0 0 var(--pill-inset-shadow);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid var(--pill-border);
  transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background 0.3s ease, border-color 0.3s ease, box-shadow 0.3s ease;
  overflow: hidden;
}

.glass-pill-btn:hover {
  background: linear-gradient(180deg, var(--pill-bg-1-hover) 0%, var(--pill-bg-2-hover) 100%);
  border-color: var(--pill-border-hover);
  box-shadow:
    0 10px 40px -10px var(--pill-shadow-hover),
    inset 0 1px 0 0 color-mix(in oklch, var(--foreground) 22%, transparent);
}

.glass-pill-primary {
  background: linear-gradient(235deg, #ff9700 0%, #ff6a00 100%);
  border-color: rgba(255, 162, 26, 0.45);
  box-shadow:
    0 10px 36px -10px rgba(255, 106, 0, 0.45),
    inset 0 1px 0 0 rgba(255, 255, 255, 0.3);
}

.glass-pill-primary:hover {
  background: linear-gradient(235deg, #ffa21a 0%, #ff7614 100%);
  border-color: rgba(255, 255, 255, 0.35);
  box-shadow:
    0 14px 44px -8px rgba(255, 106, 0, 0.6),
    inset 0 1px 0 0 rgba(255, 255, 255, 0.4);
}

.footer-giant-bg-text {
  font-size: clamp(4.25rem, 15.5vw, 17rem);
  line-height: 0.85;
  letter-spacing: -0.04em;
  color: transparent;
  -webkit-text-stroke: 1px color-mix(in oklch, var(--foreground) 8%, transparent);
  background: linear-gradient(180deg, color-mix(in oklch, var(--foreground) 9%, transparent) 0%, color-mix(in oklch, var(--foreground) 2%, transparent) 100%);
  -webkit-background-clip: text;
  background-clip: text;
}
`;

export interface MagneticButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
  className?: string;
  asAnchor?: boolean;
  href?: string;
}

export const MagneticButton = React.forwardRef<HTMLElement, MagneticButtonProps>(
  ({ children, className = "", onClick, asAnchor = false, href, type = "button", ...props }, ref) => {
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const anchorRef = useRef<HTMLAnchorElement | null>(null);

    const getElement = (): HTMLElement | null =>
      asAnchor ? anchorRef.current : buttonRef.current;

    const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
      const el = getElement();
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width - 0.5) * 18;
      const y = ((e.clientY - rect.top) / rect.height - 0.5) * 18;
      gsap.to(el, {
        x,
        y,
        duration: 0.35,
        ease: "power2.out",
        overwrite: "auto",
      });
    };

    const handleMouseLeave = () => {
      const el = getElement();
      if (!el) return;
      gsap.to(el, {
        x: 0,
        y: 0,
        duration: 0.65,
        ease: "elastic.out(1, 0.35)",
        overwrite: "auto",
      });
    };

    if (asAnchor && href) {
      return (
        <a
          ref={(node) => {
            anchorRef.current = node;
            if (typeof ref === "function") ref(node);
            else if (ref) (ref as React.MutableRefObject<HTMLElement | null>).current = node;
          }}
          href={href}
          className={cn("glass-pill-btn cursor-pointer group", className)}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          {...(props as React.AnchorHTMLAttributes<HTMLAnchorElement>)}
        >
          {children}
        </a>
      );
    }

    return (
      <button
        ref={(node) => {
          buttonRef.current = node;
          if (typeof ref === "function") ref(node);
          else if (ref) (ref as React.MutableRefObject<HTMLElement | null>).current = node;
        }}
        type={type}
        className={cn("glass-pill-btn cursor-pointer group", className)}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={onClick}
        {...props}
      >
        {children}
      </button>
    );
  }
);

MagneticButton.displayName = "MagneticButton";

export interface CinematicFooterProps {
  className?: string;
  brandText?: string;
  giantText?: string;
  headline?: string;
  subtitle?: string;
  primaryCtaLabel?: string;
  secondaryCtaLabel?: string;
  marqueeItems?: string[];
  onEnterEntryPage?: () => void;
  onSkipToGate?: () => void;
  onScrollToTop?: () => void;
}

const DEFAULT_MARQUEE_ITEMS = [
  "Zero-Retention Architecture",
  "Local PII Scrubbing",
  "Loopback 127.0.0.1:8000",
  "Grounded Session RAG",
  "Instant Volatile Erasure",
];

export function CinematicFooter({
  className,
  brandText = "COGNITIVE AI",
  giantText = "COGNITIVE",
  headline = "Ready to inspect locally?",
  subtitle = "Enter the overview stage to inspect the 3D sentinel, pre-inference PII scrubbing engine, and zero-retention workspace.",
  primaryCtaLabel = "Enter Entry Page",
  secondaryCtaLabel = "Security Gate",
  marqueeItems = DEFAULT_MARQUEE_ITEMS,
  onEnterEntryPage,
  onSkipToGate,
  onScrollToTop,
}: CinematicFooterProps) {
  const wrapperRef = useRef<HTMLElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const giantTextRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const inner = innerRef.current;
    const giantTextEl = giantTextRef.current;

    if (!wrapper || !inner) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const ctx = gsap.context(() => {
      if (prefersReducedMotion) {
        gsap.set(wrapper, { clipPath: "inset(0% 0% 0% 0%)" });
        if (giantTextEl) {
          gsap.set(giantTextEl, { yPercent: 0, scale: 1 });
        }
        return;
      }

      gsap.set(wrapper, {
        clipPath: "inset(100% 0% 0% 0%)",
      });

      gsap.to(wrapper, {
        clipPath: "inset(0% 0% 0% 0%)",
        ease: "none",
        scrollTrigger: {
          trigger: wrapper,
          start: "top bottom",
          end: "bottom bottom",
          scrub: true,
        },
      });

      if (giantTextEl) {
        gsap.fromTo(
          giantTextEl,
          { yPercent: 20, scale: 0.96 },
          {
            yPercent: 0,
            scale: 1,
            ease: "none",
            scrollTrigger: {
              trigger: wrapper,
              start: "top bottom",
              end: "bottom bottom",
              scrub: 1,
            },
          }
        );
      }
    }, wrapperRef);

    const rafId = window.requestAnimationFrame(() => {
      ScrollTrigger.refresh();
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      ctx.revert();
    };
  }, []);

  const handleScrollToTop = () => {
    if (onScrollToTop) {
      onScrollToTop();
      return;
    }
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />

      <footer
        id="title-curtain"
        ref={wrapperRef}
        className={cn(
          "cinematic-footer-wrapper relative w-full h-screen min-h-[620px] bg-background overflow-hidden select-none z-10",
          className
        )}
      >
        <div
          ref={innerRef}
          className="fixed inset-0 w-full h-screen flex flex-col justify-between z-0 bg-background text-foreground px-4 sm:px-6 lg:px-12 py-6 sm:py-8 overflow-hidden pointer-events-auto"
        >
          {/* Subtle Ambient Radial Glows */}
          <div
            aria-hidden="true"
            className="absolute top-[18%] left-1/2 -translate-x-1/2 w-[78vw] max-w-[780px] h-[380px] bg-primary/14 blur-[140px] rounded-full pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute bottom-[-8%] right-[-8%] w-[45vw] max-w-[460px] h-[360px] bg-secondary/10 blur-[140px] rounded-full pointer-events-none"
          />

          {/* Top Bar */}
          <div className="relative z-20 flex items-center justify-between gap-4 w-full border-b border-border/50 pb-4 sm:pb-5">
            <div className="flex items-center gap-2.5 text-xs tracking-widest uppercase text-muted-foreground font-semibold">
              <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
              <span className="text-foreground whitespace-nowrap">{brandText}</span>
            </div>

            <div className="flex items-center gap-3">
              <MagneticButton
                className="px-4 py-2 text-xs font-medium text-foreground gap-1.5 whitespace-nowrap"
                onClick={handleScrollToTop}
                aria-label="Scroll to top"
              >
                <span>Back to top</span>
                <ArrowUp className="w-3.5 h-3.5 transition-transform duration-300 group-hover:-translate-y-0.5" />
              </MagneticButton>
            </div>
          </div>

          {/* Center Hero Stage */}
          <div className="relative z-10 flex-1 flex flex-col items-center justify-center w-full my-auto py-4">
            {/* Giant Background Parallax Wordmark */}
            <div
              aria-hidden="true"
              ref={giantTextRef}
              className="footer-giant-bg-text font-black tracking-tighter text-center uppercase pointer-events-none select-none w-full flex justify-center items-center"
            >
              {giantText}
            </div>

            {/* Diagonal Marquee Ribbon */}
            <div
              aria-hidden="true"
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[125vw] -rotate-[4deg] pointer-events-none opacity-45 z-10 overflow-hidden"
            >
              <div className="bg-gradient-to-r from-transparent via-muted/75 to-transparent border-y border-border/60 py-2 sm:py-2.5 backdrop-blur-sm">
                <div className="flex w-max items-center animate-marquee-logos">
                  {[0, 1].map((dup) => (
                    <div key={dup} className="flex items-center gap-8 sm:gap-12 px-4 sm:px-6 shrink-0">
                      {marqueeItems.map((item, idx) => (
                        <React.Fragment key={`${dup}-${idx}`}>
                          <span className="text-[11px] sm:text-xs font-mono-terminal uppercase tracking-widest text-foreground/85 whitespace-nowrap">
                            {item}
                          </span>
                          <span className="text-primary/80 text-xs">·</span>
                        </React.Fragment>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Central Title & CTA Overlay */}
            <div className="relative z-20 flex flex-col items-center text-center mt-2 sm:-mt-4 px-2 max-w-2xl">
              <h2
                className="text-3xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-foreground mb-3"
                style={{ textWrap: "balance" }}
              >
                {headline}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed mb-7 max-w-lg">
                {subtitle}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3.5 sm:gap-4">
                <MagneticButton
                  className="glass-pill-primary px-6 py-3 sm:px-8 sm:py-4 text-sm sm:text-base font-semibold text-white gap-2.5 whitespace-nowrap"
                  onClick={onEnterEntryPage}
                >
                  <span>{primaryCtaLabel}</span>
                  <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </MagneticButton>

                {onSkipToGate && (
                  <MagneticButton
                    className="px-5 py-3 sm:px-6 sm:py-4 text-sm sm:text-base font-medium text-foreground gap-2 whitespace-nowrap"
                    onClick={onSkipToGate}
                  >
                    <span>{secondaryCtaLabel}</span>
                  </MagneticButton>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Bar */}
          <div className="relative z-20 flex flex-col gap-4 border-t border-border/50 pt-4 sm:pt-5">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-6">
                <button
                  type="button"
                  onClick={onEnterEntryPage}
                  className="font-medium text-muted-foreground hover:text-foreground transition-colors duration-200 cursor-pointer whitespace-nowrap"
                >
                  Entry Overview
                </button>
                <button
                  type="button"
                  onClick={onSkipToGate ?? onEnterEntryPage}
                  className="font-medium text-muted-foreground hover:text-foreground transition-colors duration-200 cursor-pointer whitespace-nowrap"
                >
                  Security Gate
                </button>
              </div>

              <div className="text-muted-foreground text-center sm:text-right">
                <span>Local Loopback Architecture</span>
                <span aria-hidden="true" className="mx-2 text-border">·</span>
                <span className="font-mono-terminal tabular-nums">127.0.0.1:8000</span>
              </div>
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}

export default CinematicFooter;
