# aurora 인계 문서 (다른 계정/세션에서 이어서 하기)

> 마지막 정리: **2026-11-28**. 이 파일 → `PROGRESS.md`(기능 목록, 아래쪽이 최신) 순서로 읽으세요.
> 사용자는 "하루"(GitHub h4ru1012). **한국어, 쉬운 말, "~해요" 말투, 이모지 없음.**
> 사용자는 Remote Control(폰)로 볼 때가 많아요. 마지막 답장만 읽어도 알 수 있게 써요(무엇을 했고, 무엇을 확인 못 했고, 사용자가 뭘 해야 하는지).

## 0. 지금 바로 이어서 할 것 (2026-11-28 기준)

0. **0.3.3 까지 main 에 올렸고 이미지 빌드 성공, 사용자가 NAS 빌드까지 함 (2026-11-29). 설정 화면에서 디스코드 값 셋 다 '받음', 메일 테스트도 됨(사용자 확인).** Redirects 등록·약관 초기화+다시 동의 받기도 사용자가 함. 남은 것: 진짜 디스코드로 다른 계정 연결 시험.
   - **0.3.4 (로컬만, 안 올림)**: Container Manager 에 '경고'(주황)가 뜨던 원인 = Dockerfile HEALTHCHECK 가 3000 번 고정인데 운영은 PORT 3100(3000 은 vidhost). `process.env.PORT` 를 쓰게 고침, start-period 20s. 옛 명령은 3100 서버에 exit 1, 새 명령은 exit 0 확인(이 PC Docker Desktop 이 꺼져 있어 이미지로는 못 봄). NAS compose 는 `environment:` 에 `DISCORD_CLIENT_ID: ${DISCORD_CLIENT_ID}`, `DISCORD_CLIENT_SECRET: ${...}`, `SMTP_PASS: ${SMTP_PASS}` 로 바꾸고 값은 `.env`(같은 폴더, 비밀번호는 작은따옴표)로 옮김. NAS compose 에는 `env_file` 이 없어서 `.env` 는 `${}` 채우기에만 쓰임(그래서 처음에 안 됐음). 사용자가 채팅에 메일 비밀번호를 한 번 붙여 넣었음 → 바꾸라고 권함. 사용자: NAS `.env` 에 디스코드 값을 넣었는데 안 돼서 compose `environment:` 로 옮김(결과 모름). 0.3.3 의 설정 화면 패널로 어느 값이 들어왔는지 보게 할 것. 0.3.0 '가입할 때 디스코드 연결'(아래 2-1 끝) 포함. 0.2.2 까지는 main 에 올렸고 이미지 빌드 성공(2026-11-28). NAS 빌드·디스코드 앱 설정은 사용자 몫(6번). 올리고 빌드한 뒤 사용자가 관리 → 설정 → 약관에서 직접 고친 문구가 없는지 보고, '회원에게 다시 동의 받기'를 켜고 저장해야 회원에게 새 문구 동의를 받음. 사용자가 "올려"라고 하면 push. 올린 뒤 사용자가 할 일: 디스코드 개발자 페이지에서 앱 만들기 + NAS `.env` 에 `DISCORD_CLIENT_ID`/`DISCORD_CLIENT_SECRET` 넣고 빌드(6번 참고). 이 둘이 없으면 기능이 꺼져 있어서 아무도 막히지 않아요.
1. **0.1.10 까지 main 에 올렸고 이미지 빌드 성공 (2026-11-27, 3분 8초).** 사용자가 NAS 에서 빌드를 눌렀는지는 모름(디스코드 '사이트 켜짐' 버전이나 사이드바 'aurora 0.1.10' 으로 확인). 새로 안 올린 커밋이 있는지는 `git log --oneline origin/main..main` 으로 확인. `git log --oneline origin/main..main` 으로 확인.
   - 사용자에게 **"main 에 올려서 이미지 빌드할까요?"** 라고 물어본 상태예요. 답("올려")을 받기 전에는 push 하지 않기.
   - 올리면: `git push origin main` → `gh run list --limit 1 --repo h4ru1012/aurora` 로 run id 확인 → `gh run watch <id> --exit-status --repo h4ru1012/aurora` (약 2분) → 성공하면 사용자에게 "NAS Container Manager → 프로젝트 → aurora → 빌드" 안내.
   - 운영(ftp.h4ru.xyz)은 0.1.4 이미지까지 빌드돼 있어요. NAS 에서 빌드를 눌렀는지는 디스코드 '사이트 켜짐' 알림의 버전으로 알 수 있어요(사용자가 스크린샷을 보내 줌).
