// App shell: single-state routing (no server routes; GitHub Pages friendly). `#join=CODE` pre-fills the join form.
import { useEffect, useState } from 'react';
import { audio, installAudioGestures } from '../audio/audio';
import { normalizeRoomCode } from '../net/config';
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

function initialRoute(): Route {
  try {
    const m = /join=([A-Za-z0-9]+)/.exec(window.location.hash);
    const code = m ? normalizeRoomCode(m[1]) : null;
    if (code) return { name: 'room', mode: 'coop', tab: 'join', code };
  } catch {
    /* ignore */
  }
  return { name: 'main' };
}

export function App() {
  const [route, setRoute] = useState<Route>(initialRoute);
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
  useEffect(() => {
    if (window.location.hash.includes('join=')) history.replaceState(null, '', window.location.pathname + window.location.search);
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
        screen = <RoomForm route={route} go={setRoute} />;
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
