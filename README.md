# Aurora

**Aurora**는 집에 있는 NAS·서버·PC의 폴더를 웹사이트로 바꿔 주는 **개인 클라우드(웹 NAS) + CDN** 이에요.
앱을 깔 필요 없이 브라우저만 있으면 폰이나 PC에서 파일을 올리고, 내려받고, 미리 보고, 링크로 나눌 수 있어요.
내 파일은 원래 폴더에 그대로 있고, Aurora는 그 폴더를 보여 주기만 해요.

- [무엇을 할 수 있나요](#무엇을-할-수-있나요)
- [필요한 사양](#필요한-사양)
- [설치하기 전에 알아 둘 것](#설치하기-전에-알아-둘-것)
- [설치 방법 고르기](#설치-방법-고르기)
  - [리눅스 (Docker)](#리눅스-docker) · [시놀로지 NAS](#시놀로지-nas) · [그 밖의 NAS](#그-밖의-nas)
  - [Windows](#windows) · [macOS](#macos) · [Docker 없이 (리눅스·macOS)](#docker-없이-리눅스macos)
- [설치 마법사](#설치-마법사)
- [바깥에서 쓰기 (도메인·HTTPS)](#바깥에서-쓰기-도메인https)
- [드라이브로 연결하기 (WebDAV)](#드라이브로-연결하기-webdav)
- [CDN 을 다른 도메인으로](#cdn-을-다른-도메인으로)
- [메일·디스코드 연결](#메일디스코드-연결)
- [설정 값](#설정-값)
- [업데이트·백업·지우기](#업데이트백업지우기)
- [Aurora가 바깥에 연결하는 곳](#aurora가-바깥에-연결하는-곳)
- [문제 해결](#문제-해결)
- [개발](#개발)
- [라이선스](#라이선스)

---

## 무엇을 할 수 있나요

**파일**
- 올리기: 끊겨도 이어 올리기, 폴더째 올리기, 큰 파일(최대 50GB)은 조각으로 나눠 올려요
- 내려받기: 하나씩 또는 여러 개를 zip 으로
- 미리 보기: 사진(확대, EXIF 정보, 아이폰 HEIC 포함)·영상(보던 곳부터 이어 보기)·음악(다음 곡 자동)·PDF·글 파일, 썸네일, 바둑판 보기
- 갤러리: 모든 폴더의 사진과 영상을 찍은 날짜별로 모아 봐요
- 영상 옆에 같은 이름의 `.srt`·`.vtt`·`.smi` 를 두면 자막으로 붙어요. 브라우저가 못 트는 영상은 서버가 바꿔 가며 보여 줘요(NAS 의 CPU 를 많이 써요, 동시에 2개까지)
- 검색(종류·날짜·크기로 거르기), 휴지통(30일 보관), 이름 바꾸기·옮기기·복사, zip 풀기, 글 파일 고치기
- 같은 이름의 파일을 올리면 덮어쓸지, 둘 다 둘지, 건너뛸지 물어봐요(덮어쓴 것은 휴지통에 남아요)
- PC 단축키: Shift 여러 개 고르기, Ctrl+A, Delete, F2, Esc, Ctrl+K 검색
- 안드로이드에서 사이트를 앱처럼 설치하면 다른 앱의 공유 메뉴에서 바로 올릴 수 있어요
- [드라이브 연결(WebDAV)](#드라이브로-연결하기-webdav): 윈도우 탐색기나 Finder 에서 네트워크 드라이브처럼 써요(처음에는 꺼져 있어요)

**나누기**
- 공유 링크: 기간·비밀번호·내려받기 횟수를 걸 수 있고, 만든 뒤에도 고칠 수 있어요. QR 코드로도 보여 줘요. 디스코드·카카오톡에 올리면 미리보기 카드가 떠요(비밀번호 건 링크는 이름을 숨겨요)
- 받기 링크: 받은 사람이 폴더 안은 못 보고 파일을 보내기만 해요. 받을 용량과 개수를 정할 수 있어요
- CDN 폴더: `CDN` 폴더의 파일은 로그인 없이 `/cdn/경로` 또는 따로 된 CDN 도메인으로 누구나 불러 쓸 수 있어요(끄기 가능)

**회원**
- 가입 → 이메일 코드 인증 → 관리자 승인. 초대 코드로 폴더와 그룹을 미리 정해 줄 수 있어요
- 그룹, 폴더마다 권한(보기·올리기·지우기 등). 폴더 이름을 바꾸거나 옮겨도 권한이 따라가요(NAS 에서 직접 바꿔도)
- 화면 권한: 회원에게 보일 화면(최근 파일·갤러리·검색·컨테이너·공유 링크·휴지통)을 모든 회원, 그룹, 회원마다 골라요
- 하루 다운로드·업로드 한도, 속도 제한, 디스코드 계정 연결(선택)
- 아이디 찾기·비밀번호 찾기(인증한 이메일로)
- 2단계 인증(인증 앱의 6자리 코드, 복구 코드), 패스키(지문·얼굴·화면 잠금으로 로그인, https 주소에서만)
- 내 로그인 기기 보기·로그아웃시키기, 처음 보는 기기에서 로그인하면 메일로 알림(메일을 연결했을 때)

**관리**
- 활동 기록(IP·나라·기기, 엑셀용 파일로 저장), 접속 기기 관리
- 로그인을 많이 틀리면 관리자가 풀어 줄 때까지 그 IP와 기기를 막아요(집 안 네트워크는 빼고)
- 디스코드 웹훅 알림, 이용약관·개인정보 처리방침 동의
- 새 버전이 나오면 관리자 화면에 알림
- 데이터베이스 자동 백업(하루 한 번, 최근 7개)과 백업 내려받기(최고관리자)
- 디스크가 거의 차면 알림, 내용이 같은 파일 찾아 정리하기

**화면**
- 라이트·다크 모드(기기를 따라가거나 계정 메뉴에서 고르기), 폰·태블릿·PC 모두 맞춰져요
- 열려 있는 화면은 새로고침하지 않아도 바로 바뀌어요(파일·회원·설정·기록 등). 서버를 업데이트하면 열린 화면도 알아서 새 버전으로 바뀌어요
- 로그인 화면과 홈 위쪽에 실제 날씨·시각을 따라 움직이는 하늘(구름·비·눈·별·달·안개, 맑은 밤엔 오로라)

---

## 필요한 사양

메모리는 실제로 잰 값이에요. 쉬고 있을 때 약 90MB, 2400만 화소 사진 12장의 썸네일을 한꺼번에 만들 때도 100MB 안팎이었어요.

| | 최소 | 권장 |
|---|---|---|
| 쓰는 사람 | 혼자 ~ 몇 명, 사진·문서 위주 | 가족·친구 10명 안팎, 영상 많음, 바깥에서도 씀 |
| CPU | 64비트 2코어 (x86-64 또는 ARM64) | 64비트 4코어 x86-64 (영상 썸네일이 CPU를 많이 써요) |
| 메모리 | 1GB | 4GB 이상 |
| 저장 공간 | 프로그램 약 1GB + 데이터 폴더 수백 MB + 내 파일 | 데이터 폴더는 SSD 위에 |
| 네트워크 | 집 안 네트워크 | 유선 1Gbps, 바깥 접속이면 집 인터넷 업로드 100Mbps 이상 |

- **안 되는 것**: 32비트 기기(32비트 ARM, 옛 x86), 32비트 운영체제. 라즈베리파이는 3B 이상에 **64비트** Raspberry Pi OS 여야 해요.
- **브라우저**: 최신 Chrome, Edge, Safari, Firefox (폰 포함).
- **메일 서버(SMTP)는 선택이에요.** 없으면 가입 때 이메일 인증을 건너뛰고, 아이디·비밀번호 찾기는 꺼져요.
- **디스코드 연결도 선택이에요.** 값을 안 넣으면 꺼져 있어요.

---

## 설치하기 전에 알아 둘 것

Aurora에는 폴더가 **두 개** 필요해요.

| 폴더 | 무엇 | Docker 안 경로 |
|---|---|---|
| **파일 폴더** | Aurora로 보여 줄 내 파일이 있는 곳. 이 폴더 **바로 아래 폴더들**이 Aurora의 "공유 폴더"가 돼요 | `/data/files` |
| **데이터 폴더** | Aurora가 쓰는 데이터베이스·썸네일. 백업은 이 폴더만 하면 돼요 | `/data/db` |

예를 들어 파일 폴더가 `/srv/nas` 이고 그 안에 `사진`, `문서`, `영상` 폴더가 있으면, Aurora 첫 화면에 이 세 폴더가 보여요.

그 밖에 정할 것은 두 가지예요.

- **포트**: Aurora가 듣는 번호. 아래 예시는 모두 `3100` 이에요. 다른 프로그램이 쓰고 있으면 바꾸세요.
- **`PUBLIC_URL`**: 사람들이 접속할 주소. 집 안에서만 쓰면 `http://<서버 IP>:3100`, 도메인이 있으면 `https://nas.example.com`.
  메일 속 링크, 로그인 쿠키, 디스코드 연결이 이 주소를 써요.

> **서버 IP 알아내기**: 리눅스 `hostname -I`, macOS `ipconfig getifaddr en0`, Windows PowerShell `ipconfig` 에서 "IPv4 주소".
> 공유기에서 서버 IP를 **고정(DHCP 예약)** 해 두면 주소가 바뀌지 않아요.

설치가 끝나면 처음 한 번 **설치 마법사**(`/setup`)를 열어요. 보안 때문에 마법사는 **집 안 네트워크에서만** 열려요.

---

## 설치 방법 고르기

| 쓰는 기기 | 추천 방법 |
|---|---|
| 리눅스 서버·미니 PC·라즈베리파이(64비트) | [리눅스 (Docker)](#리눅스-docker) |
| 시놀로지 NAS (DSM 7.2 이상) | [시놀로지 NAS](#시놀로지-nas) |
| QNAP·TrueNAS SCALE·Unraid·OpenMediaVault | [그 밖의 NAS](#그-밖의-nas) |
| Windows PC | [Windows](#windows) — Docker 없이 바로 실행 또는 Docker Desktop |
| Mac | [macOS](#macos) |

Docker 이미지는 두 곳에 똑같이 있어요. x86-64(amd64)와 ARM64 둘 다 들어 있어서 기기에 맞는 것을 알아서 받아요.

- GitHub: `ghcr.io/h4ru1012/aurora`
- Docker Hub: `h4ru1012/aurora`

| 태그 | 뜻 |
|---|---|
| `latest` | 항상 최신 |
| `3` | 3.x 중 최신 (큰 변화가 있는 4.0 으로는 안 넘어가요) |
| `3.21.1` 처럼 버전 | 그 버전에 고정 |

---

### 리눅스 (Docker)

Ubuntu·Debian·Raspberry Pi OS(64비트)·Fedora 등 대부분의 리눅스에서 같은 방법이에요.

**1. Docker 설치** (이미 있으면 건너뛰세요)

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo systemctl enable --now docker
docker compose version      # "Docker Compose version v2..." 가 나오면 준비 끝
```

> `get.docker.com` 은 Docker 공식 설치 스크립트예요. 직접 설치하려면 [Docker 문서](https://docs.docker.com/engine/install/)를 보세요.

**2. 폴더와 설정 파일 만들기**

```bash
sudo mkdir -p /opt/aurora && cd /opt/aurora
sudo curl -fsSL -o docker-compose.yml https://raw.githubusercontent.com/h4ru1012/aurora/main/deploy/docker-compose.example.yml
sudo curl -fsSL -o .env https://raw.githubusercontent.com/h4ru1012/aurora/main/deploy/example.env
```

`docker-compose.yml` 에서 파일 폴더 한 줄을 바꿔요(왼쪽이 내 컴퓨터의 실제 폴더).

```bash
sudo nano docker-compose.yml
```

```yaml
    volumes:
      - ./db:/data/db                     # 데이터 폴더 (그대로 두면 /opt/aurora/db)
      - /srv/nas:/data/files              # ← 보여 줄 실제 폴더로
```

`.env` 에서 `PUBLIC_URL` 을 바꿔요.

```bash
sudo nano .env
```

```ini
PORT=3100
PUBLIC_URL=http://192.168.0.10:3100
```

**3. root 가 아닌 사용자로 돌리기 (권장)**

기본은 root 로 돌아요. 파일 폴더의 주인으로 돌게 하려면 그 사용자의 번호를 `.env` 에 넣어요.

```bash
id 내사용자이름          # uid=1000(...) gid=1000(...) 처럼 나와요
```

```ini
PUID=1000
PGID=1000
```

이렇게 하면 Aurora가 만드는 파일도 그 사용자 것이 돼요. 데이터 폴더와 파일 폴더 안 `.aurora` 폴더의 주인만 알아서 바꾸고, 내 파일 주인은 건드리지 않아요.

**4. 켜기**

```bash
sudo docker compose up -d
sudo docker logs aurora --tail 20
```

로그에 `처음 실행이에요` 와 `/setup` 주소가 보이면 성공이에요. [설치 마법사](#설치-마법사)로 넘어가세요.

**5. 방화벽** (켜져 있을 때만)

```bash
sudo ufw allow 3100/tcp                                   # Ubuntu·Debian (ufw)
sudo firewall-cmd --add-port=3100/tcp --permanent && sudo firewall-cmd --reload   # Fedora·RHEL (firewalld)
```

> 예시 compose 는 `network_mode: host` 를 써요. 그래야 방문자의 진짜 IP가 보여서 활동 기록과 로그인 차단이 제대로 돼요.
> 그래서 포트는 `ports:` 가 아니라 `.env` 의 `PORT` 로 바꿔요.

---

### 시놀로지 NAS

DSM 7.2 이상, **Container Manager** 가 설치되는 64비트 모델이면 돼요(패키지 센터에서 Container Manager 설치).

**1. 폴더 만들기**

File Station 에서 `docker` 공유 폴더 안에 `aurora` 폴더를 만들어요(`/volume1/docker/aurora`).

**2. 설정 파일 두 개 올리기**

PC에서 아래 두 파일을 받아 이름을 바꾼 뒤, File Station 으로 `/volume1/docker/aurora` 에 올려요.

- [`deploy/docker-compose.example.yml`](deploy/docker-compose.example.yml) → `docker-compose.yml`
- [`deploy/example.env`](deploy/example.env) → `.env`

> Windows 에서 `.env` 처럼 점으로 시작하는 이름이 안 만들어지면 `example.env` 로 올린 뒤 File Station 에서 이름을 바꾸세요.

`docker-compose.yml` 의 파일 폴더 줄을 내 공유 폴더로 바꿔요(File Station 에서 폴더 → 속성 → 위치로 경로 확인).

```yaml
      - /volume1/내폴더:/data/files
```

`.env` 에는 `PUBLIC_URL=http://<NAS IP>:3100` 을 넣어요.

**3. 사용자 번호 넣기 (권장)**

SSH(제어판 → 터미널 및 SNMP → SSH 켜기)로 들어가 `id 내아이디` 를 치면 번호가 나와요. 보통 이렇게 돼요.

```ini
PUID=1026        # 내 계정 uid
PGID=100         # users 그룹
PGROUPS=101      # administrators 그룹으로만 폴더에 쓸 수 있을 때
```

> 파일 폴더에 쓰기가 안 되면(올리기 실패) 그 계정이 공유 폴더에 **읽기/쓰기** 권한이 있는지 제어판 → 공유 폴더에서 확인하세요.
> 관리자 그룹을 통해서만 권한이 있다면 `PGROUPS=101` 이 필요해요.

**4. 프로젝트 만들기**

Container Manager → **프로젝트** → **만들기**

1. 프로젝트 이름: `aurora`
2. 경로: `/docker/aurora` 선택 → "기존 docker-compose.yml 사용"
3. 웹 포털 설정은 건너뛰고 **완료**

이미지를 받고 컨테이너가 켜져요. **컨테이너 → aurora → 로그** 에서 `/setup` 주소를 확인하고 [설치 마법사](#설치-마법사)로 넘어가세요.

> **`network_mode: host` 는 지우지 마세요.** 시놀로지에서 브리지(`ports:`)로 켜면 방문자 IP가 전부 `172.x.0.1` 로 보여서
> 로그인 차단이 모두에게 걸려요.

---

### 그 밖의 NAS

Docker Compose 를 쓸 수 있는 NAS 라면 [리눅스 (Docker)](#리눅스-docker)와 같은 `docker-compose.yml` + `.env` 로 돌아가요. 이 기기들에서는 아직 직접 시험해 보지 못했어요.

- **QNAP (Container Station 3)**: 애플리케이션 → 만들기 → `docker-compose.yml` 내용을 붙여 넣어요. `.env` 내용은 `env_file: .env` 대신 `environment:` 아래에 `PUBLIC_URL: "http://..."` 처럼 적어요. 파일 폴더는 `/share/내폴더`.
- **TrueNAS SCALE (24.10 이상)**: Apps → Discover → Custom App → "Install via YAML" 에 compose 를 붙여 넣어요(`.env` 는 위처럼 `environment:` 로). 파일 폴더는 `/mnt/풀이름/데이터셋`.
- **Unraid**: Docker Compose Manager 플러그인으로 compose 를 그대로 쓰거나, Docker 탭에서 Add Container → Repository `ghcr.io/h4ru1012/aurora:latest`, Network type `Host`, 경로 두 개(`/data/db`, `/data/files`)와 변수(`PORT`, `PUBLIC_URL`)를 넣어요.
- **OpenMediaVault 7**: compose 플러그인(Services → Compose)에 붙여 넣어요.

---

### Windows

Windows 10/11 64비트. 두 방법이 있어요.

| | Docker 없이 (추천) | Docker Desktop |
|---|---|---|
| 준비물 | Node.js, ffmpeg, Git | Docker Desktop (WSL 2) |
| 메모리 | 적게 써요 | WSL 가상 머신이 1~2GB 더 써요 |
| 방문자 IP | 정확해요 | 설정에 따라 다 같은 IP로 보일 수 있어요(아래 참고) |

#### 방법 A — Docker 없이 바로 실행

**1. 필요한 프로그램 설치**

PowerShell 을 열고:

```powershell
winget install OpenJS.NodeJS.LTS
```

```powershell
winget install Gyan.FFmpeg
```

```powershell
winget install Git.Git
```

설치가 끝나면 PowerShell 을 **닫았다가 다시 열고** 확인해요.

```powershell
node -v
```

`v24` 이상이 나와야 해요(Aurora는 Node.js 24 이상이 필요해요). `ffmpeg -version` 도 글이 나오면 돼요.

**2. 받아서 빌드하기**

설치할 곳(예: `C:\aurora`)에 받아요.

```powershell
git clone https://github.com/h4ru1012/aurora.git C:\aurora
```

```powershell
cd C:\aurora; npm ci; npm run build
```

**3. 설정 파일 만들기**

`C:\aurora\.env` 파일을 메모장으로 만들어요(저장할 때 "파일 형식: 모든 파일", 이름 `.env`).

```ini
PORT=3100
PUBLIC_URL=http://192.168.0.10:3100
# 보여 줄 실제 폴더 (역슬래시 대신 / 를 써도 돼요)
FILES_ROOT=D:/NAS
# 데이터베이스·썸네일 (안 적으면 C:\aurora\data)
# DATA_DIR=C:/aurora/data
```

**4. 켜기**

```powershell
cd C:\aurora; npm start
```

`[Aurora] 실행 중 → http://localhost:3100` 이 보이면 성공이에요. 처음 켤 때 **Windows 방화벽** 창이 뜨면 "개인 네트워크" 에 허용해 주세요(그래야 폰에서 들어와요).
창을 닫으면 Aurora도 꺼져요. [설치 마법사](#설치-마법사)로 넘어가세요.

**5. 컴퓨터를 켜면 자동으로 켜지게 (선택)**

관리자 PowerShell 에서 작업 스케줄러에 등록해요. 로그인하지 않아도 켜져요.

```powershell
$a = New-ScheduledTaskAction -Execute (Get-Command node).Source -Argument '--env-file-if-exists=.env --disable-warning=ExperimentalWarning server/main.ts' -WorkingDirectory 'C:\aurora'
$t = New-ScheduledTaskTrigger -AtStartup
$s = New-ScheduledTaskSettingsSet -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit 0
Register-ScheduledTask -TaskName 'Aurora' -Action $a -Trigger $t -Settings $s -User 'SYSTEM' -RunLevel Highest
```

지금 바로 켜기 `Start-ScheduledTask Aurora`, 끄기 `Stop-ScheduledTask Aurora`, 지우기 `Unregister-ScheduledTask Aurora`.

> SYSTEM 계정으로 돌기 때문에 내 계정의 PATH 를 못 봐요. 등록 전에 `.env` 에 ffmpeg 위치를 꼭 적어 두세요.
> `(Get-Command ffmpeg).Source` 로 나온 경로를 `FFMPEG_PATH=C:/.../ffmpeg.exe` 처럼(역슬래시는 `/` 로) 넣으면 돼요.
> 파일 폴더도 **내 PC 의 드라이브**여야 해요(네트워크 드라이브 문자 `Z:` 는 안 보여요).

**업데이트**

```powershell
cd C:\aurora; git pull; npm ci; npm run build
```

그다음 Aurora를 껐다 켜요(`Stop-ScheduledTask Aurora; Start-ScheduledTask Aurora`).

#### 방법 B — Docker Desktop

1. [Docker Desktop](https://www.docker.com/products/docker-desktop/) 을 설치해요(WSL 2 사용).
2. Docker Desktop → Settings → **Resources → Network → "Enable host networking"** 을 켜고 Apply & restart 해요(Docker Desktop 4.34 이상).
3. `C:\aurora` 폴더에 [리눅스 (Docker)](#리눅스-docker) 2번처럼 `docker-compose.yml` 과 `.env` 를 두고, 파일 폴더 줄을 Windows 경로로 바꿔요.
   ```yaml
         - D:/NAS:/data/files
   ```
4. PowerShell 에서:
   ```powershell
   cd C:\aurora; docker compose up -d
   ```

> host networking 을 못 켜는 버전이면 `network_mode: host` 를 지우고 `ports: ["3100:3100"]` 로 바꿔야 해요.
> 이때는 모든 방문자가 Docker 내부 IP 하나로 보여서 **바깥 방문자도 "집 안"으로 취급돼요**(설치 마법사가 바깥에서 열리고, 로그인 차단이 안 걸려요).
> 집 안에서만 쓸 때만 이렇게 하고, 바깥에 열 거면 방법 A 를 쓰세요.
> PC를 껐다 켜면 Docker Desktop 이 켜져야 Aurora도 켜져요(Settings → General → "Start Docker Desktop when you sign in").

---

### macOS

macOS 13 이상, Apple Silicon(M 칩)·Intel 둘 다 돼요. 이 방법은 아직 Mac 에서 직접 시험해 보지 못했어요.

**Docker 없이 (추천)**

[Homebrew](https://brew.sh) 가 있으면:

```bash
brew install node ffmpeg git
node -v          # v24 이상
git clone https://github.com/h4ru1012/aurora.git ~/aurora
cd ~/aurora && npm ci && npm run build
```

`~/aurora/.env` 를 만들어요.

```ini
PORT=3100
PUBLIC_URL=http://192.168.0.10:3100
FILES_ROOT=/Users/내이름/NAS
```

```bash
cd ~/aurora && npm start
```

> 처음 켤 때 "node 가 들어오는 네트워크 연결을 허용하겠습니까?" 가 뜨면 **허용**을 눌러요.
> 파일 폴더가 `문서`·`데스크탑`·외장 디스크에 있으면 시스템 설정 → 개인정보 보호 및 보안 → **전체 디스크 접근 권한**에 터미널(또는 node)을 넣어야 할 수 있어요.

로그인하면 자동으로 켜지게 하려면 `~/Library/LaunchAgents/com.example.aurora.plist` 를 만들어요(`내이름` 과 node 경로를 바꾸세요 — `which node` 로 확인).

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.example.aurora</string>
  <key>WorkingDirectory</key><string>/Users/내이름/aurora</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/node</string>
    <string>--env-file-if-exists=.env</string>
    <string>--disable-warning=ExperimentalWarning</string>
    <string>server/main.ts</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/tmp/aurora.log</string>
  <key>StandardErrorPath</key><string>/tmp/aurora.log</string>
</dict>
</plist>
```

```bash
launchctl load ~/Library/LaunchAgents/com.example.aurora.plist      # 켜기
launchctl unload ~/Library/LaunchAgents/com.example.aurora.plist    # 끄기
```

Mac 이 잠자기에 들어가면 Aurora도 멈춰요. 서버로 쓰려면 시스템 설정 → 에너지에서 잠자기를 막아 두세요.

**Docker Desktop / OrbStack**

[Windows 방법 B](#방법-b--docker-desktop)와 같아요. 파일 폴더 줄은 `/Users/내이름/NAS:/data/files` 처럼 적어요.
host networking 주의 사항도 똑같아요.

---

### Docker 없이 (리눅스·macOS)

리눅스에서도 Docker 없이 돌릴 수 있어요. Node.js 24 이상과 ffmpeg 가 필요해요.

```bash
# Node.js 24 (Ubuntu·Debian, NodeSource)
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs ffmpeg git

sudo git clone https://github.com/h4ru1012/aurora.git /opt/aurora
sudo chown -R 내사용자이름: /opt/aurora
cd /opt/aurora && npm ci && npm run build
```

`/opt/aurora/.env`:

```ini
PORT=3100
PUBLIC_URL=http://192.168.0.10:3100
FILES_ROOT=/srv/nas
DATA_DIR=/opt/aurora/data
```

systemd 서비스로 등록하면 부팅할 때 켜지고, 죽으면 다시 켜져요. `/etc/systemd/system/aurora.service`:

```ini
[Unit]
Description=Aurora
After=network-online.target
Wants=network-online.target

[Service]
User=내사용자이름
WorkingDirectory=/opt/aurora
ExecStart=/usr/bin/node --env-file-if-exists=.env --disable-warning=ExperimentalWarning server/main.ts
Restart=on-failure
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now aurora
journalctl -u aurora -n 20          # 로그
```

업데이트: `cd /opt/aurora && git pull && npm ci && npm run build && sudo systemctl restart aurora`

---

## 설치 마법사

**집 안 네트워크**(같은 공유기)에 있는 PC나 폰에서 `http://<서버 IP>:3100/setup` 을 열어요.

1. **사이트 이름** — 로그인 화면과 브라우저 탭에 보여요
2. **관리자 계정** — 최고관리자 아이디·비밀번호. 이 계정만 CDN·관리자 권한 같은 중요한 설정을 바꿀 수 있어요
3. **폴더와 공개 설정** — 처음 만들 공유 폴더, 누구나 가입 신청을 받을지, CDN 공개 폴더를 켤지(모두 나중에 바꿀 수 있어요)

끝나면 바로 로그인돼서 스토리지 화면이 열려요. 설치가 끝나기 전에는 바깥(도메인)에서 들어오는 접속을 모두 막아 둬서, 다른 사람이 먼저 관리자 계정을 만들 수 없어요.

그다음 **관리 → 설정** 에서 가입 허용, 다운로드 한도, 약관, 서버 위치(하늘에 날씨를 보여 줄 곳) 등을 정해요.
회원은 가입 → (메일 인증) → **관리 → 회원** 에서 승인하면 들어올 수 있고, 폴더마다 권한을 줘야 그 폴더가 보여요.

---

## 바깥에서 쓰기 (도메인·HTTPS)

집 밖에서 쓰려면 도메인과 HTTPS 를 붙이는 **리버스 프록시**를 앞에 두는 걸 권해요(nginx, Caddy, 시놀로지 "역방향 프록시", Nginx Proxy Manager 등).
공유기에서는 프록시의 443(그리고 80) 포트만 열고, Aurora 포트(3100)는 열지 마세요.

**프록시에 꼭 넣을 것**

- `http://<서버 IP>:3100` 으로 넘기고 `Host` 헤더를 그대로 넘겨요
- 요청 크기 제한을 **64MB 이상**으로(Aurora는 16MB 조각으로 올려요)
- 응답 버퍼링을 끄고, 읽기 시간 제한을 길게(실시간 갱신이 연결 하나를 오래 열어 둬요)

**Aurora 쪽 `.env`**

```ini
PUBLIC_URL=https://nas.example.com     # https 로 바꾸면 로그인 쿠키가 HTTPS 에서만 오가요
TRUST_PROXY=192.168.0.5                # 프록시 서버 IP. 그래야 방문자의 진짜 IP가 기록돼요
```

> 프록시가 Aurora와 같은 컴퓨터에 있으면 `TRUST_PROXY=127.0.0.1` 이에요.
> `TRUST_PROXY` 를 빼먹으면 모든 방문자가 프록시 IP 하나로 보여요.

**Caddy** (인증서를 알아서 받아요) — `Caddyfile`:

```caddy
nas.example.com {
    request_body {
        max_size 70MB
    }
    reverse_proxy 192.168.0.10:3100 {
        flush_interval -1
    }
}
```

**nginx**:

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name nas.example.com;
    ssl_certificate     /etc/letsencrypt/live/nas.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/nas.example.com/privkey.pem;

    client_max_body_size 70m;

    location / {
        proxy_pass http://192.168.0.10:3100;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_request_buffering off;
        proxy_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
server {
    listen 80;
    server_name nas.example.com;
    return 301 https://$host$request_uri;
}
```

**시놀로지 역방향 프록시**: 제어판 → 로그인 포털 → 고급 → 역방향 프록시 → 만들기.
소스 `HTTPS` / `nas.example.com` / `443`, 대상 `HTTP` / `localhost` / `3100`.
`.env` 는 `TRUST_PROXY=127.0.0.1` 로 해요. 인증서는 제어판 → 보안 → 인증서에서 Let's Encrypt 로 받아요.
(시놀로지 역방향 프록시는 아직 직접 시험해 보지 못했어요. 실시간 갱신이나 큰 파일 올리기가 안 되면 위 nginx 처럼 따로 된 프록시를 쓰세요.)

**Cloudflare 를 쓰면**: 무료 요금제는 요청 하나가 100MB 를 넘으면 막지만, Aurora는 16MB 조각으로 올려서 괜찮아요.
Cloudflare 앞에서 방문자 IP를 보려면 프록시가 `CF-Connecting-IP` 를 `X-Forwarded-For` 로 넘기게 하거나 Cloudflare IP 대역을 믿도록 설정해야 해요.

---

## 드라이브로 연결하기 (WebDAV)

윈도우 탐색기나 맥 Finder, WebDAV 를 쓰는 앱(rclone, 폰의 파일 앱 등)에서 내 파일을 네트워크 드라이브처럼 써요.

1. 관리자가 **관리 → 설정 → 드라이브 연결** 을 켜요(처음에는 꺼져 있어요).
2. 각자 **내 정보 → 드라이브 연결** 에서 앱 비밀번호를 만들어요. 로그인 비밀번호로는 연결되지 않아요.
3. 주소 `https://nas.example.com/dav`, 내 아이디, 앱 비밀번호를 넣어요.
   - 윈도우: 탐색기 → 내 PC → 네트워크 드라이브 연결 → "다른 자격 증명을 사용하여 연결" 켜기
   - macOS: Finder → 이동 → 서버에 연결

알아 둘 것:

- 바깥에서는 **https 주소로만** 연결돼요. 윈도우 탐색기는 집 안에서도 http 주소에는 연결하지 않아요.
- 윈도우 탐색기는 처음 설정으로 **50MB 넘는 파일을 못 받아요**(윈도우의 제한이에요). 큰 파일은 사이트에서 받는 게 나아요.
- 드라이브로 올리는 파일은 조각으로 나뉘지 않아요. 리버스 프록시나 Cloudflare 가 한 번에 받는 크기(Cloudflare 무료는 100MB)보다 큰 파일은 사이트에서 올려 주세요.
- nginx 를 앞에 두었으면 `client_max_body_size`(위의 nginx 예시는 70m)가 드라이브로 올리는 파일 하나의 최대 크기가 돼요. 더 큰 파일도 드라이브로 올리려면 늘려 주세요.
- nginx 는 `Destination` 헤더와 `PROPFIND` 같은 요청을 그대로 넘겨 줘요. 따로 막아 둔 설정이 있으면 `/dav` 는 풀어 주세요.
- 폴더를 통째로 복사하는 건 사이트에서만 돼요(rclone 처럼 파일마다 복사하는 앱은 괜찮아요).

---

## CDN 을 다른 도메인으로

파일 폴더의 `CDN` 폴더에 있는 파일을 `https://cdn.example.com/파일이름` 처럼 따로 된 도메인에서 내보낼 수 있어요.
그 도메인에서는 CDN 파일만 열리고, 로그인 화면·관리 화면·API 는 열리지 않아요.

1. DNS 에 `cdn.example.com` 을 사이트와 같은 곳으로 향하게 추가해요.
2. 프록시에 `cdn.example.com` 을 하나 더 만들어 똑같이 `http://<서버 IP>:3100` 으로 넘겨요. `Host` 헤더를 그대로 넘겨야 해요.
3. 최고관리자로 **관리 → 설정 → CDN 주소** 에 `https://cdn.example.com` 을 넣고 저장해요. 파일 화면의 'CDN 링크 복사'가 새 주소로 바뀌어요.

사이트 주소 링크(`사이트주소/cdn/파일이름`)도 계속 열려요. **관리 → 설정 → 사이트 주소로도 열기** 로 끌 수 있어요(CDN 주소가 있을 때만).
CDN 을 끄면(**관리 → 설정 → CDN 공개 폴더**) 두 주소 모두 바로 막혀요.

---

## 메일·디스코드 연결

**메일 (가입 인증, 아이디·비밀번호 찾기)** — `.env` 에:

```ini
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=aurora@example.com
SMTP_PASS='앱 비밀번호'
MAIL_FROM=aurora@example.com
```

- 465 포트면 `SMTP_SECURE=true`. 587 은 항상 TLS 로 올려서 보내요.
- Gmail 은 2단계 인증을 켜고 **앱 비밀번호**를 만들어 `SMTP_PASS` 에 넣어요(`smtp.gmail.com`, 587).
- 메일 서버를 IP 로 부르는데 인증서 이름이 다르면 `SMTP_TLS_NAME=인증서도메인`.
- 비밀번호는 `.env` 에만 두고, 이 파일을 다른 사람과 나누지 마세요.

**디스코드 계정 연결**

1. [discord.com/developers/applications](https://discord.com/developers/applications) → New Application
2. OAuth2 → Redirects 에 `<PUBLIC_URL>/api/auth/discord/callback` 추가(예: `https://nas.example.com/api/auth/discord/callback`)
3. Client ID 와 Client Secret 을 `.env` 에:
   ```ini
   DISCORD_CLIENT_ID=...
   DISCORD_CLIENT_SECRET=...
   ```
4. Aurora를 다시 켜면 회원 화면에 "디스코드 연결" 이 생겨요.

디스코드 **알림**(가입 신청·로그인 차단 등을 채널로)은 `.env` 가 아니라 **관리 → 설정** 에서 웹훅 주소를 넣어요.

`.env` 를 바꾼 뒤에는 Aurora를 다시 켜야 해요(Docker: `docker compose up -d`, 그 밖: 껐다 켜기).

---

## 설정 값

`.env`(또는 compose 의 `environment:`)에 넣는 값이에요. 사이트 이름, 가입 허용, 한도, 속도 제한, 약관, CDN, 서버 위치, 디스코드 알림 같은 나머지는 전부 **관리 → 설정** 화면에서 바꿔요.

| 이름 | 뜻 | 기본 |
|---|---|---|
| `PORT` | Aurora가 듣는 포트 | `3000` (예시 파일은 `3100`) |
| `HOST` | 들을 주소. 이 컴퓨터에서만 열려면 `127.0.0.1` | `0.0.0.0` (모두) |
| `PUBLIC_URL` | 바깥에서 보이는 주소(메일 링크, 디스코드, 쿠키) | `http://localhost:<PORT>` |
| `TRUST_PROXY` | 리버스 프록시 IP (여러 개면 쉼표, `10.0.0.0/8` 같은 대역도 돼요) | 없음 |
| `FILES_ROOT` | 파일 폴더 (Docker 는 compose 의 `/data/files` 로) | Docker `/data/files`, 그 밖 `./data/files` |
| `DATA_DIR` | 데이터 폴더 (Docker 는 compose 의 `/data/db` 로) | Docker `/data/db`, 그 밖 `./data` |
| `TZ` | 시간대 ("오늘" 다운로드량, 기록 시각) | Docker `Asia/Seoul`, 그 밖 컴퓨터 설정 |
| `PUID`, `PGID` | (Docker) root 대신 이 사용자 번호로 돌기 | 없음 (root) |
| `PGROUPS` | (Docker) PUID 로 돌 때 함께 둘 그룹 번호(쉼표) | 없음 |
| `FFMPEG_PATH` | ffmpeg 위치 (Docker 는 들어 있어요) | `ffmpeg` |
| `UPLOAD_CHUNK_SIZE` | 올릴 때 조각 크기 (1M~64M) | `16M` |
| `UPLOAD_PARALLEL` | 동시에 올리는 조각 수 (1~16) | `3` |
| `CDN_URL` | 'CDN 주소' 설정의 처음 값 (이후엔 관리 → 설정) | 없음 |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | 메일 | 없음 (메일 꺼짐) |
| `SMTP_SECURE` | 465 포트면 `true` | 없음 |
| `SMTP_TLS_NAME` | 메일 서버 인증서 이름이 호스트와 다를 때 | 없음 |
| `SMTP_INSECURE` | `true` 면 메일 서버 인증서를 확인하지 않아요(권하지 않아요) | 없음 |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | 디스코드 계정 연결 | 없음 (꺼짐) |
| `LOG_LEVEL` | 로그 자세함 (`info`, `warn`, `debug`) | `info` |

---

## 업데이트·백업·지우기

**업데이트**

| 설치 방법 | 명령 |
|---|---|
| Docker (리눅스·Windows·Mac) | `docker compose pull && docker compose up -d` (compose 폴더에서) |
| 시놀로지 | Container Manager → 프로젝트 → aurora → 작업 → **빌드** (`pull_policy: always` 라 새 이미지를 받아요) |
| Docker 없이 | `git pull && npm ci && npm run build` 후 다시 켜기 |

- 새 버전이 나오면 최고관리자 화면 위쪽에 알려 줘요. 서버가 매시 정각에 ghcr.io 에 버전 목록만 물어보고, 이 사이트에 대한 정보는 보내지 않아요. **관리 → 설정 → 새 버전 알림** 으로 끌 수 있어요.
- 업데이트하면 열려 있던 화면도 알아서 새로고침돼요(입력 중일 때는 기다려요).
- 데이터베이스는 새 버전이 켜질 때 알아서 바뀌어요. **옛 버전으로 되돌리기 전에는 백업**해 두세요.

**백업**

**데이터 폴더**(Docker 예시에서는 compose 폴더의 `db`)만 챙기면 돼요. 회원, 설정, 권한, 공유 링크, 기록이 다 여기 있어요.
켜 둔 채로 복사해도 되지만, 가장 안전한 건 잠시 끄고(`docker compose stop`) 복사하는 거예요. 내 파일은 원래 폴더에 그대로 있으니 평소 하던 대로 백업하세요.

Aurora가 하루에 한 번 데이터베이스를 데이터 폴더의 `backups` 에 복사해 두기도 해요(최근 7개, 개수는 관리 → 설정에서). 다만 같은 디스크에 있으니 디스크 고장에는 대비가 안 돼요. 데이터 폴더를 다른 곳에도 복사해 두세요.

최고관리자는 관리 → 개요 → **백업 내려받기**로 켜 둔 채 데이터베이스만 zip 으로 받을 수도 있어요(되살리는 방법이 같이 들어 있어요. 회원 메일 주소 같은 개인정보가 있으니 안전한 곳에 두세요).

**지우기**

1. 컨테이너를 지워요(`docker compose down`, 시놀로지는 프로젝트 삭제). Docker 없이 설치했으면 서비스·작업을 지워요.
2. 데이터 폴더와, 파일 폴더 안의 `.aurora` 폴더(휴지통, 올리던 조각)를 지워요.

내 파일은 건드리지 않아요. 단, **휴지통에 있던 파일은 `.aurora` 와 함께 사라지니** 먼저 비우거나 꺼내 두세요.

---

## Aurora가 바깥에 연결하는 곳

| 어디 | 왜 | 끄는 방법 |
|---|---|---|
| `api.open-meteo.com`, `geocoding-api.open-meteo.com` | 하늘에 보여 줄 날씨(CC BY 4.0), 도시 이름 찾기. 무료 API 라 비상업용으로만 쓸 수 있어요 | 날씨는 관리 → 설정 → 날씨 반영 |
| `nominatim.openstreetmap.org` | 좌표로 동네 이름 찾기(하늘에 보이는 장소 이름, © OpenStreetMap 기여자, ODbL) | 관리 → 설정 → 보는 사람 위치 따라가기 |
| `ipwho.is` | 위치를 허락하지 않은 방문자 근처의 하늘(접속 IP 로 도시를 어림) | 관리 → 설정 → 보는 사람 위치 따라가기 |
| `ghcr.io` | 새 버전 확인 (버전 목록만) | 관리 → 설정 → 새 버전 알림 |
| `discord.com` | 디스코드 계정 연결·웹훅 알림 | 설정 안 하면 안 해요 |
| 내 메일 서버 | 인증·찾기 메일 | 설정 안 하면 안 해요 |

내 파일이나 회원 정보를 이 서비스들로 보내지 않아요. 날씨는 좌표(도시 단위)만, 도시 찾기는 방문자 IP만 물어봐요. (활동 기록의 나라는 Cloudflare 를 거칠 때만 나와요)

---

## 문제 해결

**`/setup` 이 "집 안 네트워크에서만" 이라며 안 열려요**
같은 공유기에 연결된 기기에서 `http://<서버 IP>:3100/setup` 으로 여세요(도메인·휴대폰 데이터로는 안 돼요). 프록시를 거친다면 `TRUST_PROXY` 를 확인하세요.

**폰에서 안 들어가져요 (PC 에서는 돼요)**
방화벽(Windows 방화벽, ufw, firewalld)에서 포트를 열었는지, 폰이 같은 와이파이인지 확인하세요. 주소는 `localhost` 가 아니라 서버 IP 여야 해요.

**활동 기록의 IP가 전부 똑같아요 / 모두 로그인 차단돼요**
Docker 라면 `network_mode: host` 인지, 프록시를 쓰면 `TRUST_PROXY` 에 프록시 IP를 넣었는지 확인하세요. 막힌 IP·기기는 **관리 → 접속 기기** 에서 풀 수 있어요.

**큰 파일 올리기가 중간에 실패해요**
프록시의 요청 크기 제한(nginx `client_max_body_size`)이 64MB 이상인지 확인하세요.

**올리기·폴더 만들기가 "권한 없음" 이에요**
Aurora를 돌리는 사용자(PUID 또는 Windows 서비스 계정)가 파일 폴더에 쓸 수 있는지 확인하세요. 시놀로지는 `PGROUPS=101` 이 필요할 수 있어요.

**영상 썸네일이 안 생겨요**
Docker 가 아니면 ffmpeg 가 설치돼 있는지(`ffmpeg -version`) 확인하세요. 안 보이면 `FFMPEG_PATH` 로 위치를 알려 주세요.

**실시간 갱신이 안 돼요 (다른 기기에서 바꾼 게 새로고침해야 보여요)**
프록시의 응답 버퍼링을 끄세요(nginx `proxy_buffering off;`, Caddy `flush_interval -1`).

**관리자 비밀번호를 잊었어요**
메일을 설정했으면 로그인 화면의 **비밀번호 찾기**를 쓰세요. 다른 관리자가 있으면 그 계정으로 **관리 → 회원** 에서 바꿀 수 있어요.

**로그 보기**
Docker `docker logs aurora --tail 100`, systemd `journalctl -u aurora -n 100`, 그 밖은 켜 둔 창.

---

## 개발

```bash
npm ci
npm run dev:server     # API 서버 (http://localhost:3000, .env 를 읽어요)
npm run dev:web        # 화면 (Vite, API 는 dev 서버로 넘김)
npm test               # 테스트
npm run typecheck      # 타입 검사
```

- 서버: Node.js 24+ (TypeScript 를 바로 실행), Fastify, `node:sqlite`, sharp, ffmpeg
- 화면: React 19, Vite, Tailwind CSS 4, TanStack Query, 글꼴 Noto Sans KR
- `main` 에 push 하면 GitHub Actions 가 amd64·arm64 이미지를 만들어요. `vX.Y.Z` 태그를 push 하면 그 버전 태그가 붙어요.
- 버전마다 바뀐 점은 [CHANGELOG](CHANGELOG.md), 보안 문제를 알리는 방법은 [SECURITY](SECURITY.md)에 있어요.

---

## 라이선스

Aurora는 **[PolyForm Strict License 1.0.0](LICENSE)** 으로 공개해요. 소스를 볼 수 있지만 오픈소스는 아니에요.
아래는 쉽게 풀어 쓴 요약이고, 정확한 내용은 [LICENSE](LICENSE) 원문을 따라요.

**돼요**
- 개인이 집이나 취미로 설치해서 쓰기
- 학교·자선단체·공공기관 같은 비영리 단체에서 쓰기
- 설정 바꾸기, 이 저장소의 소스를 그대로 빌드해서 설치하기

**허락 없이는 안 돼요**
- 돈을 버는 데 쓰기 (팔기, 유료 서비스로 운영하기 등)
- 코드 고치기, 일부를 가져다 다른 프로그램 만들기
- 복사본을 다른 곳에 올리거나 나눠 주기 (대신 이 저장소 주소를 알려 주세요)

회사에서 쓰고 싶거나, 고치거나 나눠 주고 싶다면 먼저 [이슈](https://github.com/h4ru1012/aurora/issues)로 물어봐 주세요.

Aurora 안에 들어 있는 다른 사람들의 소프트웨어와 글꼴(React, Fastify, sharp, Noto Sans KR 등)은 위 조건이 아니라 **각자의 라이선스**를 따라요.
전체 목록과 원문은 설치한 사이트의 `/licenses.txt` 에 있어요.
