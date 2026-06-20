import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

/* ── Constants ── */
const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const TOKEN_KEY = 'garderob_token';
const ADMIN_KEY = 'garderob_is_admin';
const EMAIL_KEY = 'garderob_user_email';
const THEME_KEY = 'garderob_theme';

const ADDONS = [
  { id: 'caramel', name: 'Солёная карамель', price: 40 },
  { id: 'vanilla', name: 'Ванильный сироп', price: 30 },
  { id: 'coconut', name: 'Кокосовый сироп', price: 30 },
  { id: 'oat', name: 'Овсяное молоко', price: 50 },
];

const VOLUMES = [
  { value: 'S', label: 'Маленький', ml: '250 мл', delta: 0 },
  { value: 'M', label: 'Средний', ml: '350 мл', delta: 40 },
  { value: 'L', label: 'Большой', ml: '450 мл', delta: 70 },
];

const THEMES = [
  { id: 'sunset', label: 'Закат',      swatch: 'linear-gradient(135deg,#ffba3f,#e85d20)' },
  { id: 'ocean',  label: 'Океан',      swatch: 'linear-gradient(135deg,#2bb3bd,#0b5d65)' },
  { id: 'cream',  label: 'Крем-сода',  swatch: 'linear-gradient(135deg,#f7d28a,#ef7a55)' },
  { id: 'dusk',   label: 'Закат-ночь', swatch: 'linear-gradient(135deg,#ff924f,#241308)' },
];

/* ── Helpers ── */
const money = v =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 }).format(Number(v || 0));

const normalizeList = v => !v ? [] : Array.isArray(v) ? v : [v];

const getCartEntry = e =>
  !e ? { quantity: 0, volume: 'S', addons: [] }
  : typeof e === 'number' ? { quantity: e, volume: 'S', addons: [] }
  : { quantity: Number(e.quantity || 0), volume: e.volume || 'M', addons: normalizeList(e.addons) };

function inferGlyph(product) {
  const cat  = String(product?.category || '').toLowerCase();
  const name = String(product?.name     || '').toLowerCase();
  if (cat.includes('еда') || cat.includes('выпеч') || cat.includes('снэк') ||
      name.includes('круасс') || name.includes('сэндвич') || name.includes('хлеб') || name.includes('торт'))
    return { temp: 'food', color: '#e0a85a', foam: '#f3d39a' };
  if (cat.includes('холод') || name.includes('колд') || name.includes('айс') ||
      name.includes('лимонад') || name.includes('смузи') || name.includes('тоник'))
    return { temp: 'cold', color: '#c9a878', foam: '#efe2cb' };
  if (name.includes('матч'))  return { temp: 'hot', color: '#8fbf6b', foam: '#d6ebc4' };
  if (name.includes('мокко') || name.includes('какао')) return { temp: 'hot', color: '#5a3a22', foam: '#caa' };
  if (name.includes('раф')  || name.includes('карамел')) return { temp: 'hot', color: '#d8b07a', foam: '#f3e3c6' };
  if (name.includes('лаванд')) return { temp: 'hot', color: '#c7b4df', foam: '#ece3f5' };
  if (name.includes('эспрессо') || name.includes('американо')) return { temp: 'hot', color: '#3a2415', foam: '#7a4a28' };
  return { temp: 'hot', color: '#c19a63', foam: '#f0e0c4' };
}

const isDrink = p => inferGlyph(p).temp !== 'food';

function unitFor(product, opt) {
  const vd = isDrink(product) ? (VOLUMES.find(v => v.value === opt.volume)?.delta || 0) : 0;
  const ad = (opt.addons || []).reduce((s, id) => s + (ADDONS.find(a => a.id === id)?.price || 0), 0);
  return Number(product?.price || 0) + vd + ad;
}

const STATUS_MAP = {
  PROCESSING: ['Готовится',       'info'],
  PREPARING:  ['Готовится',       'info'],
  PENDING:    ['Ожидает',         'warn'],
  CREATED:    ['Создан',          'neutral'],
  PAID:       ['Оплачен',         'info'],
  READY:      ['Готов к выдаче',  'ok'],
  COMPLETED:  ['Готов к выдаче',  'ok'],
  CANCELLED:  ['Отменён',         'danger'],
  CANCELED:   ['Отменён',         'danger'],
  '0': ['Создан',   'neutral'],
  '1': ['Готовится','info'],
  '2': ['Готов',    'ok'],
  '3': ['Отменён',  'danger'],
};
const resolveStatus = s => STATUS_MAP[String(s || '').toUpperCase()] || STATUS_MAP[String(s)] || ['Обработка', 'neutral'];
const canCancel = s => !['2','3','COMPLETED','READY','CANCELLED','CANCELED'].includes(String(s||'').toUpperCase());

function orderNumber(id) {
  if (!id) return '—';
  const c = String(id).replace(/-/g,'').toUpperCase();
  return `№ ${c.slice(0,4)}-${c.slice(4,8)}`;
}

function formatDate(v) {
  if (!v) return '—';
  const d = v.seconds ? new Date(Number(v.seconds) * 1000) : new Date(v);
  return isNaN(d.getTime()) ? '—' : d.toLocaleString('ru-RU', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
}

const itemProductId = it => it.product_id || it.productId || it.ProductId;

/* ── API ── */
async function request(path, { method = 'GET', token, body, formData } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !formData) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method, headers, credentials: 'include',
      body: formData ? formData : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Сервер недоступен. Убедись, что бэкенд запущен.');
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    if (res.status === 401) [TOKEN_KEY, ADMIN_KEY, EMAIL_KEY].forEach(k => localStorage.removeItem(k));
    throw new Error(data?.error || data?.details || `HTTP ${res.status}`);
  }
  return data;
}

/* ── Mobile hook ── */
function useMobile() {
  const [mobile, setMobile] = useState(() => window.innerWidth < 768);
  useEffect(() => {
    const fn = () => setMobile(window.innerWidth < 768);
    window.addEventListener('resize', fn);
    return () => window.removeEventListener('resize', fn);
  }, []);
  return mobile;
}

/* ═══════════════════════════════════════════════
   PRIMITIVES (from ПРИБОЙ DS)
   ═══════════════════════════════════════════════ */

function Icon({ name, size = 20, stroke = 2, style }) {
  const P = {
    search:  <><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></>,
    cart:    <><circle cx="9" cy="21" r="1.6"/><circle cx="19" cy="21" r="1.6"/><path d="M1 1h4l2.6 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/></>,
    user:    <><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></>,
    shield:  <path d="M12 2l8 3v6c0 5-3.5 8.5-8 11-4.5-2.5-8-6-8-11V5z"/>,
    box:     <><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><line x1="12" y1="13" x2="12" y2="21"/></>,
    logout:  <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></>,
    login:   <><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></>,
    plus:    <><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></>,
    minus:   <line x1="5" y1="12" x2="19" y2="12"/>,
    refresh: <><polyline points="23 4 23 10 17 10"/><path d="M20.5 15a9 9 0 1 1-2.1-9.4L23 10"/></>,
    trash:   <><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></>,
    check:   <polyline points="20 6 9 17 4 12"/>,
    alert:   <><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></>,
    chevron: <polyline points="9 18 15 12 9 6"/>,
    clock:   <><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></>,
    bag:     <><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></>,
    upload:  <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></>,
    heart:   <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>,
    spark:   <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z"/>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" style={style}>
      {P[name]}
    </svg>
  );
}

