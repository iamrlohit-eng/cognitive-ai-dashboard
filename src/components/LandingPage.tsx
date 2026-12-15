import { useState } from 'react';
import {
  ArrowRight,
  Cpu,
  Eraser,
  FileSearch,
  FolderOpen,
  Lock,
  MessageSquare,
  Mic,
  ShieldAlert,
  Terminal as TerminalIcon,
} from 'lucide-react';
import AsteroidBeltPlanet from '@/components/ui/asteroid-belt-planet';
import { ContainerScroll } from '@/components/ui/container-scroll-animation';
import RobotHero from '@/components/ui/robot-hero';

interface LandingPageProps {
  backendOnline: boolean;
  onLaunch: () => void;
  onBackToTitle?: () => void;
  hasActiveSession?: boolean;
}

type OverviewZoneId = 'files' | 'editor' | 'chat' | 'terminal';

const CORE_SAFEGUARDS = [
  {
    index: '01.',
    title: 'PII & Secret Scrubbing',
    description:
      'Detect and mask Aadhaar numbers, phone digits, personal emails, and API keys locally before the model sees a single token.',
    detail: 'Local regex & entropy filter · Zero raw exposure',
    icon: ShieldAlert,
    iconTint: 'text-[#D97706]',
  },
  {
    index: '02.',
    title: 'Grounded Retrieval',
    description:
      'Generate answers strictly from your uploaded session documents with inline chunk references and verification trust indicators.',
    detail: 'Document-scoped RAG · Source citations',
    icon: FileSearch,
    iconTint: 'text-[#059669]',
  },
  {
    index: '03.',
    title: 'Loopback Inference',
    description:
      'Keep file ingestion, scrubbing, and reasoning bound to your local FastAPI instance at 127.0.0.1:8000 with zero outbound calls.',
    detail: '127.0.0.1:8000 · Offline capable',
    icon: Cpu,
    iconTint: 'text-[#171717]',
  },
  {
    index: '04.',
    title: 'Volatile Erasure',
    description:
      'Trigger /purge at any moment to clear uploaded buffers and run del + gc.collect() across workspace memory immediately.',
    detail: 'Instant memory wipe · Zero disk retention',
    icon: Eraser,
    iconTint: 'text-[#DC2626]',
  },
];

const WORKSPACE_ZONES: {
  id: OverviewZoneId;
  label: string;
  title: string;
  summary: string;
  capabilities: string[];
  icon: typeof FolderOpen;
}[] = [
  {
    id: 'files',
    label: 'Host Files',
    title: 'Left Pane · Host Files Explorer',
    summary:
      'Upload host documents, compute local SHA-256 checksums automatically, and filter files by real-time risk classification.',
    capabilities: [
      'Automatic [CLEARED], [PII RISK], and [SECRETS] badges',
      'Client-side SHA-256 verification before ingestion',
      'Instant file switching and risk count summary',
    ],
    icon: FolderOpen,
  },
  {
    id: 'editor',
    label: 'Editor & Shell',
    title: 'Center Pane · Diff Editor & Shell Log',
    summary:
      'Toggle between Raw and Scrubbed views line by line to audit every masked token, backed by a live shell event feed.',
    capabilities: [
      'Line-numbered Raw vs. Scrubbed content comparison',
      'One-click Scan, Purge, and Status shell actions',
      'Timestamped ingestion and firewall audit stream',
    ],
    icon: FileSearch,
  },
  {
    id: 'chat',
    label: 'Cognitive Chat',
    title: 'Right Pane · Grounded Chat & Voice Orb',
    summary:
      'Ask questions grounded in your scrubbed session files, switch to Help Chat, or dictate through the reactive WebGL Voice Orb.',
    capabilities: [
      'Main Chat with source citations and trust scores',
      'Interactive VoicePoweredOrb with live mic reactivity',
      'Dedicated Help Chat mode for workflow assistance',
    ],
    icon: MessageSquare,
  },
  {
    id: 'terminal',
    label: 'Terminal & Telemetry',
    title: 'Bottom Console · Commands & Developer Mode',
    summary:
      'Execute slash commands directly from the persistent bottom terminal or expand the full-screen Developer Mode telemetry hub.',
    capabilities: [
      '/scan, /status, /purge, and /clear command palette',
      'Full-screen Developer Mode firewall & chunk metrics',
      'Graceful offline telemetry fallback when offline',
    ],
    icon: TerminalIcon,
  },
];

