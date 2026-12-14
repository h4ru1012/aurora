// The words on the app's sky banner: a greeting and a short note, picked from many by the time of day, the
// weather, the temperature, the day of the week and a few special days. The pick stays the same within an hour
// (so it never flickers while the page is open) and changes as the hour turns.

export interface GreetingInput {
  name: string;
  month: number;
  day: number;
  /** 0 = Sunday. */
  weekday: number;
  hour: number;
  weather?: { cloud: number; rain: number; snow: number; fog: number; name: string; temp: number | null } | null;
}

/** A small stable hash, so the same hour always picks the same line. */
function pick<T>(list: T[], seed: string): T {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return list[(h >>> 0) % list.length];
}

/** The big greeting line. {n} is the member's name. */
export function greetingLine(g: GreetingInput): string {
  const { hour: h, weekday: wd, month: m, day: d } = g;
  const w = g.weather;
  const lines: string[] = [];

  // Special days come first, when they are today.
  if (m === 1 && d === 1) lines.push('새해 복 많이 받으세요, {n}님', '새해 첫날이에요, {n}님');
  if (m === 12 && (d === 24 || d === 25)) lines.push('메리 크리스마스, {n}님', '따뜻한 크리스마스 보내세요');
  if (m === 12 && d === 31) lines.push('올해도 수고 많았어요, {n}님', '한 해의 마지막 날이에요');
  if (lines.length) return pick(lines, `${m}-${d}-${h}-${g.name}`).replace('{n}', g.name);

  // By the time of day.
  if (h < 5) lines.push('늦은 밤이에요, {n}님', '아직 안 주무셨어요?', '조용한 새벽이에요, {n}님', '별이 잘 보이는 시간이에요');
  else if (h < 9) lines.push('좋은 아침이에요, {n}님', '상쾌한 아침이에요', '오늘도 힘차게 시작해요', '아침 드셨어요, {n}님?');
  else if (h < 12) lines.push('좋은 오전이에요, {n}님', '오늘 하루 잘 풀리길 바라요', '반가워요, {n}님', '차 한잔 어때요?');
  else if (h < 14) lines.push('점심 맛있게 드셨어요?', '좋은 점심이에요, {n}님', '잠깐 쉬어 가요');
  else if (h < 17) lines.push('좋은 오후예요, {n}님', '오후도 힘내요, {n}님', '나른한 오후예요', '거의 다 왔어요');
  else if (h < 20) lines.push('오늘 하루도 수고했어요', '좋은 저녁이에요, {n}님', '저녁 맛있게 드세요', '하늘이 물드는 시간이에요');
  else lines.push('좋은 밤이에요, {n}님', '오늘도 고생 많았어요', '편안한 밤 보내세요', '푹 쉬어요, {n}님');

  // By the day of the week.
  if (wd === 1 && h < 14) lines.push('월요일도 화이팅이에요');
  if (wd === 5 && h >= 12) lines.push('불금이에요, {n}님', '이번 주도 수고했어요');
  if (wd === 0 || wd === 6) lines.push('즐거운 주말이에요, {n}님', '주말 잘 보내고 계세요?');

  // By the weather.
  if (w) {
    const night = h < 6 || h >= 19;
    if (w.name === '뇌우') lines.push('천둥이 쳐요, 조심하세요');
    else if (w.rain) lines.push('비 오는 날이에요, {n}님', '빗소리 좋은 날이에요');
    else if (w.snow) lines.push('눈이 와요, {n}님', '하얀 눈이 내려요');
    else if (w.fog) lines.push('안개가 자욱해요', '뿌연 하루예요, {n}님');
    else if (w.cloud < 0.25) lines.push(night ? '별이 잘 보이는 밤이에요' : '하늘이 맑아요, {n}님', night ? '맑은 밤이에요' : '날씨 참 좋아요');
    else if (w.cloud > 0.75) lines.push('조금 흐린 날이에요', '구름이 잔뜩 낀 날이에요');
    if (w.temp != null && w.temp <= -5) lines.push('많이 추워요, {n}님', '꽁꽁 언 날이에요');
    else if (w.temp != null && w.temp >= 30) lines.push('많이 더워요, {n}님', '더위 조심하세요');
  }
  return pick(lines, `${m}-${d}-${h}-${g.name}`).replace('{n}', g.name);
}

/** A short practical note about the weather (or none). */
export function weatherNote(g: GreetingInput): string {
  const w = g.weather;
  if (!w) return '';
  const seed = `${g.month}-${g.day}-${g.hour}`;
  if (w.name === '뇌우') return pick(['천둥 번개가 쳐요. 밖에 나갈 땐 조심하세요', '뇌우가 와요. 전자기기 충전은 잠시 쉬어도 좋아요'], seed);
  if (w.rain) return pick(['비가 와요. 우산 챙기세요', '빗길 미끄러워요. 조심하세요', '비가 와요. 따뜻한 차 한잔 어때요?'], seed);
  if (w.snow) return pick(['눈이 와요. 길이 미끄러우니 조심하세요', '눈이 와요. 따뜻하게 입으세요'], seed);
  if (w.fog) return pick(['안개가 짙어요. 운전 조심하세요', '앞이 잘 안 보여요. 천천히 다니세요'], seed);
  if (w.temp != null && w.temp <= -5) return pick(['많이 추워요. 따뜻하게 입으세요', '손이 시려요. 장갑 챙기세요'], seed);
  if (w.temp != null && w.temp >= 30) return pick(['더워요. 물 자주 드세요', '햇볕이 강해요. 그늘에서 쉬어 가세요'], seed);
  return '';
}
