// Bottom toolbar: 6 tools (approved PNG icons) + option strip + undo (own ops only).
import type { ReactNode } from 'react';
import {
  BOX_SHAPE_LABELS,
  BOX_SHAPES,
  BOX_SIZES,
  LIMITS,
  MATERIAL_COLORS,
  PATTERNS,
  PEN_WIDTHS,
  RIBBON_TYPES,
  ROTATE_STEP_DEG,
  STICKERS,
  TAPE_TYPES,
  TOOLS,
  type BoxShape,
  type PatternId,
  type RibbonType,
  type TapeType,
  type ToolId,
} from '@shared/constants';
import { assetUrl } from '../../assets';
import { AssetImg } from '../components';
import { audio } from '../../audio/audio';
import { TOOL_SIZE_RANGES, type ToolOptions } from '../../game';
import { formatDeg, ribbonOrientation, stepDeg } from '../rotation';

const COLOR_NAMES = [
  '코랄 핑크', '연분홍', '살구 레드', '피치', '레몬', '크림 옐로', '연두', '민트',
  '청록', '하늘', '파랑', '라벤더', '연보라', '크림', '모카', '차콜',
];
export const PATTERN_LABEL: Record<PatternId, string> = {
  plain: '무지', stripe: '줄무늬', dot: '물방울', check: '체크', heart: '하트', star: '별', flower: '꽃', wave: '물결',
};
export const TAPE_LABEL: Record<TapeType, string> = { clear: '투명', color: '컬러', masking: '마스킹', glitter: '반짝이' };
export const RIBBON_LABEL: Record<RibbonType, string> = { band: '밴드', butterfly: '나비', flower: '꽃', curling: '컬링' };
const STICKER_LABEL: Record<string, string> = {
  gift: '선물', rainbow: '무지개', cat: '고양이', cherry: '체리', crown: '왕관', moon: '달', music: '음표', rabbit: '토끼',
  sparkle: '반짝', star: '별', cloud: '구름', paw: '발자국',
};
export const PAPER_MODE_LABEL = { full: '전체', patch: '부분', box: '상자' } as const;
/** Box size chips: 5 absolute levels. */
export const BOX_SIZE_LABEL = (n: number) => `${n}`;

const TOOL_HINT: Record<ToolId, string> = {
  paper: '전체: 탭하면 물건 전체를 감싸요. 부분: 탭한 곳에 붙여요. 상자: 모양과 크기를 고르고 물건을 탭하면 상자에 담아요.',
  scissors: '탭한 곳의 포장을 잘라내요. 원래 물건은 다치지 않아요.',
  tape: '끌어서 테이프를 붙여요.',
  ribbon: '탭한 곳에 리본을 달아요.',
  sticker: '탭한 곳에 스티커를 붙여요.',
  pen: '끌어서 그리거나, 글자를 입력하고 탭해서 써요.',
};

function Colors({ value, onChange, label }: { value: number; onChange: (i: number) => void; label: string }) {
  return (
    <div className="group" role="radiogroup" aria-label={label}>
      <span className="group-label">{label}</span>
      {MATERIAL_COLORS.map((c, i) => (
        <button
          key={c}
          type="button"
          role="radio"
          className="swatch"
          aria-checked={value === i}
          aria-label={COLOR_NAMES[i]}
          title={COLOR_NAMES[i]}
          style={{ background: c }}
          data-silent
          onClick={() => {
            audio.play('select');
            onChange(i);
          }}
        />
      ))}
    </div>
  );
}

function Chips<T extends string | number>(props: {
  label: string;
  value: T;
  options: readonly T[];
  format: (v: T) => ReactNode;
  aria?: (v: T) => string;
  onChange: (v: T) => void;
}) {
  return (
    <div className="group" role="radiogroup" aria-label={props.label}>
      <span className="group-label">{props.label}</span>
      {props.options.map((o) => (
        <button
          key={String(o)}
          type="button"
          role="radio"
          className="chip"
          aria-checked={props.value === o}
          aria-label={props.aria?.(o)}
          data-silent
          onClick={() => {
            audio.play('select');
            props.onChange(o);
          }}
        >
          {props.format(o)}
        </button>
      ))}
    </div>
  );
}

