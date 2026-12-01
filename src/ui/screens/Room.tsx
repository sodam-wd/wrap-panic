// In-room router: chooses the screen from the authority's phase + my role. Reports orientation.
import { useEffect, useRef, useState } from 'react';
import type { Phase } from '@shared/types';
import { audio } from '../../audio/audio';
import { useNet } from '../../net/store';
import { Loading } from '../components';
import { releaseLandscape, useIsLandscape, usePrevious, useRemaining } from '../hooks';
import { Countdown, RotateGate, Spectate, Workbench } from './Game';
import { JudgeScoring, JudgeWait } from './Judge';
import { Lobby } from './Lobby';
import { ClosedDialog, ConnectionOverlay, PauseOverlay, PortraitNotice, TimeUpFlash } from './Overlays';
import { ResultFlow } from './Results';
import { ConfirmScreen, VoteScreen, VoteWait } from './Vote';

const LANDSCAPE_PHASES: Phase[] = ['countdown', 'work', 'transfer', 'judge', 'reveal'];

export function Room({ onExit }: { onExit: () => void }) {
  const view = useNet((s) => s.view);
  const status = useNet((s) => s.status);
  const send = useNet((s) => s.send);
  const land = useIsLandscape();
  const lastSent = useRef<boolean | null>(null);
  const phase = view?.phase;
  const prevPhase = usePrevious(phase);
  const [timeUp, setTimeUp] = useState(0);
  const remaining = useRemaining(view?.deadline ?? null);

  // Report orientation on change and whenever the authority's record disagrees (e.g. after reconnect).
  const lastSentAt = useRef(0);
  const meLandscape = view?.me.landscape;
  const hasView = view !== null;
  useEffect(() => {
    if (!hasView) return;
    const mismatch = meLandscape !== land && Date.now() - lastSentAt.current > 2000;
    if (lastSent.current !== land || mismatch) {
      lastSent.current = land;
      lastSentAt.current = Date.now();
      send({ t: 'orientation', landscape: land });
    }
  }, [land, hasView, meLandscape, send]);

  // Phase transition effects (music mood, sfx, time-up stamp, orientation release).
  useEffect(() => {
    if (!phase) return;
    if (phase === 'countdown' || phase === 'work' || phase === 'transfer' || phase === 'judge') audio.setMood('work');
    else if (phase === 'reveal') audio.setMood('result');
    else audio.setMood('menu');
    if (phase === 'work' && prevPhase !== 'work') {
      audio.play('go');
      audio.vibrate(60);
    }
    if (phase === 'transfer') audio.play('transfer');
    if ((prevPhase === 'work' || prevPhase === 'transfer') && (phase === 'judge' || phase === 'reveal') && view?.settings.mode !== 'free') {
      setTimeUp(Date.now());
    }
    if (phase === 'lobby' && prevPhase && prevPhase !== 'lobby') releaseLandscape();
  }, [phase, prevPhase, view?.settings.mode]);

  useEffect(() => () => releaseLandscape(), []);

  if (!view) {
    return (
      <>
        {status !== 'error' && <Loading text={status === 'reconnecting' ? '재접속 중…' : '방에 들어가는 중…'} />}
        <ConnectionOverlay onExit={onExit} />
        <ClosedDialog onExit={onExit} />
      </>
    );
  }

  const me = view.me;
  const judge = me.role === 'judge';
  let screen;
  switch (view.phase) {
    case 'lobby':
      screen = <Lobby onExit={onExit} />;
      break;
    case 'vote':
      screen = judge && view.vote ? <VoteScreen /> : <VoteWait />;
      break;
    case 'confirm':
      screen = <ConfirmScreen />;
      break;
    case 'rotate':
      screen = <RotateGate />;
      break;
    case 'countdown':
      screen = <Countdown />;
      break;
    case 'work':
    case 'transfer': {
      const active = me.role === 'player' && me.station !== null && (view.round.activeTeam === null || view.round.activeTeam === me.team);
      screen = active ? <Workbench /> : <Spectate />;
      break;
    }
    case 'judge':
      screen = judge && view.judging ? <JudgeScoring /> : <JudgeWait />;
      break;
    case 'reveal':
      screen = <ResultFlow onExit={onExit} />;
      break;
  }
  const needsLandscape = LANDSCAPE_PHASES.includes(view.phase);
  return (
    <>
      {screen}
      {needsLandscape && !land && <PortraitNotice remaining={view.phase === 'work' || view.phase === 'judge' ? remaining : null} />}
      <TimeUpFlash trigger={timeUp} />
      <PauseOverlay />
      <ConnectionOverlay onExit={onExit} />
      <ClosedDialog onExit={onExit} />
    </>
  );
}
