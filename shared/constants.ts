// WRAP PANIC! shared constants.

export const GAME_TITLE = 'WRAP PANIC!';

/** UI palette. */
export const UI_COLORS = {
  cream: '#FFF8EB',
  beige: '#F0E9DD',
  charcoal: '#514D48',
  pink: '#E795A4', // team 0
  blue: '#A3BFE6', // team 1
  yellow: '#F0D38C',
  mint: '#A8D2BF',
  lavender: '#BEB0D9',
  peach: '#F2AE89',
  success: '#65A88A',
  warning: '#E9B94F',
  danger: '#DE625F',
  belt: '#A6B7C5',
} as const;

/** Team colors + non-color labels (never distinguish teams by color alone). */
export const TEAMS = [
  { index: 0, color: UI_COLORS.pink, labelKo: '핑크 팀', short: 'A' },
  { index: 1, color: UI_COLORS.blue, labelKo: '블루 팀', short: 'B' },
] as const;

/** 16 wrapping material colors (재료). Operations store the index. */
export const MATERIAL_COLORS = [
  '#F38B9D', '#F5BACD', '#EF8B7D', '#F4B084', '#F5D36D', '#F8E7AA', '#91C99D', '#A8DCCB',
  '#6AB9BC', '#91BCEB', '#668DD3', '#B4A1E0', '#D9B9E6', '#FFF8EB', '#B89A7C', '#514D48',
] as const;

export const PATTERNS = ['plain', 'stripe', 'dot', 'check', 'heart', 'star', 'flower', 'wave'] as const;
export type PatternId = (typeof PATTERNS)[number];

export const TAPE_TYPES = ['clear', 'color', 'masking', 'glitter'] as const;
export type TapeType = (typeof TAPE_TYPES)[number];

export const RIBBON_TYPES = ['band', 'butterfly', 'flower', 'curling'] as const;
export type RibbonType = (typeof RIBBON_TYPES)[number];

/** Pen widths (4 thickness levels) in normalized object units * 1000. */
export const PEN_WIDTHS = [6, 12, 22, 36] as const;

/** 12 approved stickers → asset filenames in /assets. */
export const STICKERS = [
  'gift', 'rainbow', 'cat', 'cherry', 'crown', 'moon', 'music', 'rabbit', 'sparkle', 'star', 'cloud', 'paw',
] as const;
export type StickerId = (typeof STICKERS)[number];

/** 6 tools, bottom toolbar order. Icon = asset filename (without .png). */
export const TOOLS = [
  { id: 'paper', icon: 'paper', labelKo: '포장지' },
  { id: 'scissors', icon: 'scissors', labelKo: '가위' },
  { id: 'tape', icon: 'tape', labelKo: '테이프' },
  { id: 'ribbon', icon: 'ribbon', labelKo: '리본' },
  { id: 'sticker', icon: 'sticker-pack', labelKo: '스티커' },
  { id: 'pen', icon: 'pen', labelKo: '펜' },
] as const;
export type ToolId = (typeof TOOLS)[number]['id'];

/** Settings options (설정). Defaults locked. */
export const SETTINGS_OPTIONS = {
  teamSize: [1, 2, 3, 4], // versus 1:1 ~ 4:4
  coopSize: [2, 3, 4],
  workSec: [15, 20, 30, 45, 60],
  objectCount: [5, 10, 15, 20],
  voteSec: [15, 30, 45, 60],
  judgeSec: [30, 60, 90, 120],
} as const;

export const DEFAULT_SETTINGS = {
  teamSize: 2,
  coopSize: 2,
  workSec: 30,
  objectCount: 10,
  voteSec: 30,
  judgeSec: 60,
} as const;

export const COUNTDOWN_SEC = 5;
export const TRANSFER_SEC = 2;
export const REVEAL_STEP_SEC = 3;
export const DISCONNECT_PAUSE_SEC = 30;
/** Abandoned rooms are purged after 24h. */
export const ROOM_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Limits validated on server and client. */
export const LIMITS = {
  nicknameMax: 12,
  penTextMax: 20,
  roomCodeLength: 6,
  maxOpsPerMessage: 40,
  maxOpsPerGift: 600,
  maxStrokePoints: 256,
  maxMessageBytes: 32 * 1024,
  maxPlayersPerRoom: 16,
  maxJudges: 8,
} as const;

/** Room code alphabet: no 0/O/1/I/L. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Local-only persisted preferences (설정만 로컬 저장). */
export const DEFAULT_PREFS = {
  bgm: true,
  sfx: true,
  vibration: true,
  volume: 0.7,
  graphics: 'auto' as 'auto' | 'low' | 'mid' | 'high',
};
export type Prefs = typeof DEFAULT_PREFS;

/** Share image sizes (결과 공유). */
export const SHARE_SIZES = {
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
} as const;
export type ShareRatio = keyof typeof SHARE_SIZES;
export type ShareKind = 'personal' | 'all' | 'team';

/** Confirm screen duration before rotate. */
export const CONFIRM_SEC = 5;
