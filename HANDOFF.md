# aurora 인계 문서 (다른 계정/세션에서 이어서 하기)

> 마지막 정리: **2026-12-01** (계정 한도 때문에 다른 계정으로 넘김). 이 파일 → `PROGRESS.md`(기능 목록, 아래쪽이 최신) 순서로 읽으세요.
> 사용자는 "하루"(GitHub h4ru1012). **한국어, 쉬운 말, "~해요" 말투, 이모지 없음.**
> 사용자는 Remote Control(폰)로 볼 때가 많아요. 마지막 답장만 읽어도 알 수 있게 써요(무엇을 했고, 무엇을 확인 못 했고, 사용자가 뭘 해야 하는지).

## 0. 지금 바로 이어서 할 것 (2026-12-01 기준)

**운영 상태**: 운영(ftp.h4ru.xyz)은 **0.3.3**. 사용자가 NAS 빌드까지 했고, 관리 → 설정 → 디스코드에서 세 값 모두 '받음', 메일 테스트도 됨, 디스코드 앱 Redirects(`https://ftp.h4ru.xyz/api/auth/discord/callback`) 등록, 약관을 기본 문구로 초기화하고 '다시 동의 받기' 적용까지 사용자가 함.

**▶▶▶▶ 지금 하는 일: 완전히 새 UI 후보 5개 (2026-12-03)** — 2.1.0 을 올린 뒤에도 사용자가 "뭔가 아쉽다", Claude Design 으로 완전히 다른 UI 후보 5개를 요청. Design 캔버스 https://claude.ai/artifact/NrwBELtQM3xM6huw4PYPyB (slug b108be74-d6ad-4447-a831-14bc7a757e6a, 원본 사본 `docs/design/v3-candidates/`). 모두 스토리지 첫 화면, PC 1280×820, Noto Sans KR, 예시 데이터:
- 1 스포트라이트(Main): 사이드바 없이 위쪽 알약 메뉴, 가운데 큰 검색 + 빠른 칩, 자주 가는 폴더 6칸 타일, 최근 파일 2열.
- 2 벤토(Bento): 따뜻한 베이지 바탕, 진한 남색 아이콘 레일, 크고 작은 타일(저장 공간 도넛, 이번 주 사진 모자이크, 공유 링크 수, 곧 끝나는 링크, 폴더 줄, 끌어다 놓기 칸), 연두 포인트.
- 3 프로(Pro): 아이콘 레일 + 폴더 나무 + 열 있는 목록 + 오른쪽 미리보기·정보 칸(파인더/탐색기형, 촘촘).
- 4 볼드(Bold): 크림 바탕, 굵은 검정 테두리와 그림자, 쨍한 색 폴더 카드, 큰 올리기 원 버튼.
- 5 갤러리(Gallery): 어두운 바탕, 날짜별 사진 격자, 아래 가운데 떠 있는 독 메뉴.
- 사용자 반응: "다 마음에 안 듦, 2·3번이 겨우 될까 말까", 취향 질문(첫 화면·밀도·메뉴·분위기)엔 전부 "모르겠어". → 말로 묻지 말고 보여 주기. 같은 캔버스에 추가(2026-12-03):
  - 2+3 섞기 PC(Mix: 남색 아이콘 레일 + 하얀 폴더 나무 카드 + 목록 카드(사진처럼 보이는 썸네일) + 오른쪽 미리보기·정보·끌어다 놓기, 베이지 바탕, 연두 포인트, 아래 왼쪽 저장 공간 도넛)와 폰(MixPhone: 저장 공간·공유 타일, 최근 사진 4장, 폴더 목록, 아래 남색 탭 막대 + 연두 + 버튼).
  - 새 후보 6 모노(흑백·가는 선·큰 글자 폴더 표) / 7 칸 넘기기(폴더가 옆으로 열리는 열 보기 + 미리보기) / 8 말랑(연보라 톤, 아주 둥근 카드, 알약 메뉴) / 9 타임라인(누가 언제 뭘 올렸는지 흐름 + 이번 주 숫자) / 10 하늘(노을 산 그림 머리 + 큰 검색 + 사진 표지 폴더 카드).
