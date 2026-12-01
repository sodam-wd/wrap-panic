// Landscape judge scoring: per team, 3 fixed criteria 0–100. Auto scores are never shown here.
import { useEffect, useState } from 'react';
import { JUDGE_CRITERIA, objectName, type JudgeCriterionId } from '@shared/objects';
import { useNet } from '../../net/store';
import { TeamBadge } from '../components';
import { useRemaining, webglSupported } from '../hooks';
import { formatClock, teamLabel } from '../labels';
import { GiftPreviewCanvas, useGraphicsLevel } from '../scene';
import { WebglNotice } from './Overlays';

type Draft = Record<JudgeCriterionId, number>;
const EMPTY: Draft = { cooperation: 50, completeness: 50, artistry: 50 };

export function JudgeScoring() {
  const view = useNet((s) => s.view)!;
  const send = useNet((s) => s.send);
  const j = view.judging!;
  // Judging exists only in simultaneous versus (2 teams); gifts may arrive just after the state.
  const teams = Object.keys(j.gifts).length ? Object.keys(j.gifts).map(Number).sort() : [0, 1];
  const [team, setTeam] = useState(teams[0] ?? 0);
  const [giftIdx, setGiftIdx] = useState(0);
  const [drafts, setDrafts] = useState<Record<number, Draft>>(() => {
    const d: Record<number, Draft> = {};
    for (const t of teams) d[t] = { ...(j.mine[t] ?? EMPTY) };
    return d;
  });
  const remaining = useRemaining(view.deadline);
  const graphics = useGraphicsLevel();
  const gifts = j.gifts[team] ?? [];
  const gift = gifts[Math.min(giftIdx, gifts.length - 1)];
  const draft = drafts[team] ?? EMPTY;
  const submitted = !!j.mine[team] && JUDGE_CRITERIA.every((c) => j.mine[team]![c.id] === draft[c.id]);
  useEffect(() => setGiftIdx(0), [team]);

  return (
    <div className="landscape-shell">
      <header className="hud">
        <span className={`timer${remaining != null && remaining <= 10 ? ' warn' : ''}`} role="timer" aria-label={`남은 시간 ${remaining ?? 0}초`}>
          {formatClock(remaining)}
        </span>
        <h1 style={{ fontSize: '1.1rem' }}>심판 채점</h1>
        <span className="small muted">
          제출 {j.submittedCount}/{j.judgeCount}
        </span>
        <div className="spacer" />
        <div className="seg" role="tablist" aria-label="팀 선택" style={{ flexWrap: 'nowrap' }}>
          {teams.map((t) => (
            <button key={t} type="button" role="tab" aria-checked={t === team} aria-selected={t === team} onClick={() => setTeam(t)}>
              <span className="row" style={{ justifyContent: 'center' }}>
                <TeamBadge team={t} /> {teamLabel(t)} {j.mine[t] ? '✓' : ''}
              </span>
            </button>
          ))}
        </div>
      </header>
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <div className="stage" style={{ flex: 1.3 }}>
          {!gift && <div className="float-msg" role="status">선물을 불러오는 중…</div>}
          {gift && webglSupported() ? <GiftPreviewCanvas gift={gift} autoRotate graphics={graphics} /> : gift ? <WebglNotice /> : null}
          {gifts.length > 0 && (
            <div className="row" style={{ position: 'absolute', left: 8, right: 8, bottom: 8, justifyContent: 'center' }}>
              <button type="button" className="icon-btn" aria-label="이전 선물" disabled={giftIdx <= 0} onClick={() => setGiftIdx((i) => Math.max(0, i - 1))}>
                ‹
              </button>
              <span className="card flat small" style={{ padding: '6px 10px', fontWeight: 700 }}>
                {gift ? objectName(gift.objectType) : ''} · {giftIdx + 1}/{gifts.length}
              </span>
              <button type="button" className="icon-btn" aria-label="다음 선물" disabled={giftIdx >= gifts.length - 1} onClick={() => setGiftIdx((i) => Math.min(gifts.length - 1, i + 1))}>
                ›
              </button>
            </div>
          )}
        </div>
        <section className="col" style={{ flex: 1, padding: 12, overflowY: 'auto', gap: 12 }} aria-label={`${teamLabel(team)} 채점`}>
          <p className="small muted">팀 전체 선물을 보고 기준마다 0–100점을 매겨 주세요. 심판별 점수는 평균 내어 합산돼요.</p>
          {JUDGE_CRITERIA.map((c) => (
            <div key={c.id} className="field">
              <label htmlFor={`js-${c.id}`} className="row between">
                <span>
                  <strong>{c.nameKo}</strong> <span className="small muted">{c.descKo}</span>
                </span>
                <span className="num" style={{ fontSize: '1.5rem' }}>
                  {draft[c.id]}
                </span>
              </label>
              <input
                id={`js-${c.id}`}
                type="range"
                min={0}
                max={100}
                step={1}
                value={draft[c.id]}
                onChange={(e) => setDrafts({ ...drafts, [team]: { ...draft, [c.id]: Number(e.target.value) } })}
              />
            </div>
          ))}
          <button type="button" className="btn primary block" disabled={submitted} onClick={() => send({ t: 'judgeScore', team, scores: draft })}>
            {submitted ? `${teamLabel(team)} 제출 완료` : `${teamLabel(team)} 점수 제출`}
          </button>
          <p className="small muted">마감 전까지 다시 제출해서 고칠 수 있어요. 모든 팀을 제출해야 반영돼요.</p>
        </section>
      </div>
    </div>
  );
}

export function JudgeWait() {
  const view = useNet((s) => s.view)!;
  const remaining = useRemaining(view.deadline);
  return (
    <div className="landscape-shell" style={{ alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: 10 }}>
      <h1>심판이 채점 중이에요</h1>
      <p className="timer" role="timer">
        {formatClock(remaining)}
      </p>
      <p className="muted">잠시 후 결과가 위에서부터 차례로 공개돼요.</p>
    </div>
  );
}
