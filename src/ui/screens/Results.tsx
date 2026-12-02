// Landscape: result/winner reveal, gallery (initial/middle/final, 3D rotate), share (3 kinds × 2 ratios).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ShareKind, ShareRatio } from '@shared/constants';
import { criterionName, objectName } from '@shared/objects';
import type { ClientView } from '@shared/protocol';
import type { Gift } from '@shared/types';
import { assetUrl } from '../../assets';
import { audio } from '../../audio/audio';
import { composeShareImage, type ShareInput } from '../../export/compose';
import { shareFileName } from '../../export/layout';
import { canvasToBlob, downloadBlob, shareOrDownload } from '../../export/share';
import { availableStages, contributors, GALLERY_STAGES, giftAtStage, type GalleryStage } from '../../export/snapshot';
import { useNet } from '../../net/store';
import { Segmented, TeamBadge, AssetImg } from '../components';
import { usePrevious, useServerNow, webglSupported } from '../hooks';
import { modeLabel, teamLabel } from '../labels';
import { isReversalAt, runningTotals, shownRows, rowValue } from '../reveal';
import { GiftPreviewCanvas, renderGiftToCanvas, useGraphicsLevel } from '../scene';
import { WebglNotice } from './Overlays';

type Tab = 'result' | 'gallery' | 'share';

export function ResultFlow({ onExit }: { onExit: () => void }) {
  const view = useNet((s) => s.view)!;
  const kind = useNet((s) => s.kind);
  const send = useNet((s) => s.send);
  const leave = useNet((s) => s.leave);
  const hasResults = !!view.results;
  const [tab, setTab] = useState<Tab>(hasResults ? 'result' : 'gallery');
  const [selected, setSelected] = useState<string | null>(null);
  const isHost = view.hostId === view.me.id;
  const tabs: { id: Tab; label: string }[] = [
    ...(hasResults ? [{ id: 'result' as Tab, label: '결과' }] : []),
    { id: 'gallery', label: '갤러리' },
    { id: 'share', label: '공유' },
  ];
  return (
    <div className="landscape-shell">
      <header className="hud" style={{ gap: 6 }}>
        <div className="tabs" role="tablist" style={{ borderBottom: 0, flex: 1, maxWidth: 420 }}>
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="spacer" />
        {isHost && (
          <button type="button" className="btn sm" onClick={() => send({ t: 'backToLobby' })}>
            {kind === 'local' ? '다시 하기' : '로비로'}
          </button>
        )}
        <button
          type="button"
          className="btn sm ghost"
          onClick={() => {
            leave();
            onExit();
          }}
        >
          {kind === 'local' ? '메인으로' : '나가기'}
        </button>
      </header>
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        {tab === 'result' && view.results && <ResultBoard view={view} />}
        {tab === 'gallery' && (
          <Gallery
            view={view}
            selected={selected}
            setSelected={setSelected}
            onShare={() => setTab('share')}
          />
        )}
        {tab === 'share' && <SharePanel view={view} selected={selected} setSelected={setSelected} />}
      </div>
    </div>
  );
}