- 사용자 "계속 후보 만들어줘" → 11~15 추가(2026-12-03): 11 오로라(밤하늘 남색 + 흐린 오로라 빛 띠, 이름 그대로) / 12 서랍 탭(베이지, 폴더가 종이 서류철 탭, 앨범은 살짝 기운 사진 카드) / 13 커맨드 센터(어두운 관리판: CPU·메모리·온도·네트워크, 디스크, 옮기는 중, 촘촘한 목록, 단축키) / 14 줄줄이 진열(이어 보기 큰 카드 + 종류별 가로 줄) / 15 데스크톱(노을 바탕화면에 폴더 아이콘, 폴더 창, 올리는 중 창, 아래 독).
- 또 "계속" → 16~20 추가: 16 두 칸(왼쪽·오른쪽 폴더 나란히, 가운데 옮기기·복사 버튼, 아래 고른 개수 막대) / 17 용량 지도(트리맵: 큰 폴더가 큰 칸, 옆에 가장 큰 파일 목록) / 18 볼록 오목(회색 바탕 뉴모피즘, 저장 공간 다이얼) / 19 코르크보드(폴라로이드 폴더 + 포스트잇 저장 공간·공유 + 줄 노트 최근) / 20 쉬운 화면(가족용 큰 글씨, 큰 버튼 4개: 사진 보기·올리기·보내기·찾기).
- 또 "계속" → 21~25 추가: 21 인디고 다듬기(지금 V2 를 그대로 고급스럽게: 흰 메뉴 칸에 왼쪽 인디고 줄, 요약 카드, 폴더 색 타일 목록 — 비교 기준) / 22 바우하우스(빨강·노랑·파랑 큰 도형, 큰 33%) / 23 별자리(어두운 하늘, 폴더가 별, 크기=용량, 점선 연결) / 24 클레이(말랑한 입체 폴더, 파스텔, 둥근 알약 메뉴) / 25 미리보기 우선(어두운 뷰어, 가운데 큰 사진, 아래 필름 줄, 왼쪽 목록, 오른쪽 정보).
- **처음으로 끌린 것: 10번 하늘 — "하늘 배너랑 '어서 와요' 같은 인사말은 마음에 든다"** (2026-12-03). 그 방향 갈래를 그림: 10-A 낮 하늘(왼쪽 메뉴 유지 + 배너 아래 걸친 검색 + 실제 폴더 목록 + 방금 올라온 사진) / 10-B 밤 오로라 하늘(10번 구조 그대로, 별·오로라·산) / 10-C 내 사진을 배너로 + 폴더 안에서는 150px 얇은 배너(폴더 이름·경로·'배너 사진 바꾸기') / 10-D 시간마다 바뀌는 하늘 4장(아침·낮·저녁·밤, 인사말도 바뀜: "좋은 아침이에요", "좋은 오후예요", "오늘 하루도 수고했어요", "좋은 밤이에요") / 10-E 폰(저녁 하늘 배너 + 걸친 검색 + 표지 폴더 2열 + 아래 탭 막대 가운데 +).
- **다음: 사용자가 10-A~E 중 어느 갈래(메뉴 위치·하늘 종류·시간 변화·내 사진 배너)가 좋은지 고르면, 실제 앱에 옮기기(3.0.0 후보). 배너는 CSS 그림(또는 사용자 사진)으로, 인사말은 시간대별로.**
- **사용자 결정 (2026-12-03): A+B+D 합치기** — 메뉴·파일 목록은 10-A, 큰 배너는 10-B, 시간마다 하늘이 바뀌고 해·달 위치가 움직이는 건 10-D. **밤에는 무조건 오로라** (이스터에그 아님, 사용자가 정정). 캔버스 'A + B + D 합침': SkyMerge(Tweaks 의 hour 0~23), SkyMergeMorning/Evening/Night(7·18·23시, SkyMerge 를 dc-import), 하늘 그림은 부품 SkyScene(hour·width·height props; 여러 겹 하늘, 해 빛무리, 뭉게구름, 산 4겹, 밤엔 별·은하수·오로라 커튼·달). 해는 6~18시, 달은 18~6시에 같은 호를 따라 움직임. 인사말: 5~9 아침 "좋은 아침이에요", 9~16 "좋은 오후예요", 16~19 "오늘 하루도 수고했어요", 19~5 "좋은 밤이에요".
- **그다음 사용자 요청: "진짜 사진처럼 엄청 현실적이게"** — CSS 그림으로는 사진처럼 못 함. 사진 출처(무료 사진 내려받기는 허락 필요 / 사용자 사진 / WebGL 하늘 계산)를 사용자에게 묻는 중. 폰 화면(SkyMergePhone)은 아직 안 그림(캔버스에 자리만 있음).
- 사진 대신 **코드로 사진처럼** 해 보기로 함 → `docs/design/sky-shader.html` (WebGL1 조각 셰이더 하나): 대기 산란 계산(Rayleigh+Mie, 16×8 걸음), 햇빛 색은 공기 통과 계산, 높은 구름 층(fbm, 해 쪽 그늘·은빛 테두리), 산 4겹(멀수록 지평선 하늘색으로 흐려짐), 밤엔 별 3겹·은하수·오로라(층층 접힌 노이즈 커튼)·달, ACES 톤 매핑. 해는 6~18시 호(고도 = 0.95·sin^1.6 − 0.03), 달은 18~6시. 한 번만 그리고 멈춤(시간 바뀔 때·창 크기 바뀔 때 다시 그림), '움직이기' 켜면 구름·오로라가 천천히 움직임. WebGL 없으면 그라데이션으로 대신. 주소 뒤 `?h=13` 으로 시간 지정(파일 미리보기에선 안 먹음, `setHour(h)` 로). 찍은 사진 `docs/design/sky-shots/`(아침 7·낮 13·저녁 17.5·밤 23). 처음엔 위쪽 하늘이 까맸음 — 지구 구 교차가 뒤쪽(음수 t)도 잡아서; `pp.x > 0` 일 때만 자르게 고침.
- 사용자 "더 현실적이게, 앨리어싱 심함, 오로라는 너무 심하게 말고" → 셰이더 2판: 오존 흡수 추가, 여러 번 튄 빛 대신 약한 보정(0.04), 해 원반 테두리 어둡게+빛무리, 구름 두 층(낮은 뭉게구름: 휜 fbm+가장자리 깎기, 해 쪽 3걸음 투과·powder·HG 위상 / 높은 새털구름), 멀리 구름은 잔무늬 줄이고 하늘에 섞음, 산 4겹: 능선 경계를 픽셀 크기로 부드럽게(smoothstep ±1px), 골짜기 안개, 해 쪽 비탈 밝게(넓은 간격 기울기 — 좁으면 세로 줄무늬 생김), 별은 최소 1픽셀 가우시안·적게(0.99), 밤 구름 80% 줄임, 오로라 0.16 로 은은하게(초록 + 위쪽 옅은 보라), 화면보다 1.5배로 그려 줄여 보여 줌, 가장자리 살짝 어둡게. 주의: Rayleigh 계수를 33.1e-6(파랑)로 키우면 지평선이 누렇게 됨 → 22.4e-6 유지.
- 사용자 "너무 사막 같아" (2026-12-04) → 산을 우리나라 숲처럼: 알베도 짙은 초록(가까운 겹은 침엽·활엽 섞인 숲 무늬, 2·3겹), 먼 산 안개색 hazeCol = hzCol 과 위쪽 하늘(skyTop)을 섞어 푸르게(해 낮을수록 0.88까지 파랑 쪽), 안개·골짜기 안개 양 줄임, 주변광도 위 하늘 위주, Mie 8e-6→5e-6(누런 연무 줄임). 아침·저녁은 이제 보랏빛·푸른 겹 능선 + 초록 앞산.
- 사용자 (2026-12-04): "12시쯤 해·달이 위로 넘어가 안 보임, 좀 키워줘" → 해·달 최고 높이를 화면 위쪽 끝보다 조금 아래(topEl = pitch + fov − 0.13), 좌우 폭은 화면 비율에 맞춤(azMax = 가로/세로·fov − 0.1, 폰처럼 좁아도 안 벗어남), 해 반지름 0.0047→0.03, 달 0.0046→0.032, 빛무리도 넓게. 가장자리에서 원이 옆으로 늘어나던 것은 각도 기반 시야(vAz = uv.x·fov / cos(vEl))로 고침. 오로라 0.16→0.12.
  - "반달도 보여줘" → 달 위상 uniform uPhase(−1 보름, 0 반달(오른쪽 밝음), 0.7 초승), 경계는 타원(xt = k·√(1−y²)), 어두운 쪽은 하늘에 아주 희미한 지구빛. 시험 페이지에 보름달·반달·초승달 버튼, `setMoon(k)`.
  - "배너를 아래로 더 키워" → 배너 높이 330→460px.
  - 사진: sky-shots/5-moon-half, 6-moon-crescent, 7-moon-full, 2-day-12, 8-tall-day-13, 9-tall-night-half-moon.
- **사용자가 보고 고를 차례.** 싫은 점을 말해 주면 그걸 빼며 좁히기. 고르면 폰·다른 화면 그리고 실제 앱에 옮기기(큰 바뀜이라 3.0.0 후보).

**▶▶▶ (끝남) V2 허전함 채우기 (2026-12-03, 새 계정)**
- 견본 6개를 만들어 보여 줌: https://claude.ai/artifact/X4DuE6o3vMEGEWknoxhf6h (원본 `docs/design/v2-fill.html`). 같은 스토리지 첫 화면을 0 지금 V2 / 1 머리 띠(옅은 인디고 그라데이션 띠 + 인사말 + 저장 공간·파일 수·공유 한 줄) / 2 요약 카드(저장 공간·최근 파일 사진 3장·공유 중 링크, 첫 화면에만) / 3 색 타일 폴더(맨 위 폴더를 큰 카드로, 종류별 연한 색: 사진 분홍·영상 주황·문서 파랑·CDN 청록, 용량 막대, 줄 높이 52) / 4 바탕 무늬·그림(아래쪽 빈 곳에 옅은 점무늬, 빈 폴더에 그림) / 5 추천 조합(얇은 띠 + 요약 카드 + 종류별 색 아이콘 + 줄 50 + 빈 화면 그림). 라이트·다크, PC·폰, '빈 폴더' 화면 전환 가능.
- 사용자가 **5 추천 조합**을 고르고, 이어서 **"애니메이션도 엄청 떡칠해줘"** → 물어보니 "Go crazy"(1.3.0 보다 더). 유리 효과는 빼고 움직임만.
- **2.1.0 로 실제 앱에 넣음 — 2026-12-03 사용자 허락으로 main push, 이미지 빌드 성공(run 47089397653, :latest). 태그 v2.1.0 은 안 붙임. 다음: 사용자가 NAS 에서 다시 빌드하고 써 본 뒤 너무 많은 움직임은 하나씩 빼기**:
  - 머리 띠: `AppShell` 의 `<main>` 위쪽에 `.hero-band`(옅은 인디고 그라데이션 + 흐린 빛 3개가 26~37초에 천천히 떠다님, 마우스 기기에서만 움직임). 모든 페이지 제목 뒤에 깔림.
  - 요약 카드: `web/src/components/HomeSummary.tsx` — 스토리지 첫 화면(rel '' 이고 컨테이너 아님)에만. 저장 공간(숫자 세어 올라감 + 종류별 색 막대 차오름), 최근 파일 3개(사진은 흐림→선명), 공유 중인 링크 수·내려받기 수·가장 먼저 끝나는 링크(공유 권한 있는 사람만). 폰은 최근 파일만. 아래에 '폴더 N개' 제목. FileBrowser 에 `top` prop 추가.
  - 폴더 색: `FileIcon.tsx` 의 `folderKind(name)` — 이름으로 짐작(사진/이미지/photo… 분홍, 영상/video… 주황, 음악 보라, 문서 파랑, CDN/공개/public 청록, 백업/다운로드 주황노랑). 나머지는 인디고 폴더 그대로. 목록 줄 높이 46→52(데스크톱).
  - 빈 화면 그림: `ui/misc.tsx` 의 `EmptyState art="folder|trash|search|link|clock"` — 둥실 떠 있는 그림 + 반짝이는 점. 빈 폴더·휴지통·공유 링크·검색·최근에 씀.
  - 움직임(index.css 끝 'Motion (2.1.0)'): 페이지 들어올 때(main 안 div 를 pathname 으로 key, anim-page), 목록·갤러리·카드·관리 표·사이드바 메뉴가 한 줄씩(`stagger`, 사이드바는 옆에서 미끄러져), 숫자 세어 올라감(`CountUp`, 관리 개요 카드도), 막대 차오름(`anim-fill`), 버튼 누르면 눌림+물결(`lib/motion.ts` startRipple, data-variant 로 채운 버튼은 흰 물결), 채운 버튼 위에 마우스 올리면 빛 지나감·그림자, 메뉴는 튀어나오고 닫힐 때도 애니메이션, 대화상자는 PC 에선 튀어나오고 폰에선 아래 시트가 밀려 올라옴, 체크 표시 튀어나옴, 스위치 누르는 동안 늘어남, 줄에 마우스 올리면 아이콘이 젤리처럼 통통, 갤러리 사진은 떠오르며 살짝 확대, 사이드바 아이콘 흔들림·현재 메뉴 왼쪽에 빛 막대, 폰 아래 탭 현재 아이콘 통통, + 버튼 돌며 나타남·누르면 돎, 로고에 가끔 빛이 지나감, 스켈레톤 반짝임.
  - 줄이는 곳: `prefers-reduced-motion` 이면 전부 거의 즉시. 계속 움직이는 띠의 빛은 마우스 기기((hover:hover) and (pointer:fine))에서만(폰 배터리).
  - 확인: 3101 에서 라이트·다크·폰(375px, 가로 넘침 없음)·갤러리·빈 폴더·공유 링크·휴지통·관리, 콘솔 오류 0, 테스트 29개, 빌드. 브라우저 창이 숨겨져 있어 애니메이션 자체(속도·느낌)는 눈으로 못 봄 — 끝 모습만 확인(document.getAnimations().finish()). 실제 폰 배터리·끊김도 못 봄.
