import { useEffect, useMemo, useRef } from 'react';
import type { EraId } from '@tatara/contracts';
import type { GameDataBundle } from '../types';

export interface EraCelebrationData {
  id: string;
  fromEra: EraId;
  toEra: EraId;
  techId?: string;
  unlockedBuildingIds: string[];
  grantsExpansions: number;
}

export interface EraAdvanceModalProps {
  celebration: EraCelebrationData | null;
  gameData: GameDataBundle;
  reducedMotion: boolean;
  onDismiss: () => void;
}

const AUTO_DISMISS_MS = 6500;

function EraLaurelCrestIcon() {
  return (
    <svg
      className="era-crest-svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Outer burnished seal */}
      <circle cx="32" cy="32" r="28" stroke="currentColor" strokeWidth="3" />
      <circle
        cx="32"
        cy="32"
        r="22.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeDasharray="4 3"
      />
      {/* Laurel arcs */}
      <path
        d="M16 41C12 34 12.5 24.5 18 18M48 41C52 34 51.5 24.5 46 18"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      {/* Crown & forge star */}
      <path
        d="M21 37L24 23L32 29L40 23L43 37H21Z"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path d="M21 41H43" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      <path
        d="M32 13L33.8 17.2L38 19L33.8 20.8L32 25L30.2 20.8L26 19L30.2 17.2L32 13Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function EraAdvanceModal({
  celebration,
  gameData,
  reducedMotion,
  onDismiss,
}: EraAdvanceModalProps) {
  const continueBtnRef = useRef<HTMLButtonElement | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  // Auto-dismiss cleanly after 6.5s
  useEffect(() => {
    if (!celebration) return;
    const timer = window.setTimeout(() => {
      onDismissRef.current();
    }, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [celebration]);

  // Escape key dismissal + focus Continue button cleanly
  useEffect(() => {
    if (!celebration) return;
    window.setTimeout(() => continueBtnRef.current?.focus(), 0);

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismissRef.current();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [celebration]);

  const details = useMemo(() => {
    if (!celebration) return null;
    const fromEraDef = gameData.eras.find((e) => e.id === celebration.fromEra);
    const toEraDef = gameData.eras.find((e) => e.id === celebration.toEra);
    const techDef = celebration.techId
      ? gameData.technologies.find((t) => t.id === celebration.techId)
      : undefined;

    const unlockedBuildingNames = celebration.unlockedBuildingIds.map(
      (bid) => gameData.buildings.find((b) => b.id === bid)?.name ?? bid.replaceAll('_', ' '),
    );

    const unlockedUnitNames = (gameData.units ?? [])
      .filter((u) => u.era === celebration.toEra)
      .map((u) => u.name);

    return {
      fromEraName: fromEraDef?.name ?? celebration.fromEra.replaceAll('_', ' '),
      toEraName: toEraDef?.name ?? celebration.toEra.replaceAll('_', ' '),
      eraDescription:
        toEraDef?.description ??
        'A new age of craftsmanship, architecture, and ambition begins for your city.',
      prevDailyCoins: fromEraDef?.townHallDailyCoins ?? 250,
      nextDailyCoins: toEraDef?.townHallDailyCoins ?? 500,
      techName: techDef?.name ?? null,
      unlockedBuildingNames,
      unlockedUnitNames,
    };
  }, [celebration, gameData]);

  if (!celebration || !details) return null;

  return (
    <div
      className="era-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <section
        className={`era-modal-card ${reducedMotion ? 'era-modal-static' : ''}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby="era-advance-title"
        aria-describedby="era-advance-desc"
      >
        <div className="sr-only" aria-live="assertive" aria-atomic="true">
          Welcome to the {details.toEraName}! Town Hall daily coins increased from{' '}
          {details.prevDailyCoins} to {details.nextDailyCoins}.
          {details.unlockedUnitNames.length > 0
            ? ` New campaign units unlocked: ${details.unlockedUnitNames.join(', ')}.`
            : ''}
          {details.unlockedBuildingNames.length > 0
            ? ` New buildings unlocked: ${details.unlockedBuildingNames.join(', ')}.`
            : ''}
        </div>

        <div className="era-modal-header">
          <div className="era-crest-medallion">
            <EraLaurelCrestIcon />
          </div>
          <div className="era-modal-eyebrow">
            {details.fromEraName} &rarr; {details.toEraName}
          </div>
          <h2 id="era-advance-title" className="era-modal-title">
            Welcome to the {details.toEraName}!
          </h2>
          {details.techName && (
            <p className="era-modal-trigger">Unlocked by mastering {details.techName}</p>
          )}
          <p id="era-advance-desc" className="era-modal-description">
            {details.eraDescription}
          </p>
        </div>

        <ul className="era-unlock-highlights" aria-label="New era unlocks">
          <li className="era-unlock-chip era-chip-coins">
            <span className="era-chip-label">Town Hall Daily Coins</span>
            <strong className="era-chip-value">
              {details.prevDailyCoins.toLocaleString()} &rarr;{' '}
              {details.nextDailyCoins.toLocaleString()}
            </strong>
          </li>

          {details.unlockedUnitNames.length > 0 && (
            <li className="era-unlock-chip era-chip-units">
              <span className="era-chip-label">Campaign Units Unlocked</span>
              <strong className="era-chip-value">{details.unlockedUnitNames.join(', ')}</strong>
            </li>
          )}

          {details.unlockedBuildingNames.length > 0 && (
            <li className="era-unlock-chip era-chip-buildings">
              <span className="era-chip-label">Buildings Unlocked</span>
              <strong className="era-chip-value">{details.unlockedBuildingNames.join(', ')}</strong>
            </li>
          )}

          {celebration.grantsExpansions > 0 && (
            <li className="era-unlock-chip era-chip-expansion">
              <span className="era-chip-label">City Land Awarded</span>
              <strong className="era-chip-value">
                +{celebration.grantsExpansions} City{' '}
                {celebration.grantsExpansions === 1 ? 'Expansion' : 'Expansions'}
              </strong>
            </li>
          )}
        </ul>

        <div className="era-modal-footer">
          <button
            ref={continueBtnRef}
            type="button"
            className="btn btn-primary era-continue-btn"
            onClick={onDismiss}
          >
            Continue
          </button>
          <span className="era-autodismiss-note">Closes automatically in 6.5s (or press Esc)</span>
        </div>

        {/* Auto-dismiss countdown progress strip */}
        <div className="era-countdown-track" aria-hidden="true">
          <div
            key={celebration.id}
            className={`era-countdown-fill ${reducedMotion ? 'era-countdown-static' : ''}`}
          />
        </div>
      </section>
    </div>
  );
}