function DrinkGlyph({ product, size = 120 }) {
  const { color = '#c9a36b', foam = '#f0e0c4', temp = 'hot' } = inferGlyph(product);
  const cupW = size * 0.56, cupH = size * 0.62;
  if (temp === 'food') return (
    <div style={{ width: size, height: size, display: 'grid', placeItems: 'center' }}>
      <div style={{ width: size * 0.66, height: size * 0.5, borderRadius: '40% 40% 46% 46% / 60% 60% 40% 40%',
        background: `linear-gradient(165deg, ${foam}, ${color})`,
        boxShadow: 'inset 0 -6px 12px rgba(0,0,0,.12), 0 6px 14px rgba(74,51,32,.18)', position: 'relative' }}>
        <div style={{ position: 'absolute', top: '26%', left: '20%', width: '14%', height: '14%', borderRadius: 999, background: 'rgba(255,255,255,.45)' }} />
      </div>
    </div>
  );
  return (
    <div style={{ width: size, height: size, display: 'grid', placeItems: 'center', position: 'relative' }}>
      <div style={{ position: 'relative', width: cupW, height: cupH }}>
        {temp === 'hot' && (
          <div style={{ position: 'absolute', right: -cupW * 0.32, top: '24%', width: cupW * 0.4, height: cupH * 0.42, border: `${size * 0.05}px solid ${color}`, borderLeft: 'none', borderRadius: '0 999px 999px 0' }} />
        )}
        <div style={{ width: '100%', height: '100%', position: 'relative', overflow: 'hidden', background: `linear-gradient(180deg, ${foam} 0 26%, ${color} 26% 100%)`, borderRadius: temp === 'hot' ? '12% 12% 42% 42% / 8% 8% 40% 40%' : '14% 14% 18% 18%', boxShadow: 'inset 0 -10px 18px rgba(0,0,0,.14), inset 0 8px 10px rgba(255,255,255,.25), 0 8px 16px rgba(74,51,32,.16)' }}>
          <div style={{ position: 'absolute', top: '12%', left: '16%', width: '12%', height: '60%', borderRadius: 999, background: 'rgba(255,255,255,.22)' }} />
          {temp === 'cold' && <>
            <div style={{ position: 'absolute', top: '38%', left: '20%', width: '26%', height: '26%', borderRadius: 5, background: 'rgba(255,255,255,.4)', transform: 'rotate(18deg)' }} />
            <div style={{ position: 'absolute', top: '54%', left: '48%', width: '24%', height: '24%', borderRadius: 5, background: 'rgba(255,255,255,.3)', transform: 'rotate(-12deg)' }} />
          </>}
        </div>
        {temp === 'cold' && <div style={{ position: 'absolute', top: '-22%', right: '14%', width: size * 0.045, height: cupH * 0.95, background: 'var(--brand)', borderRadius: 999, transform: 'rotate(16deg)', transformOrigin: 'bottom' }} />}
        {temp === 'hot' && <div style={{ position: 'absolute', top: -size * 0.16, left: '30%', display: 'flex', gap: size * 0.07, opacity: 0.5 }}>
          <span style={{ width: size * 0.022, height: size * 0.13, background: color, borderRadius: 999 }} />
          <span style={{ width: size * 0.022, height: size * 0.1, background: color, borderRadius: 999, marginTop: size * 0.03 }} />
        </div>}
      </div>
    </div>
  );
}

function Logo({ light = false }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
      <img src={light ? '/assets/logo-garderob-cream.png' : '/assets/logo-garderob.png'}
        alt="Гардеробъ" style={{ height: 40, width: 'auto', display: 'block' }} />
      <span style={{ fontFamily: 'var(--font-body)', fontSize: 9.5, fontWeight: 700, letterSpacing: '0.3em', textTransform: 'uppercase', color: 'var(--brand-3)', paddingLeft: 6 }}>coffee bar</span>
    </div>
  );
}

function Button({ children, variant = 'primary', size = 'md', pill, block, icon, iconRight, disabled, type = 'button', onClick, style }) {
  const sz = { sm: { height: 38, padding: '0 16px', font: 13, radius: 12, gap: 7 }, md: { height: 46, padding: '0 22px', font: 15, radius: 16, gap: 9 }, lg: { height: 56, padding: '0 30px', font: 17, radius: 22, gap: 10 } }[size];
  const v  = {
    primary:   { background: 'var(--brand)', color: 'var(--text-on-brand)', boxShadow: 'var(--shadow-brand)', border: '1.5px solid transparent' },
    secondary: { background: 'var(--surface-ink)', color: 'var(--text-on-ink)', boxShadow: 'var(--shadow-sm)', border: '1.5px solid transparent' },
    soft:      { background: 'var(--brand-soft)', color: 'var(--brand-strong)', border: '1.5px solid transparent' },
    outline:   { background: 'var(--surface-card)', color: 'var(--text)', border: '1.5px solid var(--line-strong)' },
    ghost:     { background: 'transparent', color: 'var(--text)', border: '1.5px solid transparent' },
  }[variant];
  return (
    <button type={type} disabled={disabled} onClick={onClick}
      onMouseDown={e => !disabled && (e.currentTarget.style.transform = 'scale(.96)')}
      onMouseUp={e => (e.currentTarget.style.transform = 'scale(1)')}
      onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)'; e.currentTarget.style.filter = 'none'; }}
      onMouseEnter={e => !disabled && (e.currentTarget.style.filter = 'brightness(1.05)')}
      style={{ display: block ? 'flex' : 'inline-flex', width: block ? '100%' : undefined, alignItems: 'center', justifyContent: 'center', gap: sz.gap, height: sz.height, padding: sz.padding, fontFamily: 'var(--font-body)', fontSize: sz.font, fontWeight: 700, lineHeight: 1, whiteSpace: 'nowrap', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1, borderRadius: pill ? 999 : sz.radius, transition: 'transform .13s var(--ease-out), filter .2s, box-shadow .2s', ...v, ...style }}>
      {icon}{children}{iconRight}
    </button>
  );
}

function Badge({ children, tone = 'neutral', dot, solid, style }) {
  const T = { neutral: ['var(--bg-warm)', 'var(--text-muted)'], brand: ['var(--brand-soft)', 'var(--brand-strong)'], ocean: ['var(--brand-2-soft)', 'var(--ocean-700)'], ok: ['var(--ok-soft)', 'var(--ok)'], danger: ['var(--danger-soft)', 'var(--danger)'], info: ['var(--info-soft)', 'var(--info)'], warn: ['var(--warn-soft)', '#9a6b08'] }[tone] || ['var(--bg-warm)', 'var(--text-muted)'];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 26, padding: '0 11px', borderRadius: 999, fontFamily: 'var(--font-body)', fontSize: 12, fontWeight: 700, background: solid ? T[1] : T[0], color: solid ? '#fff' : T[1], ...style }}>
      {dot && <span style={{ width: 7, height: 7, borderRadius: 999, background: solid ? '#fff' : T[1] }} />}
      {children}
    </span>
  );
}

function Chip({ children, selected, price, sub, onClick, style }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected}
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 52, padding: '0 16px', width: '100%', borderRadius: 16, background: selected ? 'var(--brand-soft)' : 'var(--surface-card)', color: 'var(--text)', fontFamily: 'var(--font-body)', fontSize: 15, fontWeight: 600, cursor: 'pointer', border: selected ? '1.5px solid var(--brand)' : '1.5px solid var(--line-strong)', boxShadow: selected ? 'inset 0 0 0 1px var(--brand)' : 'none', transition: 'all .13s var(--ease-out)', ...style }}>
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.25 }}>
        <span>{children}</span>
        {sub && <small style={{ color: 'var(--text-muted)', fontSize: 12, fontWeight: 500 }}>{sub}</small>}
      </span>
      {price != null && <strong style={{ color: selected ? 'var(--brand-strong)' : 'var(--text-muted)', fontWeight: 700, fontSize: 13 }}>{price}</strong>}
    </button>
  );
}

