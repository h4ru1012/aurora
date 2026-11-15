# Aurora 진행 상황 (옛 이름 Alpha)

웹 NAS(WebFTP v2 계획, `E:\claude\webftp\HANDOFF.md`) + CDN 을 한 프로젝트로. 이름은 Aurora (2026-11-14 결정). 내부 이름(쿠키·DB·.aurora 폴더)도 전부 aurora 로 바꿨고, 옛 alpha 데이터는 첫 실행 때 자동으로 옮겨져요.

## 스택
- 서버: Node 24+ (TypeScript 그대로 실행), Fastify 5, node:sqlite, sharp, exifr, yazl, ffmpeg/ffprobe(썸네일·영상 정보)
- 화면: React 19 + Vite 8 + Tailwind 4 + shadcn 스타일 컴포넌트(radix-ui) + Lucide, react-query, react-router 7
- 패키지는 모두 최신 (@types/node 26: Node 26 이 LTS)
- 디자인: WebFTP 유리(glass) 다크. 색은 전부 `web/src/index.css` 의 CSS 변수라 테마 교체 가능

## 실행 (로컬)
```
npm install
npm run build        # 화면 빌드 → web/dist
npm start            # .env 의 PORT (지금 3100), 첫 관리자는 설정 마법사(/setup)에서 만듦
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

- 권한 세부화: 회원마다 폴더별로 목록 보기·열어 보기·내려받기·한꺼번에 받기(zip)·올리기·수정·삭제·공유 링크 + '수정·삭제는 내가 올린 것만'. 빠른 선택(보기만/내려받기까지/올리기까지/모두). 서버 모든 기능에서 검사, 화면은 권한 있는 버튼만 표시, 파일 주인 기록(file_owners). 회원도 권한 있으면 올리기·수정·삭제·공유 가능(휴지통은 관리자만). 테스트 13개

- 그룹(회원 관리 → 그룹 탭: 폴더 권한 + 회원, 여러 그룹이면 합쳐짐, 개인 설정이 우선, 초대 코드로 그룹 지정), 하위 폴더 권한(안쪽이 우선, '숨기기'), 회원별 하루 다운로드 제한·업로드 할당량, 폴더별 용량 제한(관리 → 설정), 내 정보에 사용량·내 활동 기록. 회원 id 재사용 막음(삭제된 회원 기록이 새 회원에게 붙던 문제). Docker TZ=Asia/Seoul. 테스트 16개
- 속도 제한: 관리 → 설정에 기본값(회원 다운로드/업로드, 공유 방문자 IP 마다), 회원별로 기본값/제한 없음/직접. 동시에 여러 개도 합쳐서 그 속도, 관리자 제외, 미리보기·재생은 기본 제외. 테스트 17개
- 아직 안 한 것: 권한 만료일(사용자가 빼자고 함)
- 이용약관·개인정보 처리방침: 기본 초안(관리 → 설정에서 수정, 운영자·연락처 칸), /terms /privacy 공개 페이지, 가입 시 동의 필수(버전·시각 기록), 동의 안 한 회원은 로그인하면 동의 화면(서버도 차단, 관리자 제외), '다시 동의 받기'로 버전 올림, 내 정보에서 회원 탈퇴. 테스트 18개

- 이메일 인증: 가입 화면에서 8자리 코드(10분, 5번 틀리면 새 코드), 인증해야 관리자 승인 가능, 이메일 없는 기존 회원은 로그인하면 등록, 내 정보에서 이메일 변경. 메일은 SMTP(MailPlus) 환경 변수(SMTP_HOST/PORT/USER/PASS, MAIL_FROM, SMTP_TLS_NAME). 관리 → 설정에서 켜기·테스트 메일. 테스트 19개
- 이름 aurora(소문자)로 전부 변경: 화면·패키지·문서·쿠키·DB(aurora.db, 옛 alpha.db 자동 이전)·.aurora 폴더(.alpha 자동 이전)·localStorage. GitHub 저장소(h4ru1012/aurora)·PC 폴더(`E:\claude\aurora`)도 끝
- NAS 를 aurora 로 옮김 (2026-11-14): Container Manager 프로젝트 `aurora`, `/volume1/docker/aurora`, 이미지 `ghcr.io/h4ru1012/aurora:latest`. 메일(MailPlus SMTP) 환경 변수도 넣었고 운영에서 이메일 인증이 켜져서 잘 됨
- 2026-11-14 밤: 초대 코드 모양 `XXXX-XXXX-XXXX-XXXX`(대문자·숫자 랜덤, 옛 코드도 그대로 쓸 수 있음). 이메일 인증은 스위치를 없애고 메일 서버가 연결돼 있으면 항상 켜짐(`emailVerification` 설정은 메일 캡처 모드=테스트·로컬에서만 끌 수 있음). 메일 디자인을 사이트처럼 다크로(`server/mail.ts` 의 shell). 가입 화면·코드 입력 화면에 스팸함 확인 안내
- 아이콘 통일: 파비콘을 로고와 같은 그래디언트로(옛 보라→청록 없앰), 폰 홈 화면용 `apple-touch-icon.png`, 메일 머리에 로고(`icon-192.png`, PUBLIC_URL 에서 불러옴). PNG 는 `web/public/favicon.svg` 를 sharp 로 뽑은 것이라 svg 를 바꾸면 다시 뽑기
- 메뉴 이름 "내 NAS" → "스토리지". 회원 관리를 관리 페이지로 합침: 관리 페이지 주소는 `/admin`(옛 `/manage` 는 그쪽으로 넘어감), 탭이 개요·회원·설정·접속 기기·활동 기록(`/admin?tab=members`, 탭이 주소에 남음), 회원 탭 안에 회원 목록·그룹·초대 코드, 사이드바 "회원 관리" 없애고 승인 대기 숫자는 "관리"에 표시
- 업로드 속도 조사 (2026-11-15): ftp.h4ru.xyz(Cloudflare 경유)로 올리면 실제 약 1MB/s 였음. Cloudflare 무료 요금제가 이 사이트를 홍콩(HKG, 왕복 167ms)으로 보내는데, 라즈베리파이 nginx 가 `proxy_request_buffering off` + HTTP/2 일 때 조각을 받는 창이 `client_body_buffer_size`(기본 16k)만큼이라 먼 거리에서 막힌 것. **파이 nginx 의 ftp.h4ru.xyz server 블록에 `client_body_buffer_size 8m;` 을 넣어서 약 5MB/s 로 올라감**(`client_max_body_size` 는 64m, 조각 16MB 보다 커야 함). 재는 법: 화면 속도는 브라우저→Cloudflare 속도라 못 믿음, 파이의 `/var/log/nginx/access.log` 에서 `PUT /api/uploads` 200 줄의 시각 간격으로 계산(조각 3개=48MB 한 묶음, 로그는 조금 늦게 써짐). NAS 직접(:3100) 100MB/s, 파이 직접(hosts 로 192.168.219.199) 50~100MB/s. 집 PC 는 hosts 로 해결. 회색 구름(DNS만)·유료 요금제는 사용자가 안 하기로 함. 그 뒤 NAS 의 `UPLOAD_PARALLEL` 을 3→6 으로 올리니 약 11MB/s(당시 집 회선이 통신사 제한으로 100Mbps 라 사실상 회선 한계). 운영은 6 으로 둠. 코드의 최대값은 16 으로 올려 둠(회선 제한이 풀린 뒤 더 올려 볼 수 있음). 내려받기는 Cloudflare 경유 2~7MB/s, 아직 손 안 댐(파이 BBR 시험 후보)
- **ftp.h4ru.xyz 를 Cloudflare DNS 전용(회색 구름)으로 바꿈 (2026-11-15, 사용자 결정)**: 이제 Cloudflare 를 안 거치고 집 IP → 공유기 443 → 라즈베리파이 nginx(Let's Encrypt 인증서) → NAS. 홍콩 경유가 없어져서 위의 업로드 속도 문제는 사라짐. 달라진 점: 활동 기록에 국가가 안 찍힘(국가는 Cloudflare 헤더), Cloudflare 100MB 제한·공격 차단 없음. 앱은 요청이 Cloudflare 대역에서 올 때만 cf-connecting-ip 를 믿어서(`server/audit.ts`) 직접 접속에서도 IP 를 속일 수 없음. 집 IP 는 rustdesk.h4ru.xyz 로 이미 공개돼 있었음. 집 안에서는 공유기가 바깥 주소로 되돌아오기를 안 해 줘서 hosts 에 `192.168.219.199 ftp.h4ru.xyz` 필요. 밖(폰 데이터)에서 열리는 것 확인함
- 환경 변수 정리: `ADMIN_USERNAME`/`ADMIN_PASSWORD`(첫 관리자는 설정 마법사로만), `SITE_NAME`·`TRASH_DAYS`·`CDN_FOLDER`·`MAX_UPLOAD_SIZE`(관리 → 설정 값이 어차피 우선이었음)를 없앰. 테스트는 마법사 API 로 관리자를 만듦

## 남은 것 (순서대로)
5. vidhost 영상 기능(HLS 변환, 임베드) 을 CDN 쪽으로 합치기 — 나중에

## 정할 것 (사용자)
- (정해짐) 프로젝트 이름은 aurora. 사이트 이름은 관리 → 설정에서 따로 바꿀 수 있음
- CDN 을 별도 도메인으로 뺄지 (예: cdn.h4ru.xyz 를 DNS-only 로 → 큰 파일이 Cloudflare 100MB·캐시 정책을 안 거침, CDN_URL 설정)
- 디자인: 지금 유리 다크 (vidhost 같은 흑백도 CSS 변수만 바꾸면 됨)
- 화면 문구: texts/alpha-texts.csv 로 뽑아 둠 (441개)
