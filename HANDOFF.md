# aurora 인계 문서 (다른 계정/세션에서 이어서 하기)

> 마지막 정리: 2026-11-14. 이 파일과 `PROGRESS.md`(기능 목록)를 먼저 읽으세요.
> 사용자와는 **한국어로**, 쉬운 말로 이야기해요. 사용자는 "하루"(h4ru1012).

## 1. 프로젝트 한 줄
웹 NAS + CDN. 이름은 **aurora (전부 소문자)**. 예전 이름 alpha. PC 쪽은 다 바꿨고 NAS 만 남음.
- 코드: `E:\claude\aurora`
- GitHub: `h4ru1012/aurora` (비공개, 예전 `h4ru1012/alpha`). main 에 push 하면 GitHub Actions 가 타입 검사·테스트·Docker 이미지(`ghcr.io/h4ru1012/<저장소이름>:latest`)를 만들어요.
- 운영: https://ftp.h4ru.xyz (Cloudflare 는 DNS 전용(회색 구름), 2026-11-15 부터 프록시 안 씀 → 집 IP → 라즈베리파이 nginx 192.168.219.199 → NAS 192.168.219.200:3100)
- 스택: Node 24+(TypeScript 그대로 실행), Fastify 5, node:sqlite, sharp, ffmpeg, nodemailer / React 19, Vite 8, Tailwind 4, shadcn 스타일(radix-ui), Lucide, react-query, react-router 7. **패키지는 항상 최신**으로.

## 2. 지금 하던 일 (이어서 할 것, 순서대로)

### ① alpha → aurora 이름 바꾸기 — 끝 (2026-11-14)
- [x] 코드 안 이름 전부: 쿠키 `aurora_session`(옛 `alpha_session` 도 만료까지 읽음), DB `aurora.db`(첫 실행 때 `alpha.db` 를 자동으로 옮김), 파일 폴더 안 `.aurora`(옛 `.alpha` 자동으로 옮김), 공유 쿠키 `aurora_s_`, localStorage `aurora:*`(옛 값 자동 이전), 화면 기본 이름 `aurora`, 로그 `[aurora]`, docker-compose·deploy 문서
- [x] 테스트 19개 통과 (`npm test`)
- [x] 커밋·push (3c4375f)
- [x] GitHub 저장소 이름 → `h4ru1012/aurora`, remote 바꿈. 이미지 빌드 성공(56f67c1) → `ghcr.io/h4ru1012/aurora:latest` 있음. NAS 이전 가능
- [x] PC 폴더 이름: `E:\claude\aurora` 로 바꿈. 새 폴더에서 typecheck·테스트 19개 통과 확인 (2026-11-14)
- [x] 메모리 파일: `C:\Users\haru\.claude\projects\E--claude\memory\project_aurora.md` (+ `MEMORY.md` 한 줄)
- [x] NAS 옮기기: 사용자가 Container Manager 로 직접 함 (옛 프로젝트 삭제 → 폴더 이름 변경 → 새 프로젝트 `aurora`). 운영 사이트 정상

### ② 약관 새로 쓰기 — 사용자 답 기다리는 중
사용자가 다른 사이트(RailteyNAS)의 면책조항을 참고로 줬어요. **그대로 베끼지 말고** 우리 말로 새로 써요. 가져올 것 / 피할 것은 정리해서 사용자에게 이미 설명함:
- 가져올 것: 무단 대량 수집(덤프) 금지, 계정·세션 대여 금지(명의자 책임), 2차 배포·상업적 이용 금지(판매·유료 재업로드·수익형 단축 URL·유료 대행), 운영자가 정한 '제한 폴더', 저작권 책임은 이용자, 법에 따른 기록 제공
- 피할 것: "접속하면 동의 간주"(→ 체크박스 동의 유지), "개인정보 영구 보관"(→ 차단자 최소 정보만 기간 정해 보관), "사전 고지 없이 변경·이용자가 확인할 의무"(→ 바뀌면 재동의), 불필요한 사진·스크린샷 수집
- **사용자에게 물어본 7가지 (답 받으면 `server/legal.ts` 의 DEFAULT_TERMS / DEFAULT_PRIVACY 를 새로 쓰기)**:
  1. 어떤 자료를 공유하나 (네비 데이터, APK, 펌웨어, 매뉴얼, 사진·영상 등)
  2. 직접 만든 프로그램 배포하나 (→ 프로그램·생성물 조항)
  3. 더 엄격한 제한 폴더가 있나, 이름은
  4. 가입 때 이메일 말고 더 받을 정보 (디스코드 닉네임 등)
  5. 차단자 재가입 방지 정보 보관 기간 (추천 1년)
  6. 이용약관 + 개인정보 처리방침 2개 유지? (추천 유지)
  7. 말투 "~해요" vs "~합니다"
