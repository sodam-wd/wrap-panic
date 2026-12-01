// Portrait help + practice (local 3D gift, nothing sent anywhere). Scoring criteria are intentionally NOT explained.
import { useMemo, useState } from 'react';
import { TOOLS, type ToolId } from '@shared/constants';
import { OBJECTS, type ObjectType } from '@shared/objects';
import type { Gift, Operation, OperationDraft } from '@shared/types';
import { assetUrl } from '../../assets';
import { audio } from '../../audio/audio';
import { DEFAULT_TOOL_OPTIONS, type ToolOptions } from '../../game';
import { lastOwnOp } from '../../net/merge';
import { BackBar, PortraitScreen, AssetImg } from '../components';
import { webglSupported } from '../hooks';
import { useGraphicsLevel, WorkbenchCanvas } from '../scene';
import { Toolbar, TOOL_HINT } from './Toolbar';
import { WebglNotice } from './Overlays';

const PRACTICE_ID = 'practice';

function emptyGift(objectType: ObjectType): Gift {
  return { id: 'practice-gift', objectType, seed: 7, team: 0, index: 0, stage: 0, operations: [], snapshots: [], shipped: false };
}

export function Practice() {
  const graphics = useGraphicsLevel();
  const [objectType, setObjectType] = useState<ObjectType>('giftbox');
  const [gift, setGift] = useState<Gift>(() => emptyGift('giftbox'));
  const [tool, setTool] = useState<ToolId>('paper');
  const [options, setOptions] = useState<ToolOptions>(DEFAULT_TOOL_OPTIONS);
  const seq = useMemo(() => ({ n: 0 }), []);

  function onDraft(d: OperationDraft) {
    const stamped: Operation[] = [{ ...d, giftId: gift.id, author: PRACTICE_ID, station: 0, removed: false, seq: ++seq.n, t: Date.now() }];
    audio.play(tool === 'scissors' ? 'cut' : 'apply');
    setGift((g) => ({ ...g, operations: [...g.operations, ...stamped] }));
  }
  const last = lastOwnOp(gift, PRACTICE_ID);
  function undoLast() {
    if (!last) return;
    audio.play('undo');
    setGift((g) => ({ ...g, operations: g.operations.map((o) => (o.id === last.id ? { ...o, removed: true } : o)) }));
  }

  if (!webglSupported()) return <WebglNotice inline />;
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row">
        <label htmlFor="practice-object" className="small" style={{ fontWeight: 600 }}>
          연습 물건
        </label>
        <select
          id="practice-object"
          className="input"
          style={{ flex: 1 }}
          value={objectType}
          onChange={(e) => {
            const t = e.target.value as ObjectType;
            setObjectType(t);
            setGift(emptyGift(t));
          }}
        >
          {OBJECTS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.nameKo}
            </option>
          ))}
        </select>
        <button type="button" className="btn sm" onClick={() => setGift(emptyGift(objectType))}>
          처음부터
        </button>
      </div>
      <div className="card flat" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div className="stage" style={{ height: 'min(52vh, 420px)', flex: 'none' }}>
          <WorkbenchCanvas
            gift={gift}
            myId={PRACTICE_ID}
            tool={tool}
            toolOptions={options}
            interactive
            graphics={graphics}
            onDraft={onDraft}
            onUndo={undoLast}
          />
        </div>
        <Toolbar
          tool={tool}
          setTool={setTool}
          options={options}
          setOptions={setOptions}
          canUndo={!!last}
          onUndo={undoLast}
        />
      </div>
      <p className="muted small">연습 기록은 어디에도 저장되지 않아요. 두 손가락으로 회전/확대할 수 있어요.</p>
    </div>
  );
}

export function HelpContent() {
  return (
    <div className="col" style={{ gap: 12 }}>
      <section className="card col" aria-labelledby="h-flow">
        <h2 id="h-flow">게임 방법</h2>
        <ol className="col" style={{ paddingLeft: 20, margin: 0, gap: 6 }}>
          <li>시작하면 모두 화면을 가로로 돌려요. 모두 가로가 되어야 시작해요.</li>
          <li>5초 카운트다운 후 컨베이어가 멈추면 자기 작업대의 선물을 포장해요.</li>
          <li>시간이 끝나면 선물이 2초 동안 다음 작업대로 이동해요. 다음 물건은 미리 볼 수 없어요.</li>
          <li>첫 작업대는 새 물건을 받고, 중간 작업대는 이전 포장을 이어서 고치고, 마지막 작업대가 출고해요.</li>
          <li>마지막 물건까지 출고되면 결과와 갤러리를 볼 수 있어요.</li>
        </ol>
        <p className="muted small">재료는 무제한이고 원래 물건은 망가지지 않아요. 되돌리기는 내 작업만 취소해요.</p>
      </section>
      <section className="card col" aria-labelledby="h-tools">
        <h2 id="h-tools">도구</h2>
        <ul className="col" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 8 }}>
          {TOOLS.map((t) => (
            <li key={t.id} className="row" style={{ alignItems: 'flex-start' }}>
              <AssetImg src={assetUrl(t.icon)} alt="" style={{ width: 52, height: 40, objectFit: 'contain', flex: 'none' }} />
              <div>
                <strong>{t.labelKo}</strong>
                <p className="small muted">{TOOL_HINT[t.id]}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function Help({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<'how' | 'practice'>('how');
  return (
    <PortraitScreen label="도움말">
      <BackBar title="도움말" onBack={onBack} />
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'how'} onClick={() => setTab('how')}>
          방법
        </button>
        <button type="button" role="tab" aria-selected={tab === 'practice'} onClick={() => setTab('practice')}>
          연습
        </button>
      </div>
      {tab === 'how' ? <HelpContent /> : <Practice />}
    </PortraitScreen>
  );
}
