// Portrait: main menu + mode select. Only approved PNGs (logo, menu-*, mode-*), used as-is.
import { assetUrl } from '../../assets';
import { useNet } from '../../net/store';
import type { Route } from '../App';
import { BackBar, PortraitScreen, AssetImg } from '../components';

export function Main({ go }: { go: (r: Route) => void }) {
  const startLocal = useNet((s) => s.startLocal);
  return (
    <PortraitScreen label="메인 메뉴">
      <div className="row between">
        <span />
        <button type="button" className="btn sm ghost" onClick={() => go({ name: 'prefs' })}>
          설정
        </button>
      </div>
      <AssetImg className="logo" loading="eager" src={assetUrl('logo')} alt="WRAP PANIC! 우당탕탕 선물 포장 대작전" />
      <p className="muted" style={{ textAlign: 'center' }}>
        컨베이어 위 선물을 릴레이로 포장하는 파티 게임
      </p>
      <nav className="menu-grid" aria-label="게임 메뉴">
        <button type="button" className="menu-card c-pink" onClick={() => startLocal('single')}>
          <span className="art">
            <AssetImg src={assetUrl('mode-single')} alt="" />
          </span>
          <span className="label">싱글</span>
          <span className="sub">혼자 컨베이어 도전</span>
        </button>
        <button type="button" className="menu-card c-blue" onClick={() => go({ name: 'modes' })}>
          <span className="art duo">
            <AssetImg src={assetUrl('mode-coop')} alt="" />
            <AssetImg src={assetUrl('mode-versus')} alt="" />
          </span>
          <span className="label">친구와 함께</span>
          <span className="sub">협동 · 대결</span>
        </button>
        <button type="button" className="menu-card c-mint" onClick={() => startLocal('free')}>
          <span className="art">
            <AssetImg src={assetUrl('menu-free')} alt="" />
          </span>
          <span className="label">자유 포장</span>
          <span className="sub">시간 제한 없이</span>
        </button>
        <button type="button" className="menu-card c-yellow" onClick={() => go({ name: 'help' })}>
          <span className="art">
            <AssetImg src={assetUrl('menu-help')} alt="" />
          </span>
          <span className="label">도움말</span>
          <span className="sub">방법 · 연습</span>
        </button>
      </nav>
    </PortraitScreen>
  );
}

export function ModeSelect({ go }: { go: (r: Route) => void }) {
  const startLocal = useNet((s) => s.startLocal);
  const cards = [
    { key: 'single', art: 'mode-single', label: '싱글', sub: '혼자 도전', cls: 'c-pink', on: () => startLocal('single') },
    { key: 'coop', art: 'mode-coop', label: '협동', sub: '2–4명이 한 팀', cls: 'c-mint', on: () => go({ name: 'room', mode: 'coop', tab: 'create' }) },
    { key: 'versus', art: 'mode-versus', label: '대결', sub: '1:1 ~ 4:4 · 순차/동시', cls: 'c-blue', on: () => go({ name: 'room', mode: 'versus', tab: 'create' }) },
    { key: 'free', art: 'mode-free', label: '자유', sub: '원하는 물건 자유 포장', cls: 'c-yellow', on: () => startLocal('free') },
  ];
  return (
    <PortraitScreen label="모드 선택">
      <BackBar title="모드 선택" onBack={() => go({ name: 'main' })} />
      <nav className="menu-grid" aria-label="모드">
        {cards.map((c) => (
          <button key={c.key} type="button" className={`menu-card ${c.cls}`} onClick={c.on}>
            <span className="art">
              <AssetImg src={assetUrl(c.art)} alt="" />
            </span>
            <span className="label">{c.label}</span>
            <span className="sub">{c.sub}</span>
          </button>
        ))}
      </nav>
      <button type="button" className="btn block" onClick={() => go({ name: 'room', mode: 'coop', tab: 'join' })}>
        방 코드로 입장하기
      </button>
    </PortraitScreen>
  );
}