- 3101 시험 사이트 준비 방법은 §5. 견본에 쓴 종류별 색 값은 v2-fill.html 의 `K` 에 있음.

**▶▶ 다른 계정에서 이어서 할 것 (2026-12-03 밤, 주간 한도로 넘김)**
- **지금 상태**: GitHub·이미지 최신 = **2.0.2 (Aurora V2)**, 릴리즈 끝. 로컬 HEAD 는 인계 문서 커밋만 더 있음(문서만이라 push 안 함 — push 하면 이미지 빌드가 돎, 늘 사용자에게 먼저 묻기). 운영 NAS(ftp.h4ru.xyz)는 아직 옛 버전일 수 있음 — 사용자가 compose 이미지 태그를 `1` → `latest`(또는 `2`)로 바꾸고 Container Manager 에서 빌드해야 V2 가 됨.
- **사용자의 마지막 의견**: V2 화면이 "뭔가 별론데" → 물어보니 **"밋밋하고 허전함"**(색·배치·크기 문제는 아니라고 고름). 다음 할 일 = V2 인디고 디자인은 유지하면서 허전함을 채우기. 1.3.0(리퀴드 글래스+애니메이션 떡칠)은 "과하고 산만함"으로 되돌렸던 이력이 있으니 **그 사이 정도**로. 아이디어(사용자에게 견본 먼저 보여 주고 고르게 할 것):
  - 내용 영역 위쪽에 옅은 인디고 그라데이션 띠/머리말(인사말·사이트 이름), 빈 공간에 은은한 바탕 무늬
  - 첫 화면(스토리지)에 요약 카드(저장 공간·최근 파일·공유 중인 링크) 한 줄
  - 폴더 아이콘·카드에 조금 더 색(종류별 색 타일을 살짝 진하게), 목록 줄 높이 약간 키우기
  - 빈 폴더·빈 휴지통 등 빈 화면에 그림(일러스트) 넣기
  - 움직임은 절제: 페이지 들어올 때 살짝, 메뉴/대화상자 열 때만