function QtyStepper({ value = 1, min = 0, max = 99, onChange, size = 'md', block, style }) {
  const h = { sm: 36, md: 44, lg: 52 }[size], f = { sm: 17, md: 20, lg: 24 }[size];
  const set = n => onChange && onChange(Math.max(min, Math.min(max, n)));
  const btn = { height: h, display: 'grid', placeItems: 'center', border: 'none', background: 'transparent', color: 'var(--text)', fontSize: 20, fontWeight: 700, cursor: 'pointer', borderRadius: 999, transition: 'background .13s' };
  return (
    <div style={{ display: block ? 'grid' : 'inline-grid', gridTemplateColumns: block ? '1fr 1.3fr 1fr' : `${h}px ${h * 1.2}px ${h}px`, alignItems: 'center', height: h, borderRadius: 999, background: 'var(--surface-card)', border: '1.5px solid var(--line-strong)', overflow: 'hidden', ...style }}>
      <button type="button" aria-label="−" style={btn} onClick={() => set(value - 1)} disabled={value <= min} onMouseEnter={e => e.currentTarget.style.background = 'var(--brand-soft)'} onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>−</button>
      <b style={{ textAlign: 'center', fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: f, color: 'var(--text)' }}>{value}</b>
      <button type="button" aria-label="+" style={btn} onClick={() => set(value + 1)} disabled={value >= max} onMouseEnter={e => e.currentTarget.style.background = 'var(--brand-soft)'} onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>+</button>
    </div>
  );
}

function DSInput({ icon, type = 'text', invalid, style, ...rest }) {
  const [focus, setFocus] = useState(false);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, height: 50, padding: '0 16px', borderRadius: 16, background: 'var(--surface-card)', border: `1.5px solid ${invalid ? 'var(--danger)' : focus ? 'var(--brand)' : 'var(--line-strong)'}`, boxShadow: focus ? '0 0 0 4px var(--brand-soft)' : 'none', transition: 'border-color .2s, box-shadow .2s', ...style }}>
      {icon && <span style={{ display: 'inline-flex', color: 'var(--text-muted)' }}>{icon}</span>}
      <input type={type} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', color: 'var(--text)', fontFamily: 'var(--font-body)', fontSize: 15, fontWeight: 500 }} {...rest} />
    </div>
  );
}

/* ═══════════════════════════════════════════════
   SCREEN COMPONENTS
   ═══════════════════════════════════════════════ */

function EmptyState({ icon, title, text }) {
  return (
    <div style={{ display: 'grid', placeItems: 'center', gap: 10, minHeight: 220, textAlign: 'center', padding: 24 }}>
      <div style={{ width: 56, height: 56, borderRadius: 18, background: 'var(--brand-soft)', color: 'var(--brand)', display: 'grid', placeItems: 'center' }}><Icon name={icon} size={26} /></div>
      <strong style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 19, color: 'var(--text)' }}>{title}</strong>
      <span style={{ color: 'var(--text-muted)', fontSize: 14, maxWidth: 320 }}>{text}</span>
    </div>
  );
}

/* ── ProductCard ── */
function ProductCard({ product, qty, onAdd, onChange, onOpen }) {
  const stock = Number(product.quantity_in_stock || 0);
  const out   = stock <= 0;
  const glyph = inferGlyph(product);
  return (
    <article onClick={onOpen}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-4px)'; e.currentTarget.style.boxShadow = 'var(--shadow-lg)'; }}
      onMouseLeave={e => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = 'var(--shadow-sm)'; }}
      style={{ display: 'flex', flexDirection: 'column', borderRadius: 22, background: 'var(--surface-card)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-sm)', overflow: 'hidden', cursor: 'pointer', transition: 'transform .22s var(--ease-out), box-shadow .22s' }}>
      <div style={{ position: 'relative', aspectRatio: '1 / 1', background: 'var(--bg-warm)', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(120% 90% at 50% 120%, var(--brand-soft), transparent 62%)' }} />
        <div style={{ position: 'relative' }}>
          {product.image_link
            ? <img src={product.image_link} alt={product.name} style={{ width: 130, height: 130, objectFit: 'cover', borderRadius: 12 }} />
            : <DrinkGlyph product={product} size={130} />}
        </div>
        <span style={{ position: 'absolute', right: 12, top: 12 }}>
          <Badge tone={out ? 'danger' : 'neutral'}>{out ? 'нет' : `${stock} шт`}</Badge>
        </span>
        {glyph.temp === 'cold' && <span style={{ position: 'absolute', left: 12, top: 12 }}><Badge tone="ocean" solid>лёд</Badge></span>}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: 16, flex: 1 }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--brand)' }}>{product.category}</span>
        <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 17, lineHeight: 1.18, color: 'var(--text)' }}>{product.name}</h3>
        <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, paddingTop: 8 }}>
          <strong style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 24, color: 'var(--text)' }}>{money(product.price)}</strong>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>{isDrink(product) ? VOLUMES[0].ml : '1 шт'}</span>
        </div>
        <div onClick={e => e.stopPropagation()} style={{ marginTop: 6 }}>
          {qty > 0
            ? <QtyStepper value={qty} min={0} max={stock} onChange={onChange} size="sm" block />
            : <Button variant="primary" size="sm" block pill onClick={onAdd} disabled={out} icon={<Icon name="plus" size={16} />}>Добавить</Button>}
        </div>
      </div>
    </article>
  );
}

/* ── Sidebar ── */
function Sidebar({ view, setView, authed, isAdmin, cartCount, onLogout, onLogin }) {
  const Item = ({ id, icon, label, badge, disabled }) => (
    <button disabled={disabled} onClick={() => setView(id)}
      style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 46, padding: '0 14px', borderRadius: 14, border: 'none', cursor: disabled ? 'not-allowed' : 'pointer', background: view === id ? 'var(--brand)' : 'transparent', color: view === id ? 'var(--text-on-brand)' : 'var(--text-on-ink)', opacity: disabled ? 0.4 : 1, fontFamily: 'var(--font-body)', fontSize: 15, fontWeight: 600, transition: 'background .15s' }}
      onMouseEnter={e => { if (view !== id && !disabled) e.currentTarget.style.background = 'var(--line-on-ink)'; }}
      onMouseLeave={e => { if (view !== id) e.currentTarget.style.background = 'transparent'; }}>
      <Icon name={icon} size={19} />{label}
      {badge > 0 && <span style={{ marginLeft: 'auto', minWidth: 24, height: 24, borderRadius: 999, display: 'grid', placeItems: 'center', background: view === id ? 'rgba(255,255,255,.25)' : 'var(--brand)', color: '#fff', fontSize: 12, fontWeight: 700 }}>{badge}</span>}
    </button>
  );
  return (
    <aside style={{ position: 'sticky', top: 0, height: '100vh', display: 'flex', flexDirection: 'column', gap: 26, padding: 22, background: 'var(--surface-ink)' }}>
      <div style={{ paddingTop: 6 }}><Logo light /></div>
      <nav style={{ display: 'grid', gap: 6 }}>
        <Item id="catalog"    icon="box"    label="Каталог" />
        <Item id="cart"       icon="cart"   label="Корзина" badge={cartCount} />
        <Item id="profile"    icon="user"   label="Профиль" disabled={!authed} />
        {isAdmin && <Item id="admin"     icon="shield" label="Все заказы" />}
        {isAdmin && <Item id="inventory" icon="upload" label="Товары" />}
      </nav>
      <div style={{ marginTop: 'auto', display: 'grid', gap: 12 }}>
        <div style={{ padding: 14, borderRadius: 16, background: 'var(--line-on-ink)', display: 'flex', gap: 10, alignItems: 'center' }}>
          <Icon name="spark" size={18} style={{ color: 'var(--brand-3)' }} />
          <span style={{ fontSize: 12.5, lineHeight: 1.35, color: 'var(--text-on-ink)' }}>Каждый 6-й напиток — в&nbsp;подарок по&nbsp;карте garderobcafe</span>
        </div>
        {authed && (
          <>
            <Badge tone="brand">{isAdmin ? 'Администратор' : 'Гость кофейни'}</Badge>
            <Button variant="outline" size="sm" block onClick={onLogout} icon={<Icon name="logout" size={16} />}>Выйти</Button>
          </>
        )}
      </div>
    </aside>
  );
}