function Size({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="group" style={{ minWidth: 150 }}>
      <span className="group-label">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={0.05}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: 110 }}
        aria-label={label}
      />
    </label>
  );
}

/** ⟲ / ⟳ by ROTATE_STEP_DEG, current angle, reset 0°. Ribbon adds a quick 세로(0°)/가로(90°) toggle. */
function Rotate({ value, onChange, ribbon }: { value: number; onChange: (deg: number) => void; ribbon?: boolean }) {
  const orient = ribbon ? ribbonOrientation(value) : null;
  const press = (deg: number) => {
    audio.play('select');
    onChange(deg);
  };
  return (
    <>
      {ribbon && (
        <div className="group" role="radiogroup" aria-label="리본 방향">
          <span className="group-label">방향</span>
          <button type="button" role="radio" className="chip" aria-checked={orient === 'vertical'} data-silent onClick={() => press(0)}>
            세로
          </button>
          <button type="button" role="radio" className="chip" aria-checked={orient === 'horizontal'} data-silent onClick={() => press(90)}>
            가로
          </button>
        </div>
      )}
      <div className="group" role="group" aria-label="회전">
        <span className="group-label">회전</span>
        <button type="button" className="chip" aria-label={`왼쪽으로 ${ROTATE_STEP_DEG}도 회전`} data-silent onClick={() => press(stepDeg(value, -1))}>
          <span aria-hidden="true">⟲</span>
        </button>
        <span className="rot-value" aria-live="polite" aria-label={`현재 각도 ${formatDeg(value)}`}>
          {formatDeg(value)}
        </span>
        <button type="button" className="chip" aria-label={`오른쪽으로 ${ROTATE_STEP_DEG}도 회전`} data-silent onClick={() => press(stepDeg(value, 1))}>
          <span aria-hidden="true">⟳</span>
        </button>
        <button type="button" className="chip" aria-label="회전 0도로 되돌리기" disabled={value === 0} data-silent onClick={() => press(0)}>
          0°
        </button>
      </div>
    </>
  );
}

