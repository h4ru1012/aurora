# 디스코드 계정 연결 넣는 법 (다른 프로젝트용 안내서)

aurora 0.2.0~0.2.2 에서 만든 "모든 회원이 디스코드 계정을 연결해야 사이트를 쓸 수 있게" 하는 기능을
다른 웹 프로젝트에 똑같이 넣기 위한 안내서예요. 이 파일만 넘겨받아도 만들 수 있게 썼어요.
참고할 실제 코드는 aurora 저장소(h4ru1012/aurora)의 파일 이름으로 적었어요.

## 1. 무엇을 만드나요

- 목적: 무슨 일이 생겼을 때 운영자가 회원에게 디스코드로 연락할 수 있게 하기.
- 방식: 회원이 직접 아이디를 적는 게 아니라 **디스코드에 로그인해서 연결(OAuth2)**. 진짜 그 사람 계정인지 디스코드가 확인해 줘요.
- 받는 정보: OAuth2 scope **`identify` 하나만**. 디스코드 계정 번호(id), 아이디(username), 표시 이름(global_name)만 받아요. 메시지·서버 목록·이메일은 받지 않아요(`email`, `guilds` scope 를 넣지 않기).
- 누가 해야 하나: **최고관리자 한 명만 빼고 모두**(일반 회원, 다른 관리자 포함). 지금 있는 회원도 다음 접속 때.
- 연결 전에는 사이트를 못 써요(화면도 막고, **서버 API 도 막기**).
- 디스코드 계정 하나는 사이트 계정 하나에만.
- 운영자가 설정에서 이 규칙을 끌 수 있게(기본 켜짐). 앱 정보(환경 변수)가 없으면 기능 전체가 꺼진 것과 같게 → 먼저 배포해도 아무도 안 막힘.

## 2. 운영자가 할 일 (디스코드 쪽 준비)

1. https://discord.com/developers/applications → **New Application**.
2. 왼쪽 **OAuth2** → **Client ID** 복사, **Reset Secret** → **Client Secret** 복사. (비밀값은 채팅·저장소에 쓰지 않기)
3. 같은 화면 **Redirects** 에 `https://<사이트 주소>/api/auth/discord/callback` 추가 → Save. 이 주소는 서버가 보내는 `redirect_uri` 와 **글자 하나까지 똑같아야** 해요(https, 끝 슬래시 없음).
4. 서버 환경 변수:
   - `DISCORD_CLIENT_ID=…`
   - `DISCORD_CLIENT_SECRET=…`
   - 사이트 공개 주소(aurora 는 `PUBLIC_URL=https://ftp.h4ru.xyz`): redirect_uri 를 만들 때 써요.
   - Docker compose 라면 `environment:` 나 `env_file`(.env) 어느 쪽이든 되지만, 비밀값은 `.env` 쪽이 안전해요. 바꾼 뒤엔 컨테이너를 다시 만들어야(빌드/재생성) 반영돼요.

## 3. 데이터 (users 표에 4칸)

| 칸 | 내용 |
|---|---|
| `discord_id` TEXT | 디스코드 계정 번호(숫자 문자열). **UNIQUE**(NULL 은 여러 개 허용) |
| `discord_name` TEXT | @아이디 (옛 계정이면 `name#1234`) |
| `discord_display` TEXT | 표시 이름(없을 수 있음) |
| `discord_linked_at` INTEGER | 연결한 시각 |

```sql
ALTER TABLE users ADD COLUMN discord_id TEXT;   -- 나머지 셋도 같은 식
CREATE UNIQUE INDEX IF NOT EXISTS users_discord ON users(discord_id) WHERE discord_id IS NOT NULL;
```
(aurora: `server/db.ts` 의 `addColumn(...)` 줄들)

## 4. 흐름 (서버)

