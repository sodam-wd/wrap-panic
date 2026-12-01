// Portrait lobby: team seats, judge seats, ready/start, host settings, how-to/practice.
// No scoring-criteria explanation here (locked rule).
import { useState } from 'react';
import { OBJECTS, type ObjectType } from '@shared/objects';
import type { ClientView } from '@shared/protocol';
import type { Player, Settings } from '@shared/types';
import { useNet } from '../../net/store';
import { BackBar, PortraitScreen, TeamBadge } from '../components';
import { modeLabel, teamLabel } from '../labels';
import { ObjectThumbnail } from '../scene';
import { HelpContent, Practice } from './Help';
import { PrefsPanel } from './Prefs';
import { SettingsForm } from './SettingsForm';

type Sheet = null | 'help' | 'practice' | 'prefs';

function SheetView({ sheet, close }: { sheet: Exclude<Sheet, null>; close: () => void }) {
  const title = sheet === 'help' ? '게임 방법' : sheet === 'practice' ? '연습' : '설정';
  return (
    <PortraitScreen label={title}>
      <BackBar title={title} onBack={close} />
      {sheet === 'help' ? <HelpContent /> : sheet === 'practice' ? <Practice /> : <PrefsPanel />}
    </PortraitScreen>
  );
}

function PlayerSeat({ p, me }: { p: Player; me: string }) {
  return (
    <div className="seat filled">
      <span className="name">
        {p.nickname}
        {p.id === me && <span className="muted small"> (나)</span>}
      </span>
      {p.isHost && <span className="tag host">방장</span>}
      {!p.connected ? <span className="tag off">끊김</span> : p.ready || p.isHost ? <span className="tag ok">준비</span> : <span className="tag">대기</span>}
    </div>
  );
}

function TeamColumn({ view, team, capacity }: { view: ClientView; team: number; capacity: number }) {
  const send = useNet((s) => s.send);
  const members = view.players.filter((p) => p.role === 'player' && p.team === team);
  const mine = view.me.role === 'player' && view.me.team === team;
  const full = members.length >= capacity;
  return (
    <section className={`team-col t${team}`} aria-label={view.settings.mode === 'versus' ? teamLabel(team) : '우리 팀'}>
      <div className="row between">
        <div className="row">
          {view.settings.mode === 'versus' && <TeamBadge team={team} />}
          <h3>{view.settings.mode === 'versus' ? teamLabel(team) : '포장 팀'}</h3>
        </div>
        <span className="num muted" aria-label={`${members.length}명 / ${capacity}명`}>
          {members.length}/{capacity}
        </span>
      </div>
      {members.map((p) => (
        <PlayerSeat key={p.id} p={p} me={view.me.id} />
      ))}
      {Array.from({ length: Math.max(0, capacity - members.length) }, (_, i) => (
        <div key={i} className="seat">
          <span className="name muted">빈 자리</span>
        </div>
      ))}
      {!mine && (
        <button type="button" className="btn sm block" disabled={full} onClick={() => send({ t: 'seat', role: 'player', team })}>
          {full ? '자리 없음' : '여기 앉기'}
        </button>
      )}
    </section>
  );
}

function shareInvite(code: string) {
  const url = `${window.location.origin}${window.location.pathname}#join=${code}`;
  const text = `WRAP PANIC! 방 코드 ${code}`;
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
  if (nav.share) {
    nav.share({ title: 'WRAP PANIC!', text, url }).catch(() => {});
  } else {
    navigator.clipboard?.writeText(`${text} ${url}`).catch(() => {});
  }
}

export function Lobby({ onExit }: { onExit: () => void }) {
  const view = useNet((s) => s.view)!;
  const kind = useNet((s) => s.kind);
  const leave = useNet((s) => s.leave);
  const [sheet, setSheet] = useState<Sheet>(null);
  if (sheet) return <SheetView sheet={sheet} close={() => setSheet(null)} />;
  const exit = () => {
    leave();
    onExit();
  };
  return kind === 'local' ? <LocalLobby view={view} exit={exit} openSheet={setSheet} /> : <MultiLobby view={view} exit={exit} openSheet={setSheet} />;
}

