// Start screen, world library, settings and the Create Map dialog.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe } from '../scene/globe/Globe.jsx';
import { latLonToVec } from '../engine/geo.js';
import { buildManifest } from '../world/manifest.js';
import { paintWorld } from '../scene/world/paint.js';
import { WORLD_START } from '../world/sim.js';
import { TEMPLATES, MAP_SIZES } from '../engine/custommap.js';
import { randomSeedString } from '../engine/rng.js';
import { QUALITY, RENDER_DISTANCE, detailRadius, prefersReducedMotion } from '../persistence/settings.js';
import { FILE_EXTENSION } from '../engine/mapfile.js';
import { Icon, Logo } from './icons.jsx';
import { Toggle } from './Shell.jsx';

const KIND_LABEL = { world: 'Planet', planet: 'Classic planet (four separate regions)', region: 'Region', map: 'Created map' };
const KIND_ICON = { world: 'planet', planet: 'orbit', region: 'terrain', map: 'map' };

function when(ts) {
  if (!ts) return 'Never played';
  const d = new Date(ts);
  const days = Math.floor((Date.now() - ts) / 86400000);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (days < 1 && d.getDate() === new Date().getDate()) return `Today ${time}`;
  if (days < 2) return `Yesterday ${time}`;
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

export function StartScreen({ webgl, settings, continueWorld, worldCount, draft, onContinue, onExplore, onCreate, onWorlds, onSettings, onResumeDraft }) {
  // the menu planet is the real default world, painted from the same generator you will land on
  const [planet, setPlanet] = useState(null);
  useEffect(() => {
    if (!webgl) return undefined;
    const id = setTimeout(() => {
      const m = buildManifest('uniseed-prime');
      setPlanet({ hash: m.hash, paint: (c, w, o) => paintWorld(m, c, w, o), cities: m.settlements.filter((s) => s.kind === 'city').map((s) => s.name), regions: m.settlements.filter((s) => s.kind === 'city').map((s) => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, vec: latLonToVec(s.lat, s.lon) })) });
    }, 60);
    return () => clearTimeout(id);
  }, [webgl]);
  const clockRef = useRef(WORLD_START + 5 * 3600);
  useEffect(() => {
    let raf;
    let last = performance.now();
    const tick = (now) => {
      clockRef.current += Math.min(0.1, (now - last) / 1000) * 240; // a slow sunrise across the menu
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <main className="home" data-testid="home">
      <div className="home-scene" aria-hidden={!webgl}>
        {webgl && planet ? (
          <Globe planet={planet} clockRef={clockRef} quality={settings.quality} sensitivity={settings.sensitivity} reducedMotion={prefersReducedMotion(settings)} autoRotate interactive showLabels={false} />
        ) : <div className="home-still" />}
      </div>
      <div className="home-menu">
        <header>
          <span className="logo big" aria-hidden="true"><Logo size="1.1em" /></span>
          <h1>Echo Valley</h1>
          <p className="tagline">A seeded planet of living places — explore it, build your own, or just drive.</p>
        </header>
        {!webgl && (
          <p className="notice-inline" role="alert" data-testid="no-webgl">
            3D graphics couldn’t start in this browser, so worlds can’t be opened here. Your library still works: you can rename, duplicate, export, import and delete worlds. To play, try a recent Chrome, Edge, Firefox or Safari with hardware acceleration switched on.
          </p>
        )}
        <nav className="home-actions" aria-label="Main menu">
          {continueWorld && (
            <button className="btn home-btn primary" onClick={onContinue} disabled={!webgl} data-testid="home-continue">
              <span className="big">Continue</span>
              <small>{continueWorld.name} · {when(continueWorld.lastPlayed)}</small>
            </button>
          )}
          <button className={`btn home-btn ${continueWorld ? '' : 'primary'}`} onClick={onExplore} disabled={!webgl} data-testid="home-explore">
            <span className="big">Explore</span>
            <small>{planet ? `Land anywhere — ${planet.cities.slice(0, 2).join(', ')} or open country` : 'One continuous planet: land anywhere'}</small>
          </button>
          <button className="btn home-btn" onClick={onCreate} disabled={!webgl} data-testid="home-create">
            <span className="big">Create Map</span>
            <small>Shape land, draw roads, place buildings, playtest</small>
          </button>
          <a className={`btn home-btn ${webgl ? '' : 'is-disabled'}`} href={`${import.meta.env.BASE_URL}valley.html`} aria-disabled={!webgl} onClick={(e) => { if (!webgl) e.preventDefault(); }} data-testid="home-valley">
            <span className="big">Free Roam</span>
            <small>Drive an endless valley — no goals, just the view</small>
          </a>
          <button className="btn home-btn" onClick={onWorlds} data-testid="home-worlds">
            <span className="big">My Worlds</span>
            <small>{worldCount ? `${worldCount} saved world${worldCount === 1 ? '' : 's'}` : 'Saved and imported worlds'}</small>
          </button>
          <button className="btn home-btn" onClick={onSettings} data-testid="home-settings">
            <span className="big">Settings</span>
            <small>Graphics, camera, labels, motion</small>
          </button>
        </nav>
        {draft && webgl && (
          <p className="draft-note" data-testid="draft-note">
            Unsaved map draft “{draft.name}” from {when(draft.savedAt)}. <button className="link" onClick={onResumeDraft} data-testid="resume-draft">Keep editing</button>
          </p>
        )}
        {webgl && <p className="home-hint">Drag the planet to spin it.</p>}
      </div>
    </main>
  );
}

function Thumb({ world }) {
  if (world.thumbnail) return <img className="thumb" src={world.thumbnail} alt="" width="72" height="72" />;
  return <span className={`thumb placeholder kind-${world.kind}`} aria-hidden="true"><Icon name={KIND_ICON[world.kind]} size="2em" /></span>;
}

export function WorldsScreen({ worlds, webgl, message, onBack, onOpen, onEdit, onRename, onDuplicate, onExport, onDelete, onImportFile, onNewWorld }) {
  const file = useRef(null);
  const [seed, setSeed] = useState('');
  const [kind, setKind] = useState('planet');
  return (
    <main className="library" data-testid="library">
      <header className="library-head">
        <button className="btn" onClick={onBack} data-testid="library-back"><Icon name="back" /> Start</button>
        <h1>My Worlds</h1>
        <div className="library-tools">
          <button className="btn" onClick={() => file.current?.click()} data-testid="import-btn"><Icon name="import" /> Import a file…</button>
          <input ref={file} type="file" accept=".json,application/json" className="sr-only" data-testid="import-input" aria-label="Import a world or map file" onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportFile(f);
            e.target.value = '';
          }} />
        </div>
      </header>
      {message && <p className={`notice-inline ${message.kind === 'error' ? 'error' : ''}`} role={message.kind === 'error' ? 'alert' : 'status'} data-testid="library-message">{message.text}</p>}
      {!webgl && <p className="notice-inline" role="status">3D graphics are unavailable, so worlds can’t be opened here — but you can still manage, export and import them.</p>}
      <ul className="world-list" data-testid="world-list">
        {worlds.map((w) => (
          <li key={w.id} className="world-card" data-testid="world-card" data-world-id={w.id} data-kind={w.kind}>
            <Thumb world={w} />
            <div className="world-meta">
              <h2>{w.name}</h2>
              <p>{KIND_LABEL[w.kind]}{w.legacy ? ' · upgraded from your earlier save' : ''}{w.builtin ? ' · the default planet' : ''}</p>
              <p className="muted">Seed <code>{w.seed}</code> · {when(w.lastPlayed)}</p>
            </div>
            <div className="world-actions">
              <button className="btn primary small" onClick={() => onOpen(w)} disabled={!webgl} data-testid="world-open">Open</button>
              {w.kind === 'map' && <button className="btn small" onClick={() => onEdit(w)} disabled={!webgl} data-testid="world-edit">Edit map</button>}
              <button className="btn small" onClick={() => onRename(w)} data-testid="world-rename">Rename</button>
              <button className="btn small" onClick={() => onDuplicate(w)} data-testid="world-duplicate">Duplicate</button>
              <button className="btn small" onClick={() => onExport(w)} data-testid="world-export">Export</button>
              <button className="btn small danger-outline" onClick={() => onDelete(w)} data-testid="world-delete">Delete</button>
            </div>
          </li>
        ))}
      </ul>
      {!worlds.length && <p className="empty" data-testid="library-empty">No worlds yet. Explore the default planet or create a map and it will appear here.</p>}
      <form className="new-world" onSubmit={(e) => {
        e.preventDefault();
        onNewWorld(kind, seed.trim() || randomSeedString());
        setSeed('');
      }}>
        <h2>New world from a seed</h2>
        <div className="row">
          <label className="sr-only" htmlFor="new-kind">Kind of world</label>
          <select id="new-kind" value={kind} onChange={(e) => setKind(e.target.value)} data-testid="new-kind">
            <option value="planet">Planet (continuous — land anywhere)</option>
            <option value="coastal">Single region — coast</option>
            <option value="island">Single region — volcanic island</option>
            <option value="valley">Single region — river valley</option>
          </select>
          <label className="sr-only" htmlFor="new-seed">Seed</label>
          <input id="new-seed" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="Seed (blank for random)" maxLength={60} autoComplete="off" spellCheck="false" data-testid="new-seed" />
          <button type="submit" className="btn primary" data-testid="new-world">Create</button>
        </div>
        <p className="muted">The same seed always grows the same world. Map files end in <code>{FILE_EXTENSION}</code>; imports are always added as new entries.</p>
      </form>
    </main>
  );
}

