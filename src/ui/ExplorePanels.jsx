// Explore tools: place search, map layers, measuring, tours, compass and the shortcut guide.
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanelShell } from './Panels.jsx';
import { MiniMap } from './RegionUi.jsx';
import { searchPlaces } from '../engine/places.js';
import { formatDistance, formatLatLon, formatElevation } from '../engine/geo.js';
import { ROUTE_COLORS, ACTIVITY_COLORS, WEATHER_COLORS } from '../scene/region/Layers.jsx';
import { RELIEF_LEGEND } from '../scene/region/RegionStatic.jsx';
import { Icon } from './icons.jsx';

const TYPE_ICON = { region: 'planet', city: 'office', neighbourhood: 'home', landmark: 'peak', place: 'shop', marker: 'placemark', station: 'train' };

function ResultRow({ entry, onGo, fav, onFav, testid, onRemove }) {
  return (
    <li className="result">
      <button className="person place-btn" onClick={() => onGo(entry)} data-testid={testid}>
        <span className="name"><Icon name={TYPE_ICON[entry.type] ?? 'placemark'} /> {entry.name}</span>
        <span className="detail">{entry.typeLabel}{entry.type !== 'region' && entry.regionName ? ` · ${entry.regionName}` : ''}</span>
      </button>
      {onFav && <button className={`icon-btn star ${fav ? 'on' : ''}`} onClick={() => onFav(entry)} aria-label={fav ? `Remove ${entry.name} from favourites` : `Save ${entry.name} as a favourite`} aria-pressed={fav}><Icon name="star" className={fav ? 'filled' : ''} /></button>}
      {onRemove && <button className="icon-btn" onClick={() => onRemove(entry)} aria-label={`Delete placemark ${entry.name}`}><Icon name="trash" /></button>}
    </li>
  );
}

/**
 * Search with fly-to, favourites and recents; with an empty box it is a browsable gazetteer.
 * `entries` covers every region of the world plus the player's placemarks.
 */
export function SearchPanel({ entries, indexing, favourites, recents, currentRegionId, world, status, focus, onGo, onFav, onRemoveMarker, onAddPlacemark, onClose, featured, closures }) {
  const [q, setQ] = useState('');
  const input = useRef(null);
  useEffect(() => {
    if (window.innerWidth > 760) input.current?.focus();
  }, []);
  const results = useMemo(() => searchPlaces(entries, q), [entries, q]);
  const favKeys = useMemo(() => new Set(favourites.map((f) => f.key)), [favourites]);
  const here = useMemo(() => entries.filter((e) => e.regionId === currentRegionId && e.type !== 'region' && e.type !== 'marker'), [entries, currentRegionId]);
  const groups = [
    ['Cities and neighbourhoods', here.filter((e) => e.type === 'city' || e.type === 'neighbourhood')],
    ['Landmarks', here.filter((e) => e.type === 'landmark' && e.landmark)],
  ];
  const marks = entries.filter((e) => e.type === 'marker');
  return (
    <PanelShell title="Search" subtitle="Cities, neighbourhoods, landmarks and your placemarks" onClose={onClose} labelledBy="search-title" className="search-panel">
      <div className="search">
        <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search places…" aria-label="Search places" data-testid="place-search" autoComplete="off" spellCheck="false" />
      </div>
      {q.trim() ? (
        <>
          <ul className="people" data-testid="search-results" aria-live="polite">
            {results.map((e, k) => <ResultRow key={e.key} entry={e} onGo={onGo} fav={favKeys.has(e.key)} onFav={onFav} testid={`result-${k}`} />)}
          </ul>
          {!results.length && <p className="muted">{indexing ? 'Still charting the regions…' : `Nothing called “${q.trim()}” on this world.`}</p>}
        </>
      ) : (
        <>
          {world && <MiniMap world={world} status={status} focus={focus} onJump={(l) => onGo({ key: 'map', name: 'Map point', type: 'point', regionId: currentRegionId, x: l.x, z: l.z, zoom: l.zoom, transient: true })} closures={closures} />}
          {world && <button className="btn wide" onClick={() => onGo({ key: 'whole', name: 'Whole region', type: 'point', regionId: currentRegionId, whole: true, transient: true })} data-testid="place-region"><Icon name="map" /> Whole region</button>}
          {favourites.length > 0 && <><h3>Favourites</h3><ul className="people" data-testid="favourites">{favourites.map((e) => <ResultRow key={e.key} entry={e} onGo={onGo} fav onFav={onFav} />)}</ul></>}
          {recents.length > 0 && <><h3>Recent</h3><ul className="people" data-testid="recents">{recents.slice(0, 5).map((e) => <ResultRow key={e.key} entry={e} onGo={onGo} fav={favKeys.has(e.key)} onFav={onFav} />)}</ul></>}
          {featured?.length > 0 && <><h3>Worth a visit</h3><ul className="people" data-testid="featured">{featured.map((e) => <ResultRow key={e.key} entry={e} onGo={onGo} fav={favKeys.has(e.key)} onFav={onFav} testid={`featured-${e.key}`} />)}</ul></>}
          {groups.map(([title, list]) => (list.length > 0 && (
            <div key={title}>
              <h3>{title}</h3>
              <ul className="people">{list.map((e) => <ResultRow key={e.key} entry={e} onGo={onGo} fav={favKeys.has(e.key)} onFav={onFav} testid={`place-${e.landmark}`} />)}</ul>
            </div>
          )))}
          <h3>Your placemarks</h3>
          {marks.length ? <ul className="people" data-testid="placemark-list">{marks.map((e) => <ResultRow key={e.key} entry={e} onGo={onGo} fav={favKeys.has(e.key)} onFav={onFav} onRemove={onRemoveMarker} />)}</ul> : <p className="muted">None yet.</p>}
          <button className="btn wide" onClick={onAddPlacemark} data-testid="add-placemark"><Icon name="placemark" /> Add a placemark…</button>
          {indexing && <p className="muted">Charting the other regions…</p>}
        </>
      )}
    </PanelShell>
  );
}

