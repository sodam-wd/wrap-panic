// Settings (only these are persisted locally): BGM / SFX / vibration / volume / graphics.
import { canVibrate } from '../../audio/audio';
import { useNet } from '../../net/store';
import { BackBar, PortraitScreen, Segmented, Toggle } from '../components';

export function PrefsPanel() {
  const prefs = useNet((s) => s.prefs);
  const setPrefs = useNet((s) => s.setPrefs);
  const vib = canVibrate();
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="card col">
        <Toggle label="배경음악" checked={prefs.bgm} onChange={(v) => setPrefs({ bgm: v })} />
        <Toggle label="효과음" checked={prefs.sfx} onChange={(v) => setPrefs({ sfx: v })} />
        <Toggle
          label="진동"
          checked={prefs.vibration && vib}
          disabled={!vib}
          hint={vib ? undefined : '이 기기는 지원하지 않아요'}
          onChange={(v) => setPrefs({ vibration: v })}
        />
        <div className="field">
          <label htmlFor="pref-volume">
            전체 볼륨 <span className="num">{Math.round(prefs.volume * 100)}%</span>
          </label>
          <input
            id="pref-volume"
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(prefs.volume * 100)}
            onChange={(e) => setPrefs({ volume: Number(e.target.value) / 100 })}
          />
        </div>
      </div>
      <div className="card">
        <Segmented
          label="그래픽"
          value={prefs.graphics}
          options={['auto', 'low', 'mid', 'high'] as const}
          format={(v) => ({ auto: '자동', low: '낮음', mid: '중간', high: '높음' })[v]}
          onChange={(v) => setPrefs({ graphics: v })}
        />
      </div>
      <p className="muted small">설정만 이 기기에 저장돼요. 게임 결과는 저장하지 않아요.</p>
    </div>
  );
}

export function PrefsScreen({ onBack }: { onBack: () => void }) {
  return (
    <PortraitScreen label="설정">
      <BackBar title="설정" onBack={onBack} />
      <PrefsPanel />
    </PortraitScreen>
  );
}