/* ── Topbar ── */
function Topbar({ title, subtitle, authed, paying, onRefresh, onCheckout, theme, setTheme, isMobile }) {
  return (
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 18 }}>
      <div style={{ minWidth: 0 }}>
        {!isMobile && <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--brand)' }}>{subtitle}</span>}
        <h1 style={{ margin: isMobile ? 0 : '4px 0 0', fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: isMobile ? 26 : 38, lineHeight: 1.05, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</h1>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        {!isMobile && (
          <div style={{ display: 'flex', gap: 5, padding: 5, borderRadius: 999, background: 'var(--surface-card)', border: '1px solid var(--line)' }}>
            {THEMES.map(t => (
              <button key={t.id} title={t.label} onClick={() => setTheme(t.id)}
                style={{ width: 26, height: 26, borderRadius: 999, border: theme === t.id ? '2px solid var(--text)' : '2px solid transparent', background: t.swatch, cursor: 'pointer', padding: 0 }} />
            ))}
          </div>
        )}
        {paying && <Badge tone="warn" dot>Оплата…</Badge>}
        <Button variant="outline" size="sm" onClick={onRefresh} icon={<Icon name="refresh" size={16} />} style={{ width: 38, padding: 0 }} />
        {!isMobile && <Button variant="primary" size="sm" onClick={onCheckout} iconRight={<Icon name="chevron" size={16} />}>{authed ? 'Оформить' : 'Войти'}</Button>}
      </div>
    </header>
  );
}

/* ── Hero ── */
function Hero() {
  return (
    <div style={{ position: 'relative', overflow: 'hidden', borderRadius: 20, padding: 'clamp(18px, 4vw, 26px) clamp(18px, 4vw, 28px)', marginBottom: 14, background: 'var(--sunset-grad)', color: '#fff', boxShadow: 'var(--shadow-md)' }}>
      <div style={{ position: 'absolute', right: -40, top: -40, width: 180, height: 180, borderRadius: 999, background: 'rgba(255,255,255,.18)' }} />
      <div style={{ position: 'absolute', right: 60, bottom: -60, width: 120, height: 120, borderRadius: 999, background: 'rgba(255,255,255,.12)' }} />
      <div style={{ position: 'relative', maxWidth: 460 }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', opacity: 0.9 }}>Сезонное меню</span>
        <h2 style={{ margin: '6px 0 5px', fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 'clamp(22px, 6vw, 34px)', lineHeight: 1.05 }}>Путешествие<br />в сторону солнца</h2>
        <p style={{ margin: 0, fontSize: 'clamp(13px, 3.5vw, 15px)', lineHeight: 1.45, opacity: 0.95 }}>Светлая обжарка, фирменные рафы и холодные напитки. Собери свой стакан за минуту.</p>
      </div>
    </div>
  );
}

/* ── CategoryTabs ── */
function CategoryTabs({ cats, active, setActive }) {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
      {cats.map(c => (
        <button key={c.id} onClick={() => setActive(c.id)}
          style={{ minHeight: 38, padding: '0 16px', borderRadius: 999, cursor: 'pointer', fontFamily: 'var(--font-body)', fontSize: 14, fontWeight: 600, border: active === c.id ? '1.5px solid var(--brand)' : '1.5px solid var(--line-strong)', background: active === c.id ? 'var(--brand)' : 'var(--surface-card)', color: active === c.id ? 'var(--text-on-brand)' : 'var(--text)', transition: 'all .15s' }}>
          {c.label}
        </button>
      ))}
    </div>
  );
}

/* ── CartLines ── */
function CartLines({ items, total, onChange, onCheckout, recos, onAddReco }) {
  if (!items.length) return <EmptyState icon="cart" title="Корзина пустая" text="Загляни в каталог и собери свой заказ." />;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {items.map(it => (
        <div key={it.key} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, background: 'var(--surface-card)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-xs)' }}>
          <div style={{ width: 56, height: 56, borderRadius: 12, background: 'var(--bg-warm)', display: 'grid', placeItems: 'center', flex: 'none', overflow: 'hidden' }}>
            {it.product.image_link
              ? <img src={it.product.image_link} alt={it.product.name} style={{ width: 56, height: 56, objectFit: 'cover' }} />
              : <DrinkGlyph product={it.product} size={50} />}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ display: 'block', fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 15, color: 'var(--text)' }}>{it.product.name}</strong>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{money(it.unitPrice)} · {it.volLabel || (it.product.volume ? it.product.volume + ' мл' : '1 шт')}</span>
            {it.addonNames && <em style={{ display: 'block', fontStyle: 'normal', fontSize: 12, color: 'var(--brand-strong)', marginTop: 2 }}>+ {it.addonNames}</em>}
          </div>
          <QtyStepper value={it.quantity} min={0} max={Number(it.product.quantity_in_stock || 99)} onChange={n => onChange(it.key, n)} size="sm" />
        </div>
      ))}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--line)', marginTop: 4, paddingTop: 14 }}>
        <span style={{ fontSize: 15, color: 'var(--text-muted)', fontWeight: 600 }}>Итого</span>
        <strong style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 26, color: 'var(--text)' }}>{money(total)}</strong>
      </div>
      {recos?.length > 0 && (
        <div style={{ marginTop: 4 }}>
          <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>Добавить к заказу?</span>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 8 }}>
            {recos.map(p => (
              <button key={p.id} onClick={() => onAddReco(p)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 14, background: 'var(--surface-card)', border: '1px solid var(--line)', cursor: 'pointer', textAlign: 'left' }}>
                <div style={{ width: 40, height: 40, flex: 'none', borderRadius: 10, background: 'var(--bg-warm)', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
                  {p.image_link ? <img src={p.image_link} alt={p.name} style={{ width: 40, height: 40, objectFit: 'cover' }} /> : <DrinkGlyph product={p} size={36} />}
                </div>
                <span style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: 12.5, lineHeight: 1.15, color: 'var(--text)' }}>{p.name}</strong>
                  <small style={{ fontWeight: 700, color: 'var(--brand-strong)', fontSize: 12 }}>{money(p.price)}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      <Button variant="primary" size="lg" block onClick={onCheckout} icon={<Icon name="bag" size={18} />}>Оформить · {money(total)}</Button>
    </div>
  );
}

