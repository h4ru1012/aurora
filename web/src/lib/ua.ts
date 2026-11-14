// Short, human device names from a User-Agent ("Windows · Chrome", "iPhone · Safari").

export function describeUA(ua: string | null | undefined): string {
  if (!ua) return '알 수 없음';
  let os = '';
  if (/iPhone/.test(ua)) os = 'iPhone';
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua))) os = 'iPad';
  else if (/Android/.test(ua)) os = /Mobile/.test(ua) ? 'Android 폰' : 'Android 태블릿';
  else if (/Windows/.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'Mac';
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if (/Linux/.test(ua)) os = 'Linux';

  let app = '';
  if (/SamsungBrowser/.test(ua)) app = '삼성 인터넷';
  else if (/Whale/.test(ua)) app = '웨일';
  else if (/Edg\//.test(ua)) app = 'Edge';
  else if (/OPR\/|Opera/.test(ua)) app = 'Opera';
  else if (/Firefox|FxiOS/.test(ua)) app = 'Firefox';
  else if (/KAKAOTALK/i.test(ua)) app = '카카오톡';
  else if (/Discordbot/i.test(ua)) app = 'Discord 미리보기';
  else if (/Chrome|CriOS/.test(ua)) app = 'Chrome';
  else if (/Safari/.test(ua)) app = 'Safari';
  else if (/curl|wget|python|node|bot|spider|crawl/i.test(ua)) app = '프로그램·봇';

  const parts = [os, app].filter(Boolean);
  return parts.length ? parts.join(' · ') : ua.slice(0, 40);
}

const regions = (() => {
  try {
    return new Intl.DisplayNames(['ko'], { type: 'region' });
  } catch {
    return null;
  }
})();

/** "KR" → "대한민국". */
export function countryName(code: string | null | undefined): string | null {
  if (!code) return null;
  try {
    return regions?.of(code) ?? code;
  } catch {
    return code;
  }
}

const PRIVATE = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe[89ab])/i;
export const isLanIp = (ip: string | null | undefined) => !!ip && PRIVATE.test(ip);
