# Aurora

집에 있는 NAS나 서버의 폴더를 웹으로 쓰게 해 주는 **웹 NAS + CDN** 이에요.
브라우저만 있으면 폰이나 PC에서 파일을 올리고, 내려받고, 미리 보고, 링크로 나눌 수 있어요.

- 파일: 올리기(이어 올리기, 폴더째), 내려받기, 여러 개를 zip으로 받기, 사진·영상·음악·PDF·글 미리보기, 썸네일, 검색, 휴지통
- 나누기: 공유 링크(기간·비밀번호), CDN 폴더(`/c/경로` 로 누구나 불러 쓰기)
- 회원: 가입 → 메일 코드 인증 → 관리자 승인, 초대 코드, 그룹, 폴더마다 권한, 하루 다운로드·업로드 한도, 속도 제한, 디스코드 계정 연결(선택)
- 관리: 활동 기록(IP·나라·기기), 로그인 실패 IP 차단, 디스코드 알림, 이용약관·개인정보 처리방침 동의, 접속 기기 관리

## 필요한 사양

Aurora는 Docker 컨테이너로 돌아요. 아래 숫자에서 메모리는 Windows PC에서 직접 잰 값이에요.
쉬고 있을 때 약 90MB를 썼고, 2400만 화소 사진 12장의 썸네일을 한꺼번에 만들 때도 100MB 안팎이었어요.

| | 최소 | 권장 |
|---|---|---|
| 쓰는 사람 | 혼자 ~ 몇 명, 사진·문서 위주 | 가족·친구 10명 안팎, 영상 많음, 바깥에서도 씀 |
| CPU | 64비트 2코어 (x86-64 또는 ARM64) | 64비트 4코어 x86-64 (영상 썸네일이 CPU를 많이 써요) |
| 메모리 | 1GB | 4GB 이상 |
| 저장 공간 | 프로그램 약 1GB + 데이터 폴더 수백 MB + 내 파일 | 데이터 폴더(`/data/db`)는 SSD 위에 |
| 네트워크 | 집 안 네트워크 | 유선 1Gbps, 바깥 접속이면 집 인터넷 업로드 100Mbps 이상 |
| 소프트웨어 | Docker (Compose 포함) | 같음 + 도메인과 HTTPS(리버스 프록시) |

- **안 되는 것**: 32비트 기기(32비트 ARM, 옛 x86). 시놀로지는 Container Manager(DSM 7.2 이상)가 설치되는 모델이면 돼요.
- **브라우저**: 최신 Chrome, Edge, Safari, Firefox (폰 포함).
- **메일 서버(SMTP)는 선택이에요.** 없으면 가입 때 이메일 인증을 건너뛰어요.
- **디스코드 연결도 선택이에요.** 값을 안 넣으면 꺼져 있어요.

## 설치

이미지는 두 곳에 똑같이 있어요. 아무 쪽이나 써요.

- Docker Hub: `h4ru1012/aurora` (시놀로지 Container Manager → 레지스트리에서 `aurora` 로 검색)
- GitHub: `ghcr.io/h4ru1012/aurora`

태그는 `latest`(항상 최신), `1`(V1 중 최신), `1.0.0`(그 버전 고정)이 있어요.

### 1. 폴더와 설정 파일 만들기

컨테이너 설정을 둘 폴더를 하나 만들어요(예: 시놀로지는 `/volume1/docker/aurora`).
그 안에 [`deploy/docker-compose.example.yml`](deploy/docker-compose.example.yml) 을 `docker-compose.yml` 로,
[`deploy/example.env`](deploy/example.env) 를 `.env` 로 복사해요.

`docker-compose.yml` 에서 꼭 바꿀 것은 한 줄이에요:

```yaml
      - /volume1/내폴더:/data/files    # 왼쪽을 Aurora로 보여 줄 실제 폴더로
```

그 폴더 바로 아래 폴더들이 Aurora의 "공유 폴더"가 돼요.

`.env` 에서 바꿀 것:

- `PUBLIC_URL`: 사람들이 접속할 주소. 집 안에서만 쓰면 `http://<서버 IP>:3100`, 도메인이 있으면 `https://nas.example.com`
- 나머지는 필요할 때만 (메일, 디스코드, 리버스 프록시 주소)

### 2. 켜기

```bash
docker compose up -d
docker logs aurora --tail 20
```

시놀로지는 Container Manager → 프로젝트 → 만들기 → 위 폴더를 고르면 `docker-compose.yml` 을 알아서 읽어요.

### 3. 설치 마법사

로그에 나온 대로 **집 안 네트워크**에서 `http://<서버 IP>:3100/setup` 을 열어요.
사이트 이름 → 관리자 계정 → 시작할 폴더를 정하면 끝이에요.
설치가 끝나기 전에는 바깥(도메인)에서 들어오는 접속은 막혀 있어요.