2. 운영에서 **실제 디스코드 알림은 아직 확인 못 했어요.** 사용자가 스크린샷을 보내면 아래 2번 규칙대로 나오는지 봐요.
3. 그 밖에 남은 큰 일: `PROGRESS.md` 아래쪽 "남은 것"·"정할 것" (vidhost 영상 기능 합치기, CDN 별도 도메인 등) — 사용자가 말할 때.

## 1. 프로젝트 한 줄
웹 NAS + CDN. 이름은 **aurora (전부 소문자)**. 예전 이름 alpha.
- 코드: `E:\claude\aurora` (git 저장소, 브랜치 main)
- GitHub: `h4ru1012/aurora` (비공개). main 에 push 하면 GitHub Actions 가 타입 검사·테스트·Docker 이미지(`ghcr.io/h4ru1012/aurora:latest`)를 만들어요.
- 운영: https://ftp.h4ru.xyz (Cloudflare 는 DNS 전용(회색 구름), 집 IP → 라즈베리파이 nginx 192.168.219.199 → NAS 192.168.219.200:3100)
- 스택: Node 24+(TypeScript 그대로 실행), Fastify 5, node:sqlite, sharp, ffmpeg, nodemailer / React 19, Vite, Tailwind 4, radix-ui, Lucide, react-query, react-router 7. **패키지는 항상 최신**으로.
- 버전: `package.json` 의 `version` (지금 **0.3.4**). `appVersion` in `server/config.ts` 가 읽어서 디스코드 '사이트 켜짐/꺼짐' 알림, 사이드바 서버 상태 아래(aurora 0.1.8), 관리 페이지에 보여 줘요.

## 2-1. 디스코드 연결 (0.2.0, 2026-11-28)
사용자 요청: "모든 사용자가 디스코드 계정을 연동하게 하고 싶어 그래야 무슨 일 있을때 연락하니까". 고른 것: 디스코드로 로그인해서 연결(OAuth2), 지금 회원 포함 꼭 해야 함. 처음엔 관리자 전부 제외였다가 0.2.1 에서 **최고관리자만 제외**(다른 관리자도 연결)로 바꿈(사용자: "최고관리자만 빼고 다 연결하게 해줘").
- 서버: `server/discord.ts` (설정 여부 `discordConfigured`, 막을지 `needsDiscord`, state 10분 1회용, 코드→계정 `fetchAccount`, scope 는 `identify` 만). 라우트는 `server/routes/auth.ts` 의 `GET /api/me/discord/start`(디스코드 로그인으로 302) 와 `GET /api/auth/discord/callback`(저장 후 `/me?discord=linked|cancelled|expired|taken|failed` 로 302).
- 막기: `requireUser` in `server/auth.ts` 에서 약관 → 이메일 → 디스코드 순서. 연결 전엔 `/api/me/discord`·`consent`·`withdraw` 만 됨(403 `discordRequired`). 관리 API(`requireAdmin`)도 같은 검사를 함(최고관리자가 아닌 관리자용).
- 저장: users 에 `discord_id`(겹치면 안 됨, unique), `discord_name`(@아이디), `discord_display`(표시 이름), `discord_linked_at`.
- 설정: 관리 → 설정 → 디스코드 → '회원 디스코드 연결 받기'(`discordLinkRequired`, 기본 켜짐). 환경 변수가 없으면 꺼진 것과 같음.
- 화면: `web/src/components/Discord.tsx` (`DiscordGate` 막는 화면, `DiscordRow` 내 정보 줄), 관리 → 회원 목록에 디스코드 계정(누르면 discord.com/users/<id> 프로필), 회원 메뉴 '디스코드 연결 끊기'(`DELETE /api/admin/users/:id/discord`, 다음에 들어올 때 다시 연결).
- 기록·알림: `discord-link`(디스코드 연결, 로그인 그룹), `member-discord`(디스코드 연결 끊음, 관리 그룹).
- 테스트: `test/discord.test.ts` 가 가짜 디스코드 서버(`DISCORD_API_URL`)로 전체 흐름 확인. 시험용 사이트에서도 막는 화면 → 실제 discord.com 로그인 화면까지 가는 것 → 가짜 디스코드로 돌아와 내 정보에 '연결됨' → 관리자 회원 목록·설정 스위치 확인(2026-11-28).
- 진짜 디스코드 앱으로는 아직 안 해 봄(사용자가 앱을 만들어야 함).
- **가입할 때 연결 (0.3.0, 2026-11-29)**. 사용자: "가입할때 이메일 연동하고 바로 디스코드 연결도 해야 신청 되게". 순서: 가입 양식 → 메일 코드 → 디스코드 연결 → 그제야 관리자가 승인 가능.
  - 가입 중엔 로그인 안 된 상태라, 메일 코드 확인(`/api/auth/verify`) 답에 `discordPass`(30분짜리 1회 통행권, 메모리) 를 줌. 메일 서버가 없으면 `/api/auth/signup` 답에 바로 줌. 중간에 닫고 나중에 오면 로그인 시 403 `discordUnlinked` + 새 `discordPass`.
  - `GET /api/auth/signup/discord?pass=…` → 같은 디스코드 로그인(state 에 signup 표시) → 콜백은 그 대기 계정에 저장하고 `/login?signup-discord=linked|cancelled|expired|taken|failed` 로 돌려보냄(로그인 화면 위에 안내 문구).
  - 승인(`PATCH status:'active'`)은 `signupNeedsDiscord` 면 400. 관리 → 승인 대기 목록에 '디스코드 연결됨/연결 전' 배지, 연결 전이면 승인 버튼 꺼짐. `publicUser.needsDiscord` 는 대기 계정이면 이 뜻.
  - 이미 있는 회원·다른 관리자는 그대로 다음 접속 때 막는 화면에서 연결.
