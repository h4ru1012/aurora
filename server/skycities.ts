// Places the sky banner can follow (the admin picks one, or types latitude and longitude), and how a
// weather code turns into sky settings. No imports, so tests can load it without the database.
export const SKY_CITIES: Record<string, { name: string; lat: number; lon: number }> = {
  seoul: { name: '서울', lat: 37.5665, lon: 126.978 },
  busan: { name: '부산', lat: 35.1796, lon: 129.0756 },
  daegu: { name: '대구', lat: 35.8714, lon: 128.6014 },
  incheon: { name: '인천', lat: 37.4563, lon: 126.7052 },
  gwangju: { name: '광주', lat: 35.1595, lon: 126.8526 },
  daejeon: { name: '대전', lat: 36.3504, lon: 127.3845 },
  ulsan: { name: '울산', lat: 35.5384, lon: 129.3114 },
  sejong: { name: '세종', lat: 36.48, lon: 127.289 },
  suwon: { name: '수원', lat: 37.2636, lon: 127.0286 },
  chuncheon: { name: '춘천', lat: 37.8813, lon: 127.7298 },
  cheongju: { name: '청주', lat: 36.6424, lon: 127.489 },
  jeonju: { name: '전주', lat: 35.8242, lon: 127.148 },
  pohang: { name: '포항', lat: 36.019, lon: 129.3435 },
  changwon: { name: '창원', lat: 35.2281, lon: 128.6811 },
  gangneung: { name: '강릉', lat: 37.7519, lon: 128.8761 },
  jeju: { name: '제주', lat: 33.4996, lon: 126.5312 },
};

/** WMO weather code (+ cloud cover %) → what the sky shows. */
export function weatherFromCode(code: number, cover?: number | null): { cloud: number; rain: number; snow: number; fog: number; name: string } {
  const c = Math.max(0, Math.min(1, (typeof cover === 'number' && Number.isFinite(cover) ? cover : 50) / 100));
  if (code === 45 || code === 48) return { cloud: Math.max(c, 0.5), rain: 0, snow: 0, fog: 1, name: '안개' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { cloud: Math.max(c, 0.9), rain: 0, snow: 1, fog: 0.15, name: '눈' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95)
    return { cloud: Math.max(c, 0.9), rain: 1, snow: 0, fog: 0.2, name: code >= 95 ? '뇌우' : '비' };
  return { cloud: c, rain: 0, snow: 0, fog: 0, name: c < 0.25 ? '맑음' : c < 0.7 ? '구름 조금' : '흐림' };
}