export function ToolOptionsRow({ tool, options, setOptions }: { tool: ToolId; options: ToolOptions; setOptions: (o: ToolOptions) => void }) {
  const set = <K extends keyof ToolOptions>(k: K, v: Partial<ToolOptions[K]>) => setOptions({ ...options, [k]: { ...options[k], ...v } });
  let body: ReactNode = null;
  switch (tool) {
    case 'paper': {
      const o = options.paper;
      body = (
        <>
          <Chips label="방식" value={o.mode} options={['full', 'patch', 'box'] as const} format={(v) => PAPER_MODE_LABEL[v]} onChange={(v) => set('paper', { mode: v })} />
          {o.mode === 'patch' && <Size label="크기" value={o.size} {...TOOL_SIZE_RANGES.paper} onChange={(v) => set('paper', { size: v })} />}
          {o.mode === 'patch' && <Rotate value={o.rotDeg} onChange={(v) => set('paper', { rotDeg: v })} />}
          {o.mode === 'box' && (
            <>
              <Chips<BoxShape> label="모양" value={o.boxShape} options={BOX_SHAPES} format={(v) => BOX_SHAPE_LABELS[v]} onChange={(v) => set('paper', { boxShape: v })} />
              <Chips<number>
                label="상자 크기"
                value={o.boxSize}
                options={BOX_SIZES}
                aria={(n) => `상자 크기 ${n}단계`}
                format={BOX_SIZE_LABEL}
                onChange={(v) => set('paper', { boxSize: v })}
              />
            </>
          )}
          <Chips label="무늬" value={o.pattern} options={PATTERNS} format={(v) => PATTERN_LABEL[v]} onChange={(v) => set('paper', { pattern: v })} />
          <Colors label="색" value={o.color} onChange={(v) => set('paper', { color: v })} />
        </>
      );
      break;
    }
    case 'scissors':
      body = <Size label="자르는 크기" value={options.scissors.size} {...TOOL_SIZE_RANGES.scissors} onChange={(v) => set('scissors', { size: v })} />;
      break;
    case 'tape':
      body = (
        <>
          <Chips label="종류" value={options.tape.type} options={TAPE_TYPES} format={(v) => TAPE_LABEL[v]} onChange={(v) => set('tape', { type: v })} />
          <Rotate value={options.tape.rotDeg} onChange={(v) => set('tape', { rotDeg: v })} />
          {options.tape.type !== 'clear' && <Colors label="색" value={options.tape.color} onChange={(v) => set('tape', { color: v })} />}
        </>
      );
      break;
    case 'ribbon':
      body = (
        <>
          <Chips label="종류" value={options.ribbon.type} options={RIBBON_TYPES} format={(v) => RIBBON_LABEL[v]} onChange={(v) => set('ribbon', { type: v })} />
          <Rotate ribbon value={options.ribbon.rotDeg} onChange={(v) => set('ribbon', { rotDeg: v })} />
          <Colors label="색" value={options.ribbon.color} onChange={(v) => set('ribbon', { color: v })} />
        </>
      );
      break;
    case 'sticker':
      body = (
        <>
          <Size label="크기" value={options.sticker.size} {...TOOL_SIZE_RANGES.sticker} onChange={(v) => set('sticker', { size: v })} />
          <Rotate value={options.sticker.rotDeg} onChange={(v) => set('sticker', { rotDeg: v })} />
          <Chips
            label="스티커"
            value={options.sticker.id}
            options={STICKERS}
            aria={(v) => STICKER_LABEL[v]}
            format={(v) => <AssetImg src={assetUrl(v)} alt="" />}
            onChange={(v) => set('sticker', { id: v })}
          />
        </>
      );
      break;
    case 'pen': {
      const o = options.pen;
      body = (
        <>
          <Chips label="방식" value={o.mode} options={['draw', 'text'] as const} format={(v) => (v === 'draw' ? '그리기' : '글자')} onChange={(v) => set('pen', { mode: v })} />
          {o.mode === 'text' && (
            <label className="group">
              <span className="group-label">글자</span>
              <input
                className="input"
                style={{ width: 150, minHeight: 44, padding: '4px 8px' }}
                value={o.text}
                maxLength={LIMITS.penTextMax}
                placeholder="탭해서 쓰기"
                onChange={(e) => set('pen', { text: e.target.value.slice(0, LIMITS.penTextMax) })}
              />
            </label>
          )}
          {o.mode === 'text' && <Rotate value={o.rotDeg} onChange={(v) => set('pen', { rotDeg: v })} />}
          <Chips
            label="굵기"
            value={o.width}
            options={PEN_WIDTHS.map((_, i) => i)}
            aria={(i) => `굵기 ${i + 1}`}
            format={(i) => (
              <span style={{ display: 'inline-block', width: 22, height: Math.max(2, PEN_WIDTHS[i] / 3), background: 'var(--charcoal)', borderRadius: 2 }} />
            )}
            onChange={(v) => set('pen', { width: v })}
          />
          <Colors label="색" value={o.color} onChange={(v) => set('pen', { color: v })} />
        </>
      );
      break;
    }
  }
  return (
    <div className="options-row" aria-label={`${TOOLS.find((t) => t.id === tool)?.labelKo} 옵션`}>
      <span className="sr-only">{TOOL_HINT[tool]}</span>
      {body}
    </div>
  );
}

export function Toolbar(props: {
  tool: ToolId;
  setTool: (t: ToolId) => void;
  options: ToolOptions;
  setOptions: (o: ToolOptions) => void;
  canUndo: boolean;
  onUndo: () => void;
  extra?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className="toolbar">
      <ToolOptionsRow tool={props.tool} options={props.options} setOptions={props.setOptions} />
      <div className="tools-row" role="toolbar" aria-label="포장 도구">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            className="tool-btn"
            aria-pressed={props.tool === t.id}
            title={TOOL_HINT[t.id]}
            disabled={props.disabled}
            onClick={() => props.setTool(t.id)}
          >
            <AssetImg src={assetUrl(t.icon)} alt="" />
            {t.labelKo}
          </button>
        ))}
        <button type="button" className="tool-btn" onClick={props.onUndo} disabled={!props.canUndo || props.disabled} data-silent aria-label="내 작업 되돌리기">
          <span aria-hidden="true" style={{ fontSize: 22, lineHeight: '30px' }}>
            ↶
          </span>
          되돌리기
        </button>
        {props.extra}
      </div>
    </div>
  );
}

export { TOOL_HINT, STICKER_LABEL };
