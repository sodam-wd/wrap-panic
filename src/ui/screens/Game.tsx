// Landscape game screens: rotate gate, countdown, workbench, spectate.
import { useEffect, useMemo, useState } from 'react';
import { type ToolId } from '@shared/constants';
import { objectName } from '@shared/objects';
import type { OperationDraft } from '@shared/types';
import { audio } from '../../audio/audio';
import { DEFAULT_TOOL_OPTIONS, type ToolOptions } from '../../game';
import { lastOwnOp } from '../../net/merge';
import { useNet } from '../../net/store';
import { Dialog, TeamBadge } from '../components';
import { requestLandscape, useIsLandscape, usePrevious, useRemaining, webglSupported } from '../hooks';
import { formatClock, teamLabel } from '../labels';
import { FactoryCanvas, useGraphicsLevel, WorkbenchCanvas } from '../scene';
import { PrefsPanel } from './Prefs';
import { BoxFitToast, WebglNotice } from './Overlays';
import { Toolbar } from './Toolbar';

export function RotateGate() {
  const view = useNet((s) => s.view)!;
  const land = useIsLandscape();
  const [lockFailed, setLockFailed] = useState(false);
  const waiting = view.players.filter((p) => view.notLandscape.includes(p.id));
  const meWaiting = view.notLandscape.includes(view.me.id);
  return (
    <div className="overlay solid" role="main" aria-label="화면 회전 안내">
      <div className="col" style={{ alignItems: 'center', textAlign: 'center', gap: 14, maxWidth: 420 }}>
        {!land || meWaiting ? (
          <>
            <div className="rotate-icon" aria-hidden="true" />
            <h1>화면을 가로로 돌려 주세요</h1>
            <p className="muted">모두 가로 화면이 되면 게임이 시작돼요.</p>
            <button
              type="button"
              className="btn primary"
              onClick={async () => {
                const ok = await requestLandscape();
                if (!ok) setLockFailed(true);
              }}
            >
              가로 화면으로 전환
            </button>
            {lockFailed && <p className="small muted">자동 전환을 지원하지 않는 기기예요. 기기를 직접 가로로 돌려 주세요. (화면 회전 잠금을 꺼 주세요)</p>}
          </>
        ) : (
          <>
            <h1>준비 완료!</h1>
            <p className="muted">다른 참가자가 화면을 돌리기를 기다리는 중…</p>
          </>
        )}
        {waiting.length > 0 && (
          <div className="card flat" style={{ width: '100%' }}>
            <div className="section-title">아직 세로인 참가자</div>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }} aria-live="polite">
              {waiting.map((p) => (
                <li key={p.id} className="row" style={{ justifyContent: 'center' }}>
                  <TeamBadge team={p.team} judge={p.role === 'judge'} />
                  {p.nickname}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

export function Countdown() {
  const view = useNet((s) => s.view)!;
  const remaining = useRemaining(view.deadline);
  const prev = usePrevious(remaining);
  useEffect(() => {
    if (remaining != null && remaining !== prev && remaining > 0) {
      audio.play('tick');
      audio.vibrate(20);
    }
  }, [remaining, prev]);
  const me = view.me;
  const seq = view.round.activeTeam !== null;
  const myTurn = !seq || view.round.activeTeam === me.team;
  return (
    <div className="landscape-shell" style={{ alignItems: 'center', justifyContent: 'center', gap: 8, textAlign: 'center' }}>
      {seq && (
        <p className="row" style={{ justifyContent: 'center', fontWeight: 700 }}>
          지금 차례 <TeamBadge team={view.round.activeTeam} /> {teamLabel(view.round.activeTeam)}
        </p>
      )}
      <div className="countdown-num" role="timer" aria-live="assertive" key={remaining ?? 0}>
        {remaining ?? ''}
      </div>
      {me.role === 'player' && me.station !== null ? (
        <h2 className="row" style={{ justifyContent: 'center' }}>
          {view.settings.mode === 'versus' && <TeamBadge team={me.team} />}
          {view.settings.mode === 'versus' ? `${teamLabel(me.team)} · ` : ''}작업대 {me.station + 1}
          {!myTurn && <span className="muted small"> (상대 팀 관람)</span>}
        </h2>
      ) : (
        <h2>{me.role === 'judge' ? '심판 · 공장 관람' : '공장 관람'}</h2>
      )}
    </div>
  );
}

function Hud({ children }: { children?: React.ReactNode }) {
  const view = useNet((s) => s.view)!;
  const remaining = useRemaining(view.deadline);
  const { tick, totalTicks } = view.round;
  const pct = totalTicks ? Math.min(100, ((tick + (view.phase === 'transfer' ? 1 : 0)) / totalTicks) * 100) : 0;
  const [menu, setMenu] = useState(false);
  const leave = useNet((s) => s.leave);
  const isFree = view.settings.mode === 'free';
  return (
    <header className="hud">
      <span className={`timer${remaining != null && remaining <= 5 && view.phase === 'work' ? ' warn' : ''}`} role="timer" aria-label={isFree ? '시간 제한 없음' : `남은 시간 ${remaining ?? 0}초`}>
        {view.phase === 'transfer' ? '→' : formatClock(isFree ? null : remaining)}
      </span>
      {!isFree && (
        <>
          <div className="progress" role="progressbar" aria-label="컨베이어 진행" aria-valuemin={0} aria-valuemax={totalTicks} aria-valuenow={Math.min(totalTicks, tick + 1)}>
            <div style={{ width: `${pct}%` }} />
          </div>
          <span className="num small" style={{ fontSize: '1rem' }}>
            {Math.min(totalTicks, tick + 1)}/{totalTicks}
          </span>
        </>
      )}
      {children}
      <button type="button" className="icon-btn" aria-label="메뉴" onClick={() => setMenu(true)}>
        ≡
      </button>
      {menu && (
        <Dialog title="메뉴">
          <div style={{ textAlign: 'left' }}>
            <PrefsPanel />
          </div>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button type="button" className="btn primary" onClick={() => setMenu(false)}>
              계속하기
            </button>
            <button type="button" className="btn danger" onClick={() => leave()}>
              나가기
            </button>
          </div>
        </Dialog>
      )}
    </header>
  );
}

export function Workbench() {
  const view = useNet((s) => s.view)!;
  const playerId = useNet((s) => s.playerId)!;
  const sendOps = useNet((s) => s.sendOps);
  const undo = useNet((s) => s.undo);
  const send = useNet((s) => s.send);
  const boxFit = useNet((s) => s.boxFit);
  const clearBoxFit = useNet((s) => s.clearBoxFit);
  const graphics = useGraphicsLevel();
  const [tool, setTool] = useState<ToolId>('paper');
  const [options, setOptions] = useState<ToolOptions>(DEFAULT_TOOL_OPTIONS);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const gift = view.myGift;
  const working = view.phase === 'work';
  const last = useMemo(() => lastOwnOp(gift, playerId), [gift, playerId]);
  const me = view.me;
  const isFree = view.settings.mode === 'free';
  const gl = webglSupported();

  function onDraft(d: OperationDraft) {
    if (!gift || !working) return;
    sendOps(gift.id, [d]);
    audio.play(d.tool === 'scissors' ? 'cut' : 'apply');
    audio.vibrate(10);
  }
  function undoLast() {
    if (!gift || !last || !working) return;
    undo(gift.id, last.id);
    audio.play('undo');
  }

  return (
    <div className="landscape-shell">
      <Hud>
        <span className="row small" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
          {view.settings.mode === 'versus' && <TeamBadge team={me.team} />}
          {me.station !== null && !isFree && `작업대 ${me.station + 1}`}
          {gift && <span className="muted"> · {objectName(gift.objectType)}</span>}
        </span>
      </Hud>
      <div className="stage">
        {gl && (
          <WorkbenchCanvas
            gift={gift}
            myId={playerId}
            tool={tool}
            toolOptions={options}
            interactive={working}
            graphics={graphics}
            onDraft={onDraft}
            onUndo={undoLast}
          />
        )}
        {!gl && <WebglNotice />}
        <BoxFitToast event={boxFit} onDone={clearBoxFit} />
        {view.phase === 'transfer' && (
          <div className="float-msg" role="status">
            컨베이어 이동 중…
            <div className="small muted">다음 선물이 도착해요</div>
          </div>
        )}
        {working && !gift && (
          <div className="float-msg" role="status">
            빈 작업대예요
            <div className="small muted">다음 선물을 기다려요</div>
          </div>
        )}
      </div>
      <Toolbar
        tool={tool}
        setTool={setTool}
        options={options}
        setOptions={setOptions}
        canUndo={!!last && working}
        disabled={!working || !gift}
        onUndo={undoLast}
        extra={
          isFree ? (
            <button type="button" className="btn mint" style={{ minWidth: 72 }} onClick={() => setConfirmFinish(true)} disabled={!working}>
              완성
            </button>
          ) : undefined
        }
      />
      {confirmFinish && (
        <Dialog title="포장을 완성할까요?">
          <p className="muted">완성하면 갤러리와 공유 화면으로 이동해요.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button type="button" className="btn" onClick={() => setConfirmFinish(false)}>
              더 꾸미기
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setConfirmFinish(false);
                send({ t: 'finish' });
              }}
            >
              완성!
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function Spectate() {
  const view = useNet((s) => s.view)!;
  const graphics = useGraphicsLevel();
  const [focus, setFocus] = useState<{ team: number; station: number } | null>(null);
  const f = view.factory;
  const gl = webglSupported();
  const teams = f ? [...new Set(f.stations.map((s) => s.team))].sort() : [];
  const seq = view.round.activeTeam !== null;
  const nick = (id: string | null) => (id ? view.players.find((p) => p.id === id)?.nickname ?? '?' : '빈 자리');
  return (
    <div className="landscape-shell">
      <Hud>
        <span className="small" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
          {seq ? (
            <span className="row">
              <TeamBadge team={view.round.activeTeam} /> 작업 중
            </span>
          ) : view.me.role === 'judge' ? (
            '심판 관람'
          ) : (
            '공장 관람'
          )}
        </span>
      </Hud>
      <div className="stage">
        {f && gl && <FactoryCanvas factory={f} focus={focus} graphics={graphics} />}
        {!gl && <WebglNotice />}
        {!f && (
          <div className="float-msg" role="status">
            공장 화면을 불러오는 중…
          </div>
        )}
        {f && (
          <aside className="side-panel" aria-label="팀별 진행과 작업대 카메라">
            {teams.map((t) => (
              <div key={t} className="col" style={{ gap: 4 }}>
                <div className="row between">
                  <span className="row" style={{ fontWeight: 700 }}>
                    {view.settings.mode === 'versus' && <TeamBadge team={t} />}
                    {view.settings.mode === 'versus' ? teamLabel(t) : '포장 팀'}
                  </span>
                  <span className="num" aria-label={`출고 ${f.shippedCount[t] ?? 0}개 / ${f.totalCount[t] ?? 0}개`}>
                    {f.shippedCount[t] ?? 0}/{f.totalCount[t] ?? 0}
                  </span>
                </div>
                <div className="progress" aria-hidden="true">
                  <div style={{ width: `${f.totalCount[t] ? ((f.shippedCount[t] ?? 0) / f.totalCount[t]) * 100 : 0}%` }} />
                </div>
                <div className="row wrap" style={{ gap: 4 }}>
                  {f.stations
                    .filter((s) => s.team === t)
                    .map((s) => (
                      <button
                        key={s.station}
                        type="button"
                        className="chip"
                        aria-checked={focus?.team === t && focus.station === s.station}
                        role="radio"
                        onClick={() => setFocus({ team: t, station: s.station })}
                        title={nick(s.playerId)}
                      >
                        {s.station + 1}. {nick(s.playerId)}
                      </button>
                    ))}
                </div>
              </div>
            ))}
            <button type="button" className="btn sm" onClick={() => setFocus(null)} aria-pressed={focus === null}>
              전체 보기
            </button>
          </aside>
        )}
        {view.phase === 'transfer' && (
          <div className="float-msg" role="status" style={{ top: 40, transform: 'translateX(-50%)' }}>
            컨베이어 이동 중…
          </div>
        )}
      </div>
    </div>
  );
}