function Swatch({ color, dashed }) {
  return <span className="swatch" style={{ background: dashed ? `repeating-linear-gradient(90deg, ${color} 0 6px, transparent 6px 10px)` : color }} aria-hidden="true" />;
}

function LayerRow({ id, label, hint, on, onToggle, children }) {
  return (
    <div className={`layer ${on ? 'on' : ''}`}>
      <label className="layer-head">
        <input type="checkbox" checked={!!on} onChange={() => onToggle(id)} data-testid={`layer-${id}`} />
        <span><strong>{label}</strong><small>{hint}</small></span>
      </label>
      {on && children && <div className="legend" data-testid={`legend-${id}`}>{children}</div>}
    </div>
  );
}

export function LayersPanel({ view, layers, onToggle, counts, status, onClose }) {
  if (view === 'orbit') {
    return (
      <PanelShell title="Layers" subtitle="What the globe shows" onClose={onClose} labelledBy="layers-title" className="layers-panel">
        <LayerRow id="labels" label="Place labels" hint="Region and placemark names" on={layers.labels} onToggle={onToggle} />
        <LayerRow id="clouds" label="Weather" hint="The planet’s cloud deck" on={layers.clouds} onToggle={onToggle} />
        <LayerRow id="grid" label="Coordinates" hint="Latitude and longitude every 30°" on={layers.grid} onToggle={onToggle}>
          <span><Swatch color="#ffe08a" /> Equator</span><span><Swatch color="#ffffff" /> Meridians and parallels</span>
        </LayerRow>
        <LayerRow id="localTime" label="Live activity" hint="Local time at each region" on={layers.localTime} onToggle={onToggle} />
        <p className="muted">Day and night follow the world clock. Roads, terrain relief and people appear once you are inside a region.</p>
      </PanelShell>
    );
  }
  return (
    <PanelShell title="Layers" subtitle="Switch map layers on and off" onClose={onClose} labelledBy="layers-title" className="layers-panel">
      <LayerRow id="labels" label="District labels" hint="Names of districts and landmarks" on={layers.labels} onToggle={onToggle} />
      <LayerRow id="routes" label="Roads and transit" hint="Road network, taxi routes, trails, ferries" on={layers.routes} onToggle={onToggle}>
        <span><Swatch color={ROUTE_COLORS.regional} /> Regional road</span>
        <span><Swatch color="#cfcab8" /> Street</span>
        <span><Swatch color={ROUTE_COLORS.transit} dashed /> Taxi route</span>
        <span><Swatch color={ROUTE_COLORS.trail} /> Trail</span>
        <span><Swatch color={ROUTE_COLORS.ferry} dashed /> Boat route</span>
        <span><Swatch color={ROUTE_COLORS.closed} dashed /> Closed{status ? ` (${status.closures + status.hazards} now)` : ''}</span>
      </LayerRow>
      <LayerRow id="terrain" label="Terrain" hint="Elevation tints with 10 m contours" on={layers.terrain} onToggle={onToggle}>
        <span className="ramp" style={{ background: `linear-gradient(90deg, ${RELIEF_LEGEND.map(([, c]) => c).join(',')})` }} aria-hidden="true" />
        <span className="ramp-labels"><span>0 m</span><span>35 m</span><span>95 m</span><span>170 m+</span></span>
      </LayerRow>
      <LayerRow id="weather" label="Weather" hint="Where the cloud cells are raining" on={layers.weather} onToggle={onToggle}>
        <span><Swatch color={WEATHER_COLORS.overcast} /> Overcast</span>
        <span><Swatch color={WEATHER_COLORS.rain} /> Rain — outings cancelled, traffic slower</span>
        <span><Swatch color={WEATHER_COLORS.storm} /> Storm — boats stay in harbour</span>
        {status && <span className="muted">{status.cells.length ? `${status.cells.length} cell${status.cells.length === 1 ? '' : 's'} over the region` : 'Clear skies everywhere'}</span>}
      </LayerRow>
      <LayerRow id="activity" label="Live activity" hint="Everyone and everything on the move" on={layers.activity} onToggle={onToggle}>
        {[['walking', 'Walking'], ['driving', 'Driving'], ['outdoors', 'Out and about'], ['waiting', 'Stuck waiting'], ['animal', 'Wildlife groups'], ['boat', 'Boats at sea']].map(([k, label]) => (
          <span key={k}><Swatch color={ACTIVITY_COLORS[k]} /> {label}{counts ? `: ${counts[k] ?? 0}` : ''}</span>
        ))}
      </LayerRow>
    </PanelShell>
  );
}

