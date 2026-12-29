import type { SemanticObservation } from '@tatara/contracts';
import type { FontScale } from '../types';

export interface HudBarProps {
  highContrast: boolean;
  reducedMotion: boolean;
  soundEnabled: boolean;
  fontScale: FontScale;
  busy: boolean;
  onToggleHighContrast: () => void;
  onToggleReducedMotion: () => void;
  onToggleSound: () => void;
  onChangeFontScale: (scale: FontScale) => void;
  onOpenCommandPalette: () => void;
  onDevTick: () => void;
}

export interface PlayerStatusBarProps {
  observation: SemanticObservation;
  nextRpInSec: number | null;
  busy: boolean;
  isVisiting: boolean;
  onCollectAll: () => void;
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

/* === Custom Bold SVG Emblems (aria-hidden, non-color-only recognition) === */

function CityCrestIcon() {
  return (
    <svg
      className="stat-svg"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Shield / hearth arch */}
      <path
        d="M4 5.5C4 4.7 4.7 4 5.5 4H18.5C19.3 4 20 4.7 20 5.5V12.5C20 17 16.5 20 12 21.5C7.5 20 4 17 4 12.5V5.5Z"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      {/* Tatara flame inside crest */}
      <path
        d="M12 7.5C13.6 9.4 15 11 15 13C15 14.7 13.7 16 12 16C10.3 16 9 14.7 9 13C9 11.7 9.7 10.6 10.6 9.6C10.9 10.5 11.4 10.9 11.9 10.9C11.5 9.7 11.6 8.5 12 7.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

function CoinsIcon() {
  return (
    <svg
      className="stat-svg"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Outer coin ring */}
      <circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="2.3" />
      {/* Inner minted ring */}
      <circle cx="12" cy="12" r="6" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 1.8" />
      {/* Center diamond emblem */}
      <path d="M12 8.2L15.2 12L12 15.8L8.8 12L12 8.2Z" fill="currentColor" />
    </svg>
  );
}

function SuppliesIcon() {
  return (
    <svg
      className="stat-svg"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Hammer head + handle */}
      <path
        d="M8.5 4.2H16.5V8H13.5V10.5H11V8H8.5V4.2Z"
        fill="currentColor"
      />
      {/* Anvil top & horn */}
      <path
        d="M3.5 11.8H20.5V13.8C20.5 15.3 19.2 16.4 17.5 16.4H16.2L17.6 19.8H6.4L7.8 16.4H6.8C4.8 16.4 3.5 15.2 3.5 13.5V11.8Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.22"
      />
      <path d="M5 19.8H19" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function ResearchIcon() {
  return (
    <svg
      className="stat-svg"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Open scroll / codex */}
      <path
        d="M3.5 7.2C3.5 6.4 4.2 5.8 5 5.8C7.6 5.8 10 6.7 12 8.3C14 6.7 16.4 5.8 19 5.8C19.8 5.8 20.5 6.4 20.5 7.2V17.4C20.5 18.2 19.8 18.8 19 18.8C16.4 18.8 14 19.5 12 20.8C10 19.5 7.6 18.8 5 18.8C4.2 18.8 3.5 18.2 3.5 17.4V7.2Z"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      <path d="M12 8.3V20.5" stroke="currentColor" strokeWidth="1.9" />
      {/* Knowledge spark above book */}
      <path
        d="M12 1.8L13 4L15.2 5L13 6L12 8.2L11 6L8.8 5L11 4L12 1.8Z"
        fill="currentColor"
      />
    </svg>
  );
}

function PopulationIcon() {
  return (
    <svg
      className="stat-svg"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Primary citizen */}
      <circle cx="9.2" cy="7.5" r="3.1" fill="currentColor" />
      <path
        d="M3.5 19.5C3.5 15.8 6 13.4 9.2 13.4C12.4 13.4 14.9 15.8 14.9 19.5"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      {/* Companion citizen */}
      <circle cx="16.5" cy="8.5" r="2.5" stroke="currentColor" strokeWidth="2" />
      <path
        d="M15.4 13.8C18.2 14.1 20.5 16.2 20.5 19.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function HappinessIcon({ tier }: { tier: SemanticObservation['happiness']['tier'] }) {
  if (tier === 'enthusiastic') {
    return (
      <svg
        className="stat-svg"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        {/* Radiant sun rays */}
        <path
          d="M12 1.8V4M12 20V22.2M1.8 12H4M20 12H22.2M4.8 4.8L6.4 6.4M17.6 17.6L19.2 19.2M19.2 4.8L17.6 6.4M6.4 17.6L4.8 19.2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="12" cy="12" r="6.4" stroke="currentColor" strokeWidth="2.1" />
        <circle cx="9.8" cy="10.7" r="1" fill="currentColor" />
        <circle cx="14.2" cy="10.7" r="1" fill="currentColor" />
        {/* Broad enthusiastic smile */}
        <path
          d="M8.8 13.3C9.5 15.1 10.6 15.9 12 15.9C13.4 15.9 14.5 15.1 15.2 13.3"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (tier === 'unhappy') {
    return (
      <svg
        className="stat-svg"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.3" />
        {/* Furrowed brows + eyes */}
        <path d="M7.6 8.6L10.3 9.8M16.4 8.6L13.7 9.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        <circle cx="9.3" cy="11.2" r="1.1" fill="currentColor" />
        <circle cx="14.7" cy="11.2" r="1.1" fill="currentColor" />
        {/* Unmistakable alert frown */}
        <path
          d="M8.2 16.8C9.2 14.8 10.5 14 12 14C13.5 14 14.8 14.8 15.8 16.8"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      className="stat-svg"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="9.2" cy="10.2" r="1.2" fill="currentColor" />
      <circle cx="14.8" cy="10.2" r="1.2" fill="currentColor" />
      {/* Calm content smile */}
      <path
        d="M8.6 14.2C9.5 15.5 10.6 16.1 12 16.1C13.4 16.1 14.5 15.5 15.4 14.2"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CollectIcon() {
  return (
    <svg
      className="collect-btn-svg"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Harvest basket + rising sparkle */}
      <path
        d="M12 2.5L13.1 5.2L15.8 6.3L13.1 7.4L12 10.1L10.9 7.4L8.2 6.3L10.9 5.2L12 2.5Z"
        fill="currentColor"
      />
      <path
        d="M4.5 11.5H19.5L17.9 19.5C17.7 20.4 16.9 21 16 21H8C7.1 21 6.3 20.4 6.1 19.5L4.5 11.5Z"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      <path d="M9 15.5H15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Bar 1 (Top): Brand & Accessibility / Display Bar
 */
export function HudBar({
  highContrast,
  reducedMotion,
  soundEnabled,
  fontScale,
  busy,
  onToggleHighContrast,
  onToggleReducedMotion,
  onToggleSound,
  onChangeFontScale,
  onOpenCommandPalette,
  onDevTick,
}: HudBarProps) {
  return (
    <div className="hud-bar" role="region" aria-label="Application header and accessibility controls">
      <div className="hud-row">
        <div className="hud-brand">
          <h1 className="hud-title">Tatara: Ages of Making</h1>
        </div>

        <div
          className="hud-controls"
          role="toolbar"
          aria-label="Display, accessibility, and world tools"
        >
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

          <button
            type="button"
            className="hud-btn"
            aria-pressed={soundEnabled}
            onClick={onToggleSound}
            title="Toggle celebratory Era Advancement Web Audio fanfare"
          >
            {soundEnabled ? 'Sound: On' : 'Sound: Off'}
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

          <button
            type="button"
            className="hud-btn"
            onClick={onOpenCommandPalette}
            title="Open Command Palette (Ctrl+K or /)"
          >
            Commands <kbd className="hud-kbd">Ctrl+K</kbd>
          </button>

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
    </div>
  );
}

/**
 * Bar 3 (Directly above game action): Decorated High-Legibility Player Status Bar
 */
export function PlayerStatusBar({
  observation,
  nextRpInSec,
  busy,
  isVisiting,
  onCollectAll,
}: PlayerStatusBarProps) {
  const { resources, population, happiness, counts } = observation;
  const effectiveNextRp = nextRpInSec ?? resources.nextRpInSec;
  const multiplierPct = Math.round(happiness.productivityMultiplier * 100);
  const readyCount = counts.readyToCollect;

  const rpCap = Math.max(1, resources.maxRegenPoints);
  const rpRatio = Math.min(100, Math.round((resources.researchPoints / rpCap) * 100));
  const rpIsFull = resources.researchPoints >= rpCap;
  const leviedPop = population.levied ?? 0;
  const staffingMultiplier = population.staffingMultiplier ?? 1;
  const staffingPct = Math.round(staffingMultiplier * 100);
  const understaffed = staffingMultiplier < 1;
  const displayFreePop = Math.max(0, population.available);
  const popTight = population.available <= 0 || understaffed;

  return (
    <section className="player-status-bar" aria-label="Player status bar">
      <div className="player-status-inner">
        {/* City / Era / Score Identity Anchor */}
        <div className="player-identity-card">
          <span className="stat-icon-well stat-icon-crest" aria-hidden="true">
            <CityCrestIcon />
          </span>
          <div className="player-identity-body">
            <div className="player-identity-top">
              <span className="player-city-name">{observation.cityName}</span>
              <span className="hud-era-badge">{observation.eraName}</span>
            </div>
            <span className="player-score">
              Score <strong className="player-score-num">{observation.score.toLocaleString()}</strong>
            </span>
          </div>
        </div>

        {/* Decorated Resource & Vitals Cards */}
        <ul className="status-metrics" aria-label="Player resources and city vitals">
          {/* Coins */}
          <li className="status-card stat-coins">
            <span className="stat-icon-well" aria-hidden="true">
              <CoinsIcon />
            </span>
            <div className="stat-body">
              <span className="stat-label">Coins</span>
              <span className="stat-value">{resources.coins.toLocaleString()}</span>
            </div>
          </li>

          {/* Supplies */}
          <li className="status-card stat-supplies">
            <span className="stat-icon-well" aria-hidden="true">
              <SuppliesIcon />
            </span>
            <div className="stat-body">
              <span className="stat-label">Supplies</span>
              <span className="stat-value">{resources.supplies.toLocaleString()}</span>
            </div>
          </li>

          {/* Research Points + Compact Progress Bar */}
          <li className={`status-card stat-research ${rpIsFull ? 'stat-research-full' : ''}`}>
            <span className="stat-icon-well" aria-hidden="true">
              <ResearchIcon />
            </span>
            <div className="stat-body">
              <div className="stat-label-row">
                <span className="stat-label">Research</span>
                <span
                  className={`stat-sub ${rpIsFull ? 'stat-sub-alert' : ''}`}
                  title="Time until next regenerated Research Point"
                >
                  {rpIsFull
                    ? 'MAX — Spend!'
                    : effectiveNextRp === null
                      ? 'Max'
                      : `+1 in ${formatDuration(effectiveNextRp)}`}
                </span>
              </div>
              <div className="stat-value-row">
                <span className="stat-value">
                  {resources.researchPoints}
                  <span className="stat-value-denom">/{resources.maxRegenPoints} RP</span>
                </span>
              </div>
              <div
                className="stat-rp-bar"
                role="progressbar"
                aria-label="Research Points bar"
                aria-valuemin={0}
                aria-valuemax={rpCap}
                aria-valuenow={Math.min(resources.researchPoints, rpCap)}
              >
                <div className="stat-rp-fill" style={{ width: `${rpRatio}%` }} />
              </div>
            </div>
          </li>

          {/* Population (including Citizen Levy & temporary workshop staffing impact) */}
          <li className={`status-card stat-population ${popTight ? 'stat-pop-tight' : ''}`}>
            <span className="stat-icon-well" aria-hidden="true">
              <PopulationIcon />
            </span>
            <div className="stat-body">
              <div className="stat-label-row">
                <span className="stat-label">Population</span>
                {understaffed ? (
                  <span
                    className="stat-staffing-pill"
                    title="Citizens temporarily drafted from workshops — supply output reduced until housing is built or squad units are dismissed"
                  >
                    Workshops {staffingPct}%
                  </span>
                ) : popTight ? (
                  <span className="stat-sub stat-sub-alert">Full</span>
                ) : null}
              </div>
              <div className="stat-value-row">
                <span className="stat-value">{displayFreePop}</span>
                <span className="stat-value-unit">free</span>
              </div>
              <span className={`stat-sub ${understaffed ? 'stat-sub-alert' : ''}`}>
                {understaffed
                  ? `${leviedPop} levied · Workshops ${staffingPct}%`
                  : leviedPop > 0
                    ? `${population.used}/${population.total} used · ${leviedPop} levied`
                    : `${population.used}/${population.total} used`}
              </span>
            </div>
          </li>

          {/* Happiness with Distinct Tier Face/Sun Icon */}
          <li className={`status-card stat-happiness stat-happy-${happiness.tier}`}>
            <span className="stat-icon-well" aria-hidden="true">
              <HappinessIcon tier={happiness.tier} />
            </span>
            <div className="stat-body">
              <div className="stat-label-row">
                <span className="stat-label">Happiness</span>
                <span className="stat-tier-tag">{formatHappinessLabel(happiness.tier)}</span>
              </div>
              <div className="stat-value-row">
                <span className="stat-value">{multiplierPct}%</span>
                <span className="stat-sub">
                  {happiness.provided}/{happiness.required}
                </span>
              </div>
            </div>
          </li>
        </ul>

        {/* Prominent Collect All Action */}
        <div className="player-status-actions">
          <button
            type="button"
            className={`status-collect-btn ${readyCount > 0 && !isVisiting ? 'status-collect-ready' : 'status-collect-idle'}`}
            disabled={busy || readyCount === 0 || isVisiting}
            onClick={onCollectAll}
            title={
              isVisiting
                ? 'Return to your city to collect resources'
                : 'Collect all finished buildings (Shortcut: C)'
            }
          >
            <CollectIcon />
            <span>Collect All</span>
            {readyCount > 0 && (
              <span className="collect-count-pill" aria-label={`${readyCount} ready`}>
                {readyCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
