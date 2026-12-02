# NAS에 올리기 (ftp.h4ru.xyz)

순서: **NAS → 설치 마법사(LAN) → 라즈베리파이 nginx → Cloudflare DNS**

이미지는 `main` 에 push 할 때마다 GitHub Actions가 `ghcr.io/h4ru1012/aurora:latest` 로 만들어요.
NAS는 vidhost 때 `docker login ghcr.io` 를 해 둬서 그대로 받을 수 있어요.

## 1. NAS (SSH: `ssh -p 2020 haru@192.168.219.200`)

```bash
sudo mkdir -p /volume1/docker/aurora && cd /volume1/docker/aurora
sudo tee docker-compose.yml > /dev/null <<'EOF'
services:
  aurora:
    image: ghcr.io/h4ru1012/aurora:latest
    pull_policy: always
    container_name: aurora
    restart: unless-stopped
    env_file: .env
    network_mode: host
    environment:
      PORT: "3100"
    volumes:
      - ./db:/data/db
      - /volume2/ftp:/data/files
EOF
sudo tee .env > /dev/null <<'EOF'
PUBLIC_URL=https://ftp.h4ru.xyz
TRUST_PROXY=192.168.219.199
EOF
sudo docker compose up -d && sleep 3 && sudo docker logs aurora --tail 15
```

로그에 `처음 실행이에요. LAN에서 …/setup 을 열어` 가 보이면 성공이에요.

## 2. 설치 마법사

집 안 PC에서 **http://192.168.219.200:3100/setup** 을 열어 끝내요.
(끝나기 전에는 바깥 접속이 막혀 있어서, 도메인으로는 안 열려요.)

## 3. 라즈베리파이 nginx

[`ftp.h4ru.xyz.conf`](ftp.h4ru.xyz.conf) 를 `/etc/nginx/sites-available/ftp.h4ru.xyz` 로 넣고 켜요.
와일드카드 인증서(`*.h4ru.xyz`)를 그대로 써서 새 인증서는 필요 없어요.
같은 폴더의 [`install-pi.sh`](install-pi.sh) 를 쓰면 검사에 실패할 때 자동으로 되돌려요.

## 4. Cloudflare DNS

`vid` 레코드와 똑같이 `ftp` 레코드를 하나 추가해요 (같은 대상, 프록시 켜짐).

## 업데이트

```bash
cd /volume1/docker/aurora && sudo docker compose pull && sudo docker compose up -d
```

## 알아 둘 것

- `network_mode: host` 는 꼭 필요해요. 브리지(`ports:`)로 켜면 Synology Docker 가 방문자 주소를 `172.x.0.1` 로 바꿔서 활동 기록 IP 가 다 같아지고, 로그인 실패 제한이 모두에게 걸려요.

- `/volume2/ftp` 안에 `.aurora` 폴더가 생겨요 (휴지통, 올리는 중인 파일). 화면에는 안 보여요.
- 기본은 root 로 돌아요. `.env` 에 `PUID`·`PGID` 를 적으면 그 NAS 사용자로 돌아요(더 안전해요). 아래 "root 대신 NAS 사용자로 돌리기" 참고.

## root 대신 NAS 사용자로 돌리기

1. NAS 에서 쓸 사용자 번호를 확인해요: `id haru` → `uid=1026(haru) gid=100(users)` 처럼 나와요.
2. 그 사용자가 `/volume2/ftp` 공유 폴더에 읽기/쓰기 권한이 있는지 DSM → 공유 폴더 → 권한에서 확인해요.
3. 예전에 root 로 올라간 파일은 그 사용자가 못 고칠 수 있어요. 한 번만 주인을 바꿔 줘요:
   `sudo find /volume2/ftp -user root -exec chown 1026:100 {} +`
4. compose 의 `environment:` 에 `PUID: "1026"`, `PGID: "100"` 을 넣고 Container Manager 에서 다시 빌드해요.
   (데이터베이스·썸네일·휴지통 폴더의 주인은 켜질 때 자동으로 바뀌어요.)
5. **시놀로지 주의 (2026-12-02 에 겪음)**: `docker` 공유 폴더는 보통 administrators 그룹에만 쓰기를 줘요.
   aurora 는 PUID 로 바뀔 때 다른 그룹을 다 떼서, 그대로면 `attempt to write a readonly database` 로 켜지자마자 꺼져요(502).
   `id haru` 에 `101(administrators)` 가 보이면 `PGROUPS: "101"` 도 같이 넣어요.
   확인: SSH 에서 haru 로 `touch /volume1/docker/aurora/db/test.txt && echo OK` 가 `OK` 면 이 방법으로 돼요.

되돌리려면 넣은 줄을 지우고 다시 빌드하면 돼요.
- 데이터베이스·썸네일은 `/volume1/docker/aurora/db` 에 있어요. 백업은 이 폴더만 챙기면 돼요.
