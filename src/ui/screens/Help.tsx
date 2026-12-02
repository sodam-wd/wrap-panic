// Portrait help + practice (local 3D gift, nothing sent anywhere). Scoring criteria are intentionally NOT explained.
import { useMemo, useState } from 'react';
import { BOX_SHAPE_LABELS, BOX_SHAPES, ROTATE_STEP_DEG, TOOLS, type ToolId } from '@shared/constants';
import { boxFitFor } from '@shared/boxes';
import { OBJECTS, type ObjectType } from '@shared/objects';
import type { Gift, Operation, OperationDraft } from '@shared/types';
import type { BoxFitEvent } from '../../net/boxFit';
import { assetUrl } from '../../assets';
import { audio } from '../../audio/audio';
import { DEFAULT_TOOL_OPTIONS, type ToolOptions } from '../../game';
import { lastOwnOp } from '../../net/merge';
import { BackBar, PortraitScreen, AssetImg } from '../components';
import { webglSupported } from '../hooks';
import { useGraphicsLevel, WorkbenchCanvas } from '../scene';
import { Toolbar, TOOL_HINT } from './Toolbar';
import { BoxFitToast, WebglNotice } from './Overlays';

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
  const [boxFit, setBoxFit] = useState<BoxFitEvent | null>(null);

  function onDraft(d: OperationDraft) {
    // Practice has no authority: stamp the box fit locally with the same shared rule.
    const box = d.tool === 'paper' && d.variant === 'box' && d.geometry.box ? d.geometry.box : null;
    const geometry = box ? { ...d.geometry, box: { ...box, fit: boxFitFor(gift.objectType, box.shape, box.size, gift.operations) } } : d.geometry;
    const stamped: Operation[] = [{ ...d, geometry, giftId: gift.id, author: PRACTICE_ID, station: 0, removed: false, seq: ++seq.n, t: Date.now() }];
    if (box) setBoxFit({ opId: d.id, fit: geometry.box!.fit, at: Date.now() });
    else audio.play(tool === 'scissors' ? 'cut' : 'apply');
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
          <BoxFitToast event={boxFit} onDone={() => setBoxFit(null)} />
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
      <section className="card col" aria-labelledby="h-box">
        <h2 id="h-box">상자와 회전</h2>
        <ul className="col" style={{ paddingLeft: 20, margin: 0, gap: 6 }}>
          <li>
            포장지 도구에서 방식을 <strong>상자</strong>로 바꾸면 물건을 상자에 담을 수 있어요. 모양 {BOX_SHAPES.length}종(
            {BOX_SHAPES.map((s) => BOX_SHAPE_LABELS[s]).join('/')}) × 크기 5단계 중에서 골라요.
          </li>
          <li>물건마다, 모양마다 딱 맞는 크기가 달라요. 너무 크면 헐렁하고, 작으면 뚜껑이 안 닫히거나 찢어져요.</li>
          <li>상자 색과 무늬는 고른 포장지 색/무늬를 따라가요. 상자 안에 상자를 또 넣을 수 있고, 상자 위에 포장지/테이프/리본/스티커/펜으로 꾸밀 수 있어요.</li>
          <li>
            부분 포장지, 테이프, 리본, 스티커, 펜 글자는 붙이기 전에 ⟲/⟳ 버튼으로 {ROTATE_STEP_DEG}°씩 돌릴 수 있어요. 리본은 가로/세로를 바로 고를 수 있어요. 이미 붙인
            재료는 되돌리기 후 다시 붙여 주세요.
          </li>
        </ul>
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