/* ── Customizer dialog ── */
function Customizer({ product, value, setValue, onClose, onSubmit }) {
  const drink = isDrink(product);
  const addonsTotal = value.addons.reduce((s, id) => s + (ADDONS.find(a => a.id === id)?.price || 0), 0);
  const volDelta = VOLUMES.find(v => v.value === value.volume)?.delta || 0;
  const unit = Number(product.price) + (drink ? volDelta : 0) + addonsTotal;
  const toggle = id => setValue(s => ({ ...s, addons: s.addons.includes(id) ? s.addons.filter(x => x !== id) : [...s.addons, id] }));
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'grid', placeItems: 'center', padding: 20, background: 'rgba(36,19,8,.5)', backdropFilter: 'blur(4px)' }}>
      <section onClick={e => e.stopPropagation()} style={{ position: 'relative', width: 'min(460px, 100%)', maxHeight: 'calc(100vh - 40px)', overflowY: 'auto', padding: 22, borderRadius: 26, background: 'var(--surface)', boxShadow: 'var(--shadow-lg)' }}>
        <button onClick={onClose} style={{ position: 'absolute', right: 16, top: 16, width: 36, height: 36, borderRadius: 999, border: 'none', background: 'var(--bg-warm)', color: 'var(--text)', fontSize: 20, cursor: 'pointer', zIndex: 2 }}>×</button>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          <div style={{ width: 120, height: 120, flex: 'none', borderRadius: 20, background: 'var(--bg-warm)', display: 'grid', placeItems: 'center', position: 'relative', overflow: 'hidden' }}>
            <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(120% 90% at 50% 120%, var(--brand-soft), transparent 62%)' }} />
            <div style={{ position: 'relative' }}>
              {product.image_link
                ? <img src={product.image_link} alt={product.name} style={{ width: 104, height: 104, objectFit: 'cover', borderRadius: 12 }} />
                : <DrinkGlyph product={product} size={104} />}
            </div>
          </div>
          <div>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--brand)' }}>{product.category}</span>
            <h2 style={{ margin: '4px 0 6px', fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 24, color: 'var(--text)' }}>{product.name}</h2>
            <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.4, color: 'var(--text-muted)' }}>{product.description || 'Свежая позиция меню.'}</p>
          </div>
        </div>
        {drink && (
          <>
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 10 }}>Объём</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                {VOLUMES.map(v => <Chip key={v.value} selected={value.volume === v.value} sub={v.ml} price={v.delta ? `+${v.delta}` : '0'} onClick={() => setValue(s => ({ ...s, volume: v.value }))}>{v.label}</Chip>)}
              </div>
            </div>
            <div style={{ marginTop: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 10 }}>Добавки</div>
              <div style={{ display: 'grid', gap: 8 }}>
                {ADDONS.map(a => <Chip key={a.id} selected={value.addons.includes(a.id)} price={`+ ${a.price} ₽`} onClick={() => toggle(a.id)}>{a.name}</Chip>)}
              </div>
            </div>
          </>
        )}
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 20 }}>
          <div style={{ flexShrink: 0 }}>
            <QtyStepper value={value.quantity} min={1} max={Number(product.quantity_in_stock || 99)} onChange={n => setValue(s => ({ ...s, quantity: n }))} size="lg" />
          </div>
          <Button variant="primary" size="lg" onClick={onSubmit} style={{ flex: 1 }}>В корзину · {money(unit * value.quantity)}</Button>
        </div>
      </section>
    </div>
  );
}

