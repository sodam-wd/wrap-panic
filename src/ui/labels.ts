// Korean UI labels and message mapping (pure).
import { TEAMS } from '@shared/constants';
import type { ErrorCode } from '@shared/protocol';
import type { Mode, Phase, Settings } from '@shared/types';

export const MODE_LABEL: Record<Mode, string> = { single: '싱글', coop: '협동', versus: '대결', free: '자유 포장' };

export function modeLabel(s: Pick<Settings, 'mode' | 'versusType'>): string {
  if (s.mode !== 'versus') return MODE_LABEL[s.mode];
  return `대결 · ${s.versusType === 'simultaneous' ? '동시' : '순차'}`;
}

export function teamLabel(team: number | null | undefined): string {
  if (team == null) return '';
  const t = TEAMS[team] ?? TEAMS[0];
  return `${t.labelKo} ${t.short}`;
}

export const PHASE_LABEL: Record<Phase, string> = {
  lobby: '대기실',
  vote: '심판 투표',
  confirm: '확정',
  rotate: '화면 회전',
  countdown: '카운트다운',
  work: '포장 중',
  transfer: '이동 중',
  judge: '심판 채점',
  reveal: '결과',
};

const ERROR_TEXT: Partial<Record<ErrorCode | 'network' | 'no_server' | 'closed', string>> = {
  bad_message: '잘못된 요청이에요.',
  not_found: '방 코드를 찾을 수 없어요. 코드를 다시 확인해 주세요.',
  room_full: '자리가 가득 찼어요.',
  in_progress: '이미 게임이 진행 중이에요. 관람자로만 참가할 수 있어요.',
  not_host: '방장만 할 수 있어요.',
  bad_phase: '지금은 할 수 없는 동작이에요.',
  forbidden: '권한이 없는 동작이에요.',
  invalid: '허용되지 않는 값이에요.',
  rate_limited: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.',
  not_ready: '모두 준비하고 팀 인원이 맞아야 시작할 수 있어요. 동시 대결은 심판이 1명 이상 필요해요.',
  server_error: '서버 오류가 발생했어요. 잠시 후 다시 시도해 주세요.',
};

/** Prefer Korean text for known codes; server messages may be English diagnostics. */
export function errorText(code: string, message?: string): string {
  const k = ERROR_TEXT[code as ErrorCode];
  if (code === 'network' || code === 'no_server' || code === 'closed') return message || '연결 문제가 발생했어요.';
  return k ?? message ?? '문제가 발생했어요.';
}

export function formatClock(sec: number | null): string {
  if (sec == null) return '∞';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : String(s);
}
