// Terms of use and privacy policy: default drafts (the admin can rewrite them in 관리 → 설정),
// and the consent rule: members must agree to the current version before using the site.
import { config } from './config.ts';
import { getSettings } from './settings.ts';

/**
 * Placeholders filled in when shown: {{site}} {{operator}} {{contact}} {{trashDays}} {{logDays}}
 * {{failDays}} {{date}}. Formatting: "# " heading, "## " subheading, "- " list item.
 */
export const DEFAULT_TERMS = `# {{site}} 이용약관

## 1. 목적
이 약관은 {{operator}}(이하 "운영자")가 운영하는 {{site}}(이하 "서비스")를 이용하는 데 필요한 규칙을 정해요. 서비스는 운영자의 개인 NAS 에 있는 파일을 초대하거나 승인한 사람과 나누기 위한 비영리 공간이에요.

## 2. 가입과 승인
- 가입 신청은 이 약관과 개인정보 처리방침에 동의해야 할 수 있어요.
- 운영자가 승인해야 이용할 수 있고, 운영자는 이유를 밝히지 않고 승인하지 않을 수 있어요.
- 이용자가 볼 수 있는 폴더와 할 수 있는 일(보기, 내려받기, 올리기 등)은 운영자가 정해요.

## 3. 계정 관리
- 아이디와 비밀번호는 본인이 관리해요. 다른 사람에게 빌려주거나 함께 쓰면 안 돼요.
- 계정이 도용된 것 같으면 바로 운영자에게 알려 주세요.

## 4. 하지 말아야 할 일
- 불법 자료, 다른 사람의 저작권·초상권·개인정보를 침해하는 자료를 올리거나 공유하는 일
- 받은 자료를 운영자의 허락 없이 다른 곳에 퍼뜨리거나 팔거나 상업적으로 쓰는 일
- 공유 링크와 비밀번호를 허락받지 않은 사람에게 넘기는 일
- 서비스를 망가뜨리거나, 권한이 없는 곳에 접근하려 하거나, 자동 프로그램으로 대량으로 받아 가는 일

## 5. 올린 자료
- 이용자가 올린 자료의 책임은 올린 사람에게 있어요.
- 운영자는 이 약관이나 법을 어기는 자료를 알리지 않고 지우거나 공유를 막을 수 있어요.
- 지운 자료는 휴지통에 {{trashDays}}일 동안 있다가 완전히 지워져요.

## 6. 서비스의 변경과 중단
- 서비스는 개인 장비로 운영돼서 점검, 고장, 정전, 인터넷 문제로 예고 없이 멈출 수 있어요.
- 운영자는 서비스의 일부나 전부를 바꾸거나 끝낼 수 있어요.

## 7. 책임의 한계
- 운영자는 자료가 없어지거나 망가지지 않게 노력하지만, 이를 보장하지 않아요. 중요한 자료는 따로 보관해 주세요.
- 서비스는 무료로 제공돼요. 운영자의 고의나 중대한 잘못이 아니면, 서비스 이용으로 생긴 손해를 책임지지 않아요.

## 8. 이용 제한과 탈퇴
- 이 약관을 어기면 운영자는 이용을 제한하거나 계정을 지울 수 있어요.
- 이용자는 언제든 '내 정보 → 회원 탈퇴'로 계정을 지울 수 있어요.

## 9. 약관의 변경
약관을 바꾸면 서비스에서 알리고, 중요한 변경은 다음 로그인 때 다시 동의를 받아요. 동의하지 않으면 탈퇴할 수 있어요.

## 부칙
이 약관은 {{date}}부터 적용돼요.
`;

export const DEFAULT_PRIVACY = `# {{site}} 개인정보 처리방침

{{operator}}(이하 "운영자")는 {{site}}를 이용하는 분의 개인정보를 아래와 같이 처리해요.

## 1. 모으는 정보와 이유
- 아이디, 이름, 비밀번호: 회원 구분과 로그인. 비밀번호는 되돌릴 수 없게 암호화해서 저장해요.
- 초대 코드(쓴 경우): 누가 초대했는지 확인
- 접속 기록(IP 주소, 국가, 기기·브라우저 정보, 시각): 보안, 부정 이용 방지, 문제 해결
- 활동 기록(로그인, 열어 본·내려받은·올린·고친 파일, 검색어 등): 보안과 운영
- 이용자가 올린 파일: 서비스 제공

## 2. 보관 기간
- 계정 정보: 탈퇴하거나 운영자가 계정을 지울 때까지. 지우면 바로 없애요.
- 활동 기록: {{logDays}}일이 지나면 자동으로 지워요.
- 로그인 실패 기록: {{failDays}}일이 지나면 자동으로 지워요. IP 가 차단되면 운영자가 풀 때까지 그 IP 를 보관해요.
- 지운 파일: 휴지통에서 {{trashDays}}일 뒤 완전히 지워요.

## 3. 다른 곳에 맡기거나 보내는 정보
- Cloudflare(미국): 사이트 연결을 빠르고 안전하게 하려고, 접속할 때 오가는 정보(IP 주소 등)가 Cloudflare 를 거쳐요.
- Discord(미국): 운영자가 알림을 켜 두면, 활동 기록 중 일부(이름, 한 일, 파일 경로, IP, 국가, 기기)가 운영자의 Discord 채널로 보내져요.
- 이 밖에는 법에 따른 요청이 아니면 누구에게도 주지 않아요.

## 4. 쿠키
로그인을 유지하려고 꼭 필요한 쿠키만 써요. 광고나 추적용 쿠키는 쓰지 않아요.

## 5. 이용자의 권리
- 자기 정보와 활동 기록은 '내 정보'에서 볼 수 있어요.
- 이름과 비밀번호는 직접 바꿀 수 있고, '내 정보 → 회원 탈퇴'로 계정을 지울 수 있어요.
- 그 밖의 열람, 정정, 삭제, 처리 정지는 운영자에게 요청해 주세요.

## 6. 안전하게 지키는 방법
비밀번호 암호화, HTTPS 연결, 로그인 실패 차단, 접근 권한 관리, 접속·활동 기록 보관으로 정보를 지켜요.

## 7. 개인정보 보호책임자
- 이름: {{operator}}
- 연락처: {{contact}}

## 부칙
이 방침은 {{date}}부터 적용돼요.
`;

const today = () => new Date().toISOString().slice(0, 10);

/** The documents with placeholders filled in. */
export function legalDocs() {
  const s = getSettings();
  const fill = (text: string) =>
    text
      .replaceAll('{{site}}', config.siteName)
      .replaceAll('{{operator}}', s.legalOperator || '운영자')
      .replaceAll('{{contact}}', s.legalContact || '(운영자에게 직접 문의해 주세요)')
      .replaceAll('{{trashDays}}', String(s.trashDays))
      .replaceAll('{{logDays}}', '180')
      .replaceAll('{{failDays}}', String(Math.ceil(s.loginFailWindowMinutes / 1440)))
      .replaceAll('{{date}}', s.legalDate || today());
  return {
    terms: fill(s.legalTerms || DEFAULT_TERMS),
    privacy: fill(s.legalPrivacy || DEFAULT_PRIVACY),
    version: s.legalVersion,
    required: s.legalRequired,
    siteName: config.siteName,
  };
}
