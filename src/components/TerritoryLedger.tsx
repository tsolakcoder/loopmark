import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Crosshair,
  Download,
  Trash2,
  X,
} from 'lucide-react';
import {
  ACTIVITY_LABELS,
  TERRITORY_COLORS,
  type ActivityType,
  type AppSettings,
  type Territory,
} from '../types/territory';
import {
  formatArea,
  formatDistance,
  formatDuration,
  formatPace,
} from '../lib/geometry';

interface TerritoryLedgerProps {
  territories: Territory[];
  selectedId: string | null;
  onSelectTerritory: (id: string | null) => void;
  onFocusTerritory: (id: string) => void;
  onUpdateTerritory: (id: string, patch: Partial<Pick<Territory, 'name' | 'notes' | 'color'>>) => void;
  onDeleteTerritory: (id: string) => void;
  onClearAll: () => void;
  onExportGeoJson: (subset?: Territory[]) => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onCloseDrawer: () => void;
  onStartDemoWalk: () => void;
  onRequestLocation: () => void;
  permission: string;
}

type PanelTab = 'territories' | 'settings';
type FilterValue = 'all' | ActivityType;

export function TerritoryLedger({
  territories,
  selectedId,
  onSelectTerritory,
  onFocusTerritory,
  onUpdateTerritory,
  onDeleteTerritory,
  onClearAll,
  onExportGeoJson,
  settings,
  onUpdateSettings,
  onCloseDrawer,
  onStartDemoWalk,
  onRequestLocation,
  permission,
}: TerritoryLedgerProps) {
  const [tab, setTab] = useState<PanelTab>('territories');
  const [filter, setFilter] = useState<FilterValue>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const selectedTerritory = useMemo(
    () => territories.find((t) => t.id === selectedId) ?? null,
    [territories, selectedId]
  );

  const filtered = useMemo(() => {
    const sorted = [...territories].sort((a, b) => b.createdAt - a.createdAt);
    if (filter === 'all') return sorted;
    return sorted.filter((t) => t.activity === filter);
  }, [territories, filter]);

  const totals = useMemo(() => {
    const totalArea = territories.reduce((sum, t) => sum + t.areaM2, 0);
    const totalDistance = territories.reduce((sum, t) => sum + t.perimeterM, 0);
    return { totalArea, totalDistance, count: territories.length };
  }, [territories]);

  const activeTab: PanelTab = selectedTerritory ? 'territories' : tab;

  return (
    <div className="flex flex-col h-full bg-white/95 backdrop-blur-md text-[#111827]">
      {/* Drag handle visible on mobile bottom sheet */}
      <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0">
        <div className="w-10 h-1 rounded-full bg-black/15" />
      </div>

      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-3 pb-2.5 border-b border-black/[0.07] shrink-0">
        {selectedTerritory ? (
          <button
            type="button"
            onClick={() => onSelectTerritory(null)}
            className="flex items-center gap-1.5 text-sm font-medium text-[#111827] hover:text-[#0E9F6E] transition-colors min-h-[36px] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Territories</span>
          </button>
        ) : (
          <div className="flex items-center gap-1 p-0.5 bg-[#F1F1EC] rounded-lg">
            <button
              type="button"
              onClick={() => setTab('territories')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'territories'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#52525B] hover:text-[#111827]'
              }`}
            >
              Territories
            </button>
            <button
              type="button"
              onClick={() => setTab('settings')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#52525B] hover:text-[#111827]'
              }`}
            >
              Settings
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onCloseDrawer}
          aria-label="Close panel"
          className="flex items-center justify-center w-9 h-9 rounded-lg text-[#52525B] hover:text-[#111827] hover:bg-black/[0.04] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto ledger-scroll">
        {selectedTerritory ? (
          <TerritoryDetailView
            territory={selectedTerritory}
            onFocus={() => onFocusTerritory(selectedTerritory.id)}
            onUpdate={(patch) => onUpdateTerritory(selectedTerritory.id, patch)}
            onExport={() => onExportGeoJson([selectedTerritory])}
            onDelete={() => {
              onDeleteTerritory(selectedTerritory.id);
              onSelectTerritory(null);
            }}
          />
        ) : activeTab === 'territories' ? (
          <div className="flex flex-col min-h-full">
            {/* Summary Metrics */}
            <div className="grid grid-cols-3 gap-2 px-4 py-4 border-b border-black/[0.07]">
              <div>
                <p className="text-[11px] font-medium text-[#6B7280]">Claimed</p>
                <p className="mt-0.5 font-display text-lg font-semibold tabular-nums tracking-tight text-[#111827]">
                  {formatArea(totals.totalArea)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[#6B7280]">Loops</p>
                <p className="mt-0.5 font-display text-lg font-semibold tabular-nums tracking-tight text-[#111827]">
                  {totals.count}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[#6B7280]">Distance</p>
                <p className="mt-0.5 font-display text-lg font-semibold tabular-nums tracking-tight text-[#111827]">
                  {formatDistance(totals.totalDistance)}
                </p>
              </div>
            </div>

            {/* Filter controls */}
            {territories.length > 0 && (
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.05]">
                <div className="flex items-center gap-1">
                  {(['all', 'walk', 'run', 'cycle'] as FilterValue[]).map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setFilter(value)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        filter === value
                          ? 'bg-[#111827] text-white'
                          : 'text-[#52525B] hover:bg-black/[0.04] hover:text-[#111827]'
                      }`}
                    >
                      {value === 'all' ? 'All' : ACTIVITY_LABELS[value]}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onExportGeoJson()}
                  title="Export all territories as GeoJSON"
                  className="p-1.5 rounded-md text-[#52525B] hover:text-[#111827] hover:bg-black/[0.04] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* List */}
            {territories.length === 0 ? (
              <div className="flex-1 flex flex-col items-start justify-center px-5 py-10">
                <p className="font-display text-base font-semibold text-[#111827]">
                  No territory claimed yet
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#52525B]">
                  Start tracking, walk or run a closed loop, and your path snaps shut to claim the area inside.
                </p>
                <button
                  type="button"
                  onClick={onStartDemoWalk}
                  className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-[#0E9F6E] hover:bg-[#0B875D] rounded-lg transition-colors min-h-[40px]"
                >
                  Try Demo Loop
                </button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-5 py-8 text-sm text-[#52525B]">
                No {ACTIVITY_LABELS[filter as ActivityType].toLowerCase()} territories recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-black/[0.06]">
                {filtered.map((item) => {
                  const dateLabel = new Date(item.createdAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  });
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectTerritory(item.id);
                        onFocusTerritory(item.id);
                      }}
                      className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-[#F6F6F3] transition-colors min-h-[60px]"
                    >
                      <span
                        className="w-3 h-3 rounded-sm shrink-0"
                        style={{ backgroundColor: item.color }}
                        aria-hidden="true"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-[#111827] truncate">
                          {item.name}
                        </p>
                        <p className="mt-0.5 text-xs text-[#6B7280] flex items-center gap-1.5 truncate">
                          <span>{ACTIVITY_LABELS[item.activity]}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatDistance(item.perimeterM)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{dateLabel}</span>
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#111827] whitespace-nowrap shrink-0">
                        {formatArea(item.areaM2)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Settings View */
          <div className="px-4 py-4 space-y-5">
            <section className="space-y-3">
              <h3 className="text-xs font-semibold text-[#111827]">Location & Tracking</h3>

              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <span className="block text-sm font-medium text-[#111827]">
                    Always-on location
                  </span>
                  <span className="block text-xs text-[#6B7280] mt-0.5">
                    Keep live GPS position active while the app is open.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.alwaysOnLocation}
                  onChange={(e) => onUpdateSettings({ alwaysOnLocation: e.target.checked })}
                  className="mt-1 h-4 w-4 accent-[#0E9F6E]"
                />
              </label>

              {permission === 'denied' && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Browser location permission is blocked. Enable it in your browser site settings, then click Retry.
                  <button
                    type="button"
                    onClick={onRequestLocation}
                    className="block mt-2 font-semibold underline"
                  >
                    Retry location access
                  </button>
                </div>
              )}

              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <span className="block text-sm font-medium text-[#111827]">
                    Auto-close loops
                  </span>
                  <span className="block text-xs text-[#6B7280] mt-0.5">
                    Automatically claim territory when returning to start or crossing your trail.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoCloseLoops}
                  onChange={(e) => onUpdateSettings({ autoCloseLoops: e.target.checked })}
                  className="mt-1 h-4 w-4 accent-[#0E9F6E]"
                />
              </label>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#111827]">Loop snap radius</span>
                  <span className="font-mono tabular-nums text-[#52525B]">
                    {settings.snapRadiusM} m
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={50}
                  step={5}
                  value={settings.snapRadiusM}
                  onChange={(e) => onUpdateSettings({ snapRadiusM: Number(e.target.value) })}
                  className="w-full mt-2 accent-[#0E9F6E]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#111827]">Max GPS inaccuracy filter</span>
                  <span className="font-mono tabular-nums text-[#52525B]">
                    ±{settings.minAccuracyM} m
                  </span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={100}
                  step={5}
                  value={settings.minAccuracyM}
                  onChange={(e) => onUpdateSettings({ minAccuracyM: Number(e.target.value) })}
                  className="w-full mt-2 accent-[#0E9F6E]"
                />
              </div>
            </section>

            <section className="pt-4 border-t border-black/[0.07] space-y-2.5">
              <h3 className="text-xs font-semibold text-[#111827]">Data</h3>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                Territories and trails are stored locally on this device. Export anytime as standard GeoJSON.
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={territories.length === 0}
                  onClick={() => onExportGeoJson()}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-black/12 text-[#111827] hover:bg-[#F6F6F3] disabled:opacity-40 disabled:pointer-events-none min-h-[40px]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export GeoJSON</span>
                </button>
                {territories.length > 0 && !confirmClear && (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="px-3 py-2 text-xs font-semibold rounded-lg border border-red-200 text-red-700 hover:bg-red-50 min-h-[40px]"
                  >
                    Clear All
                  </button>
                )}
                {confirmClear && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                    }}
                    className="px-3 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 min-h-[40px]"
                  >
                    Confirm
                  </button>
                )}
              </div>
            </section>

            <section className="pt-4 border-t border-black/[0.07] text-[11px] leading-relaxed text-[#6B7280]">
              Uses Google Maps Platform for interactive mapping. Your GPS tracking is explicit and revocable anytime above.{' '}
              <a
                href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-[#111827]"
              >
                Maps Terms
              </a>
              {' · '}
              <a
                href="https://policies.google.com/privacy?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-[#111827]"
              >
                Privacy Policy
              </a>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function TerritoryDetailView({
  territory,
  onFocus,
  onUpdate,
  onExport,
  onDelete,
}: {
  territory: Territory;
  onFocus: () => void;
  onUpdate: (patch: Partial<Pick<Territory, 'name' | 'notes' | 'color'>>) => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const closureLabel =
    territory.closureMethod === 'auto-proximity'
      ? 'Closed at start'
      : territory.closureMethod === 'auto-intersection'
        ? 'Self-intersecting loop'
        : 'Manual close';

  return (
    <div className="px-4 py-4 space-y-5">
      <div>
        <input
          type="text"
          value={territory.name}
          onChange={(e) => onUpdate({ name: e.target.value })}
          aria-label="Territory name"
          className="w-full font-display text-xl font-semibold text-[#111827] bg-transparent border-b border-transparent hover:border-black/15 focus:border-[#0E9F6E] focus:outline-none pb-1"
        />
        <p className="mt-1 text-xs text-[#6B7280] flex items-center gap-1.5 flex-wrap">
          <span>{ACTIVITY_LABELS[territory.activity]}</span>
          <span aria-hidden="true">·</span>
          <span>{closureLabel}</span>
          <span aria-hidden="true">·</span>
          <span>
            {new Date(territory.createdAt).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </span>
        </p>
      </div>

      {/* Primary stats */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 py-3 border-y border-black/[0.07]">
        <div>
          <p className="text-[11px] text-[#6B7280]">Area Claimed</p>
          <p className="font-mono text-base font-semibold tabular-nums text-[#111827] mt-0.5">
            {formatArea(territory.areaM2)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[#6B7280]">Perimeter</p>
          <p className="font-mono text-base font-semibold tabular-nums text-[#111827] mt-0.5">
            {formatDistance(territory.perimeterM)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[#6B7280]">Duration</p>
          <p className="font-mono text-sm font-medium tabular-nums text-[#111827] mt-0.5">
            {formatDuration(territory.durationMs)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[#6B7280]">Avg Pace</p>
          <p className="font-mono text-sm font-medium tabular-nums text-[#111827] mt-0.5">
            {formatPace(territory.perimeterM, territory.durationMs)}
          </p>
        </div>
      </div>

      {/* Color selector */}
      <div>
        <p className="text-xs font-medium text-[#111827] mb-2">Map color</p>
        <div className="flex items-center gap-2">
          {TERRITORY_COLORS.map((c) => {
            const active = territory.color === c.hex;
            return (
              <button
                key={c.hex}
                type="button"
                aria-label={c.name}
                onClick={() => onUpdate({ color: c.hex })}
                className={`w-7 h-7 rounded-full transition-transform ${
                  active ? 'scale-110 ring-2 ring-offset-2 ring-[#111827]' : 'hover:scale-105'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            );
          })}
        </div>
      </div>

      {/* Notes */}
      <div>
        <label htmlFor="territory-notes" className="block text-xs font-medium text-[#111827] mb-1.5">
          Notes
        </label>
        <textarea
          id="territory-notes"
          rows={3}
          value={territory.notes ?? ''}
          onChange={(e) => onUpdate({ notes: e.target.value })}
          placeholder="Add route notes, landmark memories, or terrain conditions…"
          className="w-full px-3 py-2 text-xs text-[#111827] bg-[#F6F6F3] rounded-lg border border-black/[0.08] focus:bg-white focus:border-[#0E9F6E] focus:outline-none resize-none"
        />
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={onFocus}
          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#111827] text-white hover:bg-[#1F2937] min-h-[40px]"
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>Center Map</span>
        </button>
        <button
          type="button"
          onClick={onExport}
          title="Export as GeoJSON"
          className="flex items-center justify-center w-10 h-10 rounded-lg border border-black/12 text-[#111827] hover:bg-[#F6F6F3]"
        >
          <Download className="w-4 h-4" />
        </button>
        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            title="Delete territory"
            className="flex items-center justify-center w-10 h-10 rounded-lg border border-red-200 text-red-700 hover:bg-red-50"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onDelete}
            className="px-3 h-10 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 whitespace-nowrap"
          >
            Delete
          </button>
        )}
      </div>
    </div>
  );
}