/* ── Profile ── */
function Profile({ email, isAdmin, orders, products, onCancel, onGoCatalog, onLogout, isMobile }) {
  const list = normalizeList(orders);
  const s = { total: list.length, active: list.filter(o => canCancel(o.status)).length, ready: list.filter(o => ['2','COMPLETED','READY'].includes(String(o.status||'').toUpperCase())).length, sum: list.reduce((a, o) => a + Number(o.total || 0), 0) };
  return (
    <section style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 12 : 18, padding: isMobile ? 16 : 22, borderRadius: 22, background: 'var(--surface-card)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-sm)', flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
        <div style={{ width: isMobile ? 52 : 68, height: isMobile ? 52 : 68, borderRadius: 18, background: 'var(--sunset-grad)', color: '#fff', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon name="user" size={isMobile ? 24 : 30} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--brand)' }}>Аккаунт</span>
          <h2 style={{ margin: '2px 0 3px', fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: isMobile ? 18 : 24, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{email || 'Гость'}</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>{isAdmin ? 'Администратор' : 'Покупатель garderobcafe'}</p>
        </div>
        {isMobile
          ? <Button variant="outline" size="sm" onClick={onLogout} icon={<Icon name="logout" size={16} />} style={{ flexShrink: 0 }}>Выйти</Button>
          : <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}><Icon name="heart" size={18} style={{ color: 'var(--coral-500)' }} /><Badge tone="brand">320 бонусов</Badge></div>
        }
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)', gap: 10 }}>
        {[['Заказов', s.total], ['Активных', s.active], ['Готовых', s.ready], ['Потрачено', money(s.sum)]].map(([l, v]) => (
          <div key={l} style={{ padding: isMobile ? 14 : 18, borderRadius: 16, background: 'var(--surface-card)', border: '1px solid var(--line)' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{l}</span>
            <strong style={{ display: 'block', marginTop: 8, fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: isMobile ? 22 : 26, color: 'var(--text)' }}>{v}</strong>
          </div>
        ))}
      </div>
      {list.length
        ? <OrdersTable orders={list} onCancel={onCancel} title="Мои заказы" products={products} isMobile={isMobile} />
        : <div style={{ padding: 8, borderRadius: 22, background: 'var(--surface-card)', border: '1px solid var(--line)' }}>
            <EmptyState icon="clock" title="Заказов пока нет" text="Оформи первый заказ — он появится здесь со статусом и составом." />
            <div style={{ display: 'grid', placeItems: 'center', paddingBottom: 18 }}><Button variant="primary" onClick={onGoCatalog} icon={<Icon name="box" size={18} />}>Перейти в каталог</Button></div>
          </div>}
    </section>
  );
}

/* ── OrdersTable ── */
const TD = { padding: '12px 10px', borderBottom: '1px solid var(--line)', verticalAlign: 'middle', color: 'var(--text)' };
function MiniBtn({ children, danger, onClick }) {
  return <button onClick={onClick} style={{ minHeight: 32, padding: '0 11px', borderRadius: 9, border: '1.5px solid var(--line-strong)', cursor: 'pointer', fontSize: 12.5, fontWeight: 700, fontFamily: 'var(--font-body)', background: danger ? 'var(--danger-soft)' : 'var(--surface-card)', color: danger ? 'var(--danger)' : 'var(--text)' }}>{children}</button>;
}

function OrdersTable({ orders, onCancel, onStatus, title, admin, products, isMobile }) {
  const byId = useMemo(() => products ? Object.fromEntries(products.map(p => [p.id, p])) : {}, [products]);
  return (
    <section style={{ padding: isMobile ? 14 : 20, borderRadius: 22, background: 'var(--surface-card)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-sm)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 20, color: 'var(--text)' }}>{title}</h2>
        <Badge tone="neutral">{orders.length} записей</Badge>
      </div>

      {isMobile
        ? <div style={{ display: 'grid', gap: 10 }}>
            {orders.map(o => {
              const [lbl, tone] = resolveStatus(o.status);
              const items = normalizeList(o.items);
              return (
                <div key={o.id} style={{ padding: 14, borderRadius: 16, border: '1px solid var(--line)', background: 'var(--surface)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>{orderNumber(o.id)}</span>
                    <Badge tone={tone} dot>{lbl}</Badge>
                  </div>
                  {admin && <p style={{ margin: '0 0 6px', fontSize: 12, color: 'var(--text-muted)' }}>Гость: {orderNumber(o.user_id)}</p>}
                  <div style={{ display: 'grid', gap: 2, marginBottom: 8 }}>
                    {items.length
                      ? items.map((it, i) => { const p = byId[itemProductId(it)]; return <span key={i} style={{ fontSize: 13, color: 'var(--text)' }}>{p?.name || String(itemProductId(it)||'').slice(0,8)} × {it.quantity}</span>; })
                      : <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Состав не указан</span>}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div>
                      <strong style={{ fontSize: 15, color: 'var(--text)' }}>{money(o.total)}</strong>
                      <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--text-muted)' }}>{formatDate(o.created_at || o.time)}</span>
                    </div>
                    {admin
                      ? <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <MiniBtn onClick={() => onStatus(o.id, 'PREPARING')}>Готовится</MiniBtn>
                          <MiniBtn onClick={() => onStatus(o.id, 'READY')}>К выдаче</MiniBtn>
                          <MiniBtn danger onClick={() => onStatus(o.id, 'CANCELLED')}>Отмена</MiniBtn>
                        </div>
                      : canCancel(o.status)
                        ? <MiniBtn danger onClick={() => onCancel(o.id)}>Отменить</MiniBtn>
                        : null}
                  </div>
                </div>
              );
            })}
          </div>
        : <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                {['Заказ', admin && 'Гость', 'Статус', 'Сумма', 'Состав', 'Время', ''].filter(Boolean).map(h => (
                  <th key={h} style={{ textAlign: 'left', padding: '10px 10px', borderBottom: '1px solid var(--line)', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{h}</th>
                ))}
              </tr></thead>
              <tbody>
                {orders.map(o => {
                  const [lbl, tone] = resolveStatus(o.status);
                  const items = normalizeList(o.items);
                  return (
                    <tr key={o.id}>
                      <td style={TD}><span style={{ fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 600 }}>{orderNumber(o.id)}</span></td>
                      {admin && <td style={TD}><span style={{ fontSize: 13, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{orderNumber(o.user_id)}</span></td>}
                      <td style={TD}><Badge tone={tone} dot>{lbl}</Badge></td>
                      <td style={{ ...TD, fontWeight: 700 }}>{money(o.total)}</td>
                      <td style={TD}>
                        <div style={{ display: 'grid', gap: 2, minWidth: 150 }}>
                          {items.length
                            ? items.map((it, i) => { const p = byId[itemProductId(it)]; return <span key={i} style={{ fontSize: 13 }}>{p?.name || String(itemProductId(it)||'').slice(0,8)} × {it.quantity}</span>; })
                            : <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>—</span>}
                        </div>
                      </td>
                      <td style={{ ...TD, color: 'var(--text-muted)', fontSize: 13 }}>{formatDate(o.created_at || o.time)}</td>
                      <td style={TD}>
                        {admin
                          ? <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <MiniBtn onClick={() => onStatus(o.id, 'PREPARING')}>Готовится</MiniBtn>
                              <MiniBtn onClick={() => onStatus(o.id, 'READY')}>К выдаче</MiniBtn>
                              <MiniBtn danger onClick={() => onStatus(o.id, 'CANCELLED')}>Отмена</MiniBtn>
                            </div>
                          : canCancel(o.status)
                            ? <MiniBtn danger onClick={() => onCancel(o.id)}>Отменить</MiniBtn>
                            : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
      }
    </section>
  );
}

/* ── Auth ── */
function Auth({ mode, setMode, form, setForm, onSubmit }) {
  return (
    <section style={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
      <form onSubmit={onSubmit} style={{ width: 'min(420px, 100%)', display: 'grid', gap: 14, padding: 26, borderRadius: 26, background: 'var(--surface-card)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-md)' }}>
        <div style={{ display: 'grid', placeItems: 'center', gap: 8, marginBottom: 4 }}>
          <img src="/assets/logo-garderob.png" alt="Гардеробъ" style={{ height: 46, width: 'auto' }} />
          <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 24, color: 'var(--text)' }}>Привет, студент</h2>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--text-muted)', textAlign: 'center' }}>Войди, чтобы собрать заказ и копить бонусы</p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, padding: 5, borderRadius: 14, background: 'var(--bg-warm)' }}>
          {[['login', 'Вход'], ['register', 'Регистрация']].map(([m, l]) => (
            <button key={m} type="button" onClick={() => setMode(m)} style={{ minHeight: 38, borderRadius: 10, border: 'none', cursor: 'pointer', fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: 14, background: mode === m ? 'var(--surface-card)' : 'transparent', color: 'var(--text)', boxShadow: mode === m ? 'var(--shadow-xs)' : 'none' }}>{l}</button>
          ))}
        </div>
        <DSInput type="email" icon={<Icon name="user" size={18} />} placeholder="email@example.com" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} required />
        <DSInput type="password" placeholder="Пароль" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} required />
        <Button variant="primary" size="lg" block type="submit" icon={<Icon name={mode === 'login' ? 'login' : 'user'} size={18} />}>{mode === 'login' ? 'Войти' : 'Создать аккаунт'}</Button>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>Для входа как администратор используй email с <b>admin</b>.</p>
      </form>
    </section>
  );
}

/* ── Inventory ── */
function Inventory({ products, form, setForm, onAdd, onDelete, isMobile }) {
  return (
    <section style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 460px) minmax(0, 1fr)', gap: 18, alignItems: 'start' }}>
      <form onSubmit={onAdd} style={{ display: 'grid', gap: 12, padding: 20, borderRadius: 22, background: 'var(--surface-card)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-sm)' }}>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 20, color: 'var(--text)' }}>Новый товар</h2>
        <DSInput placeholder="Название" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required />
        <DSInput placeholder="Категория" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} required />
        <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Описание"
          style={{ height: 80, padding: '12px 16px', borderRadius: 16, border: '1.5px solid var(--line-strong)', background: 'var(--surface-card)', color: 'var(--text)', fontFamily: 'var(--font-body)', fontSize: 15, resize: 'none', outline: 'none' }} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <DSInput type="number" placeholder="Цена" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} required />
          <DSInput type="number" placeholder="Объём, мл" value={form.volume} onChange={e => setForm({ ...form, volume: e.target.value })} />
          <DSInput type="number" placeholder="Остаток" value={form.quantity_in_stock} onChange={e => setForm({ ...form, quantity_in_stock: e.target.value })} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, height: 50, padding: '0 16px', borderRadius: 16, border: '1.5px solid var(--line-strong)', background: 'var(--surface-card)', cursor: 'pointer', color: form.image ? 'var(--ok)' : 'var(--text-muted)', fontFamily: 'var(--font-body)', fontSize: 14 }}>
            <Icon name="upload" size={18} />
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{form.image ? form.image.name : 'Изображение'}</span>
            <input type="file" accept="image/*" style={{ display: 'none' }} onChange={e => setForm({ ...form, image: e.target.files?.[0] || null })} />
          </label>
        </div>
        <Button variant="primary" block type="submit" icon={<Icon name="upload" size={18} />}>Добавить товар</Button>
      </form>
      <div style={{ padding: 20, borderRadius: 22, background: 'var(--surface-card)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-sm)' }}>
        <h2 style={{ margin: '0 0 14px', fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 20, color: 'var(--text)' }}>Склад</h2>
        <div style={{ display: 'grid', gap: 10 }}>
          {products.map(p => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14, background: 'var(--surface)', border: '1px solid var(--line)' }}>
              <div style={{ width: 44, height: 44, flex: 'none', borderRadius: 11, background: 'var(--bg-warm)', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
                {p.image_link ? <img src={p.image_link} alt={p.name} style={{ width: 44, height: 44, objectFit: 'cover' }} /> : <DrinkGlyph product={p} size={40} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ display: 'block', fontSize: 14, color: 'var(--text)' }}>{p.name}</strong>
                <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{p.category} · {money(p.price)} · {p.quantity_in_stock} шт</span>
              </div>
              <button onClick={() => onDelete(p.id)} style={{ width: 38, height: 38, borderRadius: 10, border: 'none', cursor: 'pointer', background: 'var(--danger-soft)', color: 'var(--danger)', display: 'grid', placeItems: 'center' }}><Icon name="trash" size={17} /></button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ── Mobile bottom nav ── */
function MobileNav({ view, setView, authed, isAdmin, cartCount, onGoAuth }) {
  const tabs = [
    { id: 'catalog',   icon: 'box',    label: 'Меню' },
    { id: 'cart',      icon: 'cart',   label: 'Корзина', badge: cartCount },
    ...(isAdmin
      ? [
          { id: 'admin',     icon: 'shield', label: 'Заказы',  requireAuth: true },
          { id: 'inventory', icon: 'upload', label: 'Товары',  requireAuth: true },
        ]
      : [{ id: 'profile', icon: 'user', label: 'Профиль', requireAuth: true }]
    ),
  ];
  return (
    <nav style={{ position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 40, display: 'flex', background: 'var(--surface-ink)', borderTop: '1px solid var(--line-on-ink)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      {tabs.map(t => {
        const active = view === t.id;
        const disabled = t.requireAuth && !authed;
        return (
          <button key={t.id} onClick={() => { if (disabled) onGoAuth(); else setView(t.id); }}
            style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 60, border: 'none', background: 'transparent', color: active ? 'var(--brand)' : 'var(--text-on-ink)', cursor: 'pointer', position: 'relative', opacity: disabled ? 0.4 : 1 }}>
            <Icon name={t.icon} size={22} />
            <span style={{ fontSize: 10.5, fontWeight: 600, fontFamily: 'var(--font-body)' }}>{t.label}</span>
            {t.badge > 0 && <span style={{ position: 'absolute', top: 10, right: '50%', transform: 'translateX(10px)', minWidth: 18, height: 18, borderRadius: 999, background: 'var(--brand)', color: '#fff', fontSize: 11, fontWeight: 700, display: 'grid', placeItems: 'center', lineHeight: 1 }}>{t.badge}</span>}
          </button>
        );
      })}
    </nav>
  );
}

/* ═══════════════════════════════════════════════
   APP
   ═══════════════════════════════════════════════ */
function App() {
  const isMobile = useMobile();
  const [theme,     setTheme]     = useState(() => localStorage.getItem(THEME_KEY) || 'sunset');
  const [view,      setView]      = useState('catalog');
  const [token,     setToken]     = useState(() => localStorage.getItem(TOKEN_KEY) || '');
  const [isAdmin,   setIsAdmin]   = useState(() => localStorage.getItem(ADMIN_KEY) === 'true');
  const [email,     setEmail]     = useState(() => localStorage.getItem(EMAIL_KEY) || '');
  const [products,  setProducts]  = useState([]);
  const [orders,    setOrders]    = useState([]);
  const [adminOrders, setAdminOrders] = useState([]);
  const [cart,      setCart]      = useState({});
  const [query,     setQuery]     = useState('');
  const [category,  setCategory]  = useState('all');
  const [selected,  setSelected]  = useState(null);
  const [custom,    setCustom]    = useState({ volume: 'S', addons: [], quantity: 1 });
  const [notice,    setNotice]    = useState(null);
  const [paying,    setPaying]    = useState(false);
  const [authMode,  setAuthMode]  = useState('login');
  const [authForm,  setAuthForm]  = useState({ email: '', password: '' });
  const [productForm, setProductForm] = useState({ name: '', category: '', description: '', price: '', volume: '', quantity_in_stock: '', image: null });

  const authed = Boolean(token);

  useEffect(() => { localStorage.setItem(THEME_KEY, theme); }, [theme]);

  const categories = useMemo(() => {
    const cats = [...new Set(products.map(p => p.category).filter(Boolean))];
    return [{ id: 'all', label: 'Всё меню' }, ...cats.map(c => ({ id: c, label: c }))];
  }, [products]);

  const filtered = useMemo(() => {
    let list = products;
    if (category !== 'all') list = list.filter(p => p.category === category);
    const t = query.trim().toLowerCase();
    if (t) list = list.filter(p => [p.name, p.category, p.description].some(f => String(f || '').toLowerCase().includes(t)));
    return list;
  }, [products, category, query]);

  const cartItems = useMemo(() => Object.entries(cart).map(([key, e]) => {
    const product = products.find(p => p.id === key);
    const entry = getCartEntry(e);
    if (!product || entry.quantity <= 0) return null;
    const volLabel = isDrink(product) ? VOLUMES.find(v => v.value === entry.volume)?.ml : '1 шт';
    const addonNames = (entry.addons || []).map(id => ADDONS.find(a => a.id === id)?.name).filter(Boolean).join(', ');
    return { key, product, quantity: entry.quantity, volLabel, addonNames, unitPrice: unitFor(product, entry) };
  }).filter(Boolean), [cart, products]);

  const total     = cartItems.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const cartCount = cartItems.length;
  const recos     = useMemo(() => products.filter(p => inferGlyph(p).temp === 'food').slice(0, 2), [products]);

  function flash(type, message) {
    setNotice({ type, message });
    clearTimeout(flash._t);
    flash._t = setTimeout(() => setNotice(null), 4000);
  }

  async function loadProducts() {
    if (!token) { setProducts([]); return; }
    try { const d = await request('/inventory/goods', { token }); setProducts(normalizeList(d?.goods)); }
    catch (err) { flash('error', `Не удалось загрузить товары: ${err.message}`); }
  }
  async function loadOrders() {
    if (!token) return;
    try { const d = await request('/order/list-orders/me?limit=50&offset=0', { token }); setOrders(normalizeList(d?.orders)); }
    catch (err) { flash('error', `Ошибка загрузки заказов: ${err.message}`); }
  }
  async function loadAdminOrders() {
    if (!token || !isAdmin) return;
    try { const d = await request('/admin/orders?limit=100&offset=0', { token }); setAdminOrders(normalizeList(d?.orders)); }
    catch (err) { flash('error', `Ошибка загрузки заказов: ${err.message}`); }
  }

  useEffect(() => { loadProducts(); }, [token]);
  useEffect(() => { if (authed) loadOrders(); if (authed && isAdmin) loadAdminOrders(); }, [authed, isAdmin]);

  async function submitAuth(e) {
    e.preventDefault();
    try {
      if (authMode === 'register') {
        await request('/register', { method: 'POST', body: { email: authForm.email, password: authForm.password } });
        flash('success', 'Аккаунт создан. Теперь можно войти.');
        setAuthMode('login');
        return;
      }
      const data = await request('/login', { method: 'POST', body: { email: authForm.email, password: authForm.password } });
      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(ADMIN_KEY, String(Boolean(data.is_admin)));
      localStorage.setItem(EMAIL_KEY, authForm.email);
      setToken(data.token); setIsAdmin(Boolean(data.is_admin)); setEmail(authForm.email);
      flash('success', data.is_admin ? 'Вход администратора' : 'С возвращением!');
      setView('catalog');
    } catch (err) { flash('error', err.message); }
  }

  function logout() {
    [TOKEN_KEY, ADMIN_KEY, EMAIL_KEY].forEach(k => localStorage.removeItem(k));
    setToken(''); setIsAdmin(false); setEmail(''); setOrders([]); setAdminOrders([]); setCart({});
    setView('catalog'); flash('success', 'До встречи на берегу!');
  }

  function quickAdd(p) {
    setCart(s => { const e = getCartEntry(s[p.id]); return { ...s, [p.id]: { ...e, quantity: e.quantity + 1 } }; });
  }
  function setQty(key, n) {
    setCart(s => { const u = { ...s }; if (n <= 0) delete u[key]; else u[key] = { ...getCartEntry(u[key]), quantity: n }; return u; });
  }
  function openProduct(p) {
    const cur = getCartEntry(cart[p.id]);
    setSelected(p); setCustom({ volume: cur.volume || 'M', addons: cur.addons || [], quantity: cur.quantity || 1 });
  }
  function addCustom() {
    setCart(s => ({ ...s, [selected.id]: { id: selected.id, quantity: custom.quantity, volume: custom.volume, addons: custom.addons } }));
    setSelected(null); flash('success', `${selected.name} — в корзине`);
  }

  async function checkout() {
    if (!authed) { setView('auth'); return; }
    if (!cartItems.length) { setView('catalog'); return; }
    try {
      setPaying(true);
      await new Promise(r => setTimeout(r, 650));
      const data = await request('/order/create-order', { method: 'POST', token, body: { items: cartItems.map(({ product, quantity }) => ({ product_id: product.id, quantity })) } });
      setCart({});
      flash('success', `Оплата прошла! Заказ ${orderNumber(data.order_id)} готовится.`);
      await Promise.all([loadOrders(), loadProducts()]);
      if (isAdmin) await loadAdminOrders();
      setView('profile');
    } catch (err) { flash('error', `Ошибка оплаты: ${err.message}`); }
    finally { setPaying(false); }
  }

  async function deleteProduct(id) {
    try { await request(`/inventory/${id}`, { method: 'DELETE', token }); flash('success', 'Товар удалён.'); await loadProducts(); }
    catch (err) { flash('error', `Ошибка: ${err.message}`); }
  }
  async function cancelOrder(id) {
    try { await request(`/order/${id}/cancel`, { method: 'PATCH', token }); flash('success', `Заказ ${orderNumber(id)} отменён.`); await loadOrders(); if (isAdmin) await loadAdminOrders(); }
    catch (err) { flash('error', `Ошибка: ${err.message}`); }
  }
  async function updateStatus(id, status) {
    try { await request(`/admin/orders/${id}/status`, { method: 'PATCH', token, body: { status } }); flash('success', 'Статус обновлён.'); setTimeout(() => { loadAdminOrders(); loadOrders(); }, 700); }
    catch (err) { flash('error', `Ошибка: ${err.message}`); }
  }
  async function addProduct(e) {
    e.preventDefault();
    if (!productForm.image) { flash('error', 'Выбери изображение товара.'); return; }
    const fd = new FormData();
    Object.entries(productForm).forEach(([k, v]) => { if (v !== null) fd.append(k, v); });
    try {
      await request('/inventory/add-good', { method: 'POST', token, formData: fd });
      setProductForm({ name: '', category: '', description: '', price: '', volume: '', quantity_in_stock: '', image: null });
      flash('success', 'Товар добавлен на склад'); await loadProducts();
    } catch (err) { flash('error', `Ошибка: ${err.message}`); }
  }

  const viewMeta = {
    catalog:   ['Меню',       'Кофейня garderobcafe'],
    cart:      ['Корзина',    'Оформление'],
    profile:   ['Профиль',    'Личный кабинет'],
    admin:     ['Все заказы', 'Администратор'],
    inventory: ['Товары',     'Склад'],
    auth:      ['Вход',       'Аккаунт'],
  };
  const [m0, m1] = viewMeta[view] || ['Меню', 'Кофейня'];

  const pad   = isMobile ? 16 : 28;
  const mainPb = isMobile ? 80 : 0;

  const catalogContent = (
    <>
      <Hero />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, width: isMobile ? '100%' : 'min(360px,100%)', height: 46, padding: '0 16px', borderRadius: 999, background: 'var(--surface-card)', border: '1.5px solid var(--line-strong)', color: 'var(--text-muted)' }}>
          <Icon name="search" size={18} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Поиск по меню" style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontFamily: 'var(--font-body)', fontSize: 15, color: 'var(--text)' }} />
        </div>
        {!isMobile && <Badge tone="neutral">{filtered.length} позиций</Badge>}
      </div>
      <CategoryTabs cats={categories} active={category} setActive={setCategory} />
      {authed
        ? filtered.length
            ? <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(auto-fill, minmax(200px, 1fr))', gap: isMobile ? 10 : 14 }}>
                {filtered.map(p => <ProductCard key={p.id} product={p} qty={getCartEntry(cart[p.id]).quantity} onAdd={() => quickAdd(p)} onChange={n => setQty(p.id, n)} onOpen={() => openProduct(p)} />)}
              </div>
            : <EmptyState icon="search" title="Ничего не нашли" text="Попробуй другой запрос или категорию." />
        : <EmptyState icon="user" title="Нужно войти" text="Нажми на вкладку «Профиль», чтобы войти в аккаунт." />
      }
    </>
  );

  return (
    <div data-theme={theme} style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '280px minmax(0,1fr)', minHeight: '100vh', background: 'var(--bg)' }}>
      {!isMobile && <Sidebar view={view} setView={setView} authed={authed} isAdmin={isAdmin} cartCount={cartCount} onLogout={logout} onLogin={() => setView('auth')} />}

      <main style={{ padding: pad, minWidth: 0, paddingBottom: mainPb }}>
        <Topbar title={m0} subtitle={m1} authed={authed} paying={paying} theme={theme} isMobile={isMobile}
          setTheme={t => { setTheme(t); localStorage.setItem(THEME_KEY, t); }}
          onRefresh={() => { loadProducts(); loadOrders(); if (isAdmin) loadAdminOrders(); flash('success', 'Меню обновлено'); }}
          onCheckout={() => setView(authed ? 'cart' : 'auth')} />

        {notice && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minHeight: 46, marginBottom: 18, padding: '0 16px', borderRadius: 14, background: 'var(--surface-card)', boxShadow: 'var(--shadow-sm)', color: notice.type === 'success' ? 'var(--ok)' : 'var(--danger)', fontWeight: 600, fontSize: 14.5 }}>
            <Icon name={notice.type === 'success' ? 'check' : 'alert'} size={18} />{notice.message}
          </div>
        )}

        {view === 'catalog' && (
          isMobile
            ? catalogContent
            : <section style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 350px', gap: 20, alignItems: 'start' }}>
                <div>{catalogContent}</div>
                <aside style={{ position: 'sticky', top: 28, padding: 18, borderRadius: 22, background: 'var(--surface-card)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-sm)' }}>
                  <h2 style={{ margin: '0 0 14px', fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 20, color: 'var(--text)' }}>Текущий заказ</h2>
                  <CartLines items={cartItems} total={total} onChange={setQty} onCheckout={checkout} recos={recos} onAddReco={quickAdd} />
                </aside>
              </section>
        )}

        {view === 'cart' && (
          <section style={{ maxWidth: isMobile ? '100%' : 720, padding: isMobile ? 0 : 22, borderRadius: isMobile ? 0 : 22, background: isMobile ? 'transparent' : 'var(--surface-card)', border: isMobile ? 'none' : '1px solid var(--line)', boxShadow: isMobile ? 'none' : 'var(--shadow-sm)' }}>
            {!isMobile && <h2 style={{ margin: '0 0 16px', fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 22, color: 'var(--text)' }}>Проверь заказ</h2>}
            <CartLines items={cartItems} total={total} onChange={setQty} onCheckout={checkout} recos={recos} onAddReco={quickAdd} />
          </section>
        )}

        {view === 'profile'   && <Profile email={email} isAdmin={isAdmin} orders={orders} products={products} onCancel={cancelOrder} onGoCatalog={() => setView('catalog')} onLogout={logout} isMobile={isMobile} />}
        {view === 'admin'     && <OrdersTable orders={adminOrders} onStatus={updateStatus} title="Заказы магазина" admin products={products} isMobile={isMobile} />}
        {view === 'inventory' && <Inventory products={products} form={productForm} setForm={setProductForm} onAdd={addProduct} onDelete={deleteProduct} isMobile={isMobile} />}
        {view === 'auth'      && <Auth mode={authMode} setMode={setAuthMode} form={authForm} setForm={setAuthForm} onSubmit={submitAuth} />}
      </main>

      {isMobile && <MobileNav view={view} setView={setView} authed={authed} isAdmin={isAdmin} cartCount={cartCount} onGoAuth={() => setView('auth')} />}
      {selected && <Customizer product={selected} value={custom} setValue={setCustom} onClose={() => setSelected(null)} onSubmit={addCustom} />}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