- **작업 방식(사용자 요청)**: 작업마다 커밋 + 이 파일 갱신(한도로 끊겨도 이어받게). 견본은 아티팩트 페이지로 보여 주고 고르게(지난 견본: 전체 화면 https://claude.ai/artifact/RzZR6v1hzNL8n9zEGPbmSk , 원본 `docs/design/screens-indigo.html`). 화면 확인은 3101 시험 사이트(HANDOFF §5, launch.json 에 aurora-check 를 잠깐 넣고 빼기)로 하고 사진을 찍어 보냄.
- **규칙 다시**: 글꼴 Noto Sans KR 하나(메모리 feedback_aurora_font), 버전은 고칠 때마다 올리기(다음은 2.1.0 이 자연스러움), push 전 묻기, 비밀값 채팅 금지, NAS·파이 변경은 명령만, 한국어 쉬운 말 "~해요", 마지막 답장만 봐도 알 수 있게.

**2.0.2 (2026-12-03, 올림·릴리즈 끝, 3d50e00)**: 사용자 "올려 줘" → main + v2.0.2 push, 태그·main 빌드 둘 다 성공(main 빌드의 테스트도 통과 — 2.0.1 고침 효과), GHCR·Docker Hub `latest`·`2`·`2.0.2` amd64+arm64 확인, Release v2.0.2. 운영 NAS 빌드는 사용자 몫(이미지 태그 1 이면 latest/2 로).: 사용자 "다시 한 번 더 꼼꼼히" → 다시 읽음: files.ts(경로: .., \, 제어문자, 숨김 이름, 심볼릭 링크 실제 위치까지), serve.ts(Range·beforeSend·304·PDF/HTML 보호 헤더), share.ts(잠금 쿠키 httpOnly·sameSite·비번 해시에 묶임, 실패 제한), update.ts(2.0.1 포함), 대화상자 버튼 수(3개 이상 없음). 고침: 창 너비 640~1024px 데스크톱에서 업로드 버튼이 숨고 + 버튼만 보여 '폴더 통째로 올리기'를 못 쓰던 것 → 업로드 버튼은 sm 이상에서 보이고 + 버튼은 sm 미만에서만, 갤러리 체크박스는 화면 너비가 아니라 터치 기기((hover:none))일 때 늘 보이게. 테스트 2번 돌려 29/29 둘 다 통과.

**2.0.1 (2026-12-03, 로컬 커밋, push 안 함)**: 2.0.0 main 빌드의 테스트가 한 번 실패(태그 빌드는 통과) — 서버 시작 15초 뒤 혼자 하는 확인이 진행 중일 때 '지금 다시 확인(fresh)'이 그 진행 중 결과(태그 바꾸기 전)를 그대로 받음. 고침: fresh 면 진행 중인 확인을 기다린 뒤 한 번 더 물음(update.ts). 테스트 29개 통과. 올리기는 사용자에게 물을 것.

**2.0.0 = Aurora V2 (2026-12-03, 올림·릴리즈 끝)**: main+v2.0.0 push, 태그 빌드 성공·main 빌드는 위 테스트 경쟁으로 실패(이미지는 태그 빌드가 latest·2·2.0.0 둘 다 amd64+arm64 로 올림, 로그인 없이 확인), GitHub Release v2.0.0. 설치 안내 Docs 도 V2·태그 2 로 고침.: 사용자 "V2 로 하고 코드 전체 꼼꼼히 확인하고 괜찮으면 올려". 확인: npm outdated 없음·audit 0, 서버 SQL 끼워 넣기(표·열 이름은 고정 목록뿐)·spawn(인자 배열)·라우트 권한(공개는 로그인/가입/공유 방문자뿐) 다시 봄, 1.1.3/1.2.x 서버 변경 다시 읽음, 3101 에서 모든 화면 돌며 콘솔 오류 0, 미리보기(늘 어두움)·새 폴더 대화상자(폰 아래 시트) 눌러 봄, 테스트 29개. README 태그 설명 `2`, 릴리즈 글 `docs/RELEASE-2.0.md`(이미지 태그 `1` 쓰는 사람은 `latest`/`2` 로 바꿔야 함 — `1` 은 1.2.3 에 머묾).

**1.3.1 (2026-12-03, 로컬 커밋, push 안 함)**: 사용자 "다 된 거야? 할 거 하고 전체 코드 리뷰" → v1.2.3 이후 바뀐 것 검토(서버·테스트는 v1.2.3 뒤로 안 바뀜 — 서버는 1.1.2 때 전체 점검 + 1.2.x 새 기능만 추가). 고친 것: ① 폴더 안에서 보기 바꾸면 전체 기본값까지 바뀌어 문서 폴더도 갤러리로 열리던 것 → 폴더 안 선택은 그 폴더에만(기본값은 검색·최근에서만 바뀜) ② 로고 그라데이션 id 에 useId 의 «»: 같은 글자 → 영문·숫자만 ③ 활동 기록 '읽기'·'편집' 배지 글자색이 어두운 테마용이라 라이트에서 흐림 → dark: 로 나눔. 확인: 관리(회원·활동 기록·접속 기기) 폰 너비에서 가로 넘침 없음. 남은 다듬을 거리(선택): 업로드 패널이 폰에서 + 버튼을 가림, 그룹·권한 편집 세부.

**▶ (끝남) 인디고 새 디자인을 실제 앱에 적용 (2026-12-03 시작, 1.3.0 으로 낼 예정)**
사용자 요청: "일단 커밋하고 작업해, 한도가 얼마 안 남아서 끊길 수 있으니 작업마다 기록해서 다른 계정에 넘길 수 있게". → 단계마다 커밋 + 이 체크리스트 갱신. push 는 사용자에게 묻고.
- 목표 모양 = `docs/design/screens-indigo.html`(29개 화면, 브라우저로 열면 라이트/다크·PC/폰 전환) — 이 파일의 CSS 토큰(.t-light/.t-dark)과 배치를 그대로 옮기는 게 기준.
- 규칙: 글꼴 Noto Sans KR 하나(Inter 빼기), 유리·흐림·과한 애니메이션 없음, 강조색 한 가지(라이트 #4f46e5 / 다크 #6366f1), 사이드바 인디고(라이트 #1e1b4b / 다크 #17143d), 폰은 위쪽 바 인디고 + 아래 탭 바 + + 버튼, 메뉴·대화상자는 폰에서 아래 시트.
- 라이트/다크: 기기 설정 따라감(index.html 의 class="dark" 고정을 바꿈). 하드코딩된 `white/[..]` 클래스는 테마 따라 바뀌는 `tint/[..]` 로.
- 체크리스트(끝나면 [x]):
  - [x] 1 토큰·글꼴·라이트/다크 전환 — index.css 토큰을 라이트(:root)/다크(@media prefers-color-scheme) 로, `dark:` 변형도 media 로(CSP 가 inline script 막아서 html class 방식 못 씀), 새 토큰 --sidebar* / --tint(+ Tailwind color-tint·sidebar*), 반지름 10px 로 줄임, bg-primary-gradient·bg-logo-gradient 는 단색, Inter 패키지 제거(Noto Sans KR 만), index.html theme-color 두 개(라이트 #1e1b4b/다크 #17143d), Toaster theme=system, 모든 `bg-white/`·`border-white/` → `-tint/`
  - [x] 2 틀 — AppShell: 사이드바 bg-sidebar(236px, 항목 h-9, 즐겨찾기, 저장 공간·서버 카드는 흰 반투명), 위쪽 바는 폰에서 인디고(lg 이상은 흰/짙은 바탕 + 아래 선), 검색창도 폰/PC 모양 다름, 로그아웃은 계정 메뉴 안으로(빨간 버튼 없앰), 폰 아래 탭 바는 꽉 찬 바(떠 있는 알약 아님). + 버튼(FAB)은 권한을 아는 Files 쪽에서 넣을 것(4단계)
  - [x] 3 기본 부품 — 버튼 작게(sm 32/md 36/lg 44, 아이콘 16), primary 단색·glass 는 흰 바탕+테두리, 입력 h-10 rounded-lg, 라벨 작은 회색, 대화상자는 폰(sm 미만)에서 아래 시트+손잡이, 메뉴 항목 h-9, 탭은 밑줄형, 스위치·체크박스 작게, 배지 테두리 없음, 빈 화면 아이콘 인디고 연한 바탕
  - [x] 4 파일 화면 — FileIcon: 종류별 연한 색 타일(폴더는 인디고 폴더 그림만, 표는 초록), 크기 클래스는 통째로 써야 Tailwind 가 찾음. Files: 보기 방식을 폴더마다 `aurora:view:<경로>` 에 기억, 안 정한 폴더는 사진·영상이 60% 이상이고 3개 이상이면 갤러리로 엶(격자 이름을 '갤러리'로), 제목 22~24px, 목록은 카드 없이 얇은 줄, 갤러리는 카드 없이 큰 사진(선택은 사진 둘레 고리), 폰은 업로드 버튼 대신 오른쪽 아래 + 버튼, 선택 막대·끌어 놓기 덮개 정리. UploadPanel 은 그대로(나중에 손볼 만함)
  - [x] 5 미리보기 — 늘 어두운 화면: index.css 에 `.force-dark`(다크 토큰을 그 안에서만 다시 정의) 만들고 Preview 바깥 div 에 붙임, 배경 #0b0b10
  - [x] 6 로그인·설치·공유·관문 — 왼쪽 판은 `force-dark bg-sidebar`(인디고), 오른쪽 흰 판, 페이지 바탕 bg-glass-strong, 폰(md 미만)은 카드 없이 꽉 차게, 옛 보라 그라데이션 div 지움, 공유 받은 화면 위쪽 바 인디고, 메일·디스코드·약관 카드 rounded-2xl+테두리
  - [x] 7 관리·내 정보·공유·휴지통 — 큰 손질은 안 함: 토큰·부품이 바뀐 걸로 대부분 맞춰짐. 제목 22~24px, 카드 아이콘 칸 bg-selected, 탭은 한 줄(폰에서 옆으로 밀림). 더 다듬을 곳: 관리 표(회원·기기·기록)의 폰 모양, AdminGroups/GrantEditor 세부
  - [x] 8 3101 에서 파일(목록·갤러리)·로그인·관리를 라이트·다크·폰으로 확인, 테스트 29개 통과, 버전 1.3.0(예전에 되돌린 1.3.0 과 다른 새 판), 로컬 커밋. push 는 아직(사용자에게 물을 것)

**1.2.5 = 새 로고 '내 클라우드' (2026-12-03, 로컬 커밋, push 안 함)**: 사용자가 로고 후보 중 3번(구름 안에 디스크 칸) 고름. `FileIcon.tsx` 에 `LogoMark`(인라인 SVG, 인디고 그라데이션 #5b55f0→#2e2a86, 흰 구름, #c7d2fe 칸, #14b8a6 불빛) — `Logo` 가 이걸 씀(lucide Layers 뺌). `web/public/favicon.svg` 같은 그림(rx 15), `apple-touch-icon.png`(180, 불투명)·`icon-192.png`(192, 메일 머리 로고)는 sharp 로 같은 그림에서 다시 만듦. 3101 에서 로그인 화면 로고·favicon 링크 확인. 화면 견본(screens-indigo)에도 새 로고 넣음. 인디고 디자인 전체 적용은 아직 — 사용자에게 물을 것.

**로고 후보 (2026-12-03)**: 사용자가 '로고 아이콘'을 바꾸고 싶다고 함(화면 안 아이콘 아님) → 오로라 느낌 9개 → "웹 NAS 중심으로 다시, 9번(폴더 속 빛)은 남겨" → https://claude.ai/artifact/2nBfeCQcT9YcFTRcQqk47v (원본 `docs/design/logos.html`): 1 폴더 속 빛(남김), 2 NAS 박스, 3 NAS+지구, 4 브라우저 속 폴더, 5 폴더+지구, 6 드라이브+신호, 7 집 서버, 8 디스크 원판, 9 내 클라우드, 10 서버+링크. 고르면 favicon + 화면 로고(FileIcon.tsx Logo) 같이 바꿀 것.
  - 이어서 사용자: "웹 NAS 랑 오로라 합쳐서 단순하게", 폴더 속 빛·브라우저 속 폴더·내 클라우드는 남김 → 지금 페이지: 1~3 남긴 안, 4 빛 기둥 디스크, 5 오로라 칸, 6 오로라 서버, 7 빛이 지나는 NAS, 8 폴더 물결, 9 빛 도는 디스크, 10 A+디스크 칸. 선택 기다리는 중.

**전체 화면 견본 (2026-12-03)**: 사용자가 인디고 사이드바 + 갤러리 다크를 합치기로 → "가능한 모든 화면 샘플, 다른 건 빼고" → https://claude.ai/artifact/RzZR6v1hzNL8n9zEGPbmSk — 29개 화면 × 라이트·다크 × PC·폰. 원본 HTML 은 `docs/design/screens-indigo.html`(견본 비교는 `docs/design/samples.html`). 화면: 시작(로그인·회원가입·메일 코드·디스코드·약관·설치), 파일(목록·갤러리·여러 개 선택·메뉴·미리보기·업로드·새 폴더·공유 만들기·삭제 확인·빈 폴더·검색·최근·컨테이너), 나눔·나(공유 링크·받은 사람 화면·잠긴 링크·휴지통·내 정보), 관리(개요+새 버전 띠·회원·설정·접속 기기·활동 기록). 토큰: 라이트 사이드바 #1e1b4b 내용 #fff 강조 #4f46e5 / 다크 사이드바 #17143d 내용 #0e0f16 강조 #6366f1. 폰은 위쪽 바가 인디고, 메뉴·대화상자는 아래에서 올라오는 시트, + 버튼. 사진·영상 폴더는 갤러리로 열고 폴더마다 보기 방식 기억(제안). 사용자 확인 기다리는 중 — 되면 실제 앱에 옮김.

**새 디자인 견본 8개 (2026-12-03)**: 사용자가 "UI 싹 갈아엎고 싶다, 투박하다" → 추천 방향(작고 반듯한 부품, 얇은 선, 강조 한 색, 종류별 색 아이콘, 밝음/어두움, 기술은 그대로)으로 견본 8개: https://claude.ai/artifact/KnRKNBzwWvHBphnWaoMrM3 — 1 그래파이트(어두움, Linear 결) 2 페이퍼(밝음, Notion/Finder) 3 포그(밝음, 흰 판+그림자) 4 인디고 사이드바 5 미드나잇(GitHub 어두움, 파랑) 6 모노(흑백+색 아이콘) 7 플로팅 패널(Arc) 8 갤러리 다크(사진 타일). **글꼴은 Noto Sans KR 하나**(사용자 규칙, 예전 세션에서 말함 — 메모리 feedback_aurora_font). 사용자가 6 모노·5 미드나잇·1 그래파이트를 뺌 → 남은 5개: 페이퍼, 포그, 인디고 사이드바, 플로팅 패널, 갤러리 다크(페이지 아래에 '뺀 견본 3개'로 남겨 둠). 이어서 포그·플로팅 패널도 뺌 → 남은 3개(페이퍼, 인디고 사이드바, 갤러리 다크). 사용자가 "2번(인디고) 라이트·다크 만들어 보여줘" → `sk-indigo-dark` 추가(사이드바 #17143d, 내용 #0e0f16, 강조 #6366f1), 폰에선 사이드바가 없어 위쪽 바를 인디고로 칠함(라이트·다크 둘 다). 인디고가 유력, 사용자 확정 기다리는 중.

**1.2.4 = 1.3.0 되돌림 + 유리 효과 뺌 (2026-12-03, 로컬 커밋, push 안 함)**: 사용자가 1.3.0 사진을 보고 "과하고 산만함" → "유리 효과는 빼자, 1.3도 일단 없애 봐". web/src 를 1.2.3 상태(6ee7946)로 되돌리고(glint.ts 삭제), `glass`/`glass-strong`/`floating` 은 이름만 두고 **불투명 면**(#11131b / #0e1017 / #1a1d28, backdrop-filter 없음), 화면 곳곳의 `backdrop-blur-*` 전부 뺌(위쪽 바는 bg-background, 대화상자·서랍 덮개는 조금 더 진한 반투명 검정, 미리보기 배경 거의 불투명). 페이지 배경의 옅은 보라 그라데이션은 그대로. 1.3.0 커밋(41f81ed)은 기록에 남아 있어 되살릴 수 있음. 3101 시험 사이트에서 파일·격자+메뉴·관리·로그인·폰 사진 찍어 보냄(screenshots-1.2.4/, git 제외). 테스트 29개. 다음: 사용자가 사진 보고 방향 정할 차례(차분한 새 디자인 원칙은 대화에서 제안해 둠: 강조 한 곳, 움직임 세 군데, 아이콘 종류별 색).

**UI 후보 10개 (2026-12-03)**: 사용자가 "UI 후보군 10개 만들어서 다시 생각해 보자" → 비교 페이지 https://claude.ai/artifact/Nf76rPJaRA7AC5buL6wUZd (같은 파일 화면 견본 + 스킨 10개, PC/폰 전환): 1 오로라 글래스(지금), 2 화이트 글래스, 3 모노 미니멀, 4 파스텔 머티리얼, 5 네오 브루탈, 6 터미널, 7 클레이, 8 스위스 그리드, 9 네온 사이버, 10 갤러리 중심(배치). **사용자 결정(2026-12-03): "그냥 그대로 하자" → 1번(지금 1.3.0 오로라 글래스) 유지, 디자인 바꾸지 않음.**

**1.3.0 = 리퀴드 글래스 + 애니메이션 (2026-12-03, 로컬 커밋, push 안 함)**: 사용자 요청 "UI 더 예쁘게, 애니메이션 떡칠, 애플 리퀴드 글래스처럼". 전부 화면(web/)만, 서버 그대로.
- **중요한 발견**: 예전 `glass` 유틸리티는 `backdrop-filter` 다음에 `-webkit-backdrop-filter` 를 써서, 빌드(lightningcss)가 표준 속성을 지우고 -webkit- 만 남김 → 크롬에선 **유리 흐림이 처음부터 안 걸려 있었음**. 이제 -webkit- 를 먼저 씀(빌드 결과에 둘 다 있는 것 확인). 새 유틸리티 만들 때도 이 순서 지킬 것.
- 유리(index.css `glass`/`glass-strong`/`floating`): 더 투명한 색 + blur 28~34px·saturate 185~200%, 위 왼쪽이 밝은 그라데이션 테두리(`--glass-edge`, background border-box 트릭 — 가상요소 없이), 안쪽 윗줄 빛, 비스듬한 반사광, 마우스를 따라가는 빛(`lib/glint.ts` 가 --mx/--my 설정, 마우스만). 버튼 primary/체크박스/스위치 켜짐 = `gloss`(볼록한 유리 알약).
- 배경: `<div class="aurora-bg">`(main.tsx) 안 흐린 빛 4개가 30~47초에 걸쳐 천천히 움직임 + 미세한 노이즈. **폰·태블릿((hover:none)/(pointer:coarse))은 안 움직임** — 유리층이 많아 배터리 때문.
- 애니메이션: 페이지 들어올 때(AppShell 이 pathname 으로 key, 흐림→선명), 목록·카드·통계 한 줄씩(`stagger`), 대화상자·메뉴·툴팁 스프링으로 열리고 닫힐 때도 애니메이션(Radix data-state=closed), 버튼 누르면 물결(`startRipple`)·지나가면 빛 줄기(`shine`), 스위치 손잡이가 누르는 동안 늘어남(iOS 처럼), 체크 표시 튀어나옴, 사이드바 아이콘 흔들림·활성 막대, 폰 하단 바 활성 칸 유리 방울, 썸네일 흐림→선명(`img-in` + onLoad), 스켈레톤 반짝임, 진행 막대 빛 흐름, 숫자 세어 올라감(`CountUp`), 7일 그래프 막대 자라남, 로고 색 흐름, 제목 반짝임(`text-shine`), 빈 화면 아이콘 둥실, 로그인 왼쪽에 빛 두 개 떠다님.
- **주의**: 들어오는 애니메이션은 fill `backwards` 만 — `both` 면 끝난 뒤 `filter: blur(0px)` 가 남아 그 안의 유리가 배경을 못 봄(실제로 겪음). 나가는 애니메이션만 `both`.
- `prefers-reduced-motion` 이면 전부 거의 즉시.
- 3101 시험 사이트로 확인: 파일(목록·격자), 메뉴, 관리 개요, 로그인, 폰 너비. 대화상자 여닫기·물결·스위치 늘어남은 브라우저에서 눈으로 못 봄(코드로만). 실제 폰(배터리·끊김)은 못 봄. 테스트 29개.

**1.2.3 올림·릴리즈 끝 (2026-12-03, 1d0d28b)**: 사용자 허락("올려 줘")으로 main + 태그 v1.2.3 push(1.1.3~1.2.3 한꺼번에, 중간 버전 태그는 없음). Actions 둘 다 성공, GHCR·Docker Hub `latest`·`1`·`1.2.3` 에 amd64+arm64 확인, Release v1.2.3. 설치 안내 Docs 도 1.2.3 기준·'새 버전 알림' 항목 추가. 운영은 아직 1.1.2 — 1.1.x 엔 알림 기능이 없어 이번엔 사용자가 직접 빌드해야 하고, 다음 버전부터 알림이 뜸. 운영 화면 확인은 아직.

**1.2.3 내용 (2026-12-03)**: 사용자 요청 "1시간마다 말고 0분마다" → 서버 확인을 **매시 정각**에(`msToNextHour()` 로 다음 hh:00 까지 setTimeout, 서버 시간대 = 이미지 TZ Asia/Seoul), 시작 15초 뒤 한 번은 그대로, 2분 안에 이미 물어봤으면 건너뜀. 화면은 매시 **1분**(hh:01, 컴퓨터 시계가 조금 달라도 되게)에 서버의 답을 다시 읽음 → 새 버전이 나오면 다음 정각 1분 뒤쯤 뜸.

**1.2.2 (2026-12-03, 로컬 커밋)**: 사용자 요청 "6시간 → 1시간, 서버 혼자 주기적으로". `startUpdateChecks()`(main.ts 에서 listen 뒤): 시작 15초 뒤 한 번, 그다음 1시간마다(방금 누가 '지금 다시 확인' 했으면 건너뜀). 답 보관도 1시간. 화면은 10분마다 서버의 답만 다시 읽음(ghcr.io 는 안 감) — 열어 둔 탭에도 늦어도 약 1시간 10분 안에 뜸. 서버를 켜고 아무도 안 들어와도 16초 뒤 가짜 레지스트리에 물어보는 것 확인. 1시간 주기 자체는 기다려 보지 않음.

**1.2.1 (2026-12-03, 로컬 커밋)**: 사용자 요청으로 띠의 X 는 그냥 닫기(sessionStorage — 그 탭/브라우저를 다시 열면 또 보임), 띠 둘째 줄에 '이 버전 다시 안 보기'(localStorage `aurora.update.closed` = 그 버전, 다음 버전은 다시 보임). 3101 시험 사이트로 두 버튼·폰 너비 확인.

**1.2.0 = 새 버전 알림 (2026-12-03, 로컬 커밋, push 안 함)**: 사용자 요청 "최고관리자가 접속했을 때 새 버전 나왔으면 업데이트하라고 알림". `server/update.ts`: ghcr.io 익명 토큰 → `/v2/h4ru1012/aurora/tags/list` 에서 x.y.z 태그 중 가장 높은 것(숫자 비교, latest·1·sha-·-rc 무시). 저장소가 비공개라 GitHub Releases API 는 못 씀 → 공개 이미지 태그를 봄. 답은 6시간(실패는 30분) 보관, 누가 물을 때만 확인 → 1.2.2 에서 1시간·서버가 혼자 확인으로 바뀜. `GET /api/admin/update`(?fresh=1 = 지금 다시) — **최고관리자만**(다른 관리자 403). 설정 `updateCheck`(기본 켬, 관리 → 설정 → '새 버전 알림'). 화면: `web/src/components/UpdateNotice.tsx` — 헤더 아래 띠(새 버전 + 지금 버전, '업데이트 방법' 펼치기, 닫기·다시 안 보기는 1.2.1 참고), 관리 → 개요 → 서버 카드 '새 버전' 줄(최신/나옴/확인 못 함/끔 + 다시 확인 버튼). 테스트용 `UPDATE_REGISTRY_URL`(테스트가 가짜 레지스트리 띄움). 3101 시험 사이트로 확인: 진짜 ghcr.io → 최신 1.1.2 라 '지금이 최신이에요'; 가짜 레지스트리(1.2.1) → 띠·펼치기·폰 너비·닫으면 새로고침해도 안 뜸·개요 줄·설정 스위치. 테스트 29개.

**1.1.3 (2026-12-03, 로컬 커밋, push 안 함)**: 사용자가 "할 거 찾아서 해" → 패키지 5개 최신(@vitejs/plugin-react 6.3.1, lucide-react 1.86.0, nodemailer 10.6.3, tailwind-merge 3.7.3, vite 8.4.1), 안 쓰던 `config.secureCookies` 삭제, 사람마다 zip 링크 20개·끝나지 않은 업로드 64개까지(넘으면 가장 오래된 것부터 지움 — 회원 한 명이 서버 메모리·디스크를 채우는 것 막기). 잠긴 공유 링크 화면을 3101 시험 사이트 브라우저로 확인(잠김: 이름 없음·탭 제목 'Aurora', 비밀번호 후 이름 보임). 테스트 28개.

**테스터용 설치 안내 문서 (2026-12-02)**: Claude Docs 'Aurora 설치 안내' https://claude.ai/artifact/Gk2fXqwfdW7kcmLchYvbjx — 사양·리눅스/시놀로지 설치·설치 마법사·nginx·메일/디스코드/CDN·환경 변수 표·PUID/PGROUPS·업데이트/백업·문제 해결. 내용 바꾸면 이 문서도 같이 고치기. (참고: `config.secureCookies` 는 안 쓰임 — 쿠키 Secure 는 접속 프로토콜 기준)

**1.1.2 = 보안 점검 고침 (2026-12-02, 올림·릴리즈 끝, f70c353)**: Actions 성공(CI 우분투 ffmpeg 로 테스트 27개 통과), 두 곳 `latest`·`1.1.2` amd64+arm64 확인, Release v1.1.2. **운영이 이제 haru 로 돎(2026-12-02)**: compose 에 PUID 1026/PGID 100/PGROUPS 101, 빌드 후 `/proc/1/status` 가 Uid 1026·Gid 100·Groups 101 (사용자 확인). `docker exec aurora id` 는 시작 스크립트를 안 거쳐 항상 root 로 나오니 확인엔 `/proc/1/status` 를 쓸 것. 사용자가 사이트에서 올리기·이름 바꾸기·지우기 다 됨 확인. 사용자가 "파일 전부 확인해서 버그·취약점" 요청 → 서버 전부 읽음, 찾은 것 고침:
1. **ffmpeg/ffprobe 형식 제한**(`FORMATS` = `-format_whitelist mov,matroska,avi,asf,flv,mpegts,mpeg,mp3,aac,flac,wav,ogg`, thumbs.ts): 내용이 HLS 재생목록인 가짜 .mp4 로 ffmpeg 가 다른 파일(남의 컨테이너 영상 등)을 열어 썸네일로 보여 줄 수 있었음. 이 PC ffmpeg(2026 최신)로 .m3u8 이름일 때 남의 영상 프레임을 뽑는 것 재현, 최신판은 .mp4 이름이면 자체로 막지만 운영 이미지(Debian bookworm ffmpeg 5.1)는 확인 못 함. 형식 제한 후 mp4·mov·mkv·webm·avi·wmv·flv·ts·m2ts·mpg·3gp 썸네일, mp3·m4a·aac·flac·wav·ogg·opus·wma 정보 정상 확인.
2. **하루 다운로드 제한 우회**: `bytes=1-` 같은 Range 는 검사도 집계도 안 됐음 → `sendFile` 의 `beforeSend`(헤더 붙이기 전에 이번 응답 바이트로 검사)·`onSent`(응답마다 실제 바이트), 처음(0부터)은 'download'/'view' 줄, 나머지 조각은 'download-part'(오늘 양에만 더하고 활동 기록 목록에는 안 보임). 미리보기·재생은 '관리 → 설정 → 재생도 속도 제한'(speedLimitViewing)이 켜졌을 때만 오늘 양에 들어감(예전처럼 기본은 안 셈).
3. **CDN 주소 판별은 Host 헤더로**(`hostOf`, cdn.ts): `req.hostname` 은 TRUST_PROXY 일 때 X-Forwarded-Host 를 믿어서, 방문자가 헤더 하나로 CDN 주소에서 사이트를 열 수 있었음(주황 구름이면 캐시 오염 가능).
4. **아이디 대소문자**: 가입 때 대소문자만 다른 아이디 거절(`users.nameTaken`, gone_accounts 도 NOCASE). 로그인은 그대로 정확히 일치.
5. **인증 메일에 가입 이름 안 넣음**(`codeMail(code, purpose, minutes)`): 남의 주소로 아무 문구나 보내는 데 쓰일 수 있었음.
6. **잠긴 공유 링크**: 비밀번호 전엔 이름·폴더 여부 안 줌(`name: null, isDir: false`).
- 테스트 27개(새 'review 3' + 기존 테스트에 Range·잠긴 링크·Host 헤더 검사 추가). 로컬 ffmpeg 는 원래 막혀서 ffmpeg 테스트는 CI(우분투 ffmpeg)에서 의미 있음.
- **PUID 시도 (2026-12-02)**: 사용자가 `/volume2/ftp` root 파일 chown 1026:100 함, compose 에 PUID/PGID 넣고 빌드 → `attempt to write a readonly database` 로 재시작 반복(502). 원인: `/volume1/docker/aurora/db` ACL 이 쓰기를 administrators 그룹(101)·ContainerManager 에만 주는데, entrypoint 가 `--clear-groups` 로 그룹을 다 뗌. haru 로 직접 `touch` 는 OK(그룹 있어서). 사용자가 두 줄 지워 root 로 되돌림.
  - 고침(1.1.2 에 포함): entrypoint 에 **`PGROUPS`**(예 `101`, 숫자·쉼표만) → `setpriv --groups`. 사용자는 PUID/PGID 와 함께 `PGROUPS: "101"` 넣으면 됨. **이미지로는 아직 시험 못 함**(Docker Desktop 꺼짐) — 다시 502 나면 바로 세 줄 빼라고 안내.

**1.1.1 (2026-12-02, 올림·릴리즈 끝, a6a2e66)**: Actions 성공, 두 곳 `latest`·`1.1.1` amd64+arm64 확인, Release v1.1.1. NAS 빌드는 사용자가 할 일. 사용자 요청으로 ① CDN 주소에서 사이트식 경로(`cdn.h4ru.xyz/cdn/…`, `/c/…`)를 받아 주던 것 뺌 ② 사이트의 옛 `/c/…` → `/cdn/` 301 도 없앰(이제 404, 1.0 링크는 안 열림). 스위치는 그대로: '사이트 주소로도 열기' 켜면 `ftp…/cdn/파일`, CDN 주소 있으면 `cdn…/파일`, 둘 다면 둘 다 — 이제 `<CDN 주소>/<경로>` 만(CDN 폴더 안에 진짜 `cdn`·`c` 폴더가 있으면 그건 열림). 테스트 26개.

**1.1.0 = Aurora V1.1 (2026-12-02, 올림·릴리즈 끝)**: 사용자 허락으로 main(502806e) + 태그 v1.1.0 push, Actions 성공, GHCR·Docker Hub 둘 다 `latest`·`1`·`1.1.0` amd64+arm64 확인, GitHub Release v1.1.0. **운영에 cdn.h4ru.xyz 붙임(2026-12-02)**: 사용자가 Cloudflare `cdn` A 레코드(DNS 전용), 파이 nginx `/etc/nginx/sites-available/cdn.h4ru.xyz`(proxy_pass 는 NAS 주소 직접 — 파이의 ftp 설정엔 `upstream aurora` 가 없어서 처음에 nginx -t 실패했었음), NAS 1.1 빌드, CDN 주소 `https://cdn.h4ru.xyz`, '사이트 주소로도 열기' **끔**. 파이를 거쳐(curl --resolve) 확인: cdn.h4ru.xyz/cat.mp4 206·video/mp4·CORS·캐시 OK, cdn 쪽 사이트·API 404, ftp 쪽 /cdn/·/c/ 404. 바깥(LTE)에서 여는 건 사용자 확인 필요. CDN 을 다른 도메인에서. 관리 → 설정 → **CDN 주소**(`cdnDomain` 설정, 예 `https://cdn.example.com`, `cleanCdnDomain()` 이 정리·검사: http(s)·경로 없음·사이트와 다른 호스트). 넣으면 CDN 링크 = `<주소>/<경로>`(`/c/` 없음), 그 호스트로 온 요청은 `cdnHostOnly` onRequest 훅(server/routes/cdn.ts)이 CDN 파일만 내주고 나머지(화면·API·`/`)는 404, GET/HEAD/OPTIONS 만. 그 호스트에서 `/c/...` 옛 링크도 됨. 사이트 쪽 `/c/` 는 그대로 열림(리다이렉트 안 함: 집 공유기에 NAT 루프백이 없어 서버가 새 도메인을 스스로 확인 못 하니, 설정만 바꿔도 옛 링크가 안 깨지게). CDN 켜기/끄기는 원래 있던 '관리 → 설정 → CDN 공개 폴더' 스위치 — 끄면 두 주소 모두 404. `CDN_URL` 환경 변수는 이제 설정의 처음 값만. 호스트 판별은 `req.hostname`(TRUST_PROXY 면 X-Forwarded-Host) — nginx 는 `proxy_set_header Host $host` 필요(지금 ftp 설정에 있음). 테스트 26개(새 것: x-forwarded-host: cdn.test 로 확인). 3101 시험 사이트에서 설정 칸·링크 모양 미리보기·저장 확인.
- 같은 1.1.0 에 추가(사용자 요청, 아직 안 나간 버전이라 번호 그대로): 사이트 쪽 CDN 경로 **`/c/` → `/cdn/`**(`/c/…` 는 `/cdn/…` 로 301, 쿼리 그대로), 설정 **`cdnSitePath`**('사이트 주소로도 열기', 기본 켬) — CDN 주소가 있을 때만 끌 수 있고(없으면 서버가 항상 켬으로 취급), 끄면 사이트의 `/cdn/`·`/c/` 둘 다 404. CDN 호스트에서는 `/cdn/…`·`/c/…` 모양 링크도 받아 줌.
- 사용자 쪽에 필요한 것(쓰려면): Cloudflare DNS `cdn` 레코드(회색 구름), 파이 nginx 에 `cdn.h4ru.xyz` server 블록(ftp 와 같은 upstream, 와일드카드 인증서), 그다음 관리 → 설정 → CDN 주소. 명령만 알려 주기.

**1.0.0 올림·릴리즈 끝 (2026-12-01 밤)**: 사용자 허락("일단 올려줘")으로 main(fe04635) + 태그 `v1.0.0` push. Actions 두 개 모두 성공(main 10분, 태그 7분 — arm64 때문에 길어짐). **GHCR·Docker Hub(`h4ru1012/aurora`) 둘 다 `latest`·`1`·`1.0.0` 에 amd64+arm64 있음을 로그인 없이 확인.** GHCR 패키지 공개는 사용자가 함(로그인 없이 받아짐 확인). GitHub Release v1.0.0 만듦. 저장소는 비공개라 README·릴리즈 페이지는 남이 못 봄 → 테스터에겐 README 를 따로 주거나 Docker Hub Overview 에 붙이기(사용자에게 안내).
- 사용자 NAS: 아직 0.3.4 상태일 수 있음. Docker Hub 로 바꾸려면 compose `image:` 를 `h4ru1012/aurora:latest` 로(안내함). 바꿨는지·빌드했는지 모름.
- 아직 확인 못 한 것: 실제 ARM 기기에서 실행, 진짜 디스코드 연결 시험, 0.3.4 '경고' 사라졌는지.

**1.0.0 = Aurora V1 (2026-12-01)**: 사용자가 "다른 사람한테 써 보라고 주고 싶다"며 요청.
- 화면 표기 `aurora` → `Aurora`(로고 기본값, 탭 제목, 설치 마법사 기본 이름, 로그 `[Aurora]`). 내부 이름(쿠키 `aurora_session`, `aurora.db`, `.aurora` 폴더, localStorage `aurora:*`, npm 이름, 이미지 이름)은 **소문자 그대로** — 바꾸면 기존 로그인·데이터가 끊김.
- 버전 표기: `versionLabel()`(server/config.ts, web/src/lib/utils.ts 같은 규칙) "1.0.0"→"Aurora V1", "1.2.0"→"V1.2", "1.2.3"→"V1.2.3". 사이드바 = `Aurora V1`(마우스 올리면 1.0.0), 관리 → 개요 = `Aurora V1 (1.0.0)`, 디스코드 켜짐/꺼짐 알림 '버전' 칸도 같은 모양. 3101 시험 사이트에서 화면 확인함.
- 릴리즈 준비: 루트 `README.md`(소개·최소/권장 사양·설치·설정 값·업데이트·백업), `deploy/docker-compose.example.yml`, `deploy/example.env`, `docs/RELEASE-1.0.md`(GitHub Release 글). CI 에 **linux/arm64** 추가(QEMU) — 이 PC Docker Desktop 이 꺼져 있어 arm64 빌드는 아직 못 봄, 첫 push 때 Actions 로 확인. arm64 빌드가 실패하면 amd64 이미지도 안 올라가니 그때는 platforms 에서 빼고 다시.
- 사양 근거: 3101 시험 사이트에서 쉬는 메모리 약 90MB, 24MP 사진 12장 썸네일 동시에 만들 때 최고 94MB(Windows). 영상 썸네일(ffmpeg) 메모리·이미지 크기는 안 잼(이미지 약 1GB 는 추정).
- **배포 방식 결정 (2026-12-01)**: 사용자가 **GHCR + Docker Hub 둘 다**, 이미지는 공개로 하기로 함(저장소 코드는 비공개 유지). 사용자에게 알린 것: 이미지 안에 서버 코드가 그대로 들어 있어 받은 사람은 코드를 볼 수 있음(비밀값·DB 는 안 들어감, .dockerignore 확인).
  - CI: `vars.DOCKERHUB_USERNAME`(저장소 **변수**) + `secrets.DOCKERHUB_TOKEN`(Read & Write 토큰)이 있으면 `docker.io/<이름>/aurora` 에도 올림. 없으면 GHCR 만(빌드 안 깨짐). 태그에 `{{major}}`(= `:1`) 추가.
  - 사용자 할 일: Docker Hub 토큰 만들기 → GitHub 저장소 Settings → Secrets and variables → Actions 에 변수·시크릿 넣기, GHCR 패키지 Public 으로. Docker Hub 이름은 사용자 말로 `h4ru1012`(아마도) — README·RELEASE-1.0·compose 예시에 채움. 다르면 고치기.
- (옛 메모) 다른 사람이 받으려면 사용자가 정할 것: 저장소·이미지가 **비공개**라 지금은 남이 `docker pull` 못 함. ① GHCR 패키지(aurora)만 공개로(GitHub → Packages → aurora → Package settings → Change visibility) — 코드는 비공개 유지, ② 상대를 저장소 협업자로 + 상대가 `docker login ghcr.io`. 라이선스 파일도 없음(공개하면 정할 것). 그다음 `git tag v1.0.0 && git push origin v1.0.0` → Actions 가 `:1.0.0` 이미지 → `gh release create v1.0.0 -F docs/RELEASE-1.0.md --repo h4ru1012/aurora`. **전부 push 라 사용자 허락 먼저.**

**0.3.4 올림 (2026-12-01)**: 사용자 허락 받고 push, 이미지 빌드 성공(adb743a). 사용자가 Container Manager → aurora → 빌드 후 '경고'가 사라지는지 보기로 함 — 결과 아직 모름.

**(옛 메모) 로컬에만 있던 것**:
- **0.3.4**: Container Manager 에 aurora 가 주황 '경고'로 뜨던 것 고침. Dockerfile HEALTHCHECK 가 3000 번 고정이었는데 운영은 PORT 3100(3000 은 vidhost) → `process.env.PORT` 사용 + `--start-period=20s`. 3100 서버에 옛 명령 exit 1, 새 명령 exit 0 확인. 이미지로는 아직 못 봄(이 PC Docker Desktop 꺼져 있었음).
- 인계 문서 커밋 몇 개(문서만).
- (끝남) 0.3.4 올리기.
  - 올리면: `git push origin main` → `gh run list --limit 1 --repo h4ru1012/aurora` 로 run id → `gh run watch <id> --exit-status --repo h4ru1012/aurora`(약 2분, 길면 백그라운드) → 성공하면 "Container Manager → 프로젝트 → aurora → 빌드, 1분쯤 뒤 '경고'가 사라지는지 봐 주세요" 안내.

**아직 확인 못 한 것**
1. **진짜 디스코드로 연결 시험**: 지금까지는 가짜 디스코드 서버로만 시험. 사용자에게 다른 계정(기존 회원)으로 로그인 → 약관 동의 → 디스코드 연결 → 내 정보 '연결됨', 새 가입(양식 → 메일 코드 → 디스코드 → 승인 대기 목록에 두 배지)을 해 보라고 안내해 둠. 안 되면 화면을 보내 달라고 함.
2. 0.3.4 의 상태 검사가 NAS 에서 '정상'이 되는지(올린 뒤).

**NAS 설정 (사용자가 한 것, 참고)**: NAS compose 에는 `env_file` 이 **없음**. 그래서 `.env` 는 compose 안의 `${이름}` 채우기에만 쓰여요. 지금 compose `environment:` 에 `SMTP_PASS: ${SMTP_PASS}`, `DISCORD_CLIENT_ID: ${DISCORD_CLIENT_ID}`, `DISCORD_CLIENT_SECRET: ${DISCORD_CLIENT_SECRET}`, 값은 같은 폴더 `.env`(비밀번호는 작은따옴표). 나머지(PORT 3100, PUBLIC_URL, TRUST_PROXY, UPLOAD_PARALLEL "16", SMTP_HOST/PORT/USER, MAIL_FROM, SMTP_TLS_NAME)는 compose 에 직접. 사용자가 한 번 채팅에 메일 비밀번호를 붙여 넣은 적이 있어 바꾸라고 권함 — **비밀값은 절대 채팅에 다시 쓰지 않기.**

**그 밖에 남은 큰 일**: `PROGRESS.md` 아래쪽 "남은 것"·"정할 것"(vidhost 영상 기능 합치기, CDN 별도 도메인 등) — 사용자가 말할 때.

## 1. 프로젝트 한 줄
웹 NAS + CDN. 화면 표기는 **Aurora**(1.0.0 부터), 내부 이름(폴더·저장소·쿠키·DB)은 소문자 aurora. 예전 이름 alpha.
- 코드: `E:\claude\aurora` (git 저장소, 브랜치 main)
- GitHub: `h4ru1012/aurora` (비공개). main 에 push 하면 GitHub Actions 가 타입 검사·테스트·Docker 이미지(`ghcr.io/h4ru1012/aurora:latest`)를 만들어요.
- 운영: https://ftp.h4ru.xyz (Cloudflare 는 DNS 전용(회색 구름), 집 IP → 라즈베리파이 nginx 192.168.219.199 → NAS 192.168.219.200:3100)
- 스택: Node 24+(TypeScript 그대로 실행), Fastify 5, node:sqlite, sharp, ffmpeg, nodemailer / React 19, Vite, Tailwind 4, radix-ui, Lucide, react-query, react-router 7. **패키지는 항상 최신**으로.
- 버전: `package.json` 의 `version` (지금 **1.0.0**). `appVersion` in `server/config.ts` 가 읽고, `versionLabel()` 로 `Aurora V1` 처럼 바꿔서 디스코드 '사이트 켜짐/꺼짐' 알림, 사이드바 서버 상태 아래, 관리 페이지에 보여 줘요.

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
