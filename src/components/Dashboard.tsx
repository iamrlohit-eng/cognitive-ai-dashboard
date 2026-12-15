import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { getTelemetry, OFFLINE_TELEMETRY } from '../services/api';
import type { TelemetryData } from '../types';

interface DashboardProps {
  onBackToEditor: () => void;
  onBackendStatusChange: (online: boolean) => void;
}

export default function Dashboard({
  onBackToEditor,
  onBackendStatusChange,
}: DashboardProps) {
  const [data, setData] = useState<TelemetryData>(OFFLINE_TELEMETRY);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const fetchTelemetry = useCallback(async () => {
    setIsRefreshing(true);
    const telemetry = await getTelemetry();
    setData(telemetry);
    onBackendStatusChange(telemetry.online);
    setIsRefreshing(false);
  }, [onBackendStatusChange]);

  useEffect(() => {
    fetchTelemetry();
    const interval = setInterval(fetchTelemetry, 2000);
    return () => clearInterval(interval);
  }, [fetchTelemetry]);

  return (
    <div className="fixed inset-0 top-[52px] z-40 bg-[#FAFAFA] text-[#050505] overflow-y-auto p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header Bar */}
        <div className="rounded-2xl border border-[#EBEBEB] bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div>
            <h1 className="text-base sm:text-xl font-bold tracking-tight text-[#050505]">
              DEVELOPER MODE &amp; CYBERSECURITY TELEMETRY HUB
            </h1>
            <p className="text-xs text-[#666666] mt-1">
              Endpoint: /api/telemetry (Port {data.port}) · Auto-refresh 2s
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={fetchTelemetry}
              disabled={isRefreshing}
              className="stitch-cta-orange inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white transition-all cursor-pointer whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              <span>Refresh Telemetry</span>
            </button>

            <button
              type="button"
              onClick={onBackToEditor}
              className="stitch-cta-charcoal inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white transition-all cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Workspace</span>
            </button>
          </div>
        </div>

        {/* 4 Telemetry Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: FastAPI Status */}
          <div className="relative overflow-hidden rounded-2xl border border-[#EBEBEB] bg-white p-5 space-y-3">
            <div
              aria-hidden="true"
              className="stitch-card-dots absolute inset-0 pointer-events-none"
            />
            <div className="relative z-10 flex items-center justify-between text-xs text-[#737373]">
              <span className="font-mono-terminal">CARD 01</span>
              <span
                className={`px-2 py-0.5 rounded-md border font-mono-terminal font-bold ${
                  data.online
                    ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]'
                    : 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
                }`}
              >
                {data.online ? 'ONLINE' : 'FALLBACK'}
              </span>
            </div>
            <div className="relative z-10">
              <div className="text-xs text-[#666666]">COGNITIVE ENGINE</div>
              <div
                className={`text-2xl font-bold mt-1 ${
                  data.online ? 'text-[#047857]' : 'text-[#B45309]'
                }`}
              >
                {data.online ? 'ONLINE' : 'FALLBACK'}
              </div>
            </div>
            <div className="relative z-10 pt-2.5 border-t border-[#F0F0F0] flex items-center justify-between text-xs text-[#666666] tabular-nums">
              <span>Port: {data.port}</span>
              <span>Latency: {data.latencyMs} ms</span>
            </div>
          </div>

          {/* Card 2: Host Data */}
          <div className="relative overflow-hidden rounded-2xl border border-[#EBEBEB] bg-white p-5 space-y-3">
            <div
              aria-hidden="true"
              className="stitch-card-dots absolute inset-0 pointer-events-none"
            />
            <div className="relative z-10 flex items-center justify-between text-xs text-[#737373]">
              <span className="font-mono-terminal">CARD 02</span>
              <span className="font-medium text-[#525252]">CORPUS</span>
            </div>
            <div className="relative z-10">
              <div className="text-xs text-[#666666]">
                Total Host Data Loaded
              </div>
              <div className="text-2xl font-bold text-[#050505] mt-1 tabular-nums">
                {data.total_data_mb.toFixed(4)} MB
              </div>
            </div>
            <div className="relative z-10 pt-2.5 border-t border-[#F0F0F0] flex items-center justify-between text-xs text-[#666666] tabular-nums">
              <span>Total Files: {data.total_files}</span>
              <span>Total Chunks: {data.total_chunks}</span>
            </div>
          </div>

          {/* Card 3: Security Blocks */}
          <div className="relative overflow-hidden rounded-2xl border border-[#EBEBEB] bg-white p-5 space-y-3">
            <div
              aria-hidden="true"
              className="stitch-card-dots absolute inset-0 pointer-events-none"
            />
            <div className="relative z-10 flex items-center justify-between text-xs text-[#737373]">
              <span className="font-mono-terminal">CARD 03</span>
              <span className="font-medium text-[#525252]">FIREWALL</span>
            </div>
            <div className="relative z-10">
              <div className="text-xs text-[#666666]">PII Blocked</div>
              <div className="text-2xl font-bold text-[#B45309] mt-1 tabular-nums">
                {data.pii_blocked}
              </div>
            </div>
            <div className="relative z-10 pt-2.5 border-t border-[#F0F0F0] flex items-center justify-between text-xs text-[#666666] tabular-nums">
              <span>
                Injections:{' '}
                <span className="font-semibold text-[#B91C1C]">
                  {data.injection_attempts}
                </span>
              </span>
              <span>
                Secrets:{' '}
                <span className="font-semibold text-[#B91C1C]">
                  {data.secrets_blocked}
                </span>
              </span>
            </div>
          </div>

          {/* Card 4: Hardware & Logs */}
          <div className="relative overflow-hidden rounded-2xl border border-[#EBEBEB] bg-white p-5 space-y-3">
            <div
              aria-hidden="true"
              className="stitch-card-dots absolute inset-0 pointer-events-none"
            />
            <div className="relative z-10 flex items-center justify-between text-xs text-[#737373]">
              <span className="font-mono-terminal">CARD 04</span>
              <span className="font-medium text-[#525252]">RUNTIME</span>
            </div>
            <div className="relative z-10">
              <div className="text-xs text-[#666666]">VRAM Allocation</div>
              <div className="text-2xl font-bold text-[#FF6A00] mt-1 tabular-nums">
                {data.vram_usage || '4.1 GB / 8 GB'}
              </div>
            </div>
            <div className="relative z-10 pt-2.5 border-t border-[#F0F0F0] flex items-center justify-between text-xs text-[#666666] tabular-nums">
              <span>CPU: {data.cpu_usage || '14%'}</span>
              <span>Firewall Logs: {data.firewall_logs.length}</span>
            </div>
          </div>
        </div>

        {/* Firewall Logs Table */}
        <div className="rounded-2xl border border-[#EBEBEB] bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#EBEBEB] bg-[#FAFAFA] flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold tracking-wider text-[#050505]">
              FIREWALL LOGS
            </h2>
            <span className="font-mono-terminal text-xs text-[#666666] tabular-nums">
              {data.firewall_logs.length} events
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#EBEBEB] text-[#666666] bg-[#FAFAFA]">
                  <th className="py-2.5 px-5 font-semibold whitespace-nowrap">
                    TIMESTAMP
                  </th>
                  <th className="py-2.5 px-5 font-semibold whitespace-nowrap">
                    ACTION
                  </th>
                  <th className="py-2.5 px-5 font-semibold">DETAIL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F0F0]">
                {data.firewall_logs.length === 0 ? (
                  <tr>
                    <td
                      colSpan={3}
                      className="py-8 px-5 text-center text-[#737373]"
                    >
                      No firewall security events recorded in this session.
                    </td>
                  </tr>
                ) : (
                  data.firewall_logs.map((log, idx) => (
                    <tr key={idx} className="hover:bg-[#FAFAFA]">
                      <td className="py-2.5 px-5 font-mono-terminal text-[#666666] tabular-nums whitespace-nowrap">
                        {log.timestamp}
                      </td>
                      <td className="py-2.5 px-5 font-mono-terminal font-bold whitespace-nowrap">
                        <span
                          className={
                            log.severity === 'CRITICAL' ||
                            log.action.toLowerCase().includes('block') ||
                            log.action.toLowerCase().includes('secret')
                              ? 'text-[#B91C1C]'
                              : log.severity === 'MEDIUM' ||
                                  log.severity === 'HIGH' ||
                                  log.action.toLowerCase().includes('pii') ||
                                  log.action.toLowerCase().includes('mask') ||
                                  log.action.toLowerCase().includes('erasure')
                                ? 'text-[#B45309]'
                                : 'text-[#047857]'
                          }
                        >
                          {log.action}
                        </span>
                      </td>
                      <td className="py-2.5 px-5 text-[#262626]">
                        {log.detail || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