```
[연결하기 버튼] → GET /api/me/discord/start   (로그인 필요)
   서버: state(랜덤) 만들어 기억 {state → 사용자 id, 시각}
   302 → https://discord.com/oauth2/authorize?client_id=…&response_type=code
          &redirect_uri=<사이트>/api/auth/discord/callback&scope=identify&state=…&prompt=consent
[디스코드 로그인·허용]
   → GET /api/auth/discord/callback?code=…&state=…   (또는 ?error=access_denied)
   서버: 1) 로그인 쿠키로 지금 사용자 확인(없으면 /login 으로)
         2) state 꺼내기(한 번 쓰면 지움, 10분 지나면 무효, 만든 사람 = 지금 사용자인지)
         3) POST https://discord.com/api/oauth2/token  (form: grant_type=authorization_code, code,
            redirect_uri, client_id, client_secret) → access_token
         4) GET https://discord.com/api/users/@me  (Authorization: Bearer <token>) → id, username, global_name
         5) 그 id 를 다른 사용자가 이미 쓰면 거절, 아니면 저장 + 활동 기록
   302 → /me?discord=linked | cancelled | expired | taken | failed
```

- 결과 코드와 화면 문구:
  - `linked` 연결했어요 / `cancelled` 디스코드에서 취소 / `expired` 시간이 지났거나 state 가 안 맞음 /
    `taken` 다른 회원이 이미 연결한 계정 / `failed` 디스코드와 통신 실패.
- 다른 계정으로 바꾸기 = 같은 흐름을 다시 타면 덮어써요.
- 참고 코드: `server/discord.ts`(state, 토큰 교환, `fetchAccount`), `server/routes/auth.ts`(두 라우트).
- 테스트용으로 디스코드 API 주소를 바꿀 수 있게 `DISCORD_API_URL`(기본 `https://discord.com/api`)을 둠.

## 5. 막기 (가장 중요)

```ts
// 연결이 필요한 사람: 기능이 켜져 있고(환경 변수 둘 다 + 설정 스위치), 활성 계정이고, 아직 안 했고, 최고관리자가 아님
const needsDiscord = (u) => configured() && settings.discordLinkRequired && u.status === 'active' && !u.discord_id && u.id !== topAdminId();
```

- **로그인 필요한 모든 API 의 공통 검사**(aurora: `requireUser`)에 넣기. 연결 전에도 되는 것만 예외:
  연결 라우트(`/api/me/discord…`), 약관 동의, 탈퇴, 로그아웃, `/api/me`(상태 조회).
  막을 때는 `403 { error: '디스코드 계정을 연결해야 이용할 수 있어요.', discordRequired: true }`.
- **관리자 전용 API 검사(aurora: `requireAdmin`)에도 똑같이 넣기.** aurora 에서 처음엔 여기를 빠뜨려서,
  연결 안 한 일반 관리자가 관리 API 는 쓸 수 있었어요(테스트가 잡아냄). 관리자 검사가 따로 있는 프로젝트는 꼭 확인.
- 다른 "먼저 해야 하는 것"(약관 동의, 이메일 인증)이 있으면 순서: 약관 → 이메일 → 디스코드.
- 화면: 로그인 정보(`/api/me`)에 `needsDiscord`, `discordOn`(기능 켜짐), `discord`(연결된 계정 또는 null)를 넣고,
  `needsDiscord` 면 앱 대신 "디스코드 계정을 연결해 주세요" 화면(연결 버튼 + 로그아웃)을 보여 줘요.
  버튼은 `window.location.href = '/api/me/discord/start'` (fetch 가 아니라 페이지 이동).
  이 화면은 주소의 `?discord=` 값을 읽어 실패 이유를 보여 줘요.

## 5-1. 가입할 때 바로 연결하기 (aurora 0.3.0)

이미 있는 회원은 5번처럼 다음 접속 때 막는 화면에서 연결하고, **새로 가입하는 사람은 가입 단계 안에서** 연결해요.
순서: 가입 양식 → (메일 인증 코드) → 디스코드 연결 → 그제야 관리자가 승인할 수 있음.

