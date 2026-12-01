// Small shared UI building blocks.
import { useEffect, useId, useRef, useState, type ImgHTMLAttributes, type ReactNode } from 'react';
import { TEAMS } from '@shared/constants';

export function Segmented<T extends string | number>(props: {
  label: string;
  value: T;
  options: readonly T[];
  format?: (v: T) => string;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="field">
      <span className="label" id={id}>
        {props.label}
      </span>
      <div className="seg" role="radiogroup" aria-labelledby={id}>
        {props.options.map((o) => (
          <button
            key={String(o)}
            type="button"
            role="radio"
            aria-checked={o === props.value}
            disabled={props.disabled}
            onClick={() => props.onChange(o)}
          >
            {props.format ? props.format(o) : String(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  const id = useId();
  return (
    <div className="toggle">
      <span id={id}>
        {props.label}
        {props.hint && <span className="muted small"> · {props.hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={props.checked}
        aria-labelledby={id}
        disabled={props.disabled}
        onClick={() => props.onChange(!props.checked)}
      />
    </div>
  );
}

export function TeamBadge({ team, judge }: { team?: number | null; judge?: boolean }) {
  if (judge) {
    return (
      <span className="team-badge j" aria-label="심판" title="심판">
        J
      </span>
    );
  }
  if (team == null) return null;
  const t = TEAMS[team] ?? TEAMS[0];
  return (
    <span className={`team-badge t${team}`} aria-label={t.labelKo} title={t.labelKo}>
      {t.short}
    </span>
  );
}

export function Dialog(props: { title: string; children: ReactNode; solid?: boolean; labelledBy?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('button, [href], input');
    el?.focus();
  }, []);
  return (
    <div className={`overlay${props.solid ? ' solid' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id}>
      <div className="dialog" ref={ref}>
        <h2 id={id}>{props.title}</h2>
        {props.children}
      </div>
    </div>
  );
}

export function PortraitScreen({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="portrait-shell">
      <main className="portrait" aria-label={label}>
        {children}
      </main>
    </div>
  );
}

export function BackBar({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <header className="topbar">
      {onBack && (
        <button type="button" className="icon-btn" onClick={onBack} aria-label="뒤로">
          ←
        </button>
      )}
      <h1 className="grow" style={{ fontSize: '1.3rem' }}>
        {title}
      </h1>
      {right}
    </header>
  );
}

export function Loading({ text = '불러오는 중…' }: { text?: string }) {
  return (
    <div className="overlay solid" role="status" aria-live="polite">
      <div className="col" style={{ alignItems: 'center', gap: 12 }}>
        <div className="spinner" aria-hidden="true" />
        <p className="muted">{text}</p>
      </div>
    </div>
  );
}

/** Approved PNG loaded lazily (no eager preloading) with a soft placeholder until decoded. */
export function AssetImg({ className, onLoad, loading = 'lazy', ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  const [loaded, setLoaded] = useState(false);
  return (
    <img
      {...rest}
      loading={loading}
      decoding="async"
      draggable={false}
      className={`asset-img${loaded ? ' loaded' : ''}${className ? ' ' + className : ''}`}
      onLoad={(e) => {
        setLoaded(true);
        onLoad?.(e);
      }}
    />
  );
}
