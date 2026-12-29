import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { GameCommand, LegalAction } from '@tatara/contracts';

export interface CommandPaletteProps {
  open: boolean;
  legalActions: LegalAction[];
  busy: boolean;
  onClose: () => void;
  onExecuteCommand: (command: GameCommand) => Promise<void>;
  onAnnounce: (message: string) => void;
}

export function CommandPalette({
  open,
  legalActions,
  busy,
  onClose,
  onExecuteCommand,
  onAnnounce,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...legalActions].sort((a, b) => b.priorityHint - a.priorityHint);
    if (!q) return sorted;
    return sorted.filter(
      (action) =>
        action.label.toLowerCase().includes(q) ||
        action.description.toLowerCase().includes(q) ||
        action.category.toLowerCase().includes(q) ||
        action.actionId.toLowerCase().includes(q),
    );
  }, [legalActions, query]);

  useEffect(() => {
    if (open) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (activeIndex >= filtered.length) {
      setActiveIndex(Math.max(0, filtered.length - 1));
    }
  }, [activeIndex, filtered.length]);

  if (!open) return null;

  async function runAction(action: LegalAction) {
    if (busy) return;
    onClose();
    onAnnounce(`Running command: ${action.label}`);
    await onExecuteCommand(action.command);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0,
      );
      return;
    }
    if (e.key === 'Enter') {
      const selected = filtered[activeIndex];
      if (selected) {
        e.preventDefault();
        void runAction(selected);
      }
    }
  }

  const activeDescendantId = filtered[activeIndex]
    ? `cmd-option-${filtered[activeIndex].actionId}`
    : undefined;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-palette-title"
        onKeyDown={handleKeyDown}
      >
        <div className="command-palette-header">
          <h2 id="command-palette-title" className="sr-only">
            Command Palette
          </h2>
          <input
            ref={inputRef}
            type="text"
            className="command-palette-input"
            placeholder="Filter legal city actions (build, collect, produce, research)…"
            aria-label="Filter legal city actions"
            aria-controls="command-palette-listbox"
            aria-activedescendant={activeDescendantId}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
          />
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>

        <ul
          id="command-palette-listbox"
          role="listbox"
          aria-label="Available legal actions"
          className="command-palette-list"
        >
          {filtered.length === 0 ? (
            <li style={{ padding: '1rem', color: 'var(--text-secondary)' }}>
              No matching legal actions. Try another keyword or advance simulation time.
            </li>
          ) : (
            filtered.map((action, index) => {
              const isSelected = index === activeIndex;
              return (
                <li key={action.actionId} role="presentation">
                  <button
                    id={`cmd-option-${action.actionId}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={busy}
                    className="command-palette-item"
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => void runAction(action)}
                  >
                    <span className="command-palette-item-top">
                      <span>{action.label}</span>
                      <span className="badge badge-neutral">{action.category}</span>
                    </span>
                    <span className="command-palette-item-desc">{action.description}</span>
                  </button>
                </li>
              );
            })
          )}
        </ul>

        <div className="command-palette-footer">
          <span>
            Showing {filtered.length} of {legalActions.length} legal actions
          </span>
          <span>
            <kbd className="kbd">&uarr;</kbd>/<kbd className="kbd">&darr;</kbd> Navigate &middot;{' '}
            <kbd className="kbd">Enter</kbd> Execute &middot; <kbd className="kbd">Esc</kbd> Close
          </span>
        </div>
      </div>
    </div>
  );
}