- **검토 후 고친 것 (0.3.1, 2026-11-29)**: (1) 디스코드로 가는 브라우저에 1회용 쿠키(`aurora_discord`, path `/api/auth/discord`, 10분)를 주고 돌아올 때 맞춰 봄. 안 그러면 가입 중인 사람이 자기 반쯤 진행된 링크를 남에게 보내 그 사람 디스코드를 자기 계정에 붙일 수 있었음(가입 흐름엔 로그인 쿠키가 없어서). (2) 두 사람이 같은 디스코드 계정을 동시에 연결하면 500 대신 'taken'. (3) 다른 관리자의 디스코드 연결 끊기는 최고관리자만. 패키지 전부 최신(@fastify/static 11 메이저 포함, 페이지·js·css·없는 파일 404 직접 확인), `@types/react` 가 webkitdirectory 를 알게 돼서 AppShell 의 ts-expect-error 지움.
- **서버 전체 다시 검토 (0.3.2, 2026-11-29)**: main/util/serve/files/ops/fs·upload·share·cdn·setup·admin·auth 라우트와 email 을 다 읽음. 고친 것: (1) 이름 바꾸기에서 대소문자만 다른 다른 파일이 있으면(NAS 는 a.jpg 와 A.jpg 가 따로 있을 수 있음) 그 파일을 덮어쓰던 것 → 같은 파일(ino·dev 같음)일 때만 허용, 아니면 409. (2) `absPath` 가 아직 없는 경로는 글자만 봤던 것 → 가장 가까운 있는 폴더의 실제 위치(링크 따라감)도 파일 폴더 안인지 확인. (3) zip 이름 120자로 자름. 화면 코드는 위험한 HTML 넣기·새 창 링크 확인(문제 없음). - **디스코드 설정 확인 패널 (0.3.3)**: 관리 → 설정 → 디스코드에 '사이트가 컨테이너에서 받은 값'(DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET / PUBLIC_URL 각각 받음·못 받음, 값은 안 보냄)과 디스코드 앱 Redirects 에 넣을 주소(복사 버튼). `/api/admin/settings` 의 `discord`.
  그냥 둔 것: 관리자 회원 수정에서 뒤쪽 값이 틀려 되돌릴 때 앞쪽 변경의 디스코드 알림은 이미 나갈 수 있음(드묾).
  - 테스트: `test/discord.test.ts` 'signing up: e-mail, then Discord…'(메일 있는/없는 경우 둘 다). 시험용 사이트에서 가입 → 메일 코드 → 디스코드 단계 → discord.com → 가짜로 돌아와 초록 안내 → 승인 대기 목록 배지 확인.