function ResultBoard({ view }: { view: ClientView }) {
  const r = view.results!;
  const now = useServerNow(200);
  const shown = shownRows(r, now);
  const prevShown = usePrevious(shown);
  const [reverseAt, setReverseAt] = useState(0);
  const done = shown >= r.rows.length;
  const totals = runningTotals(r, shown);
  const multi = r.teams.length > 1;
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (prevShown === undefined || shown === prevShown || shown === 0) return;
    if (isReversalAt(r, shown)) {
      setReverseAt(Date.now());
      audio.play('reverse');
      audio.vibrate([40, 40, 80]);
    } else audio.play('reveal');
    if (shown === r.rows.length) {
      setTimeout(() => {
        audio.play('win');
        audio.vibrate([60, 40, 60, 40, 160]);
      }, 400);
    }
    listRef.current?.querySelector(`[data-row="${shown - 1}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [shown, prevShown, r]);
  const [showReverse, setShowReverse] = useState(false);
  useEffect(() => {
    if (!reverseAt) return;
    setShowReverse(true);
    const id = setTimeout(() => setShowReverse(false), 1600);
    return () => clearTimeout(id);
  }, [reverseAt]);

  const winners = r.winners;
  return (
    <div style={{ display: 'flex', height: '100%', gap: 12, padding: 12 }}>
      <div ref={listRef} style={{ flex: 1.4, overflowY: 'auto' }}>
        <table className="result-table" aria-label="점수 공개표">
          <thead>
            <tr>
              <th scope="col">기준</th>
              {r.teams.map((t) => (
                <th key={t.team} scope="col" style={{ textAlign: 'right' }}>
                  {multi ? (
                    <span className="row" style={{ justifyContent: 'flex-end' }}>
                      <TeamBadge team={t.team} /> {teamLabel(t.team)}
                    </span>
                  ) : (
                    '점수'
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody aria-live="polite">
            {r.rows.map((row, i) => {
              const vis = i < shown;
              return (
                <tr key={`${row.kind}-${row.criterion}`} data-row={i} className={vis ? 'revealed' : 'hidden-row'}>
                  <td>
                    <span className="tag" style={{ marginRight: 6, background: row.kind === 'auto' ? 'var(--mint)' : 'var(--lavender)' }}>
                      {row.kind === 'auto' ? '자동' : '심판'}
                    </span>
                    {vis ? criterionName(row.criterion) : '???'}
                  </td>
                  {r.teams.map((t) => (
                    <td key={t.team} className="score">
                      {vis ? rowValue(r, i, t.team) : '–'}
                    </td>
                  ))}
                </tr>
              );
            })}
            <tr className="total">
              <td>
                합계 <span className="small muted">/ {r.maxTotal}</span>
              </td>
              {r.teams.map((t) => (
                <td key={t.team} className="score">
                  {done ? t.total : totals[t.team]}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <aside className="card col" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: 8 }} aria-live="polite">
        {!done ? (
          <>
            <AssetImg src={assetUrl('gift')} alt="" style={{ width: 96 }} />
            <h2>점수 공개 중…</h2>
            <p className="muted small">위에서부터 3초마다 하나씩 공개돼요</p>
          </>
        ) : multi ? (
          <>
            <div className="row" style={{ justifyContent: 'center' }}>
              <AssetImg src={assetUrl('crown')} alt="" style={{ width: 56 }} />
              <AssetImg src={assetUrl('trophy')} alt="" style={{ width: 110 }} />
            </div>
            <h1>{winners.length > 1 ? '공동 우승!' : '우승!'}</h1>
            <div className="col" style={{ gap: 6 }}>
              {[...r.teams]
                .sort((a, b) => b.total - a.total)
                .map((t) => {
                  const win = winners.includes(t.team);
                  return (
                    <div key={t.team} className="row" style={{ justifyContent: 'center' }}>
                      <AssetImg src={assetUrl(win ? 'medal-gold' : 'medal-silver')} alt={win ? '금메달' : '은메달'} style={{ width: 40 }} />
                      <TeamBadge team={t.team} />
                      <strong>{teamLabel(t.team)}</strong>
                      <span className="num" style={{ fontSize: '1.5rem' }}>
                        {t.total}
                      </span>
                    </div>
                  );
                })}
            </div>
          </>
        ) : (
          <>
            <AssetImg src={assetUrl('trophy')} alt="" style={{ width: 110 }} />
            <h1>출고 완료!</h1>
            <p className="num" style={{ fontSize: '2.6rem', lineHeight: 1 }}>
              {r.teams[0]?.total ?? 0}
              <span className="muted" style={{ fontSize: '1.2rem' }}>
                {' '}
                / {r.maxTotal}
              </span>
            </p>
          </>
        )}
      </aside>
      {showReverse && (
        <div className="overlay" style={{ background: 'rgba(255,248,235,0.55)', zIndex: 45, pointerEvents: 'none' }}>
          <AssetImg className="stamp-img" loading="eager" src={assetUrl('reverse')} alt="역전!" />
        </div>
      )}
    </div>
  );
}

const thumbCache = new Map<string, string>();
let thumbQueue: Promise<unknown> = Promise.resolve();

/** Real 3D render thumbnail (rendered one at a time, cached); gift.png while loading. */
function GiftThumb({ gift }: { gift: Gift }) {
  const key = `${gift.id}:${gift.operations.length}`;
  const [src, setSrc] = useState<string | null>(thumbCache.get(key) ?? null);
  useEffect(() => {
    if (thumbCache.has(key)) return setSrc(thumbCache.get(key)!);
    let alive = true;
    thumbQueue = thumbQueue
      .then(async () => {
        if (!alive) return;
        const c = await renderGiftToCanvas(gift, { width: 192, height: 192, scaleMode: 'fit' });
        const url = c.toDataURL('image/png');
        thumbCache.set(key, url);
        if (alive) setSrc(url);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [key, gift]);
  return <AssetImg src={src ?? assetUrl('gift')} alt="" style={src ? { width: '100%', height: '100%', objectFit: 'contain' } : { width: '60%', margin: '12% auto 0' }} />;
}

function allGifts(view: ClientView): Gift[] {
  const g = view.gallery ?? {};
  return Object.keys(g)
    .map(Number)
    .sort()
    .flatMap((t) => g[t] ?? []);
}

function Gallery({ view, selected, setSelected, onShare }: { view: ClientView; selected: string | null; setSelected: (id: string) => void; onShare: () => void }) {
  const gifts = allGifts(view);
  const [stage, setStage] = useState<GalleryStage>('final');
  const graphics = useGraphicsLevel();
  const current = gifts.find((g) => g.id === selected) ?? gifts[0];
  const stages = current ? availableStages(current) : (['final'] as GalleryStage[]);
  const effStage: GalleryStage = stages.includes(stage) ? stage : 'final';
  const shown = useMemo(() => (current ? giftAtStage(current, effStage) : null), [current, effStage]);
  const multi = view.settings.mode === 'versus';
  if (!gifts.length) {
    return (
      <div className="float-msg" role="status">
        출고된 선물이 없어요
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', height: '100%' }}>
      <div className="stage" style={{ flex: 1.5 }}>
        {shown && webglSupported() ? <GiftPreviewCanvas gift={shown} graphics={graphics} /> : <WebglNotice />}
        <div className="col" style={{ position: 'absolute', left: 8, right: 8, bottom: 8, alignItems: 'center' }}>
          {stages.length > 1 && (
          <div className="seg" role="radiogroup" aria-label="포장 단계" style={{ background: 'rgba(240,233,221,0.95)' }}>
            {GALLERY_STAGES.filter((s) => stages.includes(s.id)).map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={effStage === s.id} onClick={() => setStage(s.id)}>
                {s.labelKo}
              </button>
            ))}
          </div>
          )}
        </div>
        {current && (
          <div className="card flat small" style={{ position: 'absolute', left: 8, top: 8, padding: '6px 10px', fontWeight: 700 }}>
            <span className="row">
              {multi && <TeamBadge team={current.team} />}
              {objectName(current.objectType)}
            </span>
          </div>
        )}
      </div>
      <aside style={{ flex: 1, overflowY: 'auto', padding: 10, borderLeft: '1px solid var(--line)' }} className="col">
        <p className="small muted">선물을 골라 돌려 보세요. 드래그로 회전할 수 있어요.</p>
        <div className="gift-grid" role="group" aria-label="선물 목록">
          {gifts.map((g, i) => (
            <button key={g.id} type="button" className="gift-cell" aria-pressed={current?.id === g.id} onClick={() => setSelected(g.id)} aria-label={`${multi ? teamLabel(g.team) + ' ' : ''}${objectName(g.objectType)} ${i + 1}번`}>
              <GiftThumb gift={g} />
              {multi && <TeamBadge team={g.team} />}
              <span className="cap">{objectName(g.objectType)}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn primary block" onClick={onShare}>
          공유 이미지 만들기
        </button>
      </aside>
    </div>
  );
}

function SharePanel({ view, selected, setSelected }: { view: ClientView; selected: string | null; setSelected: (id: string) => void }) {
  const gifts = allGifts(view);
  const r = view.results;
  const teams = r ? r.teams.map((t) => t.team) : [...new Set(gifts.map((g) => g.team))];
  const kinds: ShareKind[] = r ? ['personal', 'all', 'team'] : ['personal', 'all'];
  const [kind, setKind] = useState<ShareKind>('personal');
  const [ratio, setRatio] = useState<ShareRatio>('square');
  const [team, setTeam] = useState<number>(view.me.team ?? teams[0] ?? 0);
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const mine = gifts.find((g) => g.operations.some((o) => o.author === view.me.id && !o.removed));
  const personal = gifts.find((g) => g.id === selected) ?? mine ?? gifts[0];
  const nick = (id: string) => view.players.find((p) => p.id === id)?.nickname ?? '참가자';
  const stamp = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  }, []);

  const input = useMemo<ShareInput | null>(() => {
    const d = new Date();
    const base = {
      kind,
      ratio,
      modeLabel: modeLabel(view.settings),
      serial: `${view.roomCode}-${stamp.slice(-4)}`,
      dateText: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`,
    };
    const toShare = (g: Gift) => ({ gift: g, team: g.team, title: objectName(g.objectType), contributors: contributors(g).map(nick) });
    const teamInfo = (r?.teams ?? []).map((t) => ({
      team: t.team,
      label: r && r.teams.length > 1 ? teamLabel(t.team) : view.settings.mode === 'single' ? '싱글 포장' : '우리 팀',
      total: t.total,
      maxTotal: r!.maxTotal,
      rows: r!.rows.map((row, i) => ({ name: `${row.kind === 'auto' ? '[자동] ' : '[심판] '}${criterionName(row.criterion)}`, value: rowValue(r!, i, t.team) })),
      winner: r!.teams.length > 1 && r!.winners.includes(t.team),
    }));
    if (kind === 'personal') return personal ? { ...base, gifts: [toShare(personal)], teams: teamInfo.length > 1 ? teamInfo : [] } : null;
    if (kind === 'all') return gifts.length ? { ...base, gifts: gifts.map(toShare), teams: teamInfo } : null;
    const tGifts = gifts.filter((g) => g.team === team);
    const ordered = [...teamInfo.filter((t) => t.team === team), ...teamInfo.filter((t) => t.team !== team)];
    return ordered.length ? { ...base, gifts: tGifts.slice(0, 6).map(toShare), teams: ordered } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, ratio, team, personal?.id, view.gallery, r, stamp]);

  useEffect(() => {
    let cancelled = false;
    let made: string | null = null;
    setUrl(null);
    setBlob(null);
    setMsg(null);
    if (!input) return;
    setBusy(true);
    composeShareImage(input, (g, w, h) => renderGiftToCanvas(g, { width: w, height: h, scaleMode: 'fit' }))
      .then(canvasToBlob)
      .then((b) => {
        if (cancelled) return;
        made = URL.createObjectURL(b);
        setBlob(b);
        setUrl(made);
      })
      .catch(() => !cancelled && setMsg('이미지를 만들지 못했어요. 그래픽 설정을 낮추고 다시 시도해 주세요.'))
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [input]);

  const filename = shareFileName(kind, ratio, stamp);
  return (
    <div style={{ display: 'flex', height: '100%' }}>
      <div style={{ flex: 1.2, display: 'grid', placeItems: 'center', padding: 12, minWidth: 0, background: 'var(--beige)' }}>
        {url ? (
          <img className="share-preview" src={url} alt="공유 이미지 미리보기" style={{ maxHeight: '100%' }} />
        ) : busy ? (
          <div className="col" style={{ alignItems: 'center' }} role="status">
            <div className="spinner" aria-hidden="true" />
            <span className="muted small">이미지 만드는 중…</span>
          </div>
        ) : (
          <p className="muted">{msg ?? '공유할 선물이 없어요'}</p>
        )}
      </div>
      <aside style={{ flex: 1, overflowY: 'auto', padding: 12, borderLeft: '1px solid var(--line)' }} className="col">
        <Segmented<ShareKind>
          label="종류"
          value={kind}
          options={kinds}
          format={(k) => ({ personal: '내 선물', all: '전체 선물', team: '팀 결과' })[k]}
          onChange={setKind}
        />
        <Segmented<ShareRatio> label="비율" value={ratio} options={['square', 'story']} format={(v) => (v === 'square' ? '정사각 1080×1080' : '세로 1080×1920')} onChange={setRatio} />
        {kind === 'personal' && gifts.length > 1 && (
          <div className="field">
            <label htmlFor="share-gift">선물</label>
            <select id="share-gift" className="input" value={personal?.id} onChange={(e) => setSelected(e.target.value)}>
              {gifts.map((g, i) => (
                <option key={g.id} value={g.id}>
                  {view.settings.mode === 'versus' ? `${teamLabel(g.team)} · ` : ''}
                  {i + 1}. {objectName(g.objectType)}
                </option>
              ))}
            </select>
          </div>
        )}
        {kind === 'team' && teams.length > 1 && <Segmented label="팀" value={team} options={teams} format={(t) => teamLabel(t)} onChange={setTeam} />}
        <div className="grid2">
          <button
            type="button"
            className="btn"
            disabled={!blob}
            onClick={() => {
              if (blob) downloadBlob(blob, filename);
            }}
          >
            저장
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!blob}
            onClick={async () => {
              if (!blob) return;
              const res = await shareOrDownload(blob, filename, 'WRAP PANIC!');
              setMsg(res === 'downloaded' ? '이 기기는 파일 공유를 지원하지 않아 이미지를 저장했어요.' : res === 'shared' ? '공유했어요!' : null);
            }}
          >
            공유
          </button>
        </div>
        {msg && url && (
          <p className="small muted" role="status">
            {msg}
          </p>
        )}
        <p className="small muted">결과는 서버나 기기에 저장되지 않아요. 필요하면 지금 저장해 주세요.</p>
      </aside>
    </div>
  );
}
