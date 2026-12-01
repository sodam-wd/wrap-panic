// 24 gift objects and scoring criteria.

export type DifficultyLevel = 1 | 2 | 3 | 4;

export const OBJECTS = [
  { id: 'giftbox', level: 1, nameKo: '선물 상자' },
  { id: 'book', level: 1, nameKo: '책' },
  { id: 'chocolate', level: 1, nameKo: '초콜릿' },
  { id: 'cookietin', level: 1, nameKo: '쿠키 틴' },
  { id: 'smartphone', level: 1, nameKo: '스마트폰' },
  { id: 'dice', level: 1, nameKo: '주사위' },
  { id: 'mug', level: 2, nameKo: '머그' },
  { id: 'bottle', level: 2, nameKo: '물병' },
  { id: 'watermelon', level: 2, nameKo: '수박' },
  { id: 'soccerball', level: 2, nameKo: '축구공' },
  { id: 'teddybear', level: 2, nameKo: '곰인형' },
  { id: 'umbrella', level: 2, nameKo: '우산' },
  { id: 'cactus', level: 3, nameKo: '선인장' },
  { id: 'broccoli', level: 3, nameKo: '브로콜리' },
  { id: 'guitar', level: 3, nameKo: '기타' },
  { id: 'sneaker', level: 3, nameKo: '운동화' },
  { id: 'kettle', level: 3, nameKo: '주전자' },
  { id: 'chair', level: 3, nameKo: '의자' },
  { id: 'toilet', level: 4, nameKo: '변기' },
  { id: 'flamingo', level: 4, nameKo: '플라밍고 튜브' },
  { id: 'octopus', level: 4, nameKo: '문어' },
  { id: 'fridge', level: 4, nameKo: '냉장고' },
  { id: 'banana', level: 4, nameKo: '바나나' },
  { id: 'fryingpan', level: 4, nameKo: '프라이팬' },
] as const satisfies readonly { id: string; level: DifficultyLevel; nameKo: string }[];

export type ObjectType = (typeof OBJECTS)[number]['id'];
export const OBJECT_IDS: readonly ObjectType[] = OBJECTS.map((o) => o.id);

/** Difficulty weights per level in percent (15/25/30/30). */
export const DIFFICULTY_WEIGHTS: Record<DifficultyLevel, number> = { 1: 15, 2: 25, 3: 30, 4: 30 };

export function objectLevel(id: ObjectType): DifficultyLevel {
  return OBJECTS.find((o) => o.id === id)!.level;
}
export function objectName(id: ObjectType): string {
  return OBJECTS.find((o) => o.id === id)?.nameKo ?? id;
}

/** 12 automatic criteria (3 chosen per game, secret until reveal). */
export const AUTO_CRITERIA = [
  { id: 'tight', nameKo: '빈틈없이 꽁꽁', descKo: '포장지가 물건을 얼마나 빈틈없이 덮었는지' },
  { id: 'rainbow', nameKo: '무지개 포장왕', descKo: '보이는 색이 얼마나 다양한지' },
  { id: 'pattern', nameKo: '패턴 수집가', descKo: '서로 다른 무늬를 얼마나 썼는지' },
  { id: 'ribbonRich', nameKo: '리본 부자', descKo: '리본을 얼마나 달았는지' },
  { id: 'tapeMaster', nameKo: '테이프 마스터', descKo: '테이프를 얼마나 붙였는지' },
  { id: 'stickerParty', nameKo: '스티커 파티', descKo: '스티커를 얼마나 붙였는지' },
  { id: 'minimal', nameKo: '미니멀리스트', descKo: '적은 재료로 많이 덮었는지' },
  { id: 'allround', nameKo: '만능 포장왕', descKo: '여섯 도구를 골고루 썼는지' },
  { id: 'thrifty', nameKo: '알뜰 포장왕', descKo: '재료를 낭비 없이 썼는지' },
  { id: 'together', nameKo: '함께 만든 선물', descKo: '팀원 모두가 고르게 참여했는지' },
  { id: 'doodle', nameKo: '낙서 천재', descKo: '펜 낙서를 알맞게 했는지' },
  { id: 'layers', nameKo: '겹겹이 포장왕', descKo: '포장을 몇 겹으로 쌓았는지' },
] as const;
export type AutoCriterionId = (typeof AUTO_CRITERIA)[number]['id'];

/** Fixed judge criteria, each 0–100 per team (simultaneous versus only). */
export const JUDGE_CRITERIA = [
  { id: 'cooperation', nameKo: '협동성', descKo: '팀원이 서로의 작업을 이어받아 살렸는지' },
  { id: 'completeness', nameKo: '완성도', descKo: '선물이 깔끔하게 완성되었는지' },
  { id: 'artistry', nameKo: '예술성', descKo: '보기에 아름답고 재치 있는지' },
] as const;
export type JudgeCriterionId = (typeof JUDGE_CRITERIA)[number]['id'];

export function criterionName(id: AutoCriterionId | JudgeCriterionId): string {
  return (
    AUTO_CRITERIA.find((c) => c.id === id)?.nameKo ?? JUDGE_CRITERIA.find((c) => c.id === id)?.nameKo ?? id
  );
}