- 운영자 정보: 이름 **하루**, 연락처 **haru@h4ru.xyz** → 사용자가 관리 → 설정에서 넣기로 함 (DB 값이라 코드로 못 넣음)

### ③ 메일(MailPlus) 연결 — 끝 (2026-11-14)
사용자가 NAS compose 에 아래 값을 넣었고, 운영에서 이메일 인증(8자리 코드)이 잘 돼요(비밀번호는 NAS 에만):
```yaml
SMTP_HOST: 127.0.0.1
SMTP_PORT: "587"
SMTP_USER: noreply@h4ru.xyz
SMTP_PASS: (그 계정 비밀번호)
MAIL_FROM: noreply@h4ru.xyz
SMTP_TLS_NAME: h4ru.xyz
```
스위치는 없앴어요: 메일 서버가 연결돼 있으면 이메일 인증은 항상 켜져요(로컬은 `MAIL_CAPTURE_DIR` 일 때만 설정값 `emailVerification` 으로 끌 수 있음). 집 IP 라 Gmail 등에서 스팸/거부될 수 있음(SPF·DKIM 확인).

## 3. 이 세션에서 만든 것 (요약, 자세한 건 PROGRESS.md)
회원(가입→이메일 8자리 코드→관리자 승인, 초대 코드, 그룹), 폴더별 세부 권한(목록/열기/받기/zip/올리기/수정/삭제/공유 + 본인 것만, 하위 폴더·숨기기), 파일 탐색·미리보기·업로드(이어 올리기)·zip·휴지통, 공유 링크(기한·비번), CDN 공개 폴더, 관리 페이지(개요·설정·접속 기기·활동 기록), 자세한 활동 로그(IP·국가·기기, Cloudflare 진짜 IP), 디스코드 웹훅 알림, 로그인 실패 IP 차단(526000분 안에 4번, LAN 제외, DB 저장), 하루 다운로드·업로드 할당량·폴더 용량, 속도 제한(회원별, 공유 방문자 IP별), 설치 마법사(LAN 에서만), 이용약관·처리방침(동의 게이트, 재동의, 탈퇴), 메인 컬러 #5A4FCF.

## 4. NAS 쪽 (사용자가 직접 함 — 명령만 알려 주기)
- 지금: Container Manager 프로젝트 `aurora`, 폴더 `/volume1/docker/aurora` (volumes `./db:/data/db`), 이미지 `ghcr.io/h4ru1012/aurora:latest`(`pull_policy: always`), SMTP 환경 변수 있음, 파일 `/volume2/ftp`, `network_mode: host`, `PORT: "3100"`, `PUBLIC_URL: https://ftp.h4ru.xyz`, `TRUST_PROXY: 192.168.219.199`
- **문제 있었음**: Container Manager 가 `4c2e…_alpha` 같은 임시 이름 컨테이너로 꼬여서 중지가 안 됨 → SSH 로 정리해야 함. aurora 로 옮길 때는 GUI 만으로 잘 됐음.
- 업데이트: main 에 push → 이미지 빌드가 끝나면 Container Manager → 프로젝트 `aurora` → 작업 → 빌드.
- (지난 일, 참고용) **aurora 로 옮길 때 SSH 명령**. 실제로는 GUI 로 했음:
  ```bash
  ssh -p 2020 haru@192.168.219.200
  ```
  ```bash
  sudo docker ps -aq --filter name=alpha | xargs -r sudo docker rm -f
  sudo mv /volume1/docker/alpha /volume1/docker/aurora && cd /volume1/docker/aurora
  sudo sed -i 's#ghcr.io/h4ru1012/alpha#ghcr.io/h4ru1012/aurora#; s#container_name: alpha#container_name: aurora#; s#^  alpha:#  aurora:#' docker-compose.yml
  sudo docker compose -p aurora pull && sudo docker compose -p aurora up -d && sudo docker logs aurora --tail 20
  ```
  그다음 Container Manager 에 남은 옛 `alpha` 프로젝트는 지우고(데이터는 이미 옮김), 필요하면 `/volume1/docker/aurora` 로 프로젝트를 새로 만들면 GUI 에서도 보여요.
  `alpha.db` → `aurora.db`, `/volume2/ftp/.alpha` → `.aurora` 는 첫 실행 때 서버가 알아서 옮겨요.
