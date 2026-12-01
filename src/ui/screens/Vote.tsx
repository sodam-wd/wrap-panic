// Portrait: judge-only object/criteria vote, waiting progress for others, confirm screen.
import { useEffect, useState } from 'react';
import { AUTO_CRITERIA, criterionName, objectName, type AutoCriterionId, type ObjectType } from '@shared/objects';
import { audio } from '../../audio/audio';
import { useNet } from '../../net/store';
import { PortraitScreen } from '../components';
import { useRemaining } from '../hooks';
import { formatClock } from '../labels';
import { ObjectThumbnail } from '../scene';

function Clock({ deadline }: { deadline: number | null }) {
  const r = useRemaining(deadline);
  return (
    <span className={`timer${r != null && r <= 5 ? ' warn' : ''}`} role="timer" aria-label={`남은 시간 ${r ?? 0}초`}>
      {formatClock(r)}
    </span>
  );
}

export function VoteScreen() {
  const view = useNet((s) => s.view)!;
  const send = useNet((s) => s.send);
  const v = view.vote!;
  const [objs, setObjs] = useState<ObjectType[]>(v.mine?.objectIds ?? []);
  const [crits, setCrits] = useState<AutoCriterionId[]>(v.mine?.criterionIds ?? []);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty && v.mine) {
      setObjs(v.mine.objectIds);
      setCrits(v.mine.criterionIds);
    }
  }, [v.mine, dirty]);

  function toggle<T>(list: T[], x: T, max: number): T[] {
    if (list.includes(x)) return list.filter((y) => y !== x);
    if (list.length >= max) return list;
    return [...list, x];
  }
  const complete = objs.length === v.needObjects && crits.length === v.needCriteria;
  const submitted = !!v.mine && !dirty;

  return (
    <PortraitScreen label="심판 투표">
      <header className="topbar">
        <div className="grow">
          <h1 style={{ fontSize: '1.3rem' }}>심판 투표</h1>
          <p className="small muted">
            투표 완료 {v.votedCount}/{v.judgeCount} · 심판만 볼 수 있어요
          </p>
        </div>
        <Clock deadline={view.deadline} />
      </header>
      <section className="card col" aria-labelledby="vote-obj">
        <div className="row between">
          <h2 id="vote-obj">물건 고르기</h2>
          <span className="num">
            {objs.length}/{v.needObjects}
          </span>
        </div>
        <div className="thumb-grid" role="group" aria-label="물건 후보">
          {v.candidates.map((o) => (
            <button
              key={o}
              type="button"
              className="thumb"
              role="checkbox"
              aria-checked={objs.includes(o)}
              onClick={() => {
                setObjs(toggle(objs, o, v.needObjects));
                setDirty(true);
              }}
            >
              <span className="count" aria-label={`${v.objectTally[o] ?? 0}표`}>
                {v.objectTally[o] ?? 0}
              </span>
              <span className="thumb-box">
                <ObjectThumbnail objectType={o} size={80} />
              </span>
              {objectName(o)}
            </button>
          ))}
        </div>
      </section>
      <section className="card col" aria-labelledby="vote-crit">
        <div className="row between">
          <h2 id="vote-crit">자동 기준 고르기</h2>
          <span className="num">
            {crits.length}/{v.needCriteria}
          </span>
        </div>
        <p className="small muted">고른 기준은 결과 공개 전까지 참가자에게 비밀이에요.</p>
        <div className="col" role="group" aria-label="자동 기준 후보">
          {v.criteriaCandidates.map((c) => {
            const info = AUTO_CRITERIA.find((x) => x.id === c);
            return (
              <button
                key={c}
                type="button"
                role="checkbox"
                aria-checked={crits.includes(c)}
                className={`btn block${crits.includes(c) ? ' selected' : ''}`}
                style={{ justifyContent: 'space-between', textAlign: 'left' }}
                onClick={() => {
                  setCrits(toggle(crits, c, v.needCriteria));
                  setDirty(true);
                }}
              >
                <span>
                  {criterionName(c)}
                  <span className="small muted" style={{ display: 'block', fontFamily: 'var(--font-body)', fontWeight: 500 }}>
                    {info?.descKo}
                  </span>
                </span>
                <span className="num" aria-label={`${v.criterionTally[c] ?? 0}표`}>
                  {v.criterionTally[c] ?? 0}
                </span>
              </button>
            );
          })}
        </div>
      </section>
      <button
        type="button"
        className="btn primary lg block"
        disabled={!complete || submitted}
        onClick={() => {
          send({ t: 'vote', objectIds: objs, criterionIds: crits });
          setDirty(false);
          audio.play('select');
        }}
      >
        {submitted ? '투표 완료 (마감 전까지 수정 가능)' : complete ? '투표하기' : `물건 ${v.needObjects}개, 기준 ${v.needCriteria}개를 골라 주세요`}
      </button>
    </PortraitScreen>
  );
}

export function VoteWait() {
  const view = useNet((s) => s.view)!;
  const p = view.voteProgress;
  return (
    <PortraitScreen label="심판 투표 대기">
      <div className="spacer" />
      <div className="card col" style={{ textAlign: 'center', alignItems: 'center', gap: 12 }}>
        <h1>심판이 투표 중이에요</h1>
        <Clock deadline={view.deadline} />
        {p && (
          <p className="muted">
            투표 완료 <span className="num">{p.votedCount}</span> / <span className="num">{p.judgeCount}</span>
          </p>
        )}
        <p className="small muted">어떤 물건이 나올지는 시작해야 알 수 있어요.</p>
      </div>
      <div className="spacer" />
    </PortraitScreen>
  );
}

export function ConfirmScreen() {
  const view = useNet((s) => s.view)!;
  const c = view.confirmed;
  return (
    <PortraitScreen label="확정">
      <header className="topbar">
        <h1 className="grow" style={{ fontSize: '1.3rem' }}>
          {c ? '투표 결과 확정' : '준비 완료'}
        </h1>
        <Clock deadline={view.deadline} />
      </header>
      {c ? (
        <>
          <section className="card col" aria-labelledby="cf-obj">
            <h2 id="cf-obj">선정된 물건 (순서대로)</h2>
            <div className="thumb-grid">
              {c.objects.map((o, i) => (
                <div key={`${o}-${i}`} className="thumb" style={{ cursor: 'default' }}>
                  <span className="count">{i + 1}</span>
                  <span className="thumb-box">
                    <ObjectThumbnail objectType={o} size={80} />
                  </span>
                  {objectName(o)}
                </div>
              ))}
            </div>
          </section>
          <section className="card col" aria-labelledby="cf-crit">
            <h2 id="cf-crit">자동 기준 3개</h2>
            <ul className="col" style={{ margin: 0, paddingLeft: 18 }}>
              {c.criteria.map((x) => (
                <li key={x}>
                  <strong>{criterionName(x)}</strong>
                </li>
              ))}
            </ul>
            <p className="small muted">심판에게만 보여요. 자동 점수는 결과 공개 때까지 심판에게도 비공개예요.</p>
          </section>
        </>
      ) : (
        <div className="card col" style={{ textAlign: 'center', gap: 10 }}>
          <p>심판 투표가 끝났어요. 곧 시작해요!</p>
          <p className="small muted">물건과 기준은 비밀이에요.</p>
        </div>
      )}
    </PortraitScreen>
  );
}
