# Alpha 진행 상황

웹 NAS(WebFTP v2 계획, `E:\claude\webftp\HANDOFF.md`) + CDN 을 한 프로젝트로. 이름은 임시로 "Alpha".

## 스택
- 서버: Node 24+ (TypeScript 그대로 실행), Fastify 5, node:sqlite, sharp, exifr, yazl, ffmpeg/ffprobe(썸네일·영상 정보)
- 화면: React 19 + Vite 8 + Tailwind 4 + shadcn 스타일 컴포넌트(radix-ui) + Lucide, react-query, react-router 7
- 패키지는 모두 최신 (@types/node 26: Node 26 이 LTS)
- 디자인: WebFTP 유리(glass) 다크. 색은 전부 `web/src/index.css` 의 CSS 변수라 테마 교체 가능

## 실행 (로컬)
```
npm install
npm run build        # 화면 빌드 → web/dist
npm start            # .env 의 PORT (지금 3100), ADMIN_USERNAME/ADMIN_PASSWORD 로 첫 관리자 생성
npm run dev:server   # 서버 개발 모드 / npm run dev:web 화면 개발 모드(5173, /api 프록시는 PORT)
npm run typecheck
```
테스트 데이터: `data/files/` (사진, 영상, 문서, CDN 폴더)

## 끝난 것
- 서버 전부 (`server/`), 타입 검사 통과, curl 로 기본 동작 확인
  - auth: 로그인(상태 유지 30일/브라우저 세션), 가입 → 승인 대기, 초대 코드(승인 없이 + 폴더 자동 부여), 비밀번호/이름 변경, 실패 횟수 제한
  - admin: 회원 목록·승인·거절·권한·정지·삭제·폴더 권한·비번 재설정, 초대 코드, 통계, 활동 기록, 최상위 폴더 목록
  - fs: 목록, 전체 검색, 최근 파일, 파일(Range, 안전한 inline 타입), 썸네일(webp 캐시), 사진 EXIF/영상 정보, zip(일회용 토큰 → 스트리밍), 새 폴더·이름 변경·이동·휴지통(+복원/비우기, 30일 자동 삭제), 즐겨찾기, 저장 공간(종류별, 백그라운드 계산)
  - upload: vidhost 방식 이어 올리기 + 병렬 조각 (16MB, Cloudflare 100MB 제한 아래), 폴더 통째 업로드(sub 경로), 수정 날짜 유지
  - share: `/s/<id>` 링크 (1/7/30일/무기한, 비밀번호), 방문자용 목록·파일·썸네일·zip
  - cdn: `<FILES_ROOT>/CDN/*` → `/c/<경로>` 공개 (캐시 4시간, CORS *), `CDN_URL` 로 별도 도메인 가능
- 화면 (`web/src/`): UI 기본 컴포넌트, AppShell(사이드바·검색 Ctrl K·회원 메뉴·모바일 하단 바·서랍 메뉴), 업로드 패널, 미리보기(사진/영상/음악/PDF/텍스트, 이전·다음, 정보, 공유), 파일 목록/격자·정렬·선택 바·끌어 놓기, 로그인/가입, 회원 관리

- 화면 전부 완성: 공유 링크·휴지통·내 정보·방문자 화면(/s/:id)·라우터. typecheck/build 통과
- 브라우저 확인됨: 로그인 → 내 NAS 목록, 격자 + 썸네일, 사진 미리보기(썸네일 줄, 다음 버튼)

- `npm test` 7개 통과 (업로드 조각 순서 섞기, 폴더 작업·휴지통 복원, 가입 승인/초대 코드/회원 폴더 제한, 공유 링크 비번·탈출 차단, CDN 공개 범위, Range·HTML 을 텍스트로)
- 모바일(375px) 확인: 하단 바, 격자, 회원 관리
- Dockerfile(node 26 + ffmpeg), docker-compose.yml, .env.example

