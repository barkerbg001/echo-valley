import { useEffect, useMemo, useRef, useState } from 'react';
import { PanelShell } from './Panels.jsx';
import { formatClock } from '../engine/constants.js';
import { Icon } from './icons.jsx';

const BIOME_RGB = {
  0: [93, 146, 178], 1: [234, 217, 166], 2: [156, 196, 119], 3: [96, 140, 70], 4: [75, 66, 61], 5: [190, 182, 168], 6: [79, 156, 192], 7: [170, 185, 122], 8: [124, 112, 100],
};
const VOLCANO_TEXT = { quiet: 'quiet', restless: 'restless', active: 'ERUPTING' };

/** Small regional map: terrain, roads, districts, weather cells, volcano state, view marker. Click to fly. */
export function MiniMap({ world, status, focus, onJump, compact, closures = null, placemarks = null, you = null }) {
  const canvas = useRef(null);
  const base = useMemo(() => {
    const N = Math.round(Math.sqrt(world.biome.length));
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(N, N);
    for (let k = 0; k < world.biome.length; k++) {
      const [r, g, b] = BIOME_RGB[world.biome[k]] ?? [150, 150, 150];
      const h = world.terrain.heights[k];
      const shade = world.biome[k] === 0 ? 1 + Math.max(-0.4, h / 60) : 1 + Math.min(0.25, h / 400);
      img.data.set([r * shade, g * shade, b * shade, 255], k * 4);
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }, [world]);
  const size = compact ? 132 : 196;
  const toPx = (x) => ((x + 800) / 1600) * size;
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = size * dpr;
    cv.height = size * dpr;
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(base, 0, 0, size, size);
    ctx.strokeStyle = '#3d3d40';
    ctx.lineWidth = 1.4;
    const shut = new Set(closures ?? []);
    for (const id of world.roads.edgeOrder) {
      const e = world.roads.edges[id];
      if (e.kind !== 'regional' && !world.custom) continue;
      ctx.strokeStyle = shut.has(id) ? '#ef4444' : '#3d3d40';
      ctx.lineWidth = shut.has(id) ? 2.6 : 1.4;
      ctx.beginPath();
      e.pts.forEach((p, k) => (k ? ctx.lineTo(toPx(p.x), toPx(p.z)) : ctx.moveTo(toPx(p.x), toPx(p.z))));
      ctx.stroke();
    }
    // trails; hazard- or player-closed ones show red, like the route layer
    for (const id of world.graph.edgeOrder) {
      const e = world.graph.edges[id];
      if (e.kind !== 'trail') continue;
      const a = world.graph.nodes[e.a];
      const b = world.graph.nodes[e.b];
      ctx.strokeStyle = shut.has(id) ? '#ef4444' : 'rgba(110,84,50,0.8)';
      ctx.lineWidth = shut.has(id) ? 2 : 0.9;
      ctx.beginPath();
      ctx.moveTo(toPx(a.x), toPx(a.z));
      ctx.lineTo(toPx(b.x), toPx(b.z));
      ctx.stroke();
    }
    if (world.custom) {
      ctx.fillStyle = 'rgba(190,96,62,0.95)';
      for (const p of world.plots) ctx.fillRect(toPx(p.rect.x0) - 0.5, toPx(p.rect.z0) - 0.5, Math.max(2, toPx(p.rect.x1) - toPx(p.rect.x0)), Math.max(2, toPx(p.rect.z1) - toPx(p.rect.z0)));
    }
    for (const d of world.districts) {
      ctx.fillStyle = d.kind === 'city' ? 'rgba(120,120,135,0.85)' : 'rgba(205,120,80,0.75)';
      ctx.fillRect(toPx(d.rect.x0), toPx(d.rect.z0), toPx(d.rect.x1) - toPx(d.rect.x0), toPx(d.rect.z1) - toPx(d.rect.z0));
    }
    for (const c of status?.cells ?? []) {
      ctx.fillStyle = c.kind === 'storm' ? `rgba(40,45,60,${0.55 * c.strength})` : c.kind === 'rain' ? `rgba(90,100,120,${0.45 * c.strength})` : `rgba(240,240,245,${0.5 * c.strength})`;
      ctx.beginPath();
      ctx.arc(toPx(c.x), toPx(c.z), (c.r / 1600) * size, 0, Math.PI * 2);
      ctx.fill();
    }
    const v = world.volcano;
    const vs = status?.volcano?.status ?? 'quiet';
    if (v) {
      ctx.fillStyle = vs === 'active' ? '#ff4a10' : vs === 'restless' ? '#ffb347' : '#5a4a42';
      ctx.beginPath();
      ctx.arc(toPx(v.x), toPx(v.z), 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const m of placemarks ?? []) {
      ctx.fillStyle = '#e11d74';
      ctx.beginPath();
      ctx.arc(toPx(m.x), toPx(m.z), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (you) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(toPx(you.x), toPx(you.z), 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (v && vs === 'active') {
      ctx.strokeStyle = '#ff3b2f';
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.arc(toPx(world.hazard.x), toPx(world.hazard.z), (world.hazard.r / 1600) * size, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (focus) {
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 2;
      const r = Math.max(4, Math.min(40, (focus.d / 1600) * size * 0.6));
      ctx.strokeRect(toPx(focus.x) - r, toPx(focus.z) - r, r * 2, r * 2);
    }
  }, [base, world, status, focus, size, closures, placemarks, you]);
  return (
    <div className={`minimap ${compact ? 'compact' : ''}`}>
      <canvas
        ref={canvas}
        style={{ width: size, height: size }}
        role="img"
        aria-label="Regional map. Click to fly the camera there."
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = ((e.clientX - rect.left) / rect.width) * 1600 - 800;
          const z = ((e.clientY - rect.top) / rect.height) * 1600 - 800;
          onJump({ x, z, zoom: 320 });
        }}
      />
    </div>
  );
}

export function StatusStrip({ status, local }) {
  if (!status) return null;
  const v = status.volcano;
  return (
    <div className="status-strip" role="status" aria-live="off" data-testid="status-strip">
      <span className={`chip wx wx-${local?.state ?? 'clear'}`} title="Weather where you're looking" data-testid="local-weather">
        <Icon name={local?.state ?? 'clear'} /> {local?.state ?? 'clear'}{local?.name ? ` · ${local.name}` : ''}
      </span>
      {v && (
        <span className={`chip volcano volcano-${v.status}`} data-testid="volcano-status">
          <Icon name={v.dormant && v.status === 'quiet' ? 'peak' : 'volcano'} /> {v.dormant && v.status === 'quiet' ? 'dormant' : VOLCANO_TEXT[v.status]}{v.until && v.status !== 'quiet' ? ` until ${formatClock(v.until)}` : ''}
        </span>
      )}
      {status.hazards > 0 && <span className="chip warn"><Icon name="warn" /> crater trails closed</span>}
      {status.closures > 0 && <span className="chip"><Icon name="closure" /> {status.closures} closed</span>}
    </div>
  );
}

export function PlacesPanel({ world, status, focus, onJump, onClose }) {
  const wx = Object.fromEntries((status?.areas ?? []).map((a) => [a.id, a.weather]));
  const groups = [
    ['Settlements', world.landmarks.filter((l) => ['city', 'suburb', 'quarter'].includes(l.kind))],
    ['Coast', world.landmarks.filter((l) => l.kind === 'coast')],
    ['Wilderness', world.landmarks.filter((l) => l.kind === 'wild' || l.kind === 'volcano')],
  ];
  return (
    <PanelShell title="Places" subtitle="Jump the camera anywhere in the region" onClose={onClose} labelledBy="places-title" className="places-panel">
      <MiniMap world={world} status={status} focus={focus} onJump={onJump} />
      <button className="btn wide" onClick={() => onJump(world.landmarks[0])}><Icon name="map" /> Whole region</button>
      {groups.map(([title, list]) => (
        <div key={title}>
          <h3>{title}</h3>
          <ul className="people">
            {list.map((l) => {
              const w = wx[l.district ?? (l.id === 'beach' ? 'beach' : l.kind === 'wild' ? 'wild' : l.id)];
              return (
                <li key={l.id}>
                  <button className="person place-btn" onClick={() => onJump(l)} data-testid={`place-${l.id}`}>
                    <span className="name">{l.name}</span>
                    <span className="detail">
                      {l.kind === 'quarter' ? 'City quarter' : l.kind === 'suburb' ? 'Neighbourhood' : l.kind === 'city' ? 'City centre' : l.kind === 'volcano' ? `Volcano · ${status?.volcano?.status ?? ''}` : l.kind === 'coast' ? 'Coast' : 'Wilderness'}
                      {w && w !== 'clear' ? ` · ${w}` : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </PanelShell>
  );
}

export function SandboxPanel({ world, status, onStorm, onClear, onErupt, onHiker, onClose }) {
  const opts = world.landmarks.filter((l) => ['city', 'suburb'].includes(l.kind) || ['beach', 'harbour', 'forest', 'hills'].includes(l.id) || (world.custom && l.id !== 'region'));
  const [target, setTarget] = useState(opts.find((l) => l.id === 'n1')?.id ?? opts[0]?.id ?? 'town');
  return (
    <PanelShell title="Scenarios" subtitle="Trigger events now — regular time keeps running" onClose={onClose} labelledBy="sandbox-title" className="sandbox-panel">
      <h3>Weather</h3>
      <label className="field">
        <span>Storm target</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Storm target">
          {opts.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </label>
      <div className="btn-row">
        <button className="btn primary" onClick={() => onStorm(target)}><Icon name="storm" /> Send a storm</button>
        <button className="btn" onClick={onClear}><Icon name="clear" /> Clear skies</button>
      </div>
      <p className="muted">Storms drift with the wind. Rain sends people home from parks and beaches, cancels outings, slows traffic, sends animals to shelter and keeps boats in harbour.</p>
      {world.volcano ? (
        <>
          <h3>{world.volcano.name}</h3>
          <div className="btn-row">
            <button className="btn danger" onClick={onErupt} disabled={status?.volcano?.status === 'active'}><Icon name="volcano" /> Trigger eruption</button>
            {world.places.lookout && <button className="btn" onClick={onHiker}><Icon name="trail" /> Send a hiker up</button>}
          </div>
          <p className="muted">An eruption closes trails within {Math.round(world.hazard.r)} m of the crater. Hikers turn back{world.places.lake ? ' or switch to the lake' : ''}, and wildlife moves away.{world.volcano.dormant ? ' This peak is dormant: it only erupts if you wake it.' : ''} Status now: <strong>{status?.volcano?.status}</strong>.</p>
        </>
      ) : <p className="muted">This map has no volcano. Add one in the map editor to unlock eruptions.</p>}
    </PanelShell>
  );
}

export function VehiclePanel({ info, following, onFollow, onUnfollow, onSelectResident, onSelectPlace, onClose }) {
  if (!info) return null;
  return (
    <PanelShell title={info.name} subtitle={info.label} onClose={onClose} labelledBy="vehicle-title" className="inspector">
      <div className={`activity activity-${info.state}`} data-testid="vehicle-status">
        <span className="dot" style={{ background: info.color }} aria-hidden="true" />
        <div>
          <strong>{info.status}</strong>
          {info.purpose && <p className="reason">“{info.purpose}”</p>}
        </div>
      </div>
      <div className="follow-row">
        {following ? <button className="btn primary" onClick={onUnfollow}>Stop following</button> : <button className="btn primary" onClick={onFollow}>Follow {info.kind === 'boat' ? 'boat' : 'vehicle'}</button>}
        {info.state === 'driving' && <span className="hint">{info.speedKmh} km/h · {info.remaining} m to go</span>}
      </div>
      <dl className="facts">
        {info.driver && <><dt>Driver</dt><dd><button className="link" onClick={() => onSelectResident(info.driver.id)}>{info.driver.name}</button></dd></>}
        {info.passengers.length > 0 && <><dt>Passengers</dt><dd>{info.passengers.map((p) => <button key={p.id} className="link" onClick={() => onSelectResident(p.id)}>{p.name}</button>)}</dd></>}
        {info.destination && <><dt>Destination</dt><dd><button className="link" onClick={() => onSelectPlace(info.destination.id)}>{info.destination.name}</button></dd></>}
        <dt>Weather</dt><dd>{info.weather}</dd>
        {info.disruption && <><dt>Disruption</dt><dd className="warn-text" data-testid="vehicle-disruption">{info.disruption}</dd></>}
      </dl>
    </PanelShell>
  );
}

export function AnimalPanel({ info, following, onFollow, onUnfollow, onClose }) {
  if (!info) return null;
  return (
    <PanelShell title={info.member ? `${info.member.name} the ${info.label.toLowerCase()}` : info.groupLabel} subtitle={`${info.groupLabel} · ${info.size} animals`} onClose={onClose} labelledBy="animal-title" className="inspector">
      <div className={`activity activity-${info.activity}`} data-testid="animal-activity">
        <span className="dot" style={{ background: '#8b5a2b' }} aria-hidden="true" />
        <div>
          <strong style={{ textTransform: 'capitalize' }}>{info.activity}</strong>
          <p className="reason">“{info.reason}”</p>
        </div>
      </div>
      <div className="follow-row">
        {following ? <button className="btn primary" onClick={onUnfollow}>Stop following</button> : <button className="btn primary" onClick={onFollow}>Follow the group</button>}
      </div>
      <dl className="facts">
        <dt>Habitat</dt><dd>{info.habitat}</dd>
        <dt>Weather</dt><dd>{info.weather}</dd>
        <dt>Group</dt><dd>{info.members.map((m) => m.name).join(', ')}</dd>
      </dl>
    </PanelShell>
  );
}
