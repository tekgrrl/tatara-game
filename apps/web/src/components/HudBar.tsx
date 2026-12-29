import type { SemanticObservation } from '@tatara/contracts';
import type { CityViewMode, FontScale } from '../types';

export interface HudBarProps {
  observation: SemanticObservation;
  nextRpInSec: number | null;
  cityViewMode: CityViewMode;
  highContrast: boolean;
  reducedMotion: boolean;
  fontScale: FontScale;
  busy: boolean;
  onChangeCityViewMode: (mode: CityViewMode) => void;
  onToggleHighContrast: () => void;
  onToggleReducedMotion: () => void;
  onChangeFontScale: (scale: FontScale) => void;
  onDevTick: () => void;
}

const FONT_SCALES: readonly FontScale[] = [100, 125, 150, 175, 200];

function formatDuration(sec: number | null): string {
  if (sec === null) return 'Full';
  if (sec <= 0) return 'Now';
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${remMins}m`;
  }
  if (mins > 0) {
    return `${mins}m ${remSec}s`;
  }
  return `${remSec}s`;
}

function formatHappinessLabel(tier: SemanticObservation['happiness']['tier']): string {
  switch (tier) {
    case 'enthusiastic':
      return 'Enthusiastic';
    case 'content':
      return 'Content';
    case 'unhappy':
      return 'Unhappy';
  }
}

export function HudBar({
  observation,
  nextRpInSec,
  cityViewMode,
  highContrast,
  reducedMotion,
  fontScale,
  busy,
  onChangeCityViewMode,
  onToggleHighContrast,
  onToggleReducedMotion,
  onChangeFontScale,
  onDevTick,
}: HudBarProps) {
  const { resources, population, happiness } = observation;
  const effectiveNextRp = nextRpInSec ?? resources.nextRpInSec;
  const multiplierPct = Math.round(happiness.productivityMultiplier * 100);

  return (
    <header className="hud-bar" aria-label="City status and display controls">
      <div className="hud-row">
        <div className="hud-brand">
          <h1 className="hud-title">Tatara: Ages of Making</h1>
          <span className="hud-era-badge">{observation.eraName}</span>
          <span className="hud-subtitle">
            {observation.cityName} &middot; {observation.playerName} &middot; Score{' '}
            {observation.score.toLocaleString()}
          </span>
        </div>

        <ul className="hud-metrics" aria-label="City resources and status">
          <li className="hud-metric">
            <span className="hud-metric-label">Coins</span>
            <span className="hud-metric-value">{resources.coins.toLocaleString()}</span>
          </li>
          <li className="hud-metric">
            <span className="hud-metric-label">Supplies</span>
            <span className="hud-metric-value">{resources.supplies.toLocaleString()}</span>
          </li>
          <li className="hud-metric">
            <span className="hud-metric-label">Research</span>
            <span className="hud-metric-value">
              {resources.researchPoints}/{resources.maxRegenPoints} RP
            </span>
            <span className="hud-metric-sub" title="Time until next regenerated Research Point">
              ({effectiveNextRp === null ? 'Max' : `+1 in ${formatDuration(effectiveNextRp)}`})
            </span>
          </li>
          <li className="hud-metric">
            <span className="hud-metric-label">Population</span>
            <span className="hud-metric-value">{population.available} free</span>
            <span className="hud-metric-sub">
              ({population.used}/{population.total} used)
            </span>
          </li>
          <li className="hud-metric">
            <span className="hud-metric-label">Happiness</span>
            <span className="hud-metric-value">
              {formatHappinessLabel(happiness.tier)} ({multiplierPct}%)
            </span>
            <span className="hud-metric-sub">
              {happiness.provided}/{happiness.required}
            </span>
          </li>
        </ul>
      </div>

      <div className="hud-row">
        <div className="hud-controls" role="toolbar" aria-label="View mode and accessibility tools">
          <div className="hud-group" role="group" aria-label="City view mode">
            <button
              type="button"
              className="hud-btn"
              aria-pressed={cityViewMode === 'visual'}
              onClick={() => onChangeCityViewMode('visual')}
            >
              Visual Isometric
            </button>
            <button
              type="button"
              className="hud-btn"
              aria-pressed={cityViewMode === 'accessible'}
              onClick={() => onChangeCityViewMode('accessible')}
            >
              Accessible Semantic
            </button>
            <button
              type="button"
              className="hud-btn"
              aria-pressed={cityViewMode === 'split'}
              onClick={() => onChangeCityViewMode('split')}
            >
              Split
            </button>
          </div>

          <button
            type="button"
            className="hud-btn"
            aria-pressed={highContrast}
            onClick={onToggleHighContrast}
          >
            {highContrast ? 'High Contrast: On' : 'High Contrast'}
          </button>

          <button
            type="button"
            className="hud-btn"
            aria-pressed={reducedMotion}
            onClick={onToggleReducedMotion}
          >
            {reducedMotion ? 'Reduced Motion: On' : 'Reduced Motion'}
          </button>

          <label className="hud-select-label">
            <span>Text Size</span>
            <select
              className="hud-select"
              aria-label="Font scale"
              value={fontScale}
              onChange={(e) => onChangeFontScale(Number(e.target.value) as FontScale)}
            >
              {FONT_SCALES.map((scale) => (
                <option key={scale} value={scale}>
                  {scale}%
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="hud-controls">
          <button
            type="button"
            className="hud-btn hud-btn-accent"
            disabled={busy}
            onClick={onDevTick}
            title="Advance world simulation by 1 hour and run emulated community turns"
          >
            {busy ? 'Working…' : 'Dev Tick (+1h)'}
          </button>
        </div>
      </div>
    </header>
  );
}