const SAMPLE_RAW_LINES = [
  { line: '01', text: 'operator_name = "Rohan Sharma"' },
  { line: '02', text: 'aadhaar_id    = "4829 1940 7721"' },
  { line: '03', text: 'contact_phone = "+91 9876543210"' },
  { line: '04', text: 'api_secret    = "sk-live-98f2a1c4e7b09d32"' },
  { line: '05', text: 'endpoint      = "http://127.0.0.1:8000/ingest"' },
];

const SAMPLE_SCRUBBED_LINES = [
  { line: '01', text: 'operator_name = "Rohan Sharma"' },
  { line: '02', text: 'aadhaar_id    = "[REDACTED_AADHAAR]"' },
  { line: '03', text: 'contact_phone = "[REDACTED_PHONE]"' },
  { line: '04', text: 'api_secret    = "[REDACTED_SECRET]"' },
  { line: '05', text: 'endpoint      = "http://127.0.0.1:8000/ingest"' },
];

export default function LandingPage({
  backendOnline,
  onLaunch,
  onBackToTitle,
  hasActiveSession = false,
}: LandingPageProps) {
  const [scrubView, setScrubView] = useState<'scrubbed' | 'raw'>('scrubbed');
  const [activeZone, setActiveZone] = useState<OverviewZoneId>('files');

  const selectedZone =
    WORKSPACE_ZONES.find((z) => z.id === activeZone) ?? WORKSPACE_ZONES[0];

  const primaryActionLabel = hasActiveSession
    ? 'Return to Workspace'
    : 'Launch Workspace';

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#050505] flex flex-col">
      {/* Entry Hero: Interactive 3D Robot Sentinel */}
      <RobotHero
        backgroundText="COGNITIVE AI"
        navItemsLeft={[
          { label: 'Workspace', href: '#interface-overview' },
          { label: 'Engine', href: '#engine' },
          { label: 'Safeguards', href: '#safeguards' },
          { label: 'Access', href: '#launch' },
        ]}
        contactText="Interface"
        contactHref="#interface-overview"
        ctaText={primaryActionLabel}
        onCtaClick={onLaunch}
        subtitle="Private. Grounded. Zero-Retention."
        interactionHint="Scroll down to enter workspace preview · Click sentinel to react"
      />

      {/* Scroll Transition: Entry Page -> 3D Workspace Showcase */}
      <section
        id="interface-overview"
        className="relative overflow-hidden border-t border-[#EBEBEB] bg-[#FAFAFA]"
      >
        <div
          aria-hidden="true"
          className="stitch-dot-grid absolute inset-0 pointer-events-none"
        />

        <ContainerScroll
          titleComponent={
            <div className="space-y-4 px-2">
              <p className="text-xs font-semibold tracking-wide text-[#FF6A00]">
                01 · Entry to Workspace Transition
              </p>
              <h2
                className="text-3xl sm:text-5xl font-bold tracking-tight text-[#050505] leading-[1.08]"
                style={{ textWrap: 'balance' }}
              >
                Step inside the zero-retention workspace
              </h2>
              <p className="mx-auto max-w-2xl text-sm sm:text-base text-[#666666] leading-relaxed">
                Scroll to reveal the 3-pane security console, inspect each
                operational zone below, or launch straight into the gate.
              </p>
              <div className="pt-2 pb-4 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onLaunch}
                  className="stitch-cta-orange inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-white transition-all duration-150 cursor-pointer whitespace-nowrap"
                >
                  <span>{primaryActionLabel}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          }
        >
          {/* Interactive Light 3-Pane Workspace Console inside the 3D Scroll Card */}
          <div className="h-full w-full bg-[#FAFAFA] p-3 sm:p-5 text-[#050505] flex flex-col justify-between gap-3">
            {/* Workspace Top Bar + Zone Tabs */}
            <div className="rounded-xl border border-[#EBEBEB] bg-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-3">
                <span className="font-bold text-[#050505] whitespace-nowrap">
                  COGNITIVE AI WORKSPACE
                </span>
                <span className="font-mono-terminal font-semibold whitespace-nowrap text-[#047857]">
                  {backendOnline ? 'ONLINE (127.0.0.1:8000)' : 'ONLINE (LOCAL READY)'}
                </span>
              </div>

              <div
                role="tablist"
                aria-label="Workspace Zone Overview"
                className="flex flex-wrap items-center gap-1"
              >
                {WORKSPACE_ZONES.map((zone) => {
                  const active = zone.id === activeZone;
                  return (
                    <button
                      key={zone.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveZone(zone.id)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] border transition-colors cursor-pointer whitespace-nowrap font-medium ${
                        active
                          ? 'border-[#FF6A00] bg-[#FF6A00] text-white font-semibold'
                          : 'border-[#EBEBEB] bg-[#FAFAFA] text-[#666666] hover:text-[#050505]'
                      }`}
                    >
                      {zone.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3-Pane Workspace + Active Zone Inspector */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0">
              {/* Left: Host Files */}
              <button
                type="button"
                onClick={() => setActiveZone('files')}
                className={`lg:col-span-3 rounded-xl text-left p-3 border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                  activeZone === 'files'
                    ? 'border-[#FF6A00] bg-[#FFF7ED]'
                    : 'border-[#EBEBEB] bg-white hover:border-[#D4D4D4]'
                }`}
              >
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-[#050505]">
                    1. HOST FILES
                  </div>
                  <div className="space-y-1 font-mono-terminal text-[10px]">
                    <div className="text-[#047857]">notes.txt [CLEARED]</div>
                    <div className="text-[#B45309]">kyc.csv [PII RISK]</div>
                    <div className="text-[#B91C1C]">.env [SECRETS]</div>
                  </div>
                </div>
                <div className="text-[10px] text-[#737373]">
                  SHA-256 Verified
                </div>
              </button>

              {/* Center: Editor & Shell */}
              <button
                type="button"
                onClick={() => setActiveZone('editor')}
                className={`lg:col-span-5 rounded-xl text-left p-3 border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                  activeZone === 'editor'
                    ? 'border-[#FF6A00] bg-[#FFF7ED]'
                    : 'border-[#EBEBEB] bg-white hover:border-[#D4D4D4]'
                }`}
              >
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-[#050505]">
                    2. EDITOR &amp; SHELL
                  </div>
                  <div className="rounded-lg border border-[#EBEBEB] bg-[#FAFAFA] p-2.5 font-mono-terminal text-[10px] space-y-1 text-[#525252]">
                    <div>01 | host_token = [REDACTED]</div>
                    <div>02 | aadhaar_id = [REDACTED]</div>
                    <div>03 | status     = LOCAL_ONLY</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px] font-medium">
                  <span className="px-2 py-0.5 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]">
                    Scan
                  </span>
                  <span className="px-2 py-0.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]">
                    Purge
                  </span>
                  <span className="px-2 py-0.5 rounded-md border border-[#E5E5E5] bg-[#FAFAFA] text-[#262626]">
                    Status
                  </span>
                </div>
              </button>

              {/* Right: Cognitive Chat + Zone Detail */}
              <button
                type="button"
                onClick={() => setActiveZone('chat')}
                className={`lg:col-span-4 rounded-xl text-left p-3 border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                  activeZone === 'chat'
                    ? 'border-[#FF6A00] bg-[#FFF7ED]'
                    : 'border-[#EBEBEB] bg-white hover:border-[#D4D4D4]'
                }`}
              >
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-[#050505]">
                    3. COGNITIVE CHAT
                  </div>
                  <p className="text-[10px] text-[#666666] leading-relaxed">
                    {selectedZone.summary}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F0F0F0] text-[10px]">
                  <span className="inline-flex items-center gap-1.5 text-[#FF6A00] font-medium">
                    <Mic className="w-3.5 h-3.5" />
                    Voice Orb Ready
                  </span>
                  <span className="text-[#737373]">{selectedZone.label}</span>
                </div>
              </button>
            </div>

            {/* Bottom Terminal Bar + Direct Launch */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setActiveZone('terminal')}
                className={`flex-1 min-w-[220px] rounded-xl text-left border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] transition-colors cursor-pointer ${
                  activeZone === 'terminal'
                    ? 'border-[#FF6A00] bg-[#FFF7ED]'
                    : 'border-[#EBEBEB] bg-white hover:border-[#D4D4D4]'
                }`}
              >
                <span className="font-bold text-[#050505]">
                  4. TERMINAL &amp; TELEMETRY
                </span>
                <span className="font-mono-terminal text-[#666666]">
                  &gt; /scan · /status · /purge · Developer Mode
                </span>
              </button>

              <button
                type="button"
                onClick={onLaunch}
                className="stitch-cta-orange px-4 py-2 rounded-xl text-white text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
              >
                <span>
                  {hasActiveSession ? 'Open Workspace' : 'Enter Gate'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </ContainerScroll>
      </section>

      {/* Section 2: Local Scrubbing Engine Spotlight */}
      <section
        id="engine"
        className="border-t border-[#EBEBEB] bg-white py-16 sm:py-24 px-4 sm:px-8"
      >
        <div className="max-w-[1080px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-5 space-y-5">
            <p className="text-xs font-semibold tracking-wide text-[#FF6A00]">
              02 · Pre-Inference Redaction
            </p>
            <h2
              className="text-2xl sm:text-3xl font-bold tracking-tight text-[#050505]"
              style={{ textWrap: 'balance' }}
            >
              Scrub sensitive records before any prompt runs
            </h2>
            <p className="text-[15px] text-[#666666] leading-relaxed">
              Every file dropped into the workspace is hashed locally, audited
              for Indian Aadhaar IDs, phone numbers, and API credentials, and
              masked prior to semantic retrieval.
            </p>

            <div className="space-y-3 pt-2 border-t border-[#EBEBEB] text-sm text-[#262626]">
              <div className="flex items-start gap-3">
                <span className="font-mono-terminal text-xs text-[#666666] pt-0.5 tabular-nums">
                  01.
                </span>
                <span>Compute SHA-256 fingerprint immediately in browser memory</span>
              </div>
              <div className="flex items-start gap-3">
                <span className="font-mono-terminal text-xs text-[#666666] pt-0.5 tabular-nums">
                  02.
                </span>
                <span>Tag risk tiers automatically as Cleared, PII Risk, or Secrets</span>
              </div>
              <div className="flex items-start gap-3">
                <span className="font-mono-terminal text-xs text-[#666666] pt-0.5 tabular-nums">
                  03.
                </span>
                <span>Compare raw and scrubbed buffers side by side at any time</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-[20px] border border-[#EBEBEB] bg-[#FAFAFA] p-5 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-[#EBEBEB]">
                <div className="text-xs sm:text-[13px] font-medium text-[#262626]">
                  <span>config_audit.env</span>
                  <span aria-hidden="true" className="mx-2 text-[#A3A3A3]">
                    ·
                  </span>
                  <span className="font-mono-terminal text-[#DC2626]">
                    [SECRETS]
                  </span>
                </div>

                <div
                  role="tablist"
                  aria-label="Redaction View Toggle"
                  className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#EFEFEF]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={scrubView === 'scrubbed'}
                    onClick={() => setScrubView('scrubbed')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      scrubView === 'scrubbed'
                        ? 'bg-white text-[#050505] shadow-xs'
                        : 'text-[#666666] hover:text-[#050505]'
                    }`}
                  >
                    Scrubbed View
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={scrubView === 'raw'}
                    onClick={() => setScrubView('raw')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      scrubView === 'raw'
                        ? 'bg-white text-[#050505] shadow-xs'
                        : 'text-[#666666] hover:text-[#050505]'
                    }`}
                  >
                    Raw Source
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-[#EBEBEB] bg-white p-4 sm:p-5 font-mono-terminal text-xs sm:text-[13px] leading-6 overflow-x-auto">
                {(scrubView === 'scrubbed'
                  ? SAMPLE_SCRUBBED_LINES
                  : SAMPLE_RAW_LINES
                ).map((item) => {
                  const isRedacted = item.text.includes('[REDACTED_');
                  const isSensitiveRaw =
                    scrubView === 'raw' &&
                    (item.line === '02' ||
                      item.line === '03' ||
                      item.line === '04');

                  return (
                    <div key={item.line} className="flex gap-4 whitespace-pre">
                      <span className="text-[#9CA3AF] select-none tabular-nums">
                        {item.line}
                      </span>
                      <span
                        className={
                          isRedacted
                            ? 'text-[#047857] font-semibold'
                            : isSensitiveRaw
                              ? 'text-[#B45309] font-semibold'
                              : 'text-[#171717]'
                        }
                      >
                        {item.text}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: 2x2 Bento Core Safeguards + Orbital Telemetry Stage */}
      <section
        id="safeguards"
        className="relative overflow-hidden border-t border-[#EBEBEB] bg-[#FAFAFA] py-16 sm:py-24 px-4 sm:px-8"
      >
        <div
          aria-hidden="true"
          className="stitch-dot-grid absolute inset-0 pointer-events-none"
        />

        <div className="relative z-10 max-w-[1080px] mx-auto space-y-12">
          <div className="max-w-xl">
            <p className="text-xs font-semibold tracking-wide text-[#FF6A00] mb-2">
              03 · Security Architecture
            </p>
            <h2
              className="text-2xl sm:text-3xl font-bold tracking-tight text-[#050505] mb-3"
              style={{ textWrap: 'balance' }}
            >
              Four safeguards protecting every local session
            </h2>
            <p className="text-[15px] text-[#666666]">
              Designed from the ground up so raw credentials never cross a
              network boundary.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
            {CORE_SAFEGUARDS.map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.index}
                  className="relative overflow-hidden rounded-[12px] border border-[#EBEBEB] bg-white p-6 sm:p-7 flex flex-col justify-between gap-6"
                >
                  <div
                    aria-hidden="true"
                    className="stitch-card-dots absolute inset-0 pointer-events-none"
                  />

                  <div className="relative z-10 flex items-center justify-between gap-4">
                    <span className="font-mono-terminal text-xs font-medium text-[#737373] tabular-nums">
                      {card.index}
                    </span>
                    <Icon className={`w-5 h-5 ${card.iconTint}`} />
                  </div>

                  <div className="relative z-10 space-y-2">
                    <h3 className="text-base sm:text-lg font-semibold text-[#050505]">
                      {card.title}
                    </h3>
                    <p className="text-sm text-[#666666] leading-relaxed">
                      {card.description}
                    </p>
                  </div>

                  <p className="relative z-10 text-xs text-[#737373] pt-3 border-t border-[#F0F0F0]">
                    {card.detail}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Interactive WebGL Loopback Isolation Stage */}
          <div className="mx-auto max-w-[904px] rounded-[24px] p-2.5 sm:p-3.5 bg-gradient-to-b from-white to-[#EAEAEA] border border-[#E2E2E2] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.12)]">
            <div className="relative rounded-[16px] overflow-hidden border border-[#1E1E1E] bg-[#0A0A0A] aspect-[16/9]">
              <AsteroidBeltPlanet
                height="100%"
                params={{
                  ink: '#f2f0ea',
                  background: '#0A0A0A',
                  center: [0.54, 0.48],
                  size: 1.0,
                  stipple: 'dither',
                  levels: 4,
                }}
              >
                <div className="h-full w-full pointer-events-none flex flex-col justify-between p-5 sm:p-7 text-left">
                  <div className="flex items-center justify-between gap-4 text-[11px] font-mono-terminal text-[#A3A3A3]">
                    <span>AIR-GAPPED MEMORY FIELD</span>
                    <span className="tabular-nums">127.0.0.1:8000</span>
                  </div>

                  <div className="max-w-sm">
                    <p
                      data-shatter
                      className="w-fit text-base sm:text-xl font-bold tracking-tight text-white mb-1"
                    >
                      Zero-Retention Orbit
                    </p>
                    <p
                      data-shatter
                      className="w-fit text-xs text-[#B3B3B3]"
                    >
                      Drag asteroids across the belt to inspect live WebGL isolation
                    </p>
                  </div>
                </div>
              </AsteroidBeltPlanet>
            </div>
          </div>
        </div>
      </section>

      {/* Closing Launch Gate Section */}
      <section
        id="launch"
        className="border-t border-[#EBEBEB] bg-white py-16 sm:py-20 px-4 sm:px-8"
      >
        <div className="max-w-[904px] mx-auto relative overflow-hidden rounded-[20px] border border-[#EBEBEB] bg-[#FAFAFA] p-8 sm:p-12 text-center">
          <div
            aria-hidden="true"
            className="stitch-card-dots absolute inset-0 pointer-events-none"
          />

          <div className="relative z-10 max-w-xl mx-auto space-y-5">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-[#666666]">
              <Lock className="w-3.5 h-3.5 text-[#FF6A00]" />
              <span>4-Step Session Consent · Volatile Erasure Enforced</span>
            </div>

            <h2
              className="text-2xl sm:text-3xl font-bold tracking-tight text-[#050505]"
              style={{ textWrap: 'balance' }}
            >
              Ready to inspect host files without cloud exposure?
            </h2>

            <p className="text-sm sm:text-[15px] text-[#666666] leading-relaxed">
              Proceed through the 4-step verification gate to open the dark
              3-pane workspace, voice orb, and live developer telemetry hub.
            </p>

            <div className="pt-2">
              <button
                type="button"
                onClick={onLaunch}
                className="stitch-cta-orange inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold text-white transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF6A00]"
              >
                <span>
                  {hasActiveSession
                    ? 'Return to Workspace'
                    : 'Enter 4-Step Security Gate'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#EBEBEB] bg-white py-6 px-4 sm:px-8">
        <div className="max-w-[1200px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#666666]">
          <span className="font-semibold text-[#050505]">Cognitive AI</span>
          <div className="flex items-center gap-5">
            {onBackToTitle && (
              <button
                type="button"
                onClick={onBackToTitle}
                className="text-[#666666] hover:text-[#050505] transition-colors cursor-pointer whitespace-nowrap"
              >
                Title Screen
              </button>
            )}
            <span>Local Loopback Architecture · 127.0.0.1:8000</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