- 약관·개인정보 처리방침 기본 문구(`server/legal.ts`, 0.2.2): 약관 제2조·제3조·제10조, 처리방침 제1조·제2조·제4조·제6조에 디스코드 계정 정보 추가. 김에 Cloudflare 문구도 지금 상태(DNS 전용)에 맞게 '경유를 켠 경우에 한하여'로 고침.

## 2. 최근 작업 (2026-11-19 ~ 20): 디스코드 알림·활동 기록 문구

사용자가 실제 디스코드 화면을 보면서 하나씩 요청했어요. 지금 최종 규칙:

| 상황 | 기록(action) | 보이는 이름 |
|---|---|---|
| 사이트 페이지를 엶 (같은 사람 30분에 한 번) | visit | 사이트 접속 |
| 페이지를 연 직후 그 페이지가 여는 폴더 (15초 안) | (남기지 않음, 접속 줄에 합침) | — |
| 스토리지 맨 위(`''`) 열기 | browse | **스토리지 접속** |
| 컨테이너 탭: 관리자는 `컨테이너` 목록, 회원은 자기 `컨테이너/<아이디>` | browse | **컨테이너 접속** |
| 관리자가 목록에서 자기 것이나 남의 `컨테이너/<아이디>` 열기 | browse | **컨테이너 열기** |
| 그 밖의 폴더 (스토리지 안, 컨테이너 안의 폴더) | browse | 폴더 열기 |
| 페이지가 이미 보여 주는 폴더를 저절로 다시 불러옴 (창 포커스 등) | (남기지 않음) | — |
| 같은 폴더로 다시 돌아옴 (몇 초 뒤라도) | browse | 매번 새 줄 (1초 안에 똑같은 요청 두 번만 하나로) |

- 폴더를 열 때마다 기록되는 방법(0.1.9): 화면은 폴더를 열 때마다 서버에 새로 물어봐요(`Files.tsx` 목록 `staleTime: 0`, `refetchOnMount: 'always'`). 연 뒤 첫 요청만 '열기'이고, 같은 폴더의 그다음 요청은 `refresh=1` 을 붙여 기록 안 함(`web/src/lib/refresh.ts`). 서버는 같은 사람·같은 폴더 1초 안 중복만 거름(`auditBrowse` in `server/audit.ts`).

- 이름 정하는 곳 두 군데(같은 규칙, 같이 고쳐야 함):
  - 디스코드: `placeLabel(path, admin)` in `server/notify.ts` (audit 때 `admin: u.role === 'admin'` 을 넘김, `server/audit.ts`)
  - 활동 기록 화면: `Row` in `web/src/components/ActivityLog.tsx` (`/api/admin/activity` 가 보내는 지금 역할 `role` 로 판단)
- 접속 + 첫 폴더 합치기: `visitOpens`·`lastBrowse` in `server/audit.ts`. 반대 순서(폴더 열기가 먼저)면 접속 줄이 앞의 browse 줄을 DB 에서 지우고, 큐에 남은 알림이 있으면 `retract`.
- "저절로 다시 불러오기" 표시: `web/src/lib/refresh.ts` 의 `useRefreshMark` → 같은 폴더를 연 지 3초 뒤의 요청에 `refresh=1` → 서버(`/api/fs/list`, `/api/s/:id`)가 기록 안 함. 원인: 새로고침하려고 창을 클릭하면 react-query 가 폴더를 다시 불러와서 '폴더 열기'가 먼저 생겼음.
- 디스코드 전송: 이제 **기다리지 않고 바로** 보냄(예전엔 2초 모음). 보내는 중에 생긴 알림은 다음 메시지에 같이, 429 면 Discord 가 말한 만큼 기다림(`flush`/`schedule` in `server/notify.ts`).
- 활동 기록 화면은 5초마다 새로고침(탭이 보일 때만).
- 0.1.6 에서 한 번 잘못 이해해서(컨테이너 안의 폴더까지 '컨테이너 열기') 되돌린 적 있어요(`8dc7e1d`). 사용자 말이 애매하면 **예시 경로로 다시 확인**하는 게 좋아요.