- 라즈베리파이 nginx 는 안 바꿔도 돼요(포트 3100 그대로).
- 라즈베리파이 nginx(`/etc/nginx/sites-available/ftp.h4ru.xyz`, upstream 이름은 아직 alpha): `client_max_body_size 64m;` `client_body_buffer_size 8m;` (2026-11-15, Cloudflare 경유 업로드가 느려서 넣음. 자세한 건 PROGRESS.md 의 업로드 속도 조사). hosts 에 `192.168.219.199 ftp.h4ru.xyz` 를 넣으면 집 PC 는 Cloudflare 를 안 거침.

## 5. 작업 규칙 (중요)
- **비밀값을 채팅에 쓰지 않기.** 운영 비밀번호는 NAS 컨테이너 환경 변수에만. 로컬 테스트 관리자 계정의 아이디·비밀번호는 `.env`(gitignore) 에 메모로 남아 있어요(서버는 이제 그 값을 안 읽음). 사용자가 `.env` 를 읽어도 된다고 함(2026-11-18) — 로컬 화면 확인할 때 그 계정으로 로그인. 값은 채팅에 쓰지 않기.
- 운영 NAS·라즈베리파이 변경은 **사용자가 직접**. 우리는 명령만 정리해서 줌. 사용자는 Container Manager(GUI)를 좋아하지만 꼬이면 SSH.
- **이미지 빌드 전에 사용자에게 먼저 묻기 (2026-11-14 부터).** main 에 push 하면 이미지가 빌드되니까, 커밋은 로컬에 자유롭게 하되 **push 는 물어보고** 해요. 여러 변경은 모아서 한 번에. 커밋 끝에는 Co-Authored-By 줄.
- **이 PC(Windows)에서 sed/python 으로 파일을 고치면 줄바꿈(CRLF/LF)이 뒤집혀서 diff 가 수천 줄이 될 수 있어요.** 고친 뒤 `git diff --stat` 확인, 필요하면 파일마다 HEAD 의 줄바꿈으로 되돌리기. 한국어가 든 heredoc 은 Git Bash 에서 깨질 수 있어서, 긴 수정은 스크래치 폴더에 파이썬 파일로 써서 실행.
- 문장 끝 마침표, 화면 문구는 "~해요" 말투, 이모지 안 씀. 화면 문구 목록은 `texts/alpha-texts.csv`(gitignore, 다시 뽑으면 됨).
- 화면을 바꾸면 빌드(`npm run build`) 후 로컬 서버(3100)를 다시 켜고 브라우저로 확인.
- 작업 단위마다 커밋 + PROGRESS.md 갱신 (한도 때문에).

## 6. 로컬에서 돌리기
```bash
cd E:\claude\aurora
npm install
npm run typecheck && npm test   # 테스트 19개 (실제 서버를 띄워서 확인)
npm run build
npm start                 # .env 의 PORT=3100, 로컬 관리자 계정은 .env 참고
```
브라우저 미리보기: `E:\claude\.claude\launch.json` 의 `aurora` (npm --prefix aurora start, 메일 캡처 켜짐).
메일 없이 이메일 인증을 확인하려면 `MAIL_CAPTURE_DIR=data/mail` 을 붙여서 켜면 메일이 파일로 저장돼요.

## 7. 다른 계정에서 시작하는 법
1. Claude Code(데스크톱 앱 Code 탭이나 터미널 `claude`)를 **`E:\claude\aurora` 폴더**에서 연다.
2. 첫 메시지: **"HANDOFF.md 랑 PROGRESS.md 읽고 이어서 해줘"**
3. 이어받은 쪽은 2번의 체크 안 된 항목부터 진행.