- 가입 중인 사람은 아직 로그인이 안 돼 있어요(승인 전). 그래서 세션 대신 **짧은 통행권**을 써요.
  - 메일 코드가 맞으면 그 답에 `discordPass`(랜덤, 30분, 서버가 기억: 통행권 → 그 대기 계정)를 줘요.
    메일 인증이 없는 사이트면 가입 답에 바로 줘요.
  - 화면은 `GET /api/auth/signup/discord?pass=…` 로 페이지 이동 → 서버가 state 에 "가입 중" 표시를 달아 디스코드로 보냄.
  - 콜백은 state 가 "가입 중"이면 로그인 쿠키 대신 state 에 적힌 대기 계정에 저장하고(그 계정이 아직 대기 상태인지 확인),
    `/login?signup-discord=linked|cancelled|expired|taken|failed` 로 돌려보내요. 로그인 화면 위에 결과 안내를 띄워요.
- 중간에 창을 닫았으면: 아이디·비밀번호로 로그인할 때 서버가 403 `{ discordUnlinked: true, discordPass }` 를 주고, 화면이 그 자리에서 디스코드 단계를 보여 줘요(메일 코드 단계와 같은 방식).
- 관리자 승인 API 는 디스코드가 아직이면 거절("연결하면 승인할 수 있어요"). 승인 대기 목록에 '디스코드 연결됨/연결 전' 배지, 연결 전엔 승인 버튼 끄기.
- 테스트: 통행권 없이/지어낸 통행권 → expired, 취소 → cancelled, 남이 쓴 계정 → taken, 나중에 로그인 → 새 통행권, 연결 전 승인 → 400, 연결 후 승인 → 200, 승인된 뒤엔 옛 통행권이 안 먹힘. 가입 시도 횟수 제한이 있으면 테스트 방문자마다 다른 IP(`x-forwarded-for` + TRUST_PROXY)를 줘야 해요.

## 6. 화면에 넣을 것

- 막는 화면(aurora: `web/src/components/Discord.tsx` 의 `DiscordGate`). "디스코드에서 받는 건 아이디와 이름뿐" 안내 한 줄.
- 내 정보에 디스코드 줄(`DiscordRow`): 연결된 계정 "표시이름 (@아이디) 연결됨", "다른 계정으로 바꾸기". 돌아왔을 때 `?discord=` 로 알림(토스트) 띄우고 주소에서 지우기.
- 관리자 회원 목록: 이름 아래에 디스코드 계정. 누르면 `https://discord.com/users/<discord_id>` (그 사람 프로필 → 바로 DM).
  안 한 사람은 "디스코드 연결 전".
- 관리자 회원 메뉴 "디스코드 연결 끊기"(`DELETE /api/admin/users/:id/discord`): 잘못 연결했거나 계정을 잃었을 때. 끊으면 다음 접속 때 다시 연결.
- 관리 설정 스위치 "회원 디스코드 연결 받기"(기본 켜짐). 환경 변수가 없으면 설명에 "앱이 설정되지 않아 꺼진 것과 같아요. 환경 변수 두 개를 넣으면 켜져요" 라고 보여 주기.
- 활동 기록/알림이 있다면: "디스코드 연결"(본인), "디스코드 연결 끊음"(관리자).

## 7. 약관·개인정보 처리방침 (한국 서비스라면 꼭)

- 개인정보 처리방침
  - 수집 항목: 디스코드 계정 번호, 디스코드 아이디, 표시 이름 / 목적: 운영자가 연락하기 위함 / 메시지·서버 목록·디스코드 이메일은 받지 않음.
  - 보유 기간: 탈퇴·계정 삭제 시 즉시 파기(계정 정보에 포함).
  - 국외 이전: Discord Inc.(미국). 연결을 허락하면 Discord 가 위 정보를 운영자에게 전달.
  - 국외 이전을 거부하면(연결을 안 하면) 서비스를 이용할 수 없을 수 있음.
  - 이용자 권리: 연결한 디스코드 계정을 직접 바꿀 수 있음.
- 이용약관
  - 운영자가 정한 경우 디스코드 계정 연결이 필요하고, 연결 전에는 이용 불가.
  - 본인 계정만, 디스코드 계정 하나는 한 서비스 계정에만.
  - 탈퇴·삭제 시 연결 정보도 삭제.