function LocalLobby({ view, exit, openSheet }: { view: ClientView; exit: () => void; openSheet: (s: Sheet) => void }) {
  const send = useNet((s) => s.send);
  const s = view.settings;
  const free = s.mode === 'free';
  const update = (p: Partial<Settings>) => send({ t: 'settings', settings: p });
  return (
    <PortraitScreen label={free ? '자유 포장 준비' : '싱글 준비'}>
      <BackBar title={free ? '자유 포장' : '싱글'} onBack={exit} right={<button type="button" className="btn sm ghost" onClick={() => openSheet('prefs')}>설정</button>} />
      {free ? (
        <section className="card col" aria-labelledby="free-pick">
          <h2 id="free-pick">포장할 물건 고르기</h2>
          <p className="muted small">시간 제한 없이 마음껏 포장해요. 다 되면 ‘완성’을 눌러요.</p>
          <div className="thumb-grid" role="radiogroup" aria-label="물건">
            <button type="button" role="radio" className="thumb" aria-checked={s.freeObject === null} onClick={() => update({ freeObject: null })}>
              <span className="thumb-box en" style={{ fontSize: 34 }} aria-hidden="true">
                ?
              </span>
              무작위
            </button>
            {OBJECTS.map((o) => (
              <button key={o.id} type="button" role="radio" className="thumb" aria-checked={s.freeObject === o.id} onClick={() => update({ freeObject: o.id as ObjectType })}>
                <span className="thumb-box">
                  <ObjectThumbnail objectType={o.id} size={80} />
                </span>
                {o.nameKo}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section className="card col">
          <SettingsForm settings={s} onChange={update} />
        </section>
      )}
      <div className="grid2">
        <button type="button" className="btn" onClick={() => openSheet('help')}>
          게임 방법
        </button>
        <button type="button" className="btn" onClick={() => openSheet('practice')}>
          연습하기
        </button>
      </div>
      <div className="spacer" />
      <button
        type="button"
        className="btn primary lg block"
        onClick={() => {
          send({ t: 'start' });
        }}
      >
        시작하기
      </button>
    </PortraitScreen>
  );
}

function MultiLobby({ view, exit, openSheet }: { view: ClientView; exit: () => void; openSheet: (s: Sheet) => void }) {
  const send = useNet((s) => s.send);
  const [showSettings, setShowSettings] = useState(false);
  const s = view.settings;
  const isHost = view.hostId === view.me.id;
  const versus = s.mode === 'versus';
  const sim = versus && s.versusType === 'simultaneous';
  const judges = view.players.filter((p) => p.role === 'judge');
  const spectators = view.players.filter((p) => p.role === 'spectator');
  const live = view.players.filter((p) => p.connected);
  const teamCount = (t: number) => view.players.filter((p) => p.role === 'player' && p.team === t && p.connected).length;
  const seatsOk = versus ? teamCount(0) === s.teamSize && teamCount(1) === s.teamSize && (!sim || judges.some((j) => j.connected)) : teamCount(0) === s.coopSize;
  const allReady = live.every((p) => p.isHost || p.ready);
  const capacity = versus ? s.teamSize : s.coopSize;
  const imbalance = versus && teamCount(0) !== teamCount(1);

  return (
    <PortraitScreen label="대기실">
      <BackBar
        title={modeLabel(s)}
        onBack={exit}
        right={
          <button type="button" className="btn sm ghost" onClick={() => openSheet('prefs')}>
            설정
          </button>
        }
      />
      <section className="card row between" aria-label="방 코드">
        <div>
          <div className="small muted">방 코드</div>
          <div className="room-code" aria-label={`방 코드 ${view.roomCode.split('').join(' ')}`}>
            {view.roomCode}
          </div>
        </div>
        <button type="button" className="btn sm" onClick={() => shareInvite(view.roomCode)}>
          초대하기
        </button>
      </section>

      <div className="small muted" role="status">
        {s.workSec}초 · 물건 {s.objectCount}개{sim ? ` · 투표 ${s.voteSec}초 · 채점 ${s.judgeSec}초` : ''}
        {isHost && (
          <button type="button" className="btn sm ghost" onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings}>
            {showSettings ? '설정 닫기' : '게임 설정 변경'}
          </button>
        )}
      </div>
      {isHost && showSettings && (
        <section className="card col">
          <p className="small muted">설정을 바꾸면 모두의 준비가 해제돼요.</p>
          <SettingsForm settings={s} onChange={(p) => send({ t: 'settings', settings: p })} />
        </section>
      )}

      <div className={versus ? 'grid2' : 'col'}>
        <TeamColumn view={view} team={0} capacity={capacity} />
        {versus && <TeamColumn view={view} team={1} capacity={capacity} />}
      </div>
      {imbalance && <p className="small" style={{ color: 'var(--warning)', fontWeight: 600 }}>두 팀 인원이 달라요. 같은 인원이 되어야 시작할 수 있어요.</p>}

      {versus && (
        <section className="team-col judge" aria-label="심판">
          <div className="row between">
            <div className="row">
              <TeamBadge judge />
              <h3>심판</h3>
            </div>
            <span className="small muted">{sim ? '동시 대결은 1명 이상 필요' : '순차 대결은 선택'}</span>
          </div>
          {judges.map((p) => (
            <PlayerSeat key={p.id} p={p} me={view.me.id} />
          ))}
          {view.me.role !== 'judge' && (
            <button type="button" className="btn sm block" onClick={() => send({ t: 'seat', role: 'judge' })}>
              심판으로 앉기
            </button>
          )}
        </section>
      )}
      {spectators.length > 0 && (
        <section className="card flat col" aria-label="관람">
          <div className="section-title">관람</div>
          {spectators.map((p) => (
            <PlayerSeat key={p.id} p={p} me={view.me.id} />
          ))}
        </section>
      )}
      {view.me.role !== 'spectator' && !sim && (
        <button type="button" className="btn ghost sm" onClick={() => send({ t: 'seat', role: 'spectator' })}>
          관람만 할래요
        </button>
      )}

      <div className="grid2">
        <button type="button" className="btn" onClick={() => openSheet('help')}>
          게임 방법
        </button>
        <button type="button" className="btn" onClick={() => openSheet('practice')}>
          연습하기
        </button>
      </div>

      {isHost ? (
        <div className="col">
          <button
            type="button"
            className="btn primary lg block"
            disabled={!seatsOk || !allReady}
            onClick={() => {
              send({ t: 'start' });
            }}
          >
            게임 시작
          </button>
          {(!seatsOk || !allReady) && (
            <p className="small muted" role="status" style={{ textAlign: 'center' }}>
              {!seatsOk ? (sim && !judges.length ? '심판이 1명 이상 필요해요.' : `팀 자리를 모두 채워야 해요 (${versus ? `${s.teamSize}:${s.teamSize}` : `${s.coopSize}명`}).`) : '모두 준비하면 시작할 수 있어요.'}
            </p>
          )}
        </div>
      ) : (
        <button
          type="button"
          className={`btn lg block ${view.me.ready ? 'mint' : 'primary'}`}
          aria-pressed={view.me.ready}
          onClick={() => {
            send({ t: 'ready', ready: !view.me.ready });
          }}
        >
          {view.me.ready ? '준비 완료! (취소하려면 탭)' : '준비하기'}
        </button>
      )}
    </PortraitScreen>
  );
}
