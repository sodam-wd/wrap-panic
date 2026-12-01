// App shell: single-state routing (no server routes; GitHub Pages friendly). `#join=CODE` pre-fills the join form.
import { useEffect, useState } from 'react';
import { audio, installAudioGestures } from '../audio/audio';
import { normalizeRoomCode } from '../net/config';
import { loadActiveRoom } from '../net/prefs';
import { useNet } from '../net/store';
import { useReducedMotion } from './hooks';
import { Help } from './screens/Help';
import { Main, ModeSelect } from './screens/Main';
import { PrefsScreen } from './screens/Prefs';
import { Room } from './screens/Room';
import { RoomForm } from './screens/RoomForm';
import { NoticeToast } from './screens/Overlays';

export type Route =
  | { name: 'main' }
  | { name: 'modes' }
  | { name: 'room'; mode: 'coop' | 'versus'; tab: 'create' | 'join'; code?: string }
  | { name: 'help' }
  | { name: 'prefs' };

function joinCodeFromHash(): string | null {
  try {
    const m = /join=([A-Za-z0-9-]+)/.exec(window.location.hash);
    return m ? normalizeRoomCode(m[1]) : null;
  } catch {
    return null;
  }
}

function initialRoute(): Route {
  const code = joinCodeFromHash();
  return code ? { name: 'room', mode: 'coop', tab: 'join', code } : { name: 'main' };
}

function clearJoinHash() {
  try {
    if (window.location.hash.includes('join=')) history.replaceState(null, '', window.location.pathname + window.location.search);
  } catch {
    /* ignore */
  }
}

/** Resume the room this tab was in before a reload (token kept in sessionStorage). Runs once at startup. */
let resumeTried = false;
function tryResumeOnce(): boolean {
  if (resumeTried) return false;
  resumeTried = true;
  const active = loadActiveRoom();
  const hashCode = joinCodeFromHash();
  // An invite link for a different room wins over resuming.
  if (!active || (hashCode && hashCode !== active.code)) return false;
  return useNet.getState().resumeRoom();
}

export function App() {
  const [route, setRoute] = useState<Route>(() => (tryResumeOnce() ? { name: 'main' } : initialRoute()));
  const inRoom = useNet((s) => s.transport !== null);
  const prefs = useNet((s) => s.prefs);
  const reduced = useReducedMotion();

  useEffect(() => installAudioGestures(), []);
  useEffect(() => {
    audio.setPrefs(prefs);
  }, [prefs]);
  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', reduced);
  }, [reduced]);
  useEffect(() => {
    if (!inRoom) audio.setMood('menu');
  }, [inRoom]);
  // Clear the join hash once consumed so a reload doesn't re-open it unexpectedly.
  useEffect(() => clearJoinHash(), []);
  // Invite link opened while the app is already running (hash change only).
  useEffect(() => {
    const onHash = () => {
      const code = joinCodeFromHash();
      if (!code) return;
      clearJoinHash();
      const st = useNet.getState();
      if (st.transport) {
        if (st.roomCode === code) return; // already in that room
        if (st.kind === 'ws') {
          // Never drop a running multiplayer game silently.
          useNet.setState({ notice: { code: 'closed', message: '이미 다른 방에 있어요. 지금 방에서 나간 뒤 초대 링크를 다시 열어 주세요.', at: Date.now() } });
          return;
        }
        st.leave(); // local single/free practice run
      }
      setRoute({ name: 'room', mode: 'coop', tab: 'join', code });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  let screen;
  if (inRoom) {
    screen = <Room onExit={() => setRoute({ name: 'main' })} />;
  } else {
    switch (route.name) {
      case 'main':
        screen = <Main go={setRoute} />;
        break;
      case 'modes':
        screen = <ModeSelect go={setRoute} />;
        break;
      case 'room':
        screen = <RoomForm key={`${route.mode}-${route.tab}-${route.code ?? ''}`} route={route} go={setRoute} />;
        break;
      case 'help':
        screen = <Help onBack={() => setRoute({ name: 'main' })} />;
        break;
      case 'prefs':
        screen = <PrefsScreen onBack={() => setRoute({ name: 'main' })} />;
        break;
    }
  }
  return (
    <>
      {screen}
      <NoticeToast />
    </>
  );
}
