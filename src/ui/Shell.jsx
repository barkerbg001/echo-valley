// The workspace shell shared by Explore and Create Map: a slim collapsible rail of tools, one docked
// panel beside it, and the stage (the 3D view with its quick controls). On a phone the rail becomes
// a bottom toolbar and the dock a bottom sheet that can be collapsed to its title.
import { useCallback, useEffect, useState } from 'react';
import { Icon, asIcon } from './icons.jsx';

const KEY = 'uniseed.shell.v1';
export const isPhone = () => typeof window !== 'undefined' && window.innerWidth <= 760;

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

/** Sidebar state remembered in this browser: collapsed to icons or not. */
export function useShell() {
  const [collapsed, setCollapsedState] = useState(() => load().collapsed === true);
  const [sheet, setSheet] = useState('open'); // phone bottom sheet: open | peek
  const setCollapsed = useCallback((v) => {
    setCollapsedState(v);
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...load(), collapsed: v }));
    } catch {
      /* not remembered this time */
    }
  }, []);
  return { collapsed, setCollapsed, sheet, setSheet };
}

/**
 * items: [{ id, icon, label, on, current, onClick, testid, badge, disabled } | 'sep' | 'spacer']
 * `on` is a pressed toggle (a tool or mode); `current` marks the panel that is open.
 */
export function Rail({ label, brand, items, collapsed, onToggle }) {
  return (
    <nav className="rail" aria-label={label} data-testid="rail" data-collapsed={collapsed}>
      {brand}
      <div className="rail-items">
        {items.map((it, k) => {
          if (!it) return null;
          if (it === 'sep') return <span className="rail-sep" key={`s${k}`} aria-hidden="true" />;
          if (it === 'spacer') return <span className="rail-spacer" key={`p${k}`} aria-hidden="true" />;
          const active = it.on || it.current;
          return (
            <button
              key={it.id} type="button" className={`rail-btn ${active ? 'on' : ''} ${it.accent ? 'accent' : ''}`} onClick={it.onClick} disabled={it.disabled}
              aria-label={it.label} aria-pressed={it.on === undefined ? undefined : !!it.on} aria-expanded={it.current === undefined ? undefined : !!it.current}
              data-tip={it.label} data-testid={it.testid}
            >
              <span className="rail-ico" aria-hidden="true">{asIcon(it.icon)}</span>
              <span className="rail-label">{it.short ?? it.label}</span>
              {it.badge ? <span className={`rail-badge ${it.badgeTone ?? ''}`} aria-hidden="true">{it.badge}</span> : null}
            </button>
          );
        })}
      </div>
      <button type="button" className="rail-btn rail-toggle" onClick={onToggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} data-tip={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} data-testid="rail-toggle">
        <span className="rail-ico" aria-hidden="true"><Icon name={collapsed ? 'expand' : 'collapse'} /></span>
        <span className="rail-label">Collapse</span>
      </button>
    </nav>
  );
}

/** The one docked panel. Stops wheel, pointer and key events from reaching the map underneath. */
export function Dock({ children, sheet = 'open', onSheet, label = 'Panel' }) {
  const stop = (e) => e.stopPropagation();
  // a newly opened panel is always shown in full
  useEffect(() => () => onSheet?.('open'), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <aside className="dock" data-sheet={sheet} data-testid="dock" aria-label={label} onWheel={stop} onPointerDown={stop} onPointerUp={stop} onClick={stop} onDoubleClick={stop} onContextMenu={stop}>
      <button type="button" className="sheet-handle" onClick={() => onSheet?.(sheet === 'peek' ? 'open' : 'peek')} aria-label={sheet === 'peek' ? 'Expand panel' : 'Collapse panel to see the map'} aria-expanded={sheet !== 'peek'} data-testid="sheet-handle">
        <span aria-hidden="true" />
      </button>
      {children}
    </aside>
  );
}

/** Tabs for a docked panel (WAI-ARIA tabs: arrow keys move, Home/End jump). */
export function Tabs({ tabs, value, onChange, label }) {
  const onKey = (e) => {
    const k = tabs.findIndex((t) => t.id === value);
    const next = e.key === 'ArrowRight' ? (k + 1) % tabs.length : e.key === 'ArrowLeft' ? (k - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next].id);
    e.currentTarget.querySelectorAll('[role=tab]')[next]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKey}>
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={value === t.id} aria-controls={`tabpanel-${t.id}`} tabIndex={value === t.id ? 0 : -1} className={`tab ${value === t.id ? 'on' : ''}`} onClick={() => onChange(t.id)} data-testid={`tab-${t.id}`} title={t.label}>
          <span className="tab-ico" aria-hidden="true">{asIcon(t.icon)}</span>
          <span className="tab-label">{t.short ?? t.label}</span>
          {t.badge ? <span className={`rail-badge ${t.badgeTone ?? ''}`}>{t.badge}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** An on/off switch with a label and optional description. */
export function Toggle({ checked, onChange, label, hint, testid }) {
  return (
    <label className="toggle">
      <span className="toggle-track">
        <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testid} />
        <span className="knob" aria-hidden="true" />
      </span>
      <span className="toggle-text"><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
    </label>
  );
}