- 브라우저 확인 끝: 끌어 놓기 업로드(40MB 조각 업로드 포함), 비번 걸린 공유 링크 방문자 화면(하위 폴더·zip), 회원가입 → 승인 대기 → 관리자 승인(폴더 지정) → 회원은 그 폴더만 보임
- 로그인 화면: DSM 처럼 왼쪽 제목 / 오른쪽 로그인·회원가입, 탭 바꿔도 크기 고정

- 관리 페이지(/manage, 사이드바 '관리'): 개요(회원·기기·공유·휴지통 수, 최근 7일 업/다운로드 막대, 저장 공간, 서버 정보, ffmpeg 확인, 유지보수 버튼 5개), 설정(사이트 이름, 로그인 안내 문구, 가입 신청 열기/닫기, CDN 켜기/폴더, 업로드 최대 크기, 휴지통 기간, 공유 기본 기간 — DB 저장, 재시작 없이 적용), 접속 기기(목록, 하나씩/나 빼고 모두 로그아웃). 테스트 8개 통과

- 처음 설정 마법사(/setup): 관리자가 없으면 자동으로 열림. 설정이 끝날 때까지는 집 안 네트워크(이 PC·공유기·Tailscale)에서만 접속 가능, 프록시 헤더로 온 외부 접속도 차단 → 사이트 이름 → 관리자 계정 → 시작 폴더·가입 허용·CDN. 끝나면 바로 로그인. ADMIN_USERNAME/PASSWORD 는 이제 선택. 테스트 9개 통과

- **NAS 배포 완료 (2026-11-14)**: GitHub h4ru1012/alpha(비공개) → GHCR 이미지 → NAS Container Manager 프로젝트 alpha(/volume1/docker/alpha, 포트 3100, 파일 /volume2/ftp) → 파이 nginx ftp.h4ru.xyz → Cloudflare. 설치 마법사 완료, 사이트 이름 '하루의 FTP'. 업데이트: 프로젝트 → 작업 → 빌드

- 2026-11-14 저녁: 메인 컬러 #5A4FCF(로고·파일 아이콘 그래디언트), 로그인 화면 제목 설정, 탭 제목 = 사이트 이름, 초대 코드 복사 알림 수정, 가입은 초대 코드가 있어도 관리자 승인 필요(초대 코드는 가입 허용 + 폴더 미리 지정), 초대 코드 쓴 사람 기록, 자세한 활동 기록(관리 → 활동 기록: 로그인/실패/열기/내려받기/검색/편집/공유/관리, IP·국가(Cloudflare)·기기, 필터·검색·더 보기), 접속 기기에 IP·기기·마지막 활동. 테스트 10개

- 로그인 실패 차단: 같은 IP 가 526000분(약 1년) 안에 4번 이상 틀리면 관리자가 풀 때까지 차단 (DB 저장, LAN 은 기본 제외, 설정에서 횟수·기간·LAN·사이트 전체 차단 변경), 관리 → 접속 기기에 차단된 IP 목록·풀기. 디스코드 웹훅 알림(설정에서 주소·테스트·알림 종류). NAS 는 network_mode: host 로 바꿔야 진짜 IP 가 보임. 테스트 12개

## 남은 것 (순서대로)
5. vidhost 영상 기능(HLS 변환, 임베드) 을 CDN 쪽으로 합치기 — 나중에

## 정할 것 (사용자)
- 프로젝트 이름 (지금 'Alpha', 사이트 이름은 관리 → 설정에서 따로 바꿀 수 있음)
- CDN 을 별도 도메인으로 뺄지 (예: cdn.h4ru.xyz 를 DNS-only 로 → 큰 파일이 Cloudflare 100MB·캐시 정책을 안 거침, CDN_URL 설정)
- 디자인: 지금 유리 다크 (vidhost 같은 흑백도 CSS 변수만 바꾸면 됨)
- 화면 문구: texts/alpha-texts.csv 로 뽑아 둠 (441개)
