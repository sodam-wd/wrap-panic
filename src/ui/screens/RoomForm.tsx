// Portrait: create (host settings) / join by code.
import { useState } from 'react';
import { DEFAULT_SETTINGS, LIMITS } from '@shared/constants';
import type { Settings } from '@shared/types';
import { normalizeNickname, normalizeRoomCode, serverBase } from '../../net/config';
import { useNet } from '../../net/store';
import type { Route } from '../App';
import { BackBar, PortraitScreen } from '../components';
import { SettingsForm } from './SettingsForm';

export function RoomForm({ route, go }: { route: Extract<Route, { name: 'room' }>; go: (r: Route) => void }) {
  const [tab, setTab] = useState(route.tab);
  const [nickname, setNickname] = useState('');
  const [code, setCode] = useState(route.code ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>({
    mode: route.mode,
    versusType: 'sequential',
    ...DEFAULT_SETTINGS,
    freeObject: null,
  });
  const createRoom = useNet((s) => s.createRoom);
  const joinRoom = useNet((s) => s.joinRoom);
  const noServer = !serverBase();
  const nick = normalizeNickname(nickname);
  const codeOk = normalizeRoomCode(code);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!nick) return setErr('닉네임을 입력해 주세요.');
    setBusy(true);
    if (tab === 'create') {
      await createRoom(nick, settings);
    } else {
      if (!codeOk) {
        setBusy(false);
        return setErr('방 코드는 6자리예요. (0, O, 1, I, L은 쓰지 않아요)');
      }
      await joinRoom(codeOk, nick);
    }
    setBusy(false);
  }

  return (
    <PortraitScreen label="방 만들기 또는 입장">
      <BackBar title={route.mode === 'versus' ? '대결' : '친구와 함께'} onBack={() => go({ name: 'modes' })} />
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'create'} onClick={() => setTab('create')}>
          방 만들기
        </button>
        <button type="button" role="tab" aria-selected={tab === 'join'} onClick={() => setTab('join')}>
          코드로 입장
        </button>
      </div>
      {noServer && (
        <div className="card flat" role="alert" style={{ borderLeft: '4px solid var(--warning)' }}>
          멀티플레이 서버 주소가 설정되지 않은 빌드예요. 싱글/자유 모드는 서버 없이 즐길 수 있어요.
        </div>
      )}
      <form className="col" style={{ gap: 14 }} onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="nick">닉네임</label>
          <input
            id="nick"
            className="input"
            value={nickname}
            maxLength={LIMITS.nicknameMax * 2}
            autoComplete="nickname"
            placeholder={`최대 ${LIMITS.nicknameMax}자`}
            onChange={(e) => setNickname(e.target.value)}
          />
        </div>
        {tab === 'join' ? (
          <div className="field">
            <label htmlFor="code">방 코드</label>
            <input
              id="code"
              className="input code"
              value={code}
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={8}
              placeholder="ABC234"
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              aria-invalid={code.length >= 6 && !codeOk}
            />
          </div>
        ) : (
          <div className="card col" style={{ gap: 12 }}>
            <div className="section-title">방장 설정</div>
            <SettingsForm settings={settings} onChange={(p) => setSettings({ ...settings, ...p })} />
          </div>
        )}
        {err && (
          <p role="alert" style={{ color: 'var(--danger)', fontWeight: 600 }}>
            {err}
          </p>
        )}
        <button type="submit" className="btn primary lg block" disabled={busy || noServer}>
          {busy ? '연결 중…' : tab === 'create' ? '방 만들기' : '입장하기'}
        </button>
      </form>
    </PortraitScreen>
  );
}
