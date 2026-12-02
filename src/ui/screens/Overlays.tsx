// Notices: toast, reconnect/network error, room closed, disconnect pause, portrait-in-play, WebGL, time-up.
import { useEffect, useState } from 'react';
import { BOX_FIT_LABELS } from '@shared/constants';
import { assetUrl } from '../../assets';
import { audio, BOX_FIT_SFX, BOX_FIT_VIBRATION } from '../../audio/audio';
import type { BoxFitEvent } from '../../net/boxFit';
import { useNet } from '../../net/store';
import { Dialog, AssetImg } from '../components';
import { useRemaining } from '../hooks';
import { errorText, formatClock } from '../labels';

export function NoticeToast() {
  const notice = useNet((s) => s.notice);
  const clear = useNet((s) => s.clearNotice);
  useEffect(() => {
    if (!notice) return;
    audio.play('error');
    const id = setTimeout(clear, 4000);
    return () => clearTimeout(id);
  }, [notice, clear]);
  if (!notice) return null;
  return (
    <div className="banner error" role="alert">
      <span>{errorText(notice.code, notice.message)}</span>
      <button type="button" className="btn sm ghost" onClick={clear} aria-label="알림 닫기">
        닫기
      </button>
    </div>
  );
}

const FIT_MARK = { snug: '✓', loose: '○', open: '△', torn: '✕' } as const;

/** Short toast for an authority-decided box fit + SFX + vibration (torn/open/snug), visible 2.6s. Text label, not color-only. */
export function BoxFitToast({ event, onDone }: { event: BoxFitEvent | null; onDone: () => void }) {
  useEffect(() => {
    if (!event) return;
    audio.play(BOX_FIT_SFX[event.fit]);
    const vib = BOX_FIT_VIBRATION[event.fit];
    if (vib) audio.vibrate(vib);
    const id = setTimeout(onDone, 2600);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event]);
  if (!event) return null;
  return (
    <div key={event.at} className={`fit-toast fit-${event.fit}`} role="status" aria-live="polite">
      <span aria-hidden="true" className="fit-mark">
        {FIT_MARK[event.fit]}
      </span>
      상자: {BOX_FIT_LABELS[event.fit]}
    </div>
  );
}

export function ConnectionOverlay({ onExit }: { onExit: () => void }) {
  const status = useNet((s) => s.status);
  const hasView = useNet((s) => s.view !== null);
  const retry = useNet((s) => s.retry);
  const leave = useNet((s) => s.leave);
  if (status === 'reconnecting') {
    return (
      <div className="banner" role="status" aria-live="polite">
        <span className="spinner" style={{ width: 18, height: 18, borderWidth: 3, margin: 0 }} aria-hidden="true" />
        재접속 중이에요… 잠시만 기다려 주세요.
      </div>
    );
  }
  if (status === 'error') {
    return (
      <Dialog title="연결이 끊겼어요">
        <p>{hasView ? '네트워크 상태를 확인한 뒤 다시 연결해 주세요.' : '방에 들어갈 수 없어요. 방 코드나 네트워크를 확인해 주세요.'}</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          {hasView && (
            <button type="button" className="btn primary" onClick={retry}>
              다시 연결
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => {
              leave();
              onExit();
            }}
          >
            메인으로
          </button>
        </div>
      </Dialog>
    );
  }
  return null;
}

export function ClosedDialog({ onExit }: { onExit: () => void }) {
  const reason = useNet((s) => s.closedReason);
  const leave = useNet((s) => s.leave);
  if (!reason) return null;
  return (
    <Dialog title="방이 종료되었어요">
      <p className="muted">게임 결과는 저장되지 않아요.</p>
      <button
        type="button"
        className="btn primary"
        onClick={() => {
          leave();
          onExit();
        }}
      >
        메인으로
      </button>
    </Dialog>
  );
}

export function PauseOverlay() {
  const view = useNet((s) => s.view);
  const send = useNet((s) => s.send);
  const remaining = useRemaining(view?.paused?.until ?? null);
  const p = view?.paused;
  if (!view || !p) return null;
  const who = view.players.find((x) => x.id === p.playerId)?.nickname ?? '플레이어';
  const isHost = view.hostId === view.me.id;
  return (
    <Dialog title="잠시 멈췄어요">
      <p>
        <strong>{who}</strong> 님의 연결이 끊겼어요.
      </p>
      {!p.awaitingHost ? (
        <p>
          다시 들어오기를 기다리는 중… <span className="num" style={{ fontSize: '1.4rem' }}>{formatClock(remaining)}</span>초
        </p>
      ) : isHost ? (
        <>
          <p>계속하면 빈 작업대는 그대로 통과해요.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button type="button" className="btn primary" onClick={() => send({ t: 'hostDecision', decision: 'continue' })}>
              계속하기
            </button>
            <button type="button" className="btn danger" onClick={() => send({ t: 'hostDecision', decision: 'end' })}>
              게임 종료
            </button>
          </div>
        </>
      ) : (
        <p className="muted">방장이 계속할지 결정하는 중이에요.</p>
      )}
    </Dialog>
  );
}

/** Personal notice while a landscape phase is viewed in portrait. The game (timer) continues. */
export function PortraitNotice({ remaining }: { remaining: number | null }) {
  return (
    <div className="overlay solid" role="alert" style={{ zIndex: 40 }}>
      <div className="col" style={{ alignItems: 'center', textAlign: 'center', gap: 14, maxWidth: 320 }}>
        <div className="rotate-icon" aria-hidden="true" />
        <h2>화면을 가로로 돌려 주세요</h2>
        <p className="muted">게임은 계속 진행 중이에요. 시간이 흐르고 있어요!</p>
        {remaining != null && (
          <p className="num" style={{ fontSize: '2.2rem' }} aria-label={`남은 시간 ${remaining}초`}>
            {formatClock(remaining)}
          </p>
        )}
      </div>
    </div>
  );
}

export function WebglNotice({ inline }: { inline?: boolean }) {
  const body = (
    <div className="card col" role="alert" style={{ textAlign: 'center', borderLeft: '4px solid var(--danger)' }}>
      <h3>3D 화면을 표시할 수 없어요</h3>
      <p className="small">
        이 브라우저나 기기는 WebGL을 지원하지 않거나 꺼져 있어요. 최신 Chrome, Safari, Edge에서 하드웨어 가속을 켠 뒤 다시 시도해 주세요.
      </p>
    </div>
  );
  if (inline) return body;
  return (
    <div className="float-msg" style={{ maxWidth: 420 }}>
      {body}
    </div>
  );
}

/** time-up.png stamp for ~1.8s. */
export function TimeUpFlash({ trigger }: { trigger: number }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!trigger) return;
    setShow(true);
    audio.play('timeUp');
    audio.vibrate([80, 60, 120]);
    const id = setTimeout(() => setShow(false), 1800);
    return () => clearTimeout(id);
  }, [trigger]);
  if (!show) return null;
  return (
    <div className="overlay" style={{ background: 'rgba(255,248,235,0.7)', zIndex: 45 }} aria-live="assertive">
      <AssetImg className="stamp-img" loading="eager" src={assetUrl('time-up')} alt="시간 종료!" />
    </div>
  );
}
