import { useMemo, useState } from 'react';
import { DAY_SHORT, SHOP_TYPES, PLAYER_SHOP_TYPES, formatHours } from '../engine/index.js';
import { roleLabel } from '../engine/sim.js';
import { Icon } from './icons.jsx';

const STATUS_ICON = { pending: 'state-later', started: 'state-now', done: 'state-done', skipped: 'state-skipped' };

export function PanelShell({ title, subtitle, onClose, children, className = '', labelledBy }) {
  return (
    <section className={`panel ${className}`} aria-labelledby={labelledBy}>
      <header className="panel-head">
        <div>
          <h2 id={labelledBy}>{title}</h2>
          {subtitle && <p className="sub">{subtitle}</p>}
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close panel"><Icon name="close" /></button>
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function Link({ onClick, children }) {
  return (
    <button className="link" onClick={onClick}>
      {children}
    </button>
  );
}

export function ResidentPanel({ info, following, onFollow, onUnfollow, onSelectPlace, onSelectResident, onSelectVehicle, onClose }) {
  if (!info) return null;
  return (
    <PanelShell title={info.name} subtitle={`${roleLabel(info)}${info.district ? ` · ${info.district}` : ''}`} onClose={onClose} labelledBy="resident-title" className="inspector">
      <div className={`activity activity-${info.activityType}`} data-testid="resident-activity">
        <span className="dot" style={{ background: info.color }} aria-hidden="true" />
        <div>
          <strong>{info.activity}</strong>
          {info.reason && <p className="reason" data-testid="resident-reason">“{info.reason}”</p>}
        </div>
      </div>
      <div className="follow-row">
        {following ? (
          <button className="btn primary" onClick={onUnfollow} aria-pressed="true">Stop following</button>
        ) : (
          <button className="btn primary" onClick={onFollow} aria-pressed="false">Follow {info.name.split(' ')[0]}</button>
        )}
        {info.vehicle ? (
          <button className="link" onClick={() => onSelectVehicle?.(info.vehicle.id)} data-testid="resident-vehicle">{info.vehicle.name}: {info.vehicle.status}</button>
        ) : !info.visible && <span className="hint">Indoors right now</span>}
      </div>
      <dl className="facts">
        <dt>Destination</dt>
        <dd data-testid="resident-destination">
          {info.destination ? <Link onClick={() => onSelectPlace(info.destination.id)}>{info.destination.name}</Link> : '—'}
        </dd>
        <dt>Home</dt>
        <dd><Link onClick={() => onSelectPlace(info.home.id)}>{info.home.name}</Link></dd>
        <dt>{info.role === 'student' ? 'School' : 'Work'}</dt>
        <dd>{info.workplace ? <Link onClick={() => onSelectPlace(info.workplace.id)}>{info.workplace.name}</Link> : info.role === 'retiree' ? 'Retired' : 'Works from home'}</dd>
        {info.car && (
          <>
            <dt>Car</dt>
            <dd><Link onClick={() => onSelectVehicle?.(info.car.id)}>Family car</Link></dd>
          </>
        )}
        <dt>Household</dt>
        <dd>
          {info.household.name}
          <ul className="chips">
            {info.household.members.map((m) => (
              <li key={m.id}>
                {m.id === info.id ? <span className="chip self">{m.name.split(' ')[0]}</span> : <button className="chip" onClick={() => onSelectResident(m.id)}>{m.name.split(' ')[0]}</button>}
              </li>
            ))}
          </ul>
        </dd>
      </dl>
      <h3>Today’s plan</h3>
      <ol className="plan">
        {info.plan.length === 0 && <li className="muted">Nothing planned</li>}
        {info.plan.map((p) => (
          <li key={p.id} className={`plan-${p.status}`}>
            <span className="st" role="img" aria-label={p.status}><Icon name={STATUS_ICON[p.status]} /></span>
            <span className="time">{p.time}</span>
            <span className="what">{p.reason}</span>
          </li>
        ))}
      </ol>
      {info.history.length > 0 && (
        <>
          <h3>Recently</h3>
          <ul className="history">
            {info.history.slice(0, 5).map((h, i) => (
              <li key={i}><span className="time">{h.time}</span> {h.text}</li>
            ))}
          </ul>
        </>
      )}
    </PanelShell>
  );
}

export function PlacePanel({ info, onSelectResident, onClose, onOpenShopHere }) {
  if (!info) return null;
  return (
    <PanelShell title={info.name} subtitle={info.address} onClose={onClose} labelledBy="place-title" className="inspector">
      <p className="desc" data-testid="place-description">{info.description}</p>
      {(info.district || info.weather) && <p className="muted">{info.district ?? ''}{info.district && info.weather ? ' · ' : ''}{info.weather ? `Weather: ${info.weather}` : ''}</p>}
      {info.vacant && <button className="btn primary" onClick={onOpenShopHere}>Open a shop here</button>}
      {info.hours && (
        <>
          <p className={`open-state ${info.openNow ? 'open' : 'closed'}`}>{info.openNow ? 'Open now' : 'Closed now'}</p>
          <table className="hours">
            <tbody>
              {info.hours.map((h) => (
                <tr key={h.day}><th scope="row">{DAY_SHORT[h.day]}</th><td>{h.hours}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {!info.vacant && (
        <p className="muted">{info.inside?.length ?? 0} here now · {info.heading?.length ?? 0} on the way · {info.visits} visits so far</p>
      )}
      {info.inside?.length > 0 && (
        <>
          <h3>Here now</h3>
          <PeopleList people={info.inside.map((p) => ({ ...p, detail: p.activity }))} onSelect={onSelectResident} />
        </>
      )}
      {info.groups?.map((g) => (
        <div key={g.title}>
          <h3>{g.title}</h3>
          {g.people.length ? <PeopleList people={g.people} onSelect={onSelectResident} /> : <p className="muted">None</p>}
        </div>
      ))}
      {info.heading?.length > 0 && (
        <>
          <h3>On the way</h3>
          <PeopleList people={info.heading} onSelect={onSelectResident} />
        </>
      )}
    </PanelShell>
  );
}

function PeopleList({ people, onSelect }) {
  return (
    <ul className="people">
      {people.map((p, i) => (
        <li key={`${p.id}-${i}`}>
          <button className="person" onClick={() => onSelect(p.id)}>
            <span className="name">{p.name}</span>
            {p.detail && <span className="detail">{p.detail}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function PeoplePanel({ residents, onSelect, onClose, selectedId }) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return residents.filter((r) => !s || r.name.toLowerCase().includes(s) || r.roleLabel.toLowerCase().includes(s) || r.activity.toLowerCase().includes(s));
  }, [residents, q]);
  return (
    <PanelShell title="Residents" subtitle={`${residents.length} people`} onClose={onClose} labelledBy="people-title" className="people-panel">
      <label className="search">
        <span className="sr-only">Search residents</span>
        <input type="search" placeholder="Search by name, role or activity" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <ul className="people roster">
        {list.map((r) => (
          <li key={r.id}>
            <button className={`person ${selectedId === r.id ? 'selected' : ''}`} onClick={() => onSelect(r.id)} aria-current={selectedId === r.id ? 'true' : undefined}>
              <span className="dot" style={{ background: r.color }} aria-hidden="true" />
              <span className="name">{r.name}</span>
              <span className="detail">{r.roleLabel} · {r.activity}</span>
            </button>
          </li>
        ))}
      </ul>
    </PanelShell>
  );
}

export function WorldPanel({ seed, onGenerate, onRandom, onClose, savedAt, saveError }) {
  const [value, setValue] = useState(seed);
  return (
    <PanelShell title="World" subtitle={`Current seed: ${seed}`} onClose={onClose} labelledBy="world-title" className="world-panel">
      <form
        className="seed-form"
        onSubmit={(e) => {
          e.preventDefault();
          onGenerate(value);
        }}
      >
        <label htmlFor="seed-input">Seed</label>
        <div className="seed-row">
          <input id="seed-input" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" spellCheck="false" maxLength={60} />
          <button type="button" className="btn" onClick={() => setValue(onRandom())} aria-label="Random seed"><Icon name="dice" /> Random</button>
        </div>
        <button type="submit" className="btn primary">Generate world…</button>
        <p className="muted">Generating replaces the current world. You’ll be asked to confirm first.</p>
      </form>
      <p className="muted save-state">
        {saveError ? `Autosave problem: ${saveError}` : savedAt ? `Autosaved ${new Date(savedAt).toLocaleTimeString()}` : 'Not saved yet'}
      </p>
    </PanelShell>
  );
}

export function ShopDialog({ plotInfo, onConfirm, onCancel }) {
  const [type, setType] = useState('corner');
  if (!plotInfo) return null;
  return (
    <div className="dialog" role="dialog" aria-modal="false" aria-labelledby="shop-title">
      <h2 id="shop-title">Open a shop at {plotInfo.address}</h2>
      <fieldset>
        <legend className="sr-only">Shop type</legend>
        {PLAYER_SHOP_TYPES.map((t) => (
          <label key={t} className={`choice ${type === t ? 'on' : ''}`}>
            <input type="radio" name="shop-type" value={t} checked={type === t} onChange={() => setType(t)} />
            <span>
              <strong>{SHOP_TYPES[t].label}</strong>
              <small>{SHOP_TYPES[t].category === 'groceries' ? 'Groceries' : SHOP_TYPES[t].category === 'bread' ? 'Bread' : 'Coffee'} · {weekSummary(SHOP_TYPES[t].hours)}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="dialog-actions">
        <button className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn primary" onClick={() => onConfirm(type)}>Open this shop</button>
      </div>
    </div>
  );
}

function weekSummary(hours) {
  const open = hours.filter(Boolean);
  const same = open.every((h) => h[0] === open[0][0] && h[1] === open[0][1]);
  const days = open.length === 7 ? 'daily' : `${open.length} days`;
  return same ? `${formatHours(open[0])} ${days}` : `${formatHours(hours[0] ?? open[0])} weekdays`;
}

export function ConfirmDialog({ title, body, confirmLabel, onConfirm, onCancel }) {
  return (
    <div className="modal-backdrop">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{title}</h2>
        <p>{body}</p>
        <div className="dialog-actions">
          <button className="btn" onClick={onCancel} autoFocus>Cancel</button>
          <button className="btn danger" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