## 3. 작업 규칙 (중요, 사용자가 정한 것)
- **push = 이미지 빌드 → push 전에 반드시 물어보기.** 커밋은 로컬에 자유롭게, 작업 단위마다 커밋 + `PROGRESS.md` 갱신(한도 대비). 커밋 끝에 `Co-Authored-By:` 줄.
- **고칠 때마다 버전 올리기** (2026-11-19 부터): `npm version patch|minor|major --no-git-tag-version`. 버그 수정·문구 = patch, 새 기능 = minor, 크게 바뀜 = major. 같은 커밋에 넣고, 답장에 새 버전을 말해요. `PROGRESS.md` 의 "버전 규칙" 아래에 버전마다 한 줄.
- **비밀값을 채팅에 쓰지 않기.** 운영 비밀번호는 NAS 컨테이너 환경 변수에만.
- 운영 NAS·라즈베리파이 변경은 **사용자가 직접**. 우리는 명령·클릭 순서만 정리해서 줌.
- 확인 못 한 것은 확인 못 했다고 말하기. 사용자가 "확인할 거 다 확인해" 라고 하면 브라우저로 직접 확인(아래 5번).
- 멀티 에이전트 워크플로는 쓰지 않기.
- 화면 문구: 문장 끝 마침표, "~해요", 이모지 없음.

## 4. 이 PC(Windows)에서 주의할 것
- 줄바꿈: 일부 파일이 CRLF(`HANDOFF.md`, `PROGRESS.md` 등). 파이썬으로 고칠 때 `open(..., newline='')` 로 읽고 원래 줄바꿈을 지켜서 쓰기. 고친 뒤 `git diff --stat` 이 몇 줄인지 확인(수천 줄이면 줄바꿈이 뒤집힌 것).
- 한국어 heredoc 은 Git Bash 에서 대체로 되지만, 파이썬 안 문자열에 `\d`·`\/` 를 쓰면 경고가 나요(raw 문자열 `r"""..."""` 사용).
- `gh` 는 git 을 PATH 에서 못 찾을 때가 있어요 → `--repo h4ru1012/aurora` 를 붙이기.
- 파이썬에 `/c/Users/...` 같은 Git Bash 경로를 주면 못 찾아요 → `C:/Users/...` 로.
- launch.json 의 env 값에 `\f` 같은 역슬래시 경로를 쓰면 JSON 이스케이프로 깨져요 → 슬래시(`C:/...`) 사용.
- 브라우저 패널이 숨겨져 있으면 클릭·스크린샷 대신 JS 로 확인하는 게 편하고, 숨겨진 상태에서는 react-query 의 창 포커스 재요청이 안 일어나요.

## 5. 확인하는 법
```bash
cd E:\claude\aurora
npm run typecheck      # 서버 + 웹
npm test               # 23개 (test/api.test.ts 22 + setup.test.ts 1), 실제 서버를 띄워서 확인, 약 10초
npm run build          # 웹 화면 (web/dist). 테스트 일부는 web/dist/index.html 이 있어야 돌아요
```
- **로컬 화면 확인**: `E:\claude\.claude\launch.json` 의 `aurora`(포트 3100, 로컬 데이터 `data/`). 로컬 관리자 계정은 `.env` 에 메모돼 있는데, 2026-11-20 에 `.env` 읽기가 권한 확인에서 막혔어요.
- **막힐 때 쓴 방법 (빈 시험용 사이트)**: launch.json 에 설정을 하나 잠깐 추가 → 끝나면 지우기.
  ```json
  { "name": "aurora-check", "runtimeExecutable": "node",
    "runtimeArgs": ["--disable-warning=ExperimentalWarning", "aurora/server/main.ts"], "port": 3101,
    "env": { "PORT": "3101", "DATA_DIR": "<스크래치>/ck/data", "FILES_ROOT": "<스크래치>/ck/files", "MAIL_CAPTURE_DIR": "<스크래치>/ck/mail" } }
  ```
  - `POST /api/setup {username, name, password, folders:['사진'], signupOpen:true}` (localhost 라 됨) → `POST /api/auth/login` 으로 관리자 만들기. 비밀번호는 그때 랜덤으로 만들고 채팅에 안 씀.
  - 회원: `POST /api/auth/signup {username,name,password,agree:true,email}` → 메일 캡처 폴더의 json `text` 에 8자리 코드(가운데 공백) → `POST /api/auth/verify {username, code}` → 관리자로 `PATCH /api/admin/users/<id> {status:'active'}`, 폴더 권한은 `{folders:[{path:'사진',perms:['list','open']}]}`.
  - 폴더 만들기 `POST /api/fs/mkdir {path, name}`. 활동 기록 `GET /api/admin/activity?limit=100`.
  - 같은 사람·같은 폴더 '폴더 열기'는 1초 안 중복만 하나로 쳐요. 접속(visit)은 30분에 한 번.