- 바꾼 뒤엔 회원에게 다시 동의를 받기(aurora: 관리 → 설정 → "회원에게 다시 동의 받기").
- aurora 의 실제 문구: `server/legal.ts` 의 `DEFAULT_TERMS`(제2조·제3조·제10조), `DEFAULT_PRIVACY`(제1조·제2조·제4조·제6조).

## 8. 시험하는 법

- 진짜 디스코드 없이: 테스트 안에 **가짜 디스코드 서버**(node:http)를 띄우고 `DISCORD_API_URL` 을 그 주소로.
  `POST /oauth2/token` → `{access_token, token_type:'Bearer'}`, `GET /users/@me` → `{id, username, global_name, discriminator:'0'}`.
  aurora: `test/discord.test.ts`. 확인하는 것:
  - 최고관리자는 안 막힘 / 회원은 403 `discordRequired`
  - 취소(`error=access_denied`) → cancelled, 지어낸 state → expired, 모르는 code → failed, 이때 아무것도 저장 안 됨
  - 연결 성공 → linked, 그 뒤 API 열림, client_secret 은 토큰 요청에만 감
  - state 는 한 번만(두 번째는 expired), 남의 state 로는 안 됨
  - 같은 디스코드 계정을 다른 회원이 → taken
  - 관리자가 끊으면 다시 막힘, 회원은 남의 연결을 못 끊음(403)
  - **회원을 관리자로 바꿔도 연결 전엔 관리 API 403**
  - 설정 스위치를 끄면 아무도 안 막힘
- 화면 확인: 가짜 디스코드로 띄운 로컬 사이트에서 "연결하기" → 실제 discord.com 로그인 화면이 뜨는 것까지 보고
  (로그인은 하지 않음), 그 주소의 `redirect_to` 안 `state` 를 꺼내 `/api/auth/discord/callback?code=아무거나&state=…` 로 이동 → 내 정보에 "연결됨".
- 마지막으로 운영에서 진짜 디스코드 앱으로 다른 계정 하나 연결해 보기.

## 9. 빠뜨리기 쉬운 것

- redirect_uri 가 디스코드 앱의 Redirects 와 한 글자라도 다르면 디스코드가 "Invalid redirect_uri" 로 거절.
- 로그인 쿠키가 `SameSite=Strict` 면 디스코드에서 돌아올 때 쿠키가 안 실려서 "로그인 안 됨"이 돼요. `Lax` 여야 해요(aurora 는 Lax).
- state 는 꼭 쓰기(다른 사람이 자기 디스코드를 내 계정에 붙이는 공격 방지). 한 번 쓰면 지우고, 만든 사용자와 돌아온 사용자가 같은지 확인.
- state 를 **시작한 브라우저에 묶기**: 디스코드로 보낼 때 1회용 비밀값을 httpOnly 쿠키(path 는 콜백 주소, SameSite=Lax, 10분)로 주고, 콜백에서 state 에 적어 둔 값과 같은지 봐요. 가입 흐름은 로그인 쿠키가 없어서, 이게 없으면 가입 중인 사람이 반쯤 진행된 디스코드 링크를 남에게 보내 그 사람 디스코드를 자기 계정에 붙일 수 있어요(aurora 0.3.1 에서 고침).
- 두 사람이 같은 디스코드 계정을 동시에 연결하면 UNIQUE 제약 오류가 나요. 저장을 try/catch 로 감싸 'taken' 으로.
- client_secret 은 서버에서만. 로그·화면·저장소에 남기지 않기.
- 관리자 전용 검사 경로에도 막기를 넣었는지(5번).
- 환경 변수가 없을 때는 기능 전체가 꺼지게 → 먼저 배포하고 나중에 앱을 만들어도 아무도 갇히지 않음.
- 서버가 여러 대(여러 프로세스)면 state 를 메모리 대신 DB 나 서명된 쿠키에 두기(aurora 는 한 프로세스라 메모리 Map).
