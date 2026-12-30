// How changed settings read in the activity log and Discord alerts: "휴지통 보관 기간(일): 30 → 60".
import { screensText } from './screens.ts';
import type { Settings } from './settings.ts';

export const SETTING_LABEL: Record<keyof Settings, string> = {
  siteName: '사이트 이름',
  signupOpen: '누구나 가입 신청',
  loginTitle: '로그인 화면 제목',
  loginNotice: '로그인 화면 안내',
  previewText: '링크 미리보기 설명',
  previewShareText: '공유 링크 미리보기 설명',
  trashDays: '휴지통 보관 기간(일)',
  cdnEnabled: 'CDN 쓰기',
  cdnFolder: 'CDN 공개 폴더',
  cdnDomain: 'CDN 주소',
  cdnSitePath: 'CDN 사이트 주소로도 열기',
  maxUploadGB: '업로드 최대 크기(GB)',
  shareDefaultDays: '공유 링크 기본 기간(일)',
  loginMaxFailures: '로그인 실패 차단 횟수',
  loginFailWindowMinutes: '로그인 실패 차단 시간(분)',
  blockLan: 'LAN 도 차단',
  blockWholeSite: '차단되면 사이트 전체 막기',
  discordWebhook: '웹훅 주소',
  discordEvents: '알림 보낼 일',
  folderQuotas: '폴더별 최대 용량',
  speedDownloadMBps: '내려받기 속도(MB/s)',
  speedUploadMBps: '올리기 속도(MB/s)',
  speedShareMBps: '공유 링크 속도(MB/s)',
  speedLimitViewing: '열어 보기·재생에도 속도 제한',
  legalTerms: '이용약관',
  legalPrivacy: '개인정보 처리방침',
  legalOperator: '운영자',
  legalContact: '연락처',
  legalDate: '시행일',
  legalVersion: '약관 버전',
  legalRequired: '동의 받기',
  emailVerification: '이메일 인증',
  discordLinkRequired: '회원 디스코드 연결 받기',
  updateCheck: '새 버전 알림',
  webdav: '드라이브 연결',
  hiddenScreens: '화면 권한(모든 회원)',
  backupKeep: '자동 백업 남길 개수',
  diskAlertPercent: '디스크 알림(%)',
  skyCity: '하늘 배너 위치',
  skyName: '하늘 배너 위치 이름',
  skyLat: '하늘 위도',
  skyLon: '하늘 경도',
  skyTz: '하늘 시간대',
  skyWeather: '하늘 배너 날씨 반영',
  skyViewer: '하늘 배너 보는 사람 위치 따라가기',
};
/** The same names as the check boxes in 관리 → 설정. */
export const GROUP_LABEL: Record<string, string> = {
  server: '사이트 켜짐·꺼짐', visit: '사이트 접속', login: '로그인·로그아웃', fail: '로그인 실패', block: 'IP 차단', signup: '가입 신청', read: '읽기', write: '편집', share: '공유', cdn: 'CDN', admin: '관리',
};

function show(k: keyof Settings, v: unknown): string {
  if (typeof v === 'boolean') return v ? '켬' : '끔';
  if (k === 'discordEvents') return (v as string[]).map((g) => GROUP_LABEL[g] ?? g).join(', ') || '없음';
  if (k === 'hiddenScreens') return screensText(v as string[]);
  if (k === 'folderQuotas') return Object.entries(v as Record<string, number>).map(([p, gb]) => `${p} ${gb}GB`).join(', ') || '없음';
  return v === '' ? '(비움)' : String(v).replace(/\s+/g, ' ').slice(0, 80);
}

export function settingChange(k: keyof Settings, before: unknown, after: unknown): string {
  // A webhook address is a password of sorts, and the legal texts are pages long: only that they changed.
  if (k === 'discordWebhook') return `${SETTING_LABEL[k]}: ${after ? (before ? '바꿈' : '넣음') : '지움'}`;
  if (k === 'legalTerms' || k === 'legalPrivacy') return `${SETTING_LABEL[k]}: 고침`;
  return `${SETTING_LABEL[k]}: ${show(k, before)} → ${show(k, after)}`;
}
