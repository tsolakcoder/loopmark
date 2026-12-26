import {
  Check,
  Footprints,
  MousePointerClick,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import {
  ACTIVITY_LABELS,
  TERRITORY_COLORS,
  type ActiveSession,
  type ActivityType,
} from '../types/territory';
import { formatArea, formatDistance, formatDuration } from '../lib/geometry';

interface LiveControlsBarProps {
  session: ActiveSession | null;
  activity: ActivityType;
  color: string;
  onChangeActivity: (a: ActivityType) => void;
  onChangeColor: (c: string) => void;
  onStartRecording: () => void;
  onCloseShape: () => void;
  onDiscardSession: () => void;
  onStartDemoWalk: () => void;
  onToggleTapToWalk: () => void;
  tapToWalkActive: boolean;
  isSimulating: boolean;
  elapsedMs: number;
  previewAreaM2: number;
  distToStartM: number;
  nearStart: boolean;
}

export function LiveControlsBar({
  session,
  activity,
  color,
  onChangeActivity,
  onChangeColor,
  onStartRecording,
  onCloseShape,
  onDiscardSession,
  onStartDemoWalk,
  onToggleTapToWalk,
  tapToWalkActive,
  isSimulating,
  elapsedMs,
  previewAreaM2,
  distToStartM,
  nearStart,
}: LiveControlsBarProps) {
  const isRecording = Boolean(session);
  const pointCount = session?.trail.length ?? 0;
  const canCloseManually = pointCount >= 3 && previewAreaM2 >= 5;

  if (!isRecording) {
    return (
      <div className="bg-white/95 backdrop-blur-md border border-black/10 shadow-lg rounded-2xl p-3 w-full max-w-[560px]">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          {/* Activity & color row */}
          <div className="flex items-center justify-between gap-2 flex-1 min-w-0">
            <div className="flex items-center gap-0.5 p-0.5 bg-[#F1F1EC] rounded-lg">
              {(['walk', 'run', 'cycle'] as ActivityType[]).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => onChangeActivity(a)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[34px] ${
                    activity === a
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#52525B] hover:text-[#111827]'
                  }`}
                >
                  {ACTIVITY_LABELS[a]}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {TERRITORY_COLORS.slice(0, 5).map((swatch) => {
                const active = color === swatch.hex;
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    aria-label={`Color ${swatch.name}`}
                    onClick={() => onChangeColor(swatch.hex)}
                    className={`w-5 h-5 rounded-full transition-transform ${
                      active ? 'scale-115 ring-2 ring-offset-1 ring-[#111827]' : 'hover:scale-110'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                );
              })}
            </div>
          </div>

          {/* Primary Start CTA */}
          <button
            type="button"
            onClick={onStartRecording}
            className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-[#111827] hover:bg-[#1F2937] active:scale-[0.98] transition-all min-h-[46px] whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Start Tracking</span>
          </button>
        </div>

        {/* Secondary desktop-friendly simulation links */}
        <div className="flex items-center justify-between gap-3 mt-2.5 pt-2 border-t border-black/[0.06] text-xs text-[#52525B]">
          <span className="truncate">
            Walk or run a closed loop to capture the area inside.
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onStartDemoWalk}
              className="flex items-center gap-1 font-medium text-[#0E9F6E] hover:text-[#0B875D] whitespace-nowrap"
            >
              <Footprints className="w-3.5 h-3.5" />
              <span>Demo Loop</span>
            </button>
            <button
              type="button"
              onClick={onToggleTapToWalk}
              className="flex items-center gap-1 font-medium text-[#111827] hover:text-[#0E9F6E] whitespace-nowrap"
            >
              <MousePointerClick className="w-3.5 h-3.5" />
              <span>Draw Walk</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white/95 backdrop-blur-md border border-black/10 shadow-xl rounded-2xl p-3.5 w-full max-w-[560px]">
      {/* Live telemetry strip */}
      <div className="grid grid-cols-4 gap-2 pb-3 border-b border-black/[0.07]">
        <div>
          <p className="text-[11px] text-[#6B7280]">Distance</p>
          <p className="font-mono text-sm sm:text-base font-semibold tabular-nums text-[#111827]">
            {formatDistance(session?.distanceM ?? 0)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[#6B7280]">Preview Area</p>
          <p className="font-mono text-sm sm:text-base font-semibold tabular-nums text-[#111827]">
            {pointCount >= 3 ? formatArea(previewAreaM2) : '—'}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[#6B7280]">To Start</p>
          <p
            className={`font-mono text-sm sm:text-base font-semibold tabular-nums ${
              nearStart ? 'text-[#0E9F6E]' : 'text-[#111827]'
            }`}
          >
            {pointCount >= 2 ? formatDistance(distToStartM) : '—'}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[#6B7280]">Time</p>
          <p className="font-mono text-sm sm:text-base font-semibold tabular-nums text-[#111827]">
            {formatDuration(elapsedMs)}
          </p>
        </div>
      </div>

      {/* Mode hint */}
      <div className="flex items-center justify-between gap-2 py-2 text-xs text-[#52525B]">
        <span className="truncate">
          {isSimulating
            ? 'Simulating GPS walk — watch the loop close automatically.'
            : tapToWalkActive
              ? 'Click points on the map to walk a shape or cross your trail.'
              : pointCount === 0
                ? 'Waiting for your first GPS position…'
                : pointCount < 3
                  ? `Recording ${ACTIVITY_LABELS[session!.activity].toLowerCase()} · ${pointCount} pts logged`
                  : nearStart
                    ? 'Inside start zone — ready to close and claim.'
                    : 'Return near the start pin or cross your path to close automatically.'}
        </span>
      </div>

      {/* Action buttons */}
      <div className="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={onDiscardSession}
          aria-label="Discard trail"
          className="flex items-center justify-center w-11 h-11 rounded-xl border border-black/12 text-[#52525B] hover:text-red-700 hover:border-red-200 hover:bg-red-50 transition-colors shrink-0"
        >
          <Trash2 className="w-4 h-4" />
        </button>

        {!isSimulating && (
          <button
            type="button"
            onClick={onToggleTapToWalk}
            className={`flex items-center justify-center gap-1.5 px-3 h-11 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
              tapToWalkActive
                ? 'bg-[#111827] text-white border-[#111827]'
                : 'border-black/12 text-[#111827] hover:bg-[#F6F6F3]'
            }`}
          >
            <MousePointerClick className="w-3.5 h-3.5" />
            <span>{tapToWalkActive ? 'Tap Mode On' : 'Add Points'}</span>
          </button>
        )}

        <button
          type="button"
          disabled={!canCloseManually}
          onClick={onCloseShape}
          className={`flex-1 flex items-center justify-center gap-2 px-4 h-11 rounded-xl text-sm font-semibold transition-all whitespace-nowrap ${
            canCloseManually
              ? 'bg-[#0E9F6E] hover:bg-[#0B875D] text-white active:scale-[0.98]'
              : 'bg-[#E5E5DF] text-[#71717A] cursor-not-allowed'
          }`}
        >
          {canCloseManually ? (
            <Check className="w-4 h-4" />
          ) : (
            <Square className="w-3.5 h-3.5" />
          )}
          <span>{canCloseManually ? 'Close & Claim Shape' : 'Need 3+ Points'}</span>
        </button>
      </div>
    </div>
  );
}
