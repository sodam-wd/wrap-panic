// Host game settings (SETTINGS_OPTIONS; defaults locked in DEFAULT_SETTINGS).
import { SETTINGS_OPTIONS } from '@shared/constants';
import type { Settings, VersusType } from '@shared/types';
import { Segmented } from '../components';

export function SettingsForm({
  settings,
  onChange,
  disabled,
}: {
  settings: Settings;
  onChange: (p: Partial<Settings>) => void;
  disabled?: boolean;
}) {
  const m = settings.mode;
  const sim = m === 'versus' && settings.versusType === 'simultaneous';
  return (
    <div className="col" style={{ gap: 12 }}>
      {m === 'versus' && (
        <>
          <Segmented<VersusType>
            label="대결 방식"
            value={settings.versusType}
            options={['sequential', 'simultaneous']}
            format={(v) => (v === 'sequential' ? '순차 (한 팀씩)' : '동시 (심판 필요)')}
            onChange={(v) => onChange({ versusType: v })}
            disabled={disabled}
          />
          <p className="muted small">
            {sim
              ? '두 팀이 같은 물건으로 동시에 포장해요. 별도 심판이 1명 이상 필요하고, 참관자는 모두 심판이에요.'
              : '한 팀씩 차례로 포장하고 상대 팀은 관람해요.'}
          </p>
          <Segmented
            label="팀 인원"
            value={settings.teamSize}
            options={SETTINGS_OPTIONS.teamSize}
            format={(v) => `${v}:${v}`}
            onChange={(v) => onChange({ teamSize: v })}
            disabled={disabled}
          />
        </>
      )}
      {m === 'coop' && (
        <Segmented
          label="협동 인원"
          value={settings.coopSize}
          options={SETTINGS_OPTIONS.coopSize}
          format={(v) => `${v}명`}
          onChange={(v) => onChange({ coopSize: v })}
          disabled={disabled}
        />
      )}
      <Segmented
        label="작업 시간"
        value={settings.workSec}
        options={SETTINGS_OPTIONS.workSec}
        format={(v) => `${v}초`}
        onChange={(v) => onChange({ workSec: v })}
        disabled={disabled}
      />
      <Segmented
        label="물건 개수"
        value={settings.objectCount}
        options={SETTINGS_OPTIONS.objectCount}
        format={(v) => `${v}개`}
        onChange={(v) => onChange({ objectCount: v })}
        disabled={disabled}
      />
      {sim && (
        <>
          <Segmented
            label="심판 투표 시간"
            value={settings.voteSec}
            options={SETTINGS_OPTIONS.voteSec}
            format={(v) => `${v}초`}
            onChange={(v) => onChange({ voteSec: v })}
            disabled={disabled}
          />
          <Segmented
            label="최종 채점 시간"
            value={settings.judgeSec}
            options={SETTINGS_OPTIONS.judgeSec}
            format={(v) => `${v}초`}
            onChange={(v) => onChange({ judgeSec: v })}
            disabled={disabled}
          />
        </>
      )}
    </div>
  );
}