export function MeasurePanel({ view, measure, hover, geoOf, onUndo, onClear, onSaveMark, onClose }) {
  const last = measure.points.at(-1);
  return (
    <PanelShell title="Measure" subtitle={view === 'orbit' ? 'Click two points on the globe' : 'Click points on the ground'} onClose={onClose} labelledBy="measure-title" className="measure-panel">
      <dl className="facts wide-dt">
        <dt>{view === 'orbit' ? 'Great-circle distance' : 'Ground distance'}</dt>
        <dd data-testid="ruler-distance"><strong>{measure.points.length > 1 ? formatDistance(measure.ground) : '—'}</strong></dd>
        {view !== 'orbit' && <><dt>Straight line</dt><dd data-testid="ruler-straight">{measure.points.length > 1 ? formatDistance(measure.flat) : '—'}</dd></>}
        <dt>Points</dt><dd data-testid="ruler-points">{measure.points.length}</dd>
        {last && view !== 'orbit' && <><dt>Last point</dt><dd data-testid="ruler-elevation">{formatElevation(last.y)}</dd></>}
        {last && <><dt>Position</dt><dd>{geoOf(last)}</dd></>}
        {hover && view !== 'orbit' && <><dt>Under cursor</dt><dd data-testid="hover-elevation">{formatElevation(hover.y)}</dd></>}
      </dl>
      <div className="btn-row">
        <button className="btn" onClick={onUndo} disabled={!measure.points.length}>Undo point</button>
        <button className="btn" onClick={onClear} disabled={!measure.points.length}>Clear</button>
        {view !== 'orbit' && <button className="btn primary" onClick={onSaveMark} disabled={!last} data-testid="ruler-save-mark"><Icon name="placemark" /> Save last point</button>}
      </div>
      <p className="muted">
        {view === 'orbit'
          ? 'Distances on the globe follow the surface of the planet (radius 60 km).'
          : 'One map unit is one metre; a region is 1.6 km across. Ground distance follows the terrain, straight line ignores hills. The under-cursor readout needs a mouse.'}
      </p>
    </PanelShell>
  );
}

