import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Captions,
  CheckCircle2,
  HeartPulse,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  Video,
} from 'lucide-react';
import type { CareGuideChapter, CareGuideItem } from '../types/karncare.ts';

const CATEGORY_TABS = [
  { id: 'all', label: 'All Guides' },
  { id: 'wound_care', label: 'Wound & Bandaging' },
  { id: 'vitals_monitoring', label: 'Vital Signs' },
  { id: 'mobility_transfer', label: 'Mobility' },
  { id: 'diabetes_care', label: 'Diabetes' },
  { id: 'general_nursing', label: 'General Nursing' },
  { id: 'respiratory_care', label: 'Respiratory' },
] as const;

function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface PlayerVisualProps {
  guide: CareGuideItem;
  chapter: CareGuideChapter;
  isPlaying: boolean;
  progressPercent: number;
}

const PlaceholderVideoStageVisual: React.FC<PlayerVisualProps> = ({
  guide,
  chapter,
  isPlaying,
  progressPercent,
}) => {
  const cue = chapter.visualCue;

  if (guide.category === 'wound_care') {
    return (
      <svg
        viewBox="0 0 480 220"
        className="h-full w-full max-h-[210px]"
        role="img"
        aria-label={`${guide.title} - ${chapter.title}`}
      >
        {/* Forearm silhouette */}
        <rect x="70" y="76" width="340" height="68" rx="34" fill="#1E293B" stroke="#475569" strokeWidth="2" />
        {/* Sterile dressing pad */}
        <rect
          x="185"
          y="88"
          width="110"
          height="44"
          rx="8"
          fill={cue === 'hygiene_prep' ? '#334155' : '#F8FAFC'}
          stroke="#0D9488"
          strokeWidth="2"
        />
        {/* Wound / saline indicator */}
        {cue === 'saline_clean' && (
          <g>
            <circle cx="240" cy="110" r="14" fill="#0EA5E9" fillOpacity="0.25" stroke="#38BDF8" strokeWidth="2" />
            <line x1="226" y1="110" x2="254" y2="110" stroke="#38BDF8" strokeWidth="2" strokeDasharray="4 3" />
          </g>
        )}
        {/* Figure-8 overlapping wrap bands */}
        {(cue === 'figure_eight_wrap' || cue === 'circulation_check') && (
          <g stroke="#14B8A6" strokeWidth="10" strokeOpacity="0.55" fill="none">
            <path d="M160 76 L205 144" />
            <path d="M195 76 L240 144" />
            <path d="M230 76 L275 144" />
            <path d="M265 76 L310 144" />
          </g>
        )}
        {/* Distal nailbed circulation check callout */}
        {cue === 'circulation_check' && (
          <g>
            <circle cx="385" cy="110" r="16" fill="#10B981" fillOpacity="0.22" stroke="#34D399" strokeWidth="2" />
            <text x="385" y="114" textAnchor="middle" fill="#D1FAE5" fontSize="11" fontFamily="monospace">
              &lt;2s
            </text>
          </g>
        )}
        <text x="240" y="182" textAnchor="middle" fill="#94A3B8" fontSize="12" fontFamily="monospace">
          {chapter.title.toUpperCase()} · {Math.round(progressPercent)}% COMPLETE
        </text>
      </svg>
    );
  }

  if (guide.category === 'vitals_monitoring') {
    return (
      <svg
        viewBox="0 0 480 220"
        className="h-full w-full max-h-[210px]"
        role="img"
        aria-label={`${guide.title} - ${chapter.title}`}
      >
        {/* Clinical monitor card */}
        <rect x="64" y="34" width="352" height="132" rx="12" fill="#0B1220" stroke="#334155" strokeWidth="2" />
        {/* ECG / SpO2 trace */}
        <polyline
          points="84,90 120,90 132,68 144,112 156,56 168,96 184,90 230,90 242,68 254,112 266,56 278,96 294,90 330,90"
          fill="none"
          stroke={isPlaying ? '#2DD4BF' : '#14B8A6'}
          strokeWidth="2.5"
        />
        {/* Live reference metrics */}
        <text x="348" y="68" fill="#94A3B8" fontSize="10" fontFamily="monospace">
          BP (mmHg)
        </text>
        <text x="348" y="86" fill="#F8FAFC" fontSize="16" fontWeight="bold" fontFamily="monospace">
          122/78
        </text>
        <text x="348" y="112" fill="#94A3B8" fontSize="10" fontFamily="monospace">
          SpO2 · PULSE
        </text>
        <text x="348" y="130" fill="#34D399" fontSize="15" fontWeight="bold" fontFamily="monospace">
          98% · 74
        </text>
        <text x="84" y="142" fill="#CBD5E1" fontSize="11" fontFamily="monospace">
          STAGE: {chapter.title}
        </text>
        <text x="240" y="192" textAnchor="middle" fill="#94A3B8" fontSize="12" fontFamily="monospace">
          {chapter.title.toUpperCase()} · {Math.round(progressPercent)}% COMPLETE
        </text>
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 480 220"
      className="h-full w-full max-h-[210px]"
      role="img"
      aria-label={`${guide.title} - ${chapter.title}`}
    >
      <rect x="64" y="34" width="352" height="132" rx="12" fill="#1E293B" stroke="#334155" strokeWidth="2" />
      {guide.chapters.map((ch, idx) => {
        const x = 96 + idx * 96;
        const active = ch.timestampSec === chapter.timestampSec;
        return (
          <g key={ch.timestampSec}>
            {idx > 0 && (
              <line x1={x - 68} y1="92" x2={x - 24} y2="92" stroke="#475569" strokeWidth="2" />
            )}
            <circle
              cx={x}
              cy="92"
              r={active ? '18' : '14'}
              fill={active ? '#0F766E' : '#0F172A'}
              stroke={active ? '#5EEAD4' : '#475569'}
              strokeWidth="2.5"
            />
            <text
              x={x}
              y="96"
              textAnchor="middle"
              fill="#F8FAFC"
              fontSize="11"
              fontWeight="bold"
              fontFamily="monospace"
            >
              0{idx + 1}
            </text>
          </g>
        );
      })}
      <text x="240" y="142" textAnchor="middle" fill="#E2E8F0" fontSize="12" fontWeight="bold">
        {chapter.title}
      </text>
      <text x="240" y="192" textAnchor="middle" fill="#94A3B8" fontSize="12" fontFamily="monospace">
        {guide.categoryLabel.toUpperCase()} · {Math.round(progressPercent)}% COMPLETE
      </text>
    </svg>
  );
};

export const CareGuidesPanel: React.FC = () => {
  const [guides, setGuides] = useState<CareGuideItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedGuideId, setSelectedGuideId] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 1.25 | 1.5>(1);
  const [showCaptions, setShowCaptions] = useState(true);

  const fetchGuides = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/care-guides');
      if (!res.ok) {
        throw new Error(`Unable to fetch Care Guides (${res.status})`);
      }
      const data = (await res.json()) as { guides?: CareGuideItem[] };
      const list = Array.isArray(data.guides) ? data.guides : [];
      setGuides(list);
      if (list.length > 0) {
        setSelectedGuideId((prev) => (list.some((g) => g.id === prev) ? prev : list[0].id));
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Care Guides.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchGuides();
  }, [fetchGuides]);

  const filteredGuides = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return guides.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q) ||
        item.instructor.toLowerCase().includes(q)
      );
    });
  }, [guides, selectedCategory, searchQuery]);

  const activeGuide = useMemo(
    () =>
      guides.find((g) => g.id === selectedGuideId) ||
      filteredGuides[0] ||
      guides[0] ||
      null,
    [guides, filteredGuides, selectedGuideId]
  );

  // Advance simulated playback clock when playing
  useEffect(() => {
    if (!isPlaying || !activeGuide) return;
    const intervalMs = Math.round(1000 / playbackSpeed);
    const timer = window.setInterval(() => {
      setCurrentTimeSec((prev) => {
        if (prev + 1 >= activeGuide.durationSeconds) {
          setIsPlaying(false);
          return activeGuide.durationSeconds;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, playbackSpeed, activeGuide]);

  const activeChapter = useMemo(() => {
    if (!activeGuide || activeGuide.chapters.length === 0) return null;
    let current = activeGuide.chapters[0];
    for (const ch of activeGuide.chapters) {
      if (currentTimeSec >= ch.timestampSec) {
        current = ch;
      }
    }
    return current;
  }, [activeGuide, currentTimeSec]);

  const handleSelectGuide = (guide: CareGuideItem) => {
    setSelectedGuideId(guide.id);
    setCurrentTimeSec(0);
    setIsPlaying(true);
  };

  const handleSeek = (nextSec: number) => {
    if (!activeGuide) return;
    const clamped = Math.max(0, Math.min(activeGuide.durationSeconds, nextSec));
    setCurrentTimeSec(clamped);
  };

  const handleTogglePlay = () => {
    if (!activeGuide) return;
    if (currentTimeSec >= activeGuide.durationSeconds) {
      setCurrentTimeSec(0);
    }
    setIsPlaying((prev) => !prev);
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="h-80 animate-pulse rounded-xl bg-slate-100 lg:col-span-7" />
          <div className="h-80 animate-pulse rounded-xl bg-slate-100 lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
        <div className="font-semibold">Unable to load Home Nursing Care Guides</div>
        <p className="mt-1 text-xs">{errorMsg}</p>
        <button
          type="button"
          onClick={() => void fetchGuides()}
          className="mt-3 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
        >
          Retry
        </button>
      </div>
    );
  }

  const progressPct =
    activeGuide && activeGuide.durationSeconds > 0
      ? Math.min(100, (currentTimeSec / activeGuide.durationSeconds) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-teal-700" />
              <h2 className="text-lg font-semibold text-slate-900">
                Home Nursing Care Guides & Video Demonstrations
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Clinician-reviewed visual guides for families and caregivers covering bandaging, vital signs monitoring, safe patient transfers, and home equipment care.
            </p>
          </div>
          <div className="font-mono text-xs tabular-nums text-slate-600">
            {guides.length} verified training videos
          </div>
        </div>
      </div>

      {/* Main Split: Placeholder Video Player + Playlist */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Interactive Placeholder Video Player & Step Breakdown */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          {activeGuide && activeChapter ? (
            <div className="space-y-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-slate-500">
                  <span className="font-semibold text-teal-700">{activeGuide.code}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeGuide.categoryLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeGuide.difficulty}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeGuide.durationLabel}</span>
                </div>
                <h3 className="mt-1 text-lg font-semibold text-slate-900">{activeGuide.title}</h3>
                <p className="mt-0.5 text-xs text-slate-600">{activeGuide.instructor}</p>
              </div>

              {/* Placeholder 16:9 Video Stage */}
              <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                <div className="flex aspect-video flex-col justify-between p-4">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                    <span className="font-mono font-semibold text-teal-300">
                      {isPlaying ? 'PLAYING GUIDE' : 'PAUSED'} · {activeGuide.code}
                    </span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {formatDurationClock(currentTimeSec)} / {activeGuide.durationLabel}
                    </span>
                  </div>

                  <div className="my-auto flex items-center justify-center py-2">
                    <PlaceholderVideoStageVisual
                      guide={activeGuide}
                      chapter={activeChapter}
                      isPlaying={isPlaying}
                      progressPercent={progressPct}
                    />
                  </div>

                  {showCaptions && (
                    <div className="rounded-lg bg-slate-900/90 px-3.5 py-2 text-center text-xs leading-relaxed text-slate-100">
                      {activeChapter.caption}
                    </div>
                  )}
                </div>
              </div>

              {/* Player Scrubber & Transport Controls */}
              <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <input
                  type="range"
                  aria-label="Seek video timeline"
                  min={0}
                  max={activeGuide.durationSeconds}
                  value={currentTimeSec}
                  onChange={(e) => handleSeek(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-teal-700"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleTogglePlay}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
                    >
                      {isPlaying ? (
                        <>
                          <Pause className="h-3.5 w-3.5" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          {currentTimeSec > 0 && currentTimeSec < activeGuide.durationSeconds
                            ? 'Resume'
                            : 'Play Guide'}
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSeek(currentTimeSec - 10)}
                      aria-label="Rewind 10 seconds"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="h-3 w-3" />
                      10s
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSeek(currentTimeSec + 10)}
                      aria-label="Forward 10 seconds"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                    >
                      <RotateCw className="h-3 w-3" />
                      10s
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCaptions((c) => !c)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                        showCaptions
                          ? 'border-teal-700 bg-teal-50 text-teal-800'
                          : 'border-slate-300 bg-white text-slate-600'
                      }`}
                    >
                      <Captions className="h-3.5 w-3.5" />
                      Captions
                    </button>

                    <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5">
                      {([1, 1.25, 1.5] as const).map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => setPlaybackSpeed(spd)}
                          className={`rounded px-2 py-1 font-mono text-[11px] tabular-nums ${
                            playbackSpeed === spd
                              ? 'bg-white font-semibold text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Timed Video Chapters */}
              <div>
                <div className="text-xs font-semibold text-slate-900">Video Chapters</div>
                <div className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
                  {activeGuide.chapters.map((ch, idx) => {
                    const isActiveCh = ch.timestampSec === activeChapter.timestampSec;
                    return (
                      <button
                        key={ch.timestampSec}
                        type="button"
                        onClick={() => {
                          handleSeek(ch.timestampSec);
                          setIsPlaying(true);
                        }}
                        className={`flex w-full items-start justify-between gap-3 py-2.5 px-2 text-left transition-colors hover:bg-slate-50 ${
                          isActiveCh ? 'bg-teal-50/50' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900">
                            {idx + 1}. {ch.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-600">{ch.caption}</div>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-teal-800">
                          {formatDurationClock(ch.timestampSec)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Supplies & Clinical Escalation Warning */}
              <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" />
                    Supplies Needed Before Starting
                  </div>
                  <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
                    {activeGuide.suppliesNeeded.map((item) => (
                      <li key={item}>· {item}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-800" />
                    When to Escalate to Clinician
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-amber-900">
                    {activeGuide.safetyEscalationNote}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">
              Select a care guide video from the catalog to begin watching.
            </div>
          )}
        </div>

        {/* Right: Filterable Nursing Video Library */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Video className="h-4 w-4 text-teal-700" />
              <h3 className="text-base font-semibold text-slate-900">Video Library</h3>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {filteredGuides.length} of {guides.length}
            </span>
          </div>

          <div className="mt-3 space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search bandaging, vitals, insulin..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs text-slate-900"
              />
            </div>

            <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
              {CATEGORY_TABS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    selectedCategory === cat.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {filteredGuides.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No nursing care guides match your search or selected category.
              </div>
            ) : (
              filteredGuides.map((guide) => {
                const isSelected = activeGuide?.id === guide.id;
                return (
                  <button
                    key={guide.id}
                    type="button"
                    onClick={() => handleSelectGuide(guide)}
                    className={`flex w-full items-start gap-3 py-3.5 px-2.5 text-left transition-colors hover:bg-slate-50 ${
                      isSelected ? 'bg-teal-50/60' : ''
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                        isSelected
                          ? 'border-[#159B91] bg-[#159B91] text-white'
                          : 'border-[#123B63]/15 bg-[#F7F9FB] text-[#0F766E]'
                      }`}
                    >
                      {guide.category === 'vitals_monitoring' ? (
                        <HeartPulse className="h-4 w-4" />
                      ) : (
                        <Play className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] tabular-nums text-slate-500">
                        <span className="font-semibold text-teal-800">{guide.code}</span>
                        <span aria-hidden="true">·</span>
                        <span>{guide.categoryLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{guide.durationLabel}</span>
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-slate-900">
                        {guide.title}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">
                        {guide.summary}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