- **디스코드 알림을 가짜로 확인**: `globalThis.fetch` 를 가로채는 짧은 스크립트로 `server/settings.ts` 의 `loadSettings`/`updateSettings({discordWebhook:'https://discord.com/api/webhooks/1/abc', discordEvents:[...]})` 후 `notify()` 호출 → 보낸 embed 제목·시간 확인. `DATA_DIR`·`FILES_ROOT` 를 스크래치 폴더로 주고 실행, import 경로는 `file:///E:/claude/aurora/server/...`.

## 6. NAS 쪽 (사용자가 직접 함 — 명령만 알려 주기)
- Container Manager 프로젝트 `aurora`, 폴더 `/volume1/docker/aurora` (volumes `./db:/data/db`), 이미지 `ghcr.io/h4ru1012/aurora:latest`(`pull_policy: always`), 파일 `/volume2/ftp`, `network_mode: host`, `PORT: "3100"`, `PUBLIC_URL: https://ftp.h4ru.xyz`, `TRUST_PROXY: 192.168.219.199`, `UPLOAD_PARALLEL: 6`, SMTP 환경 변수(MailPlus, noreply@h4ru.xyz, 비밀번호는 NAS 에만).
- 디스코드 연결 켜기(0.2.0 부터, 사용자가 직접):
  1. https://discord.com/developers/applications → New Application (이름은 사이트 이름 등).
  2. 왼쪽 OAuth2 → Client ID 복사, Client Secret 은 Reset Secret 눌러 복사(비밀값, 채팅에 쓰지 않기).
  3. 같은 화면 Redirects 에 `https://ftp.h4ru.xyz/api/auth/discord/callback` 추가 → Save Changes.
  4. NAS `/volume1/docker/aurora/.env` 에 `DISCORD_CLIENT_ID=…`, `DISCORD_CLIENT_SECRET=…` 두 줄 → 프로젝트 빌드.
- 업데이트: main 에 push → 이미지 빌드가 끝나면 Container Manager → 프로젝트 `aurora` → 빌드. 다시 켜지면 디스코드에 '사이트 꺼짐'(옛 버전) → '사이트 켜짐'(새 버전).
- Container Manager 가 꼬이면 SSH: `ssh -p 2020 haru@192.168.219.200` 후 `sudo docker ...`.
- 라즈베리파이 nginx(`/etc/nginx/sites-available/ftp.h4ru.xyz`): `client_max_body_size 64m;` `client_body_buffer_size 8m;`. 집 PC 는 hosts 에 `192.168.219.199 ftp.h4ru.xyz` 필요(공유기가 바깥 주소로 되돌아오기를 안 해 줌).

## 7. 예전 일 (참고)
- alpha → aurora 이름 바꾸기, NAS 이전: 끝 (2026-11-14).
- 메일(MailPlus) 연결: 끝. 메일 서버가 연결돼 있으면 이메일 인증(8자리 코드)은 항상 켜짐. 로컬은 `MAIL_CAPTURE_DIR` 일 때 파일로 저장.
- 약관: 2026-11-16~17 에 우리 말로 새로 쓰고 보강함(계정 대여 금지, 덤프 금지, 돈 받는 이용 금지 등, '제N조' 형식·'~한다' 문체, 시행일 옵션). 운영 반영은 관리 → 설정에서 '다시 동의 받기'. 운영자 이름·연락처는 사용자가 관리 → 설정에서 넣기로 함.
- 기능 전체 목록과 검토 기록은 `PROGRESS.md`.

## 8. 다른 계정에서 시작하는 법
1. Claude Code(데스크톱 앱 Code 탭이나 터미널 `claude`)를 **`E:\claude\aurora` 폴더**(또는 `E:\claude`)에서 연다.
2. 첫 메시지: **"aurora HANDOFF.md 랑 PROGRESS.md 읽고 이어서 해줘"**
3. 이어받은 쪽은 0번부터: 안 올린 커밋이 있으면 push 할지 사용자에게 먼저 묻기.
4. 메모리 폴더(`C:\Users\haru\.claude\projects\E--claude\memory\`)에도 aurora 규칙이 있어요(`project_aurora.md`, `feedback_aurora_ask_before_build.md`, `feedback_aurora_version_bump.md`). 같은 PC 의 다른 계정이면 그대로 읽혀요.