### 4. 바깥에서 쓰기 (선택)

도메인으로 쓰려면 리버스 프록시(nginx, Caddy, 시놀로지 "역방향 프록시")로 HTTPS를 붙여요.

- 프록시는 `http://<서버 IP>:3100` 으로 넘기면 돼요.
- 큰 파일을 올리려면 프록시의 요청 크기 제한을 64MB 이상으로 올려요(nginx: `client_max_body_size 64m;`). Aurora는 파일을 16MB 조각으로 나눠 올려요.
- `.env` 의 `TRUST_PROXY` 에 프록시 서버 IP를 적어요. 그래야 활동 기록과 로그인 차단에 방문자의 진짜 IP가 들어가요.
- `PUBLIC_URL` 은 `https://` 주소로 바꿔요. 그러면 로그인 쿠키가 HTTPS에서만 오가요.

### 5. CDN 을 다른 도메인으로 (선택)

`CDN` 폴더의 파일을 `https://cdn.example.com/파일이름` 처럼 따로 된 도메인에서 내보낼 수 있어요.
그 도메인에서는 CDN 파일만 열리고, 로그인 화면·관리 화면·API 는 열리지 않아요.

1. DNS 에 `cdn.example.com` 을 사이트와 같은 곳으로 향하게 추가해요.
2. 리버스 프록시에 `cdn.example.com` 을 하나 더 만들어 똑같이 `http://<서버 IP>:3100` 으로 넘겨요. 이때 `Host` 헤더를 그대로 넘겨야 해요(nginx: `proxy_set_header Host $host;`).
3. **관리 → 설정 → CDN 주소** 에 `https://cdn.example.com` 을 넣고 저장해요. 파일 화면의 'CDN 링크 복사'가 새 주소로 바뀌어요.

예전 링크(`사이트주소/c/파일이름`)도 계속 열려요. CDN 을 끄면(관리 → 설정 → CDN 공개 폴더) 두 주소 모두 바로 막혀요.

## 설정 값

| 이름 | 뜻 | 기본 |
|---|---|---|
| `PORT` | Aurora가 듣는 포트 | `3000` (예시 compose 는 `3100`) |
| `PUBLIC_URL` | 바깥에서 보이는 주소(메일 링크, 디스코드, 쿠키에 씀) | `http://localhost:<PORT>` |
| `TRUST_PROXY` | 리버스 프록시 IP (여러 개면 쉼표) | 없음 |
| `TZ` | 시간대 ("오늘" 다운로드량, 기록 시각) | `Asia/Seoul` |
| `PUID`, `PGID` | root 대신 이 사용자 번호로 돌기 | 없음 (root) |
| `CDN_URL` | 'CDN 주소' 설정의 처음 값 (이제는 관리 → 설정에서 바꿔요) | 없음 |
| `UPLOAD_CHUNK_SIZE`, `UPLOAD_PARALLEL` | 올릴 때 조각 크기, 동시에 올리는 조각 수 | `16M`, `3` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | 가입 인증 메일 | 없음 (인증 꺼짐) |
| `SMTP_SECURE`, `SMTP_TLS_NAME` | 465 포트 쓸 때 `true` / 인증서 이름이 호스트와 다를 때 | 없음 |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | 디스코드 계정 연결. 리디렉트 주소는 `<PUBLIC_URL>/api/auth/discord/callback` | 없음 (꺼짐) |

사이트 이름, 가입 허용, 한도, 속도 제한, 약관, 디스코드 알림 같은 나머지는 전부 **관리 → 설정** 화면에서 바꿔요.

## 업데이트·백업

- **업데이트**: `docker compose pull && docker compose up -d` (시놀로지: 프로젝트 → 작업 → 빌드)
- **백업**: compose 폴더의 `db` 폴더(데이터베이스, 썸네일)만 챙기면 돼요. 파일 자체는 원래 폴더에 그대로 있어요.
- **지우기**: 컨테이너를 지운 뒤 `db` 폴더와, 파일 폴더 안의 `.aurora` 폴더(휴지통, 올리던 조각)를 지우면 깨끗해져요. 내 파일은 건드리지 않아요.

## 알아 둘 것

- 시놀로지에서는 `network_mode: host` 가 꼭 필요해요. 브리지(`ports:`)로 켜면 방문자 IP가 전부 `172.x.0.1` 로 보여서, 로그인 차단이 모두에게 걸려요.
- 파일 폴더 안에 `.aurora` 폴더가 생겨요(휴지통, 올리는 중인 파일). 화면에는 안 보여요.
- `CDN` 이라는 최상위 폴더 안의 파일은 로그인 없이 누구나 `/c/경로` 로 받을 수 있어요(관리 → 설정에서 끄기·폴더·주소 바꾸기).
- 버전은 사이드바 아래와 관리 → 개요에 `Aurora V1` 처럼 보여요.