/** A labelled slider with its value on the right and the filled part of the track in the accent colour. */
function Slider({ label, value, display, min, max, step, onChange, testid, hint, hintId }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="setting-slider">
      <span className="setting-slider-head"><span>{label}</span><output data-testid={testid ? `${testid}-value` : undefined}>{display}</output></span>
      <input type="range" min={min} max={max} step={step} value={value} style={{ '--pct': `${pct}%` }} onChange={(e) => onChange(Number(e.target.value))} data-testid={testid} aria-describedby={hintId} />
      {hint && <small id={hintId}>{hint}</small>}
    </label>
  );
}

export function SettingsDialog({ settings, onChange, onClose }) {
  const first = useRef(null);
  useEffect(() => {
    first.current?.focus();
    const key = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const systemReduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const km = (detailRadius(settings) / 1000).toFixed(1);
  const rd = settings.renderDistance || RENDER_DISTANCE.min - 1;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="dialog settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(e) => e.stopPropagation()} data-testid="settings-dialog">
        <header className="settings-head">
          <h2 id="settings-title"><Icon name="settings" /> Settings</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close settings" title="Close (Esc)"><Icon name="close" /></button>
        </header>
        <div className="settings-body">
          <section className="settings-group" aria-labelledby="set-graphics">
            <h3 id="set-graphics"><Icon name="planet" /> Graphics</h3>
            <div className="quality-seg" role="radiogroup" aria-label="Graphics quality">
              {Object.entries(QUALITY).map(([id, q], k) => (
                <label key={id} className={`quality-opt ${settings.quality === id ? 'on' : ''}`}>
                  <input ref={k === 0 ? first : null} type="radio" name="quality" value={id} checked={settings.quality === id} onChange={() => onChange({ quality: id })} data-testid={`quality-${id}`} />
                  <strong>{q.label}</strong>
                </label>
              ))}
            </div>
            <p className="setting-note" aria-live="polite">{QUALITY[settings.quality].note}</p>
            <Slider
              label="Render distance" value={rd} min={RENDER_DISTANCE.min - 1} max={RENDER_DISTANCE.max} step={1} testid="render-distance" hintId="render-distance-note"
              display={settings.renderDistance ? `${settings.renderDistance} chunks · ${km} km` : `Auto · ${km} km`}
              onChange={(v) => onChange({ renderDistance: v < RENDER_DISTANCE.min ? 0 : v })}
              hint="How far buildings, streets and trees are drawn around you. Far left follows the graphics quality; further right shows more and asks more of your device."
            />
          </section>
          <section className="settings-group" aria-labelledby="set-sound">
            <h3 id="set-sound"><Icon name="sound" /> Sound</h3>
            <Slider label="Volume" value={settings.volume} min={0} max={1} step={0.05} display={`${Math.round(settings.volume * 100)}%`} onChange={(v) => onChange({ volume: v })} testid="volume" />
            <Toggle checked={settings.sound} onChange={(v) => onChange({ sound: v })} label="Sound effects and ambience" hint="Wind, surf, rain, birdsong, town and traffic, and interface sounds" testid="setting-sound" />
            <Toggle checked={settings.music} onChange={(v) => onChange({ music: v })} label="Background music" hint="A quiet looping track while you explore" testid="setting-music" />
          </section>
          <section className="settings-group" aria-labelledby="set-controls">
            <h3 id="set-controls"><Icon name="compass" /> Controls and display</h3>
            <Slider label="Camera sensitivity" value={settings.sensitivity} min={0.4} max={2} step={0.1} display={`${settings.sensitivity.toFixed(1)}×`} onChange={(v) => onChange({ sensitivity: v })} testid="sensitivity" />
            <Toggle checked={settings.labels} onChange={(v) => onChange({ labels: v })} label="Show place labels" hint="Names on the globe and the map; Layers can switch them per view" testid="setting-labels" />
            <Toggle
              checked={settings.reducedMotion ?? systemReduced} onChange={(v) => onChange({ reducedMotion: v })} label="Reduce motion" testid="setting-reduced-motion"
              hint={`Camera flights become instant cuts and the menu planet stops spinning${settings.reducedMotion === null ? ` (following your system: ${systemReduced ? 'on' : 'off'})` : ''}`}
            />
          </section>
        </div>
        <footer className="settings-foot">
          <span className="muted">Saved in this browser as you change them.</span>
          <button className="btn primary" onClick={onClose} data-testid="settings-close">Done</button>
        </footer>
      </div>
    </div>
  );
}

/** Where a new map comes from: a seeded template, a copy of an existing map, or an imported file. */
export function CreateMapDialog({ maps, onCreate, onDuplicate, onImportFile, onCancel, error }) {
  const [template, setTemplate] = useState('coastal');
  const [name, setName] = useState('');
  const [seed, setSeed] = useState(() => randomSeedString());
  const [size, setSize] = useState(1600);
  const [density, setDensity] = useState(1);
  const [source, setSource] = useState(maps[0]?.id ?? '');
  const file = useRef(null);
  const first = useRef(null);
  useEffect(() => first.current?.focus(), []);
  const t = TEMPLATES.find((x) => x.id === template);
  return (
    <div className="modal-backdrop">
      <div className="dialog create-dialog" role="dialog" aria-modal="true" aria-labelledby="create-title" data-testid="create-dialog">
        <h2 id="create-title">Create a map</h2>
        <form onSubmit={(e) => {
          e.preventDefault();
          onCreate({ template, name: name.trim() || t.label, seed: seed.trim() || randomSeedString(), size, density });
        }}>
          <fieldset>
            <legend>Start from a template</legend>
            <div className="choice-grid">
              {TEMPLATES.map((tp, k) => (
                <label key={tp.id} className={`choice ${template === tp.id ? 'on' : ''}`}>
                  <input ref={k === 0 ? first : null} type="radio" name="template" value={tp.id} checked={template === tp.id} onChange={() => setTemplate(tp.id)} data-testid={`template-${tp.id}`} />
                  <span><strong>{tp.label}</strong><small>{tp.blurb}</small></span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="form-grid">
            <label className="field stack"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t.label} maxLength={60} data-testid="map-name" /></label>
            <label className="field stack">
              <span>Seed</span>
              <span className="seed-row">
                <input value={seed} onChange={(e) => setSeed(e.target.value)} maxLength={60} autoComplete="off" spellCheck="false" data-testid="map-seed" />
                <button type="button" className="btn" onClick={() => setSeed(randomSeedString())} aria-label="Random seed"><Icon name="dice" /></button>
              </span>
            </label>
            <label className="field stack">
              <span>Region size</span>
              <select value={size} onChange={(e) => setSize(Number(e.target.value))} data-testid="map-size">
                {MAP_SIZES.map((s) => <option key={s} value={s}>{s === 1600 ? 'Full — 1.6 km across' : s === 1200 ? 'Medium — 1.2 km across' : 'Small — 0.8 km across'}</option>)}
              </select>
            </label>
            <label className="field stack">
              <span>Starting population</span>
              <select value={density} onChange={(e) => setDensity(Number(e.target.value))} data-testid="map-density">
                <option value={0.6}>Quiet — small households</option>
                <option value={1}>Typical</option>
                <option value={1.5}>Busy — large households</option>
              </select>
            </label>
          </div>
          <p className="muted">The seed decides the terrain and the starter town. Smaller sizes draw the same kind of land inside a smaller area, with sea beyond it. Population follows the homes you place.</p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onCancel} data-testid="create-cancel">Cancel</button>
            <button type="submit" className="btn primary" data-testid="create-go">Create and edit</button>
          </div>
        </form>
        <div className="create-alt">
          <h3>Or start from something you have</h3>
          <div className="row">
            <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Map to duplicate" disabled={!maps.length} data-testid="duplicate-source">
              {maps.length ? maps.map((m) => <option key={m.id} value={m.id}>{m.name}</option>) : <option value="">No saved maps yet</option>}
            </select>
            <button className="btn" onClick={() => onDuplicate(source)} disabled={!source} data-testid="duplicate-go">Duplicate and edit</button>
          </div>
          <div className="row">
            <button className="btn" onClick={() => file.current?.click()} data-testid="create-import"><Icon name="import" /> Import a map file…</button>
            <input ref={file} type="file" accept=".json,application/json" className="sr-only" aria-label="Import a map file" data-testid="create-import-input" onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportFile(f);
              e.target.value = '';
            }} />
          </div>
          {error && <p className="notice-inline error" role="alert" data-testid="create-error">{error}</p>}
        </div>
      </div>
    </div>
  );
}