export function ToursPanel({ tours, draft, playing, canAddStop, onPlay, onStop, onAddStop, onMoveStop, onRemoveStop, onRenameStop, onSaveDraft, onDiscardDraft, onDelete, onClose }) {
  const [name, setName] = useState('');
  return (
    <PanelShell title="Tours" subtitle="Guided flights between saved views" onClose={onClose} labelledBy="tours-title" className="tours-panel">
      <ul className="people">
        {tours.map((t) => (
          <li key={t.id} className="result">
            <button className="person place-btn" onClick={() => (playing?.id === t.id ? onStop() : onPlay(t))} data-testid={`tour-${t.id}`}>
              <span className="name"><Icon name={playing?.id === t.id ? 'stop' : 'play'} /> {t.name}</span>
              <span className="detail">{t.stops.length} stops{t.builtin ? ' · included' : ' · yours'}</span>
            </button>
            {!t.builtin && <button className="icon-btn" onClick={() => onDelete(t)} aria-label={`Delete tour ${t.name}`}><Icon name="trash" /></button>}
          </li>
        ))}
      </ul>
      <h3>Make your own</h3>
      <ol className="stops" data-testid="tour-draft">
        {draft.map((s, k) => (
          <li key={k}>
            <input value={s.label} onChange={(e) => onRenameStop(k, e.target.value)} aria-label={`Name of stop ${k + 1}`} maxLength={50} />
            <button className="icon-btn" onClick={() => onMoveStop(k, -1)} disabled={k === 0} aria-label={`Move stop ${k + 1} earlier`}><Icon name="up" /></button>
            <button className="icon-btn" onClick={() => onMoveStop(k, 1)} disabled={k === draft.length - 1} aria-label={`Move stop ${k + 1} later`}><Icon name="down" /></button>
            <button className="icon-btn" onClick={() => onRemoveStop(k)} aria-label={`Remove stop ${k + 1}`}><Icon name="close" /></button>
          </li>
        ))}
      </ol>
      {!draft.length && <p className="muted">Fly somewhere you like, then add the view as a stop. Stops play back in order.</p>}
      <button className="btn wide" onClick={onAddStop} disabled={!canAddStop} data-testid="tour-add-stop"><Icon name="plus" /> Add this view as a stop</button>
      {draft.length > 0 && (
        <form className="seed-form" onSubmit={(e) => {
          e.preventDefault();
          onSaveDraft(name.trim() || `My tour ${tours.filter((t) => !t.builtin).length + 1}`);
          setName('');
        }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tour name" aria-label="Tour name" maxLength={50} data-testid="tour-name" />
          <div className="btn-row">
            <button type="submit" className="btn primary" disabled={draft.length < 2} data-testid="tour-save">Save tour</button>
            <button type="button" className="btn" onClick={onDiscardDraft}>Discard</button>
          </div>
          {draft.length < 2 && <p className="muted">A tour needs at least two stops.</p>}
        </form>
      )}
    </PanelShell>
  );
}

/** Compass rose that turns with the camera; press it to face north. Plus zoom and tilt for touch and keyboard users. */
export function Compass({ bearingRef, onNorth, onZoom, onTilt, onRotate, onHelp, showTilt = true }) {
  const rose = useRef(null);
  const text = useRef(null);
  useEffect(() => {
    let raf;
    const tick = () => {
      const b = bearingRef.current ?? 0;
      if (rose.current) rose.current.style.transform = `rotate(${-b}deg)`;
      if (text.current) text.current.textContent = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8];
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [bearingRef]);
  return (
    <div className="compass-dock" role="group" aria-label="Camera controls">
      <button className="compass" onClick={onNorth} aria-label="Compass — turn the view to face north" data-testid="compass">
        <span className="rose" ref={rose} aria-hidden="true"><span className="needle" /><span className="n">N</span></span>
        <span className="facing" ref={text} data-testid="compass-facing">N</span>
      </button>
      <div className="cam-btns">
        <button className="btn icon" onClick={() => onZoom(0.6)} aria-label="Zoom in" title="Zoom in"><Icon name="plus" /></button>
        <button className="btn icon" onClick={() => onZoom(1.6)} aria-label="Zoom out" title="Zoom out"><Icon name="minus" /></button>
        {onRotate && <button className="btn icon adv" onClick={() => onRotate(-30)} aria-label="Rotate left" title="Rotate left"><Icon name="rotate-left" /></button>}
        {onRotate && <button className="btn icon adv" onClick={() => onRotate(30)} aria-label="Rotate right" title="Rotate right"><Icon name="rotate-right" /></button>}
        {showTilt && <button className="btn icon adv" onClick={() => onTilt(-12)} aria-label="Tilt toward the horizon" title="Tilt toward the horizon"><Icon name="chevron-down" /></button>}
        {showTilt && <button className="btn icon adv" onClick={() => onTilt(12)} aria-label="Tilt toward overhead" title="Tilt toward overhead"><Icon name="chevron-up" /></button>}
        <button className="btn icon" onClick={onHelp} aria-label="Keyboard shortcuts" data-testid="help-btn">?</button>
      </div>
    </div>
  );
}

export const SHORTCUTS = [
  ['Camera', [['Drag', 'Orbit (one finger on touch)'], ['Right-drag / two fingers', 'Pan'], ['Wheel / pinch', 'Zoom toward the cursor or fingers'], ['Double-click the ground', 'Centre the view there and move closer'], ['W A S D or arrows', 'Pan (move along the street at street level)'], ['Q / E', 'Rotate'], ['R / F', 'Tilt up / down'], ['+ / −', 'Zoom in / out'], ['N', 'Face north'], ['H', 'Whole-region view']]],
  ['Time', [['Space', 'Pause / play'], ['1 – 5', 'Speed']]],
  ['Tools', [['/', 'Search places'], ['L', 'Layers'], ['M', 'Measure'], ['T', 'Street level'], ['O', 'Back to orbit'], ['?', 'This guide'], ['Esc', 'Stop the tour, leave street level, stop following, close the tool']]],
  ['Map editor', [['Ctrl/⌘ Z', 'Undo'], ['Ctrl/⌘ Shift Z or Ctrl Y', 'Redo'], ['Enter / double-click', 'Finish the path being drawn'], ['[ / ]', 'Brush size'], ['R', 'Rotate the building being placed'], ['Delete', 'Remove the selected item'], ['Ctrl/⌘ S', 'Save the map']]],
];

export function ShortcutHelp({ onClose }) {
  const ref = useRef(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="dialog help-dialog" role="dialog" aria-modal="true" aria-labelledby="help-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="help-title">Controls and shortcuts</h2>
        <div className="help-grid">
          {SHORTCUTS.map(([title, rows]) => (
            <section key={title}>
              <h3>{title}</h3>
              <dl>{rows.map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl>
            </section>
          ))}
        </div>
        <div className="dialog-actions"><button ref={ref} className="btn primary" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}

export function PromptDialog({ title, label, initial = '', confirmLabel = 'Save', onConfirm, onCancel, testid = 'prompt-input' }) {
  const [value, setValue] = useState(initial);
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <div className="modal-backdrop">
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="prompt-title" onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onConfirm(value.trim());
      }}>
        <h2 id="prompt-title">{title}</h2>
        <label className="field stack"><span>{label}</span><input ref={ref} value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} data-testid={testid} /></label>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!value.trim()} data-testid="prompt-ok">{confirmLabel}</button>
        </div>
      </form>
    </div>
  );
}

export { formatLatLon };
