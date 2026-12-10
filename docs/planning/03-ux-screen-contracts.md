# 03 — UX 화면 계약 (Screen Contracts)

> 각 화면의 구현 계약. Router/search/SSR 소유권은 `08-tanstack-start-migration.md`, 비주얼 토큰·모션은 `04-visual-interaction-spec.md`, 데이터 흐름은 `05-architecture.md` 참조.
> 브레이크포인트: **mobile < 768px ≤ tablet < 1024px ≤ desktop**. 태블릿은 명시된 경우에만 desktop과 다르게 취급한다.

---

## 0. 전역 셸과 내비게이션

제품은 dark-only다. light mode와 표면 테마 전환(surface theme selector)을 렌더하지 않는다. 2026-11-11 사용자 결정으로 accent 1색만 고를 수 있다(아래 「accent 선택」, `04` §2.1).

- 2026-10-09 #74: 헤더/랜딩 로고와 footer의 「使い方」는 항상 `/?landing=1` 소개로 이동한다. 개인 추천 홈은 「おすすめ」 `/recommendations`로 명시한다. 상세는 탐색 이력이 있으면 Back, 직접 진입이면 Catalog는 추천·external은 Library로 돌아가는 명시적 링크를 제공한다.

전역 미등록 URL은 HTTP 404·404 전용 문서 제목과 「ページが見つかりません」·홈 복귀 링크를 제공한다. 유효하지 않은 Catalog 작품 ID는 작품 상세 전용 「作品が見つかりません」 안내를 유지한다.

### 구조

- `>=768px`: dark 상단 GNB만 표시한다. 좌측 로고(**kono**co**mi**cs), 우측 `おすすめ`(/recommendations), `DNA`(/taste), `ライブラリ`(/library), `設定`(/settings)을 둔다. 2026-10-07 사용자 결정(홈과 같은 디자인 언어): 띠는 페이지와 같은 먹 바탕에 종이색 1px 하단 괘선이고, 로고는 홈 마스트헤드와 같은 촘촘한 워드마크(32px)다. 현재 위치는 accent 블록(`--on-accent` 글자)과 `aria-current="page"`로 표시한다. 높이는 64px를 유지한다. 2026-11-11 사용자 결정: 내비게이션 오른쪽에 accent selector(아래 「accent 선택」)를 둔다.
- `<768px`: post-onboarding route에서 하단 탭 바 4개만 표시한다. 높이 64px, 아이콘+레이블, 터치 타깃 ≥44×44다. 먹 바탕에 종이색 상단 괘선이고 현재 탭은 안쪽으로 들인 accent 블록이다. `/`와 `/onboarding`은 immersive route라 bottom navigation을 표시하지 않는다. 2026-11-11: 모바일에는 상단 헤더가 없으므로 accent selector는 탭 바의 오른쪽 끝, 네 탭 뒤의 별도 칸에 둔다. 탭이 아니라 내비게이션 링크 목록 밖의 버튼이며, 360px 폭에서도 네 탭과 selector가 모두 44px 이상이고 가로 넘침이 없다.
- post-onboarding 모바일 footer는 Discover/Understand/Manage 라우트 그룹 없이 local-first 1줄과 `Supported by Rakuten Developers`만 둔다. immersive `/`·`/onboarding` 모바일 footer는 같은 두 줄에 設定 링크를 더한다. `>=768px` footer sitemap은 유지한다. 2026-10-01 사용자 결정: 모든 크기의 footer는 크레디트 아래에 「このサイトについて」(/about) 링크와 `© 2026 Konocomics`를 한 줄로 둔다. 2026-10-07 사용자 결정: footer는 만화 단행본의 판권면(奥付)처럼 먹 바탕에 열마다 굵은 종이색 괘선을 두고, 맨 아래에 본문 폭의 워드마크를 아래 가장자리에서 잘리게 둔다.
- 두 navigation은 CSS media query로 상호 배타적으로 숨기며 숨겨진 쪽은 accessibility tree에도 남기지 않는다. 로그인·계정·아바타·알림 control은 없다. Global Search는 실제 dialog/sheet 기능이 연결된 경우에만 표시한다.
- Catalog 상세 `/works/[workId]`와 고정 external 상세 `/works/external?workId=<ExternalWorkId>`는 탭 바를 유지한 채 스택처럼 열린다. 뒤로가기는 브라우저 history다.
- 2026-09-11 사용자 지시에 따라 전역 document scroll container는 `scrollbar-gutter: stable`로 스크롤바 자리를 확보한다. 필터·페이지 이동으로 세로 스크롤바가 생기거나 사라져도 본문 가로 폭·중앙 정렬은 유지한다. overlay scrollbar 환경에는 불필요한 별도 여백을 더하지 않는다.

- 2026-10-01 후속 사용자 요청: 마지막 본문과 footer 사이의 일반 여백은 공용 AppShell의 route-content wrapper가 `padding-bottom: var(--space-section-large)`(48px)로 소유한다. 캐러셀마다 margin을 추가하거나 각 화면의 일반 하단 패딩을 중복하지 않는다. mobile navigation/safe area, onboarding tray, taste reveal 고정 CTA의 회피 여백은 별도로 유지한다.

### accent 선택 (2026-11-11 사용자 결정)

앰버 primary를 대신해 사용자가 accent 1색을 고른다. 여섯 테마(`butter` バターイエロー 기본·`kinaka` 金赤·`lime` ライム·`ice` アイスブルー·`paper` ペーパーホワイト·`amber` アンバー)의 값과 대비는 `04` §2.1이 정한다. 표면·글자·종이 말풍선은 바뀌지 않는다.

- **위치:** desktop GNB의 내비게이션 오른쪽, mobile 하단 탭 바의 오른쪽 끝 칸(§0 구조), 홈 히어로의 워드마크와 같은 줄 오른쪽 끝(§1). 한 화면에는 하나만 보인다: `/`는 GNB·탭 바가 없어 히어로의 것만, 그 밖의 route는 GNB(≥768px)나 탭 바(<768px) 중 보이는 쪽의 것만 있다. mobile의 immersive route(`/onboarding`·`/share`)에는 chrome이 없으므로 selector도 없다. 판정 중 정적 로고만 보이는 랜딩 상태에도 두지 않는다.
- **트리거:** 공용 design-system 컴포넌트의 icon-only 버튼이며 타깃 ≥44px다. 현재 accent로 채운 18px 원과 1px `--line` 테두리를 보인다. 접근 이름은 「アクセントカラー」와 현재 색 이름이다(예: 「アクセントカラー：バターイエロー」). 2026-11-11 위임 결정: 트리거는 스크롤 위치·sticky 선반 목차 표시 여부와 무관하게 항상 같은 44px 타깃으로 보이며, 페이지 콘텐츠(선반의 넘김 버튼·edge fade 등)가 sticky 헤더 위에 그려져 트리거를 가리거나 흐리게 하지 않는다(`04` §7 겹침 순서). 링은 전역 focus-visible 링(2px·2px offset)뿐이고 키보드 포커스(팝오버를 Esc로 닫아 돌아온 포커스 포함)에서만 보인다. 포인터로 닫은 뒤 트리거로 돌아온 포커스에는 링이 없다.
- **팝오버:** `--surface-2` 면, `--radius-card`(12px) 패널, 제목 「アクセントカラー」 아래 여섯 행의 `radiogroup`. 각 행은 16px 견본(그 테마 자신의 색, CSS 테마 블록에서 가져온다)·일본어 이름·선택 행의 체크 표시이며 44px 타깃이다. 방향키로 행을 옮기고 고르는 radiogroup 시맨틱(`role="radio"`·`aria-checked`)을 따른다.
- **동작:** 고르는 즉시 전체 accent가 바뀌고 팝오버는 열린 채로 남아 여러 색을 비교할 수 있다. Esc·바깥 누름으로 닫히며 포커스는 트리거로 돌아온다(바깥의 다른 컨트롤을 누른 경우에는 그 컨트롤이 포커스를 가진다). 전역 색 전환 애니메이션은 없다. 팝오버 열림·닫힘만 `04` §6 D(120ms opacity + 4px)이고 reduced-motion에서는 opacity만이다.
- **저장·적용:** 기기 표시 설정으로 `localStorage` 한 키에만 둔다(`05` §6). 저장소를 쓸 수 없어도 현재 탭에는 바로 적용된다. 첫 paint 전에 root document head의 inline script가 저장값을 `<html data-accent>`로 적용해 새로고침에서 기본색이 번쩍이지 않는다. prerender HTML에는 `data-accent`가 없고(= `butter`), hydration 경고가 없다. URL·Dexie·Export/Import·추천 입력에 넣지 않는다.
- **초기화:** 설정의 「すべて削除」가 성공하면 저장 키를 지우고 accent를 기본 `butter`로 되돌린다(§8).

### 전역 상태

- **현재 화면의 필수 Catalog 로드 실패(치명):** 풀스크린 오류 — 「カタログを読み込めませんでした」 + 再試行 버튼. 앱의 나머지는 렌더하지 않는다. `/taste` 추천 미리보기의 지연·실패는 아래 2026-10-01 비동기 로딩 계약에 따라 해당 영역에만 표시한다.
- **가드 중 chrome(2026-12-10 감사 [16]):** 이번 방문에서 이미 usable profile을 확인했다면, 클라이언트 이동으로 가드 route가 저장소를 다시 읽는 동안 header·탭 바·footer를 유지하고 본문 자리만 비운다(`aria-busy`). 첫 진입·profile 없음 확인 전에는 기존처럼 워드마크만 있는 가드 화면이다.
- **오프라인:** Dexie 기반 기능(DNA·Library·기존 추천)은 정상. 라쿠텐 의존 요소만 개별 폴백(각 화면 참조). 전역 배너는 두지 않는다.
- **가드 이유(2026-12-10 감사 [42]):** 가드가 `/onboarding`으로 보낼 때는 URL을 바꾸지 않고 history state(`profileRequired`)를 실어 보내며, 웰컴 말풍선이 「おすすめと DNA は、好きな作品を選んだあとに見られます。」 한 줄로 이유를 말한다. 직접 `/onboarding`을 연 경우에는 이 줄이 없다.
- **라우트 가드:** 현재 Catalog의 서로 다른 favorite/liked 작품이 5개 이상이면 완료 marker와 무관하게 usable profile이다. 5개 미만+`onboardingCompletedAt` 존재는 `/onboarding` add recovery, 5개 미만+marker `null`은 first-run으로 보낸다. /taste·/recommendations만 이 가드를 적용하고 /library·/settings는 온보딩 전에도 접근·Export할 수 있다.

### URL 상태

- 모든 route는 Zod `validateSearch`를 갖고 malformed 값은 안전한 기본값으로 정규화한다.
- `/onboarding`: `q`, `genre`, `shelf`는 **서로 배타적인 discovery mode 하나**다. 쓰기와 해석은 `q` > 유효한 collection `shelf` > `genre` 우선이며 AND 교집합 필터를 쓰지 않는다. `q` 입력은 genre/shelf를 제거하고, genre는 q/shelf를, collection은 q/genre를, 닫기는 shelf를 제거한다. 혼합 URL은 같은 우선순위로 정규화한다. back/forward는 그 mode와 collection panel을 복원한다. `/taste`: `mode`, `group`; `/recommendations`: `preview`, `genre`, `sort`, `shelf`; `/library`: `state`, `q`, `sort`, `view`, 선택 시 `favorite=1`, 2페이지부터 `page`; `/settings`: `section`.
- `?landing=1`과 `?reveal=1`은 기존 호환 계약을 유지한다. 2026-09-29 개선 계획 Phase 2: `/`의 `via`는 고정 값 `share-card`만 허용하고 그 밖의 값은 버린다. 기존 PNG 카드의 공유 주소 `/?landing=1&via=share-card`는 호환으로 유지하며 사용자·작품·DNA 식별값을 넣지 않는다. 2026-10-01 사용자 결정의 DNA 링크는 별도 경로 `/share`이며 형식은 §4.1이 단일 계약이다.
- 검색어를 URL에 반영하는 입력(`/onboarding`의 `q`, `/library`의 `q`)은 입력값을 로컬 draft로 소유하고 URL을 뒤따라 갱신한다. 일본어 IME 조합 중에는 URL을 쓰지 않고 조합 확정 시 쓴다. 자기 자신이 쓴 URL 반영(trim된 값 포함)은 입력을 되돌리지 않으며, back/forward·모드 전환처럼 외부에서 바뀐 URL만 draft를 교체한다. 입력 길이는 URL schema와 같은 100자다. `/works/external`의 typed `workId`는 missing/duplicate/empty/malformed를 기본값으로 덮지 않고 invalid-link 상태로 보낸다.
- 선택 작품, DNA adjustment, 추천 policy/result, provider cache, 편집 draft, mutation/animation/scroll state는 URL에 넣지 않는다.

### 접근성(전역)

- 모든 인터랙티브 요소 `focus-visible` 링(2px, accent) 유지. 마우스 클릭 시에는 링 미표시.
- 페이지 전환 시 `<h1>`으로 포커스 이동 또는 라우트 어나운스. 2026-12-10 감사 [15]: 라우트 어나운스는 첫 로드에서 내지 않고 이후 클라이언트 이동에만 「「{화면 이름}」を表示しました。」로 한 곳에서 낸다. 작품 상세는 화면이 작품 제목으로 직접 알리고 셸은 침묵하며, 알 수 없는 경로는 「ページが見つかりません」로 알린다.
- 2026-12-10 감사 [3]: 자기 동작 중 잠기는 버튼(저장 중·처리 중)은 네이티브 `disabled` 대신 `aria-disabled`로 키보드 포커스를 유지한다. 조작이 자신의 버튼이나 카드를 없애면(목록에서 빠짐, 편집기 재마운트, 「もっと見る」) 포커스를 이웃 항목·새로 드러난 첫 항목·대신 들어선 상태 줄로 옮겨 `<body>`로 떨어지지 않게 한다. 실행 취소 Snackbar는 Ctrl+Z(⌘Z)에도 응답하고 되살린 카드로 포커스를 돌린다.
- 장식 요소(스크린톤, 블러 배경)는 전부 `aria-hidden="true"`.
- 언어: `<html lang="ja">`.

---

## 1. `/` 랜딩

2026-11-11 사용자 결정(플랜 승인): 홈을 재구성한다. 히어로(첫 화면 하나)는 편집적 순간으로 남기고, 그 아래는 샘플 취향의 실물 선반 — 무대 카드 3장, 펼침 선반 1줄, 공용 `RankingShelf`의 Top 10 — 으로 채운 뒤 단일 CTA로 끝낸다. 카드와 선반은 `04` §2.10 선반 카드 문법의 공용 컴포넌트를 그대로 쓴다. 스크롤 스토리는 두지 않는다: sticky 스크롤 무대, 흩어진 글자 제목, 회전하는 17축 바퀴, 자작 bloom 그리드·`BloomCard`가 없다. 2026-10-01에 승인한 사용 순서 띠지와 「例」 카드(TextType·정적 종이 그레인)는 이 구성에 자리가 없다(`04` §6.1).

### 목적

30초 안에 "무엇을 하는 서비스인지"와 "시작하면 무엇을 받는지"를 전달하고 온보딩으로 보낸다. **일반 재방문의 usable profile은 이 화면을 보지 않는다** — hydration 뒤 현재 Catalog positive anchor가 5개 이상이면 `/recommendations`로 클라이언트 리다이렉트한다. 판정 중에는 정적 로고만 표시하고 `?landing=1`이면 리다이렉트를 우회한다.

### 주요 액션

CTA **「好きなマンガから始める」** → /onboarding. 행동은 이 하나뿐이며, 2026-09-29 개선으로 같은 CTA를 hero와 페이지 끝 마무리 블록에 한 번씩 둔다.

2026-09-29 개선 계획 Phase 2 — 이 하나의 CTA는 로컬 상태를 읽기만 하고 방문자 자신의 경로를 잇는다. 공유 주소나 `?landing=1`로 들어와도 데이터를 초기화하거나 온보딩을 강제로 다시 시작하지 않는다.

| 방문자 상태 | CTA | 이동 |
|---|---|---|
| 신규(`new`) | 「好きなマンガから始める」 | `/onboarding` (first-run) |
| 온보딩 중단(`resume`, positive가 담긴 draft) | 「選んだ作品の続きから」 + 저장 안내 1줄 | `/onboarding` (draft 복원) |
| 사용 가능한 프로필(`profile`) | 「自分のおすすめを見る」 + 저장 안내 1줄 | `/recommendations` |
| 복구 필요(`recovery`, 완료 marker + 현재 Catalog 5개 미만) | 「作品を追加して続ける」 + 안내 1줄 | `/onboarding` (기존 add recovery) |

`via=share-card`이면 태그라인 위에 「シェアされた Manga DNA から来た方へ」 한 줄을 둔다. 경로 표지는 탭 메모리에만 기록하고(`data-entry-source`), 새로고침하면 진입 URL로 다시 판단하며 그 밖의 화면에서는 경로 미확인이다. 저장·Export·자동 집계를 하지 않는다.

### 정보 위계

2026-09-29 사용자 요청 개선: 기능을 설명하는 대신 실제 제품 결과를 보여 준다. 같은 작품·같은 문구를 반복하지 않는다. 2026-11-11 사용자 결정(플랜 승인)으로 순서는 제안(히어로) → 실물 선반 → 시작(CTA)이다.

1. **Hero — 근거 무대(2026-11-11 사용자 결정, 시안 A):** 2026-10-05의 만화 한 페이지 구성(흰 종이·먹선 컷, 장면 일러스트와 반복 모션, 세로쓰기 내레이션, 사선 CTA 컷, 바탕 그림문자)을 폐기하고, 다른 화면과 같은 재질 — 어두운 canvas, 실제 표지, accent, 종이 말풍선 — 만으로 만든다. 콘텐츠는 아래 선반과 같은 1200px media container에 맞춘다.
   - **워드마크 줄(2026-11-11 사용자 결정):** 홈에는 GNB가 없으므로 워드마크와 같은 줄의 오른쪽 끝(desktop은 무대 위 오른쪽 끝, mobile은 로고 오른쪽)에 accent selector(§0 「accent 선택」)를 둔다. 360px에서도 로고와 selector가 한 줄에 들어가고 가로 넘침이 없다.
   - **문구(desktop 왼쪽):** 2톤 워드마크(로고 reveal 대상), 태그라인 「好みから見つける、次のマンガ。」 가로쓰기 h1(「好み」만 accent, 「好みから見つける、」「次のマンガ。」 문구 단위로만 줄바꿈), 한 문장 설명 「好きな作品を5つ選ぶと、どこが合うのかを添えて次の一冊を提案します。」, CTA 버튼, 방문자 안내 1줄(해당 상태만), 한 줄 신뢰 문구 「登録なし · {N}作品から提案 · データはこの端末だけに保存」. `{N}`은 빌드 시 `recommendationEligible` 작품 수다. 로고의 `好み` 캡션과 아이브로는 두지 않는다.
   - **근거 무대(desktop 오른쪽):** 무대 카드(`04` §2.10)와 같은 재질의 한 면 — 선택된 표지를 흐리게 깐 배경 + accent 그라데이션, 그림자는 표지에만 — 에 작품 상세 「あなたとの相性」과 같은 읽기 순서를 놓는다: 「例：この5作品が好きな場合」 라벨과 샘플 5작품의 작은 표지 → 종이 말풍선(`04` §2.9, 표지 쪽 측면 꼬리)의 lead reason → 추천 작품의 큰 표지(작품 상세 Link)와 작품명·작가. lead reason이 이름을 든 샘플 작품의 작은 표지에만 accent 표시를 한다. 말풍선은 히어로의 유일한 밝은 면이다.
   - **무대 전환:** 무대 안에 샘플 추천 상위 3작품의 작은 표지를 선택 컨트롤(radiogroup, 위치 표시 「1 / 3」)로 둔다. 선택하면 무대의 큰 표지·배경·말풍선·작품명이 그 작품의 것으로 함께 바뀐다. 선택 상태는 로컬 React 상태이며 URL·저장소에 쓰지 않는다. 자동 전환·반복은 없다.
   - **무대 표지 로딩(2026-11-11 위임 결정):** 근거 무대는 모든 크기에서 첫 화면에 있으므로 그 표지는 화면에 들어오기를 기다리지 않는다. 방문자 판정으로 소개 화면에 머물 것이 정해지면(`?landing=1`은 즉시) 무대가 화면에 들어오기를 기다리지 않고 큰 표지 → 샘플 5작품 → 나머지 무대 2작품 순서로 표지 metadata를 요청하고(곧 `/recommendations`로 넘어갈 방문자는 요청하지 않는다), 그 아래 선반의 표지는 기존대로 viewport에 들어올 때 요청한다. 큰 표지와 샘플 5작품 표지는 eager·high priority, 선택 컨트롤의 작은 표지와 숨은 무대 장면의 표지는 eager(기본 priority)다. 표지를 기다리는 동안 자리는 빈 상자가 아니라 `04` §4.3의 제목 placeholder다(작은 자리도 제목을 줄여 보인다). 원본 비율·crop 금지·자체 저장 금지·`_ex` 실패 시 200x200 폴백은 그대로다.
   - 말풍선 문장은 샘플 추천의 `contributions[]`에서 `generateTasteExplanation`으로 만든 lead reason 그대로이며 문장 속 근거 작품명만 굵게 한다. 고정 문구·효과음 글자·일러스트를 쓰지 않는다. 문장은 내용이므로 접근성 트리에 남긴다.
   - **샘플 추천:** 고정 샘플 프로필(`src/data/landing-showcase.ts`의 `landingSampleProfile`, 5작품)을 `pnpm catalog:build`에서 기존 `rankRecommendations`로 계산한 실제 엔진 결과다. editorial Top 10과 샘플 작품은 제외한다. 히어로의 근거 무대(상위 3작품)와 아래 2의 펼침 선반이 이 결과를 쓰며, 모든 이유 문장은 그 `contributions[]`에서만 생성한다. 빌드가 아래 구성을 채울 수 없으면 기존 예시와 같이 빌드를 실패시키고 빈 선반이나 손으로 쓴 문구로 대신하지 않는다. 2026-11-11 설계 결정(플랜 범위 내): 같은 문장이 반복되지 않도록 이유의 다양화와 선반 묶음은 `/recommendations`와 같은 순서(`generateVariedTasteExplanations` → 관점 묶음)로 빌드 시 정하고, 홈은 빌드가 고른 lead를 그대로 렌더한다. 펼침 선반의 후보는 무대 3작품·샘플 작품·Top 10을 뺀 같은 plan의 이어지는 작품이다.
2. **샘플 펼침 선반 1줄:** 같은 샘플 추천의 이어지는 작품에서 §5 「관점 선반」의 좋아한 작품 관점과 같은 결정론적 묶음 규칙으로 만든 선반 하나다. 제목은 렌즈를 말하는 「『{샘플 작품명}』が好きなら」이고 그 작품명은 선반의 모든 카드 lead reason 문장에 들어 있다. 카드는 공용 펼침 카드(`ExpandableMediaCard`, `04` §2.10)다.
   - 근거 무대의 큰 표지와 펼침 카드의 표지·제목은 작품 상세 Link다. 홈의 행동은 CTA 하나이므로 펼침 카드의 패널에는 작품 상세 Link만 두고 읽기 상태 액션(読みたい·読んだ·興味なし)은 두지 않는다. 카드 조작은 로컬 상태를 쓰지 않는다.
   - 펼칠 수 없는 환경(터치·768px 미만)에서는 `04` §2.10의 동등 경로 「クイック表示」로 같은 이유·소개·작품 상세 Link를 연다. 이 열림 상태는 URL에 넣지 않는다.
3. 첫 방문자를 위해 명시적으로 큐레이션한 editorial Top 10 ranking(`<ol>`). 공용 `RankingShelf`와 `RankingCard`(`editorial-ranking`)를 쓰고 자작 그리드·`BloomCard`를 쓰지 않는다(2026-11-11). 시장 popularity나 개인화 결과로 주장하지 않고 「今週の人気」 같은 문구는 쓰지 않는다. 「個人向けの順位ではありません」은 이 설명에 한 번만 둔다. 각 card는 표지 위에 큰 텍스트 순위를 고정 표시하며 generic card Y축 lift는 적용하지 않는다.
4. 마무리 블록: 짧은 제목과 같은 CTA 하나.
5. 실제 route만 연결한 footer + `Supported by Rakuten Developers`. footer 링크는 왼쪽 정렬이며 44px 터치 높이를 유지한다.

2026-11-11 재구성으로 이전 사용법 섹션(「5作品を選ぶと、好みが言葉になる」의 3단계와 「例：Manga DNA」 패널), 17축 바퀴, discovery Shelf(「まだ知らない一冊へ」)는 두지 않는다. 이전 「まず出会いたい作品」 showcase Shelf와 페이지 하단의 저장 안내 문장도 두지 않는다. 저장 안내는 hero 신뢰 문구와 footer에만 있다.

### 상태

- Slice 10 initial/hydrating: 정적 2톤 로고만 표시한다. IndexedDB와 bundled Catalog를 읽기 전에 랜딩 본문이나 CTA를 추측 렌더하지 않는다.
- usable profile: hydration 판정 뒤 콘텐츠 플래시 없이 `/recommendations`로 이동한다. `onboardingCompletedAt`만으로 redirect하지 않는다.
- `?landing=1`: profile 상태와 무관하게 정적 소개를 표시한다. `logoRevealed` marker는 읽거나 쓰거나 지우지 않고, 우회 자체가 DB·profile·draft·cache를 변경하지 않는다.
- Slice 11: usable profile이 아닌 일반 first-run의 **resolved introduction**에서만 로고 reveal을 세션당 1회 적용하고 이후 방문은 정적 로고다. resolved introduction은 hydration 판정이 끝나 소개를 표시하기로 확정된 상태를 뜻한다.

### 반응형

- mobile: hero를 로고 → 태그라인 → 근거 무대 → CTA·신뢰 문구 순서로 쌓고, 360×740 이상에서 CTA가 첫 viewport 안에 들어오도록 무대 높이를 viewport에 맞춘다. 한 문장 설명은 좁은 화면에서 생략한다. 샘플 펼침 선반은 펼치지 않고 「クイック表示」 경로를 쓴다. editorial Top 10은 96px 폭을 사용한다. bottom navigation은 없다.
- desktop: hero는 첫 화면 안에 문구(왼쪽)와 근거 무대(오른쪽)를 나란히 둔다. 아래에는 같은 1200px media container의 샘플 펼침 선반과 ranking을 둔다. editorial Top 10은 112px 폭으로 부분 노출+가로 탐색을 만든다.

### 인터랙션·모션

- Slice 10은 정적 로고와 직접 피드백만 구현한다. 랜딩 reveal·페이지 진입 모션은 Slice 11 전용이다.
- Slice 11 로고 reveal은 일반 first-run의 resolved introduction에서 세션당 1회, 총 1.8초 이내로만 실행한다(2026-10-01 태그라인 글자 등장 추가, `04` §5.1). 최종 2톤 로고·태그라인·CTA는 resolved introduction의 첫 paint부터 최종 DOM에 존재하며 CTA는 항상 조작 가능하다. 2톤 base·CTA는 시각 최종 상태를 유지하고, 고정 웨이트 단색 오버레이·태그라인 글자만 움직인다. 태그라인 heading의 accessible name은 문장 전체이며 글자 span은 `aria-hidden`이다.
- 2026-10-01 `04` §6 G: hero·마무리 CTA는 fine pointer hover에서 마그넷(최대 x 10px·y 6px), 클릭 시 확정 스파크를 쓴다. 히어로 근거 무대의 전환은 선택에 대한 직접 응답(`04` §6 D)으로 `--motion-duration-value`의 opacity 크로스페이드만 쓰고, 광택·기울기·자동 반복을 쓰지 않는다(2026-11-11). 터치에서는 D press만 쓴다.
- 2026-11-11 사용자 결정(플랜 승인): 홈에는 스크롤 연동 연출을 두지 않는다(2026-11-11 시안 A로 히어로 퇴장 효과도 폐기). sticky 스크롤 무대, 스크롤 진행에 묶인 변형, 글자 조립, 회전 바퀴, bloom 진입이 없고 스크롤 위치·속도는 사용자 그대로다. 히어로 아래 카드와 선반의 모션은 `04` §2.10(§6 D·G)을 따르며 터치에서는 hover 뒤에 정보를 숨기지 않는다.
- 탭/클릭·키 입력·휠/스크롤은 기본 동작을 소비하지 않고 reveal만 즉시 완료한다. 완료·스킵·`pagehide`·unmount에서는 controls·timer·pending continuation과 모든 listener를 정리한다.
- reduced-motion: `04` §6 대체 원칙. 로고 overlay·태그라인·캡션은 이동·글자 분할 없이 opacity로만 600ms 이내에 나타나고, 마그넷·광택·스파크는 없다. 샘플 카드는 같은 정보를 이동 없이 즉시 보인다. 근거 무대의 전환은 크로스페이드 없이 즉시 바뀐다.

### 수용 기준

- [ ] hydration 판정 동안 정적 로고만 보이고 랜딩 본문이 플래시하지 않는다.
- [ ] 현재 Catalog positive anchor가 5개 이상이면 marker 유무와 무관하게 `/recommendations`로 이동한다.
- [ ] `?landing=1`은 usable profile에도 정적 소개를 표시하고 `logoRevealed` marker를 읽거나 쓰거나 지우지 않으며 다른 로컬 상태도 변경하지 않는다.
- [ ] 방문자 상태 네 가지의 CTA 문구와 이동이 「주요 액션」 표와 같다. `?landing=1`로 본 사용 가능한 프로필은 「自分のおすすめを見る」로 `/recommendations`에 간다.
- [ ] CTA로 first-run 온보딩에 진입할 수 있고 라쿠텐 이미지 차단 상태에서도 hero와 그 아래 선반이 placeholder 표지로 성립한다.
- [ ] 행동은 CTA 하나다. 같은 CTA가 hero와 마무리 블록에 한 번씩 있고, 샘플 카드에는 읽기 상태 액션이 없으며 카드 조작으로 로컬 상태가 쓰이지 않는다.
- [ ] ranking·샘플 선반·히어로 말풍선은 bundled Catalog ID만 사용하고 개인화·인기 수치를 근거 없이 주장하지 않는다. 「個人向けの順位ではありません」은 Top 10 설명에 한 번만 나온다.
- [ ] 히어로 근거 무대의 말풍선과 샘플 펼침 카드의 이유 문장은 빌드 시 엔진이 반환한 `contributions[]`에서만 생성되고, 샘플은 예시임을 밝히며 순위 숫자를 붙이지 않는다. 샘플 추천(무대·펼침)·샘플 작품·Top 10 사이에 같은 작품이 반복되지 않는다.
- [ ] 히어로는 어두운 canvas·실제 표지·accent·종이 말풍선만으로 구성되고 일러스트·흰 종이 컷·효과음 글자·세로쓰기·자동 반복 모션이 없다. 밝은 면은 말풍선 하나이며, 문장은 접근성 트리에 있고 선택된 샘플 추천의 lead reason과 일치한다.
- [ ] 무대 전환 컨트롤은 radiogroup으로 키보드(방향키)·터치·포인터 모두 조작되고, 선택에 따라 큰 표지·배경·말풍선·작품명이 함께 바뀌며 URL·저장소가 변하지 않는다. lead reason이 이름을 든 샘플 작품에만 accent 표시가 붙는다.
- [ ] 히어로 아래는 펼침 선반 1줄 → Top 10 → 마무리 CTA 순서이고 `04` §2.10의 공용 컴포넌트(`ExpandableMediaCard`·`MediaShelf`·`RankingShelf`)만 쓴다. 홈 전용 표지 카드와 bloom 그리드가 없고, 히어로 무대의 3작품은 아래 선반에 다시 나오지 않는다.
- [ ] 홈 어디에도 sticky 스크롤 무대, 흩어진 글자 제목, 회전하는 17축 바퀴, 스크롤 진행에 묶인 변형이 없다.
- [ ] 샘플 펼침 선반의 제목에 든 작품명이 그 선반 모든 카드의 lead reason 문장에 들어 있다. 카드는 keyboard focus-visible로 열리고 Esc로 닫히며, 터치·768px 미만에서는 「クイック表示」로 같은 이유에 닿는다. reduced-motion에서도 같은 정보가 나타난다.
- [ ] 태그라인이 단어 중간에서 줄바꿈되지 않고, desktop·390px에서 가로 스크롤 없이 hero·샘플 선반·Top 10·마무리 CTA·footer가 겹치지 않는다.
- [ ] 워드마크 줄 오른쪽 끝에 accent selector가 하나만 있고(GNB 없음), 360px에서도 로고와 같은 줄에 44px 타깃으로 들어간다. 고른 accent가 새로고침 뒤 첫 paint부터 적용되고 hydration 경고가 없다.
- [ ] Slice 10에는 reveal이 없고, Slice 11에서 marker 선기록·1회 재생·비소비 스킵·정리·CTA 상시 조작성·실패 시 정적 완결·reduced-motion 동등성을 검증한다.

---

## 2. `/onboarding` — STEP 1: 좋아한 작품 선택

### 목적

취향 판독에 필요한 positive anchor 5~10개를 최소 마찰로 수집. reaction(favorite/liked)도 함께.

### 주요 액션

작품 카드 탭 = 선택(기본 `liked`). 하단 고정 진행 버튼: 0개 선택은 native disabled이며 남은 개수를 상시 표시한다. 1~4개는 부족 개수 안내를 제공하고 5개 이상 「次へ (n/10)」로 진행한다.

2026-11-11 사용자 결정(마찰 감소): 첫 등록의 진행 버튼은 개수 대신 다음에 일어나는 일을 말하는 「合わなかった作品へ進む」다. 선택 개수 「n / 10 作品」은 지금처럼 tray 제목 줄에, 부족 개수 「あと n 作品」은 버튼 위에 그대로 둔다. tray 「選び方」의 셋째 줄도 버튼 이름을 인용하지 않는 「5 作品から次へ進めます」로 맞춘다. add mode의 「追加する (n/10)」는 바꾸지 않는다. 최소 개수를 채우면 이 버튼 한 번으로 STEP 2에 들어간다(읽기 상태 기본값은 아래 「읽기 상태 확인」 조항).

### 정보 위계

0. (첫 등록만) 웰컴: 아이브로 「はじめに」 + h1 「あなたの Manga DNA を作りましょう」 + 로컬 저장 안내 1줄을 담은 종이 말풍선, 그 아래 실제 흐름과 같은 3스텝(好きな作品を選ぶ → 合わなかった作品(任意) → Manga DNA とおすすめ) stepper. 현재 단계(1)는 `aria-current="step"`과 「いまここ」로 표시한다. add mode에는 표시하지 않는다(2026-10-01 사용자 결정). 2026-10-07 사용자 결정(홈과 같은 디자인 언어)의 흰 내레이션 컷·컷 띠·앰버 현재 컷·사선 경계는 아래 2026-11-11 결정들로 모두 대체되었다.
   - 2026-11-11 사용자 위임 디자인 결정(웰컴 말풍선): 전체 폭의 흰 내레이션 컷과 히어로 크기 제목은 배너처럼 읽혀, 웰컴을 내용 크기의 종이 말풍선으로 바꾼다. 말풍선은 추천 이유 말풍선과 같은 종이·먹 토큰·1px 보더·`--radius-bubble`이고 아래쪽 왼편 꼬리가 바로 아래 stepper를 가리킨다(`04` §2.9). 최대폭 약 38rem이며 안의 순서는 아이브로 「はじめに」 → h1(섹션 제목 크기 20px, 페이지의 유일한 h1이며 진입·복귀 시 focus 대상 그대로) → 안내 한 줄이다. 종이 위에서는 accent를 글자색으로 쓰지 않고 아이브로·focus ring은 먹이다. mobile은 전체 폭이어도 좋고 안쪽 여백을 줄인다. 새 종이 면이 아니라 `04` §1 「종이는 제품이 말하는 자리」의 층 2 자리를 말풍선 형태로 바꾼 것이다.
   - 2026-11-11 사용자 결정(단계 표시 압축): 흰 종이 컷 띠와 사선 현재 컷을 폐기하고, 어두운 바탕 위 한 줄 stepper로 바꾼다. 종이 면을 새로 만들지 않으며 웰컴의 종이 면은 위 말풍선 하나다(`04` §1 층 2). stepper는 웰컴 말풍선 아래(STEP 2는 맨 위)의 `<ol>`(접근 이름 「Manga DNA ができるまで」)이며 세 단계 각각 번호 배지(999px)와 짧은 이름이다. 현재 단계는 accent 면 블록(8px, `--on-accent` 글자)·굵은 이름·`aria-current="step"`이고, 색과 무관한 단서로 `md` 이상에서는 보이는 「いまここ」를 함께 둔다(ペーパーホワイト처럼 accent가 본문색과 거의 같아도 채움 블록·굵기·표시로 구분된다). 지난 단계는 체크 배지와 흐린 이름이며 스크린리더에는 「完了」를 덧붙인다. STEP 2의 「任意」는 단계 이름 옆 작은 배지이며, `sm` 미만에서는 바로 아래 STEP 2 제목의 「任意」 pill이 보이므로 스크린리더 전용이다. 높이는 `md` 이상 56px 이하, 미만 44px 이하다. `md` 미만에서는 현재 단계만 이름을 보이고 나머지는 번호/체크 배지만 보이며(이름은 스크린리더에 유지) 320px에서도 한 줄이다. 단계 설명은 stepper 안에서는 스크린리더 전용이고, 현재 단계의 설명 한 줄을 모든 폭에서 stepper 아래에 보인다(스크린리더 중복 방지로 `aria-hidden`). 단계 표시는 조작이 아니므로 링크·버튼·hover가 없다.
1. 안내: 2026-10-07 사용자 결정으로 첫 등록에서는 별도 h2 안내와 「STEP 1 / 2」를 두지 않는다. 웰컴의 단계 띠(현재 단계 「好きな作品を選ぶ」, 「5〜10 作品。特に好きな作品は「大好き」にできます。」)가 같은 내용을 전하며, `<768px`에서는 현재 단계 설명 한 줄을 띠 아래에 보인다. ☆ 「大好き」 가중(favorite 1.0 / liked 0.8, `02` §6)과 선택 방법은 tray의 「選び方」가 유지한다. add mode는 단계 띠가 없으므로 기존 헤더(아래 add mode 조항)를 유지한다.
2. 검색 입력(Fuse.js, Catalog의 recommendationEligible 대상; 상세/Library의 DNA 분석 대상과 동일)
3. 장르 칩 「ジャンルから探す」: すべて / アクション / ファンタジー / 歴史 / SF / ミステリー / スポーツ / コメディ / ホラー / 日常 / 恋愛(Catalog의 기존 genre 값, `GENRE_TAGS` 순서)
4. 주 탐색 Shelf 「選びやすい作品」. collection panel이 열려도 이 제목과 작품은 교체되거나 사라지지 않는다.
5. 「コレクションから探す」 클릭식 accordion 행(2026-10-01 사용자 결정, `/taste` 팩터 그룹과 같은 disclosure 언어). 각 행의 trigger는 그 행 바로 아래에 named region을 연다. 열린 행은 한 번에 하나(URL `shelf`)이며 같은 trigger 재클릭은 닫고 다른 trigger는 해당 행 아래로 region을 옮긴다. 자동 확장은 없다.
6. Selected Tray(mobile 하단 고정, desktop 우측 sticky 패널): 선택된 표지 썸네일 + 개수 + 진행 버튼. 2026-11-11 사용자 위임 디자인 결정(mobile 한 줄 tray): 390×844에서 tray가 화면 아래 약 18%를 덮고 선택 카드의 「大好き」를 반쯤 가렸으므로, mobile tray는 한 줄이다 — 왼쪽에 개수(「n / 10 作品」)·얇은 「DNAの鮮明さ」 막대·상태 한 줄(최소 미만이면 「あと n 作品」, 아니면 단계 문구), 오른쪽에 진행 버튼. 선택 썸네일은 개수 뒤로 접혀, 개수 영역 전체가 disclosure 버튼(접근 이름 「選んだ作品を表示」, `aria-expanded`·`aria-controls`, 44px)이 되어 누르면 tray 위쪽에 썸네일 줄(탭하면 선택 해제)이 펼쳐진다. 선택 0개이면 접을 것이 없으므로 버튼이 없다. 「あと n 作品」은 mobile에서 이 상태 줄에 보이고 desktop에서는 지금처럼 버튼 위다(같은 요소이며 진행 버튼의 `aria-describedby`). 온보딩 스크롤 끝 여백은 패널 높이와 같다(`04` §2.4 `--layout-onboarding-tray-clearance`). desktop 패널에는 추가로 「DNAの鮮明さ」 미터, 선택 0개일 때의 「選び方」 가이드, 진행 버튼 아래 안내(add: 「押すと Manga DNA を再計算します」), 1개 이상일 때 작은 「選択をクリア」를 둔다.

이 viewport의 편집적 순간은 첫 등록 웰컴 말풍선과 inline collection이다. 그 외 새 배너를 추가하지 않는다.

「DNAの鮮明さ」 미터는 `calculateProfileConfidence`와 같은 산식·`getConfidenceLevel` 임계값으로 기존 추천 프로필 기록 + 현재 draft positive를 투영한 값이다(`projectProfileClarity`). 숫자·%는 표시하지 않고 단계 문구(まだ選んでいません/ぼんやり/鮮明/とても鮮明)와 채움 막대, 남은 작품 수 힌트만 보인다. 첫 등록에서 최소 5개 미만일 때는 tray의 「あと n 作品」과 같은 수를 반복하지 않도록 미터 힌트를 생략한다. mobile 하단 tray는 얇은 막대와 개수 아래 상태 한 줄(「あと n 作品」 또는 단계 문구)만 보인다(2026-11-11 한 줄 tray). desktop 패널의 선택 썸네일은 가로 스크롤 대신 줄바꿈해 10개를 모두 보인다. 접근성은 `role="meter"`와 단계 문구 `aria-valuetext`다. `aria-valuenow`는 원시 confidence가 아니라 단계 index(0 미선택·1 ぼんやり·2 鮮明·3 とても鮮明, max 3)다(2026-10-01). 브랜드 복제(Spotify Green/로고/재생 UI/정확한 그래픽)가 아니라 discovery → 즉시 저장되는 큐레이션 흐름이다.

### 컴포넌트 책임

- `WorkSearchInput`: 300ms 디바운스, NFKC·가나 정규화 질의, 결과는 Shelf 영역을 대체하는 그리드로 표시. 비우면 Shelf 복귀. 입력값과 URL `q`의 관계는 §0 URL 상태의 로컬 draft 계약을 따른다.
- `AnchorCoverCard`: 표지 + 제목. 상태 unselected / selected(liked) / selected(favorite). 선택 카드에서 별 아이콘 탭 → favorite 토글. 선택 시 체크 오버레이 + 테두리 accent. collection panel 카드도 같은 컴포넌트와 `togglePositiveSelection` / `positiveByWorkId`를 재사용한다.
- `SelectedTray`: 썸네일 탭 → 선택 해제. 가로 스크롤. Motion layout으로 추가/제거 재배치. mobile은 썸네일 줄이 개수 disclosure 뒤에 접힌 한 줄 tray이며(2026-11-11), 고정된 동안 자기 높이를 `--layout-onboarding-tray-clearance`로 알린다(STEP 2 `NegativeSummaryPanel`도 같다).
- `OnboardingCollectionGrid`: compact 2열 `type="button"` disclosure. `aria-expanded`와 공통 `aria-controls`. 열린 panel은 고정 id + 보이는 제목을 `aria-labelledby`로 연결한 named region. 트리거 장식 표지는 `aria-hidden`. nested interactive 금지.

### 상태

- initial: 「選びやすい作品」 Shelf 표시, collection trigger는 접힘, tray 비어 있음 + 「まだ選ばれていません」.
- 검색 결과 없음: 「見つかりませんでした。別の書き方で試してください」 + Catalog에 없는 작품은 라이브러리에서 나중에 추가할 수 있다는 1줄 안내.
- 2026-09-29 개선 계획 Phase -1 — 검색에서 제외된 일치 작품의 이유: 전체 Catalog 검색의 상위 8건 중 선택 대상이 아닌 작품을 최대 3개까지 「ここでは選べない作品」 영역에 표시한다. 이미 기록된 작품은 「ライブラリに登録済みです。…」와 `/library?q={제목}` 링크, 분석 대상이 아닌 작품(recommendation 비적격)은 「好みの分析にはまだ対応していません。ライブラリには記録できます。」다. 결과가 있을 때는 결과 아래, 없을 때는 일반 0건 문구 대신 표시한다. 중복 추가 방지와 분석 자격은 바꾸지 않고, STEP 2도 같은 규칙(선택 대상 = recommendation eligible − 기록)이다.
- collection panel: recommendation eligible, persisted work 제외, workId 중복 제거, 해당 preset만 적용. 표시는 desktop `min(12, available)`, mobile `min(8, available)`. 「もっと見る」 1회로 `min(40, available)`까지이며 40 초과 금지. 후보 0이면 named empty state.
- 10개 도달: 추가 선택 시 카드가 선택되지 않고 tray가 짧게 흔들리며(4px, 120ms×2) 안내 토스트 「最大 10 作品までです」. panel 선택도 같은 10개 limit·draft·aria-live·favorite 경로를 쓴다.
- 중단·복귀: `OnboardingDraft.positiveEntries[]`에 `workId`와 `favorite | liked` reaction을 함께 담아 매 변경 시 Dexie에 저장. 재진입 시 reaction까지 복원. collection 공개 여부는 URL `shelf`로 복원한다.
- 표지 로드 실패: 타이포그래피 placeholder(`04` §4.3). 선택 기능은 동일.

### 반응형

- mobile: Shelf 카드 폭 ~104px(표지 3:4.3 비율), 한 화면에 3.5장 보이게(스크롤 가능성 암시). tray는 한 줄(44px 행 + 위아래 12px + safe area, 2026-11-11)이며 썸네일을 펼친 동안만 높아진다. 페이지 스크롤 끝 여백(푸터 포함)과 `scroll-padding-bottom`은 tray 높이와 같아 어떤 카드 조작도 스크롤 끝이나 키보드 focus 이동 뒤에 tray 아래에 머물지 않는다. 장르 칩은 wrap하고 단계 progress는 compact 처리해 가로 스크롤 영역이 되지 않게 한다. Selected Tray와 work shelf는 시맨틱이 다른 가로 영역으로 유지한다. collection accordion 행은 320px에서도 1열로 줄바꿈되며(장식 표지는 좁은 화면에서 숨김) 가로 오버플로를 만들지 않는다.
- desktop: Shelf 대신 장르 섹션별 그리드(6~8열)로 전개해도 좋으나, **Shelf 유지 + 카드 폭 128px**로 통일한다(구현 단순화, 좌우 화살표 버튼 표시). 본문과 우측 sticky Selected Tray 패널의 2열 레이아웃이며, 웰컴 말풍선과 stepper만 두 열 위에 놓인다(말풍선 자체는 내용 크기). collection은 같은 accordion 행이다.

### 인터랙션

- 키보드: 카드로 Tab 이동, Enter/Space 선택 토글. Shelf 내 좌우 화살표로 이동(roving tabindex). 검색 입력 `/` 단축키 없음(일본어 IME 간섭 방지). collection trigger는 포커스를 유지하고, Tab으로 같은 페이지의 named panel에 진입한다. 포커스를 panel로 옮기지 않는다.
- 작품 카드에 `aria-pressed` 상태. 선택 시 「選択済み」 어나운스. collection trigger는 `aria-expanded`이며 `aria-pressed`를 쓰지 않는다.
- collection trigger·panel 컨트롤은 44px, `focus-visible` 링, 장식 `aria-hidden`, `prefers-reduced-motion`에서는 panel 입장의 이동을 생략하고 160ms opacity만 쓴다.

### 모션

선택 시 카드 → tray로의 fly-to 애니메이션은 **하지 않는다**(구현·성능 대비 가치 낮음). tray 내 썸네일 등장은 Motion layout(200ms spring). 카드 선택 피드백은 120ms scale 0.97→1 + 체크 페이드. 2026-10-01부터 선택이 draft에 반영되는 순간 체크 오버레이에 확정 스탬프(scale 1→1.06→1, 220ms)를 한 번 주고 확정 스파크(`04` §6 G)를 함께 쓴다. 선택 해제·10개 한도 거절에는 쓰지 않는다. reduced-motion은 스탬프·스파크 없이 체크를 120ms opacity로 표시한다.

### 수용 기준

- [ ] 0개 선택은 native disabled이며, 1~4개에서 `次へ` 클릭·Enter·Space로 부족 개수 안내를 받을 수 있고, tray F 흔들림(줄인 모션은 정적 warn 보더)과 live message만 발생한다. STEP 2 진입·완료 저장은 막고 남은 개수를 상시 표기한다. 0개 선택 또는 실제 저장 중에는 disabled이며 add mode는 최소 1개를 유지한다(2026-10-07 #38 개선).
- [ ] favorite/liked가 구분 저장되고 STEP 2로 전달된다.
- [ ] 「ダンジョン飯」를 히라가나(だんじょんめし)로 검색해도 찾을 수 있다(가나 필드).
- [ ] 새로고침 후 선택 상태가 복원된다.
- [ ] 키보드만으로 8개 선택 → 다음 단계 진행이 가능하다.
- [ ] 「選びやすい作品」는 collection panel이 열려도 유지되고, panel에서 고른 작품이 tray/draft/aria-live/10개 limit에 즉시 반영된다.
- [ ] collection URL `shelf`와 검색 `q`·장르 `genre`는 한 번에 하나만 유효하며 back/forward가 panel 공개를 복원한다.
- [ ] IME 조합 중 입력값이 되돌려지지 않고, 조합 확정 뒤에만 URL `q`가 갱신된다. 끝 공백을 입력해도 사라지지 않는다.
- [ ] 분석 대상이 아닌 작품·이미 기록한 작품을 검색하면 선택 불가인 이유가 표시되고, 기록 작품은 Library로 이동할 수 있다.
- [ ] (2026-11-11) 단계 표시는 어두운 바탕의 한 줄 stepper이고 높이는 `md` 이상 56px·미만 44px 이하다. 현재 단계는 accent 블록·굵은 이름·`aria-current="step"`(+`md` 이상 「いまここ」), 지난 단계는 체크 배지와 흐린 이름이며 ペーパーホワイト accent에서도 현재 단계가 구분된다. 새 종이 면이 없고 320px에서 가로 넘침이 없다. 1440×900과 390×844에서 첫 선택 표지 행이 이전 띠보다 위에서 시작한다.
- [ ] (2026-11-11) 진행 버튼 이름은 「合わなかった作品へ進む」이고 선택 개수는 tray 제목 줄에 남는다.
- [ ] (2026-11-11 웰컴 말풍선) 웰컴은 내용 크기(최대 약 38rem)의 종이 말풍선이고 꼬리가 있으며, 아이브로 「はじめに」·섹션 제목 크기의 h1·안내 한 줄만 담는다. h1은 페이지의 유일한 h1이고 진입 시 focus를 받는다. 종이 위 글자 대비 4.5:1 이상, accent 글자색 없음, 320px에서 가로 넘침 없음.
- [ ] (2026-11-11 한 줄 tray) 390×844에서 mobile tray는 한 줄(개수·막대·상태 한 줄 + 진행 버튼)이고 이전(약 150px)보다 낮다. 썸네일은 「選んだ作品を表示」 disclosure로 펼쳐 선택 해제할 수 있다. 스크롤 끝에서 카드·푸터 조작이 tray 아래에 머물지 않고, 키보드 Tab 이동으로 focus된 조작이 tray에 가리지 않는다. STEP 2 패널도 같다.

### 읽기 상태 확인·기존 기록 진입 — 2026-10-09 #58·#60

- 2026-11-11 사용자 결정(마찰 감소, 아래 2026-10-09 「선호 선택만으로 완독을 만들지 않는다」를 대체): 작품을 고르는 순간 그 작품의 읽기 상태는 「読んだ」(`completed`)로 정해진다. 저장되는 draft 항목·완료 record는 지금까지 사용자가 같은 작품에 「読んだ」를 직접 고른 결과와 같은 store·같은 형태다(`{ workId, reaction, readingState: "completed" }` → `UserWorkRecord{ workId, readingState: "completed", reaction, updatedAt }`). 따라서 엔진 입력은 직접 고른 경우와 같다. 작품별 「読んでいる / 読んだ」 선택과 일괄 버튼, 카드의 「大好き」 토글은 지금 위치에 그대로 두어 언제든 바꿀 수 있다. 최소 개수를 채우면 진행 버튼이 바로 STEP 2(add mode는 완료)로 간다. 이 결정 이전에 저장된 미확인 초안 항목(상태 없음·과거 `planned`)은 자동으로 채우지 않으며 기존처럼 확인 안내와 함께 진행을 막는다. 선택 해제 후 다시 고르면 다시 「読んだ」로 시작한다. 읽기 상태 블록의 안내는 기본값과 바꾸는 법을 말한다(「選んだ作品は「読んだ」として保存します。読んでいる途中の作品は、作品ごとに変更できます。」).
- (2026-10-09, 위 결정으로 기본값 부분 대체) 선호 선택만으로 완독을 만들지 않는다. STEP 1 선택 목록에 일괄 「すべて読んでいる / すべて読んだ」와 작품별 상태 선택을 두고, 미확인 상태는 다음 단계/완료를 막는다. 2026-10-12 사용자 결정: 작품별 선택지는 「読んでいる / 読んだ」 두 개이며 셀렉트가 아닌 공용 `SegmentedControl`(radio, 작품명이 들어간 그룹 이름)로 한 번에 고른다. 「好きな作品を選ぶ」 단계이므로 「読みたい」는 두지 않는다. 읽지 않은 작품은 선택을 해제한다. `planned`를 담은 과거 초안 항목은 미확인으로 복원한다. 첫 실행·추가 모드에서 같고 과거 미확인 초안은 STEP 1로 복원한다.
- 기존 Library 기록이 있으면 전체 등록 수·현재 적격 좋아요 수·추가 필요 수와 Library 평가 수정 링크를 표시한다. 미평가·planned·분석 미지원은 최소 수에 포함하지 않는다. 최초 진입도 기존 선호를 더해 5개면 충분하다.
- 최소 수 미달 시 선명도 목표 문구를 동시에 표시하지 않는다. 기존 독서 상태·감상·초안·최초 완료 marker는 보존한다.
- [ ] (2026-11-11 이전에 저장된 미확인 초안 항목의) 상태 미확인 완료 거부, 일괄 확인 후 작품별 reading/completed 변경(「読みたい」 선택지 없음), 기존 초안과 과거 planned 초안의 미확인 복원을 검증한다. 2026-12-10 감사 [51]: 미확인 행은 빈 선택 칸만이 아니라 작품명 옆 「未確認」 글자로도 표시한다.
- [ ] (2026-11-11) 고른 작품의 draft 항목은 「読んだ」를 직접 고른 항목과 같은 값·형태이고 완료 record도 같다. 최소 개수에서 진행 버튼 한 번으로 STEP 2에 들어가며(읽기 상태 블록으로 스크롤하는 중간 단계 없음), 작품별 상태 변경과 「大好き」는 그대로 동작한다.
- [ ] planned 41개·미평가 읽음·적격 좋아요 4/5개·분석 미지원 혼합·5→4 복구를 구분한다.

### 기존 프로필 작품 추가 모드

`/taste`의 「作品を追加して精度を上げる」로 재진입한 경우 첫 등록과 구분되는 `mode="add"` draft를 사용한다.

- 기존 `userWorks`의 작품은 Shelf·검색에서 제외하고 저장 경계에서도 중복을 거부한다.
- 최초 완료 marker가 있으나 Catalog 교체로 현재 positive anchor가 5개 미만인 경우도 add mode로 진입한다. first-run 저장을 재시도하지 않으며 현재 Catalog 기준 5개를 회복할 때까지 보호된 경로는 온보딩으로 돌아온다.
- 이 세션에서 새 positive 작품 1~10개를 받는다. usable profile에서는 1개, 복구 중에는 기존 적격 선호와 합쳐 5개가 되는 수부터 「追加する (n/10)」가 활성화되며 STEP 2는 표시하지 않는다. 10개는 세션 상한이고 기존 기록을 포함한 누적 상한은 없다.
- 헤더는 「好きなマンガを追加してください」와 합계 적격 선호 5개가 DNA 진입 최소라는 안내를 사용하고 tray는 「追加するマンガ」로 명명한다. 「迷ったときは」도 add mode에서는 1작품 기준 문구를 쓴다. 「迷ったときは」는 버튼처럼 보이는 개별 박스 대신 아이콘과 문구를 한 줄에 맞춘 괘선 목록이다(2026-10-07).
- usable profile에서만 「DNAに戻る」가 현재 add draft를 보존하고 `/taste`로 돌아간다. 5개 미만 복구 중에는 「ライブラリで感想を見直す」로 `/library`에 돌아가 리다이렉트 루프를 만들지 않는다. 헤더의 파괴적 「入力内容を破棄」는 제거하고, 패널 하단의 작은 「選択をクリア」가 페이지에 머문 채 선택(positive)만 비운 draft를 저장한다(2026-10-01 사용자 결정).
- 완료는 신규 positive만 insert-only로 추가하고 기존 `UserWorkRecord` 전체와 최초 `onboardingCompletedAt`을 보존한다. 성공 시 draft를 삭제하고 reveal 없이 `/taste`로 돌아간다.
- [ ] 새 작품 1개만으로 완료할 수 있고 기존 작품·진행률·사유·시각은 변하지 않는다.
- [ ] 기존 workId 충돌은 draft와 기존 기록을 보존한 채 전체 거부된다.
- [ ] 닫기 후 재진입하면 reaction을 포함한 draft가 복원되고, 「選択をクリア」 후에는 빈 add draft로 남는다.
- [ ] 완료 후 `?reveal=1` 없이 `/taste`로 복귀하며 최초 reveal marker는 변하지 않는다.

---

## 3. `/onboarding` — STEP 2: 불호 작품 (선택 단계)

### 목적

이유 있는 negative anchor 0~3개 수집. **건너뛰기가 1급 경로다**(선택하지 않음 ≠ 불호, 원칙 3).

### 주요 액션

「好みを見る」 하나가 상시 활성 주 버튼이다 → STEP 3(/taste?reveal=1). 0개 선택이면 그 자체가 건너뛰기 경로이므로 같은 동작의 두 번째 버튼을 두지 않고 「合わなかった作品がなくても、このまま進めます」를 함께 보인다. 1개 이상 선택하면 보조 텍스트 버튼 「選んだ作品を使わずに進む」(기존 skip, negative 미포함 완료)를 추가한다(2026-10-01 사용자 위임 디자인 결정).

### 정보 위계

레이아웃은 STEP 1과 같은 본문 + 우측 sticky 패널(mobile 하단 고정)이다.

0. h1 위 「好きな作品を選び直す」: draft를 보존한 채 STEP 1로 돌아간다. STEP 1에서 negative 작품을 좋아한 작품으로 고르면 그 작품은 negative에서 빠진다(한 작품은 한쪽에만). 2026-12-10 감사 [51]: 첫 등록의 STEP 2 진입은 같은 URL에 history entry 하나를 push한다(`state.onboardingStep=2`). 브라우저 뒤로가기·모바일 뒤로 제스처는 온보딩을 떠나지 않고 이 버튼과 같은 초기화로 STEP 1에 돌아가며, 이 버튼도 그 entry가 있으면 history를 한 칸 되돌린다(앞으로가기에 STEP 2 entry가 남지 않게 하려는 것이 아니라 뒤로가기와 같은 경로를 쓰기 위해서다). 새로고침 등으로 entry가 없으면 기존처럼 draft만 STEP 1로 바꾼다.
1. 안내: 첫 등록과 같은 단계 띠(현재 단계 2)를 맨 위에 두고 「STEP 2 / 2」는 두지 않는다. 「合わなかった・途中でやめたマンガはありますか?」 + 「任意」 pill과 원칙 callout 「選ばないことは、苦手という意味にはなりません。」를 둔다. 수량 안내는 단계 띠의 「0〜3 作品。選ばなくても大丈夫です。」가 맡는다(2026-10-07 사용자 결정). 2026-11-11부터 단계 띠는 §2의 한 줄 stepper(STEP 1은 체크된 지난 단계, STEP 2가 현재)이고 이 수량 안내는 stepper 아래 한 줄이다.
2. 「選んだ作品」: 선택된 negative 작품 편집 카드(아래 4).
3. 검색 입력 (STEP 1과 동일 컴포넌트, Catalog 전체 대상). 검색어가 없으면 「候補から選ぶ」 목록을 보인다: 선택 가능 작품(recommendation eligible − 기록 − STEP 1 선택 − 이미 고른 negative) 중 onboarding eligible 작품을 먼저, 처음 6개, 「もっと見る」로 최대 18개. 검색 결과와 같은 카드이며, 2026-10-07 사용자 결정으로 STEP 1 표지 카드와 같은 형태(표지 위 제목·작가, 아래에 「合わなかった」「途中でやめた」 선택지)의 그리드다.
   작품 행은 카드 확정 전에 작품별 disposition radiogroup 「この作品について」(시각 legend는 숨기고 accessible name 유지)를 표시: `合わなかった` / `途中でやめた`. 둘 중 하나를 고른 작품만 선택된 negative entry가 된다.
4. 선택된 negative 작품 카드: disposition 아래 **이유 칩 멀티 선택**을 disposition별 안내(「合わなかった理由（複数選べます）」/「やめた理由（複数選べます）」)와 세 묶음으로 보인다 — 作品の内容(§6.7의 factor-backed 사유), 作品以外の事情(외부 사유), はっきりしない(「なんとなく合わなかった」).
5. 우측 패널 「合わなかった作品 n / 3」: STEP 1과 같은 「DNAの鮮明さ」 미터(이유 있는 negative를 `projectProfileClarity`에 포함, reasoned 2개 미만이면 「具体的な理由を選ぶと、DNA がより鮮明になります」), 선택 요약(disposition·이유 개수), 「選ぶとどうなる？」(추천 제외, 이유별 감점 — `02` §6.7), 진행 버튼.

### 상태

- 0개 선택: 「好みを見る」만 주 버튼이며 패널에 「なくても大丈夫です」 안내를 보인다.
- 이유 미선택 negative 작품: 선택한 disposition의 reason bucket에 `vagueDislike`로 저장됨을 카드에 소문구로 표시 「理由なし = 弱くだけ反映されます」.
- STEP 1에서 선택한 작품은 검색 결과에서 「好きに選択済み」 배지와 함께 비활성.
- STEP 1의 `次へ`로 STEP 2에 진입할 때 URL `q`와 검색 입력·결과를 비운다. 좋아한 작품 검색어가 불호 작품 검색으로 전달되지 않아야 하며, 선택한 작품과 감상은 유지한다. STEP 2 안에서의 검색·URL 복원은 기존 규칙을 따른다.
- 중단·복귀: `OnboardingDraft.negativeEntries[]`의 disposition과 reason id를 함께 저장하고 그대로 복원한다.

### 인터랙션·접근성

- disposition은 작품마다 accessible name을 가진 필수 radiogroup이다. Tab으로 그룹에 진입하고 화살표 키로 `合わなかった` / `途中でやめた`를 선택한다. 선택 전 작품은 draft에 넣지 않아 암묵적 기본값을 만들지 않는다.
- 2026-11-11: 각 radio의 접근 이름은 보이는 일본어 레이블(「合わなかった」「途中でやめた」)이며 label 연결이 늦게 계산되는 경우나 DOM 기반 도구에서도 내부 값(`disliked`/`dropped`)이 이름으로 드러나지 않게 radio 자체에 같은 이름을 명시한다. 이유 칩도 보이는 레이블이 이름이고, 숨은 폼 입력에 사유 ID(`tooSlow`·`external:*` 등)를 값으로 싣지 않는다. 이 단계의 그룹·버튼·요약 패널 이름에도 내부 ID를 쓰지 않는다.
- 이유 칩은 토글 버튼 그룹(`aria-pressed`), 칩당 최소 높이 44px.
- 외부 사유 선택 시 「おすすめの計算には使いません」 헬퍼 텍스트.

### 수용 기준

- [ ] 아무것도 선택하지 않고 스킵해도 DNA가 정상 생성된다.
- [ ] `合わなかった`는 `readingState="completed"` + `reaction="disliked"` + `negativeReasons`, `途中でやめた`는 `readingState="dropped"` + reaction 미지정 + `droppedReasons`로 저장된다.
- [ ] 이유 미선택은 선택한 disposition의 reason bucket에 `vagueDislike` 하나로 저장되며, disposition·사유는 새로고침 후에도 복원된다.
- [ ] 외부 사유만 선택된 작품은 엔진 감점에 사용되지 않는다(단위 테스트로 검증).

---

## 4. `/taste` — Manga DNA (reveal + 보정)

2026-10-01 최신 사용자 샘플 승인: 별도 상위 취향 목록과 8축 막대의 중복을 하나의 DNA 휠 + 축 선택 목록으로 통합한다. 원형 휠은 이번 샘플의 명시적 변경이며 기존 직선 강조선 UI를 대체한다. 디자인 토큰은 프로젝트 것을 우선한다. 샘플의 가상 축·작품·값·강도 임계값은 사용하지 않는다. 온보딩 reveal의 `おすすめを見る` 한 곳만 유한 StarBorder를 유지한다(`04` §6.1).

### 목적

(a) 온보딩 직후: 분석 결과를 "결과물"로 공개하는 보상 화면(가설 E). (b) 상시: DNA 분석값 열람과 추천 반영 설정. 동일 화면, `?reveal=1`일 때만 1회 reveal 모드.

### 주요 액션

- reveal 모드: 하단 고정 CTA 「おすすめを見る」. 모든 viewport에서 `--surface-1` 표면과 상단 `--line` 구분선을 가진 전체 폭 바이며, desktop은 1200px 셸 안에서 버튼을 오른쪽에 둔다. 본문 위에 떠 있는 버튼 형태는 쓰지 않는다(2026-10-01).
- 보조 액션(2026-09-29 개선 계획 Phase 2): 제목 줄 오른쪽 outline 버튼 「カードで共有」. 주 CTA보다 앞서지 않으며 공유 취소·실패가 추천 탐색을 막지 않는다. 아래 「Manga DNA 공유 링크」 참조.
- 상시 모드: 추천 반영 radio 변경 자체가 액션. 저장 버튼 없이 즉시 Dexie에 반영하고, 성공 시 factor와 선택값을 포함한 스낵바를 제공한다(예: 「『戦略的な展開』のおすすめへの反映を『除外』に変更しました。」).
- 2026-10-01 후속 사용자 요청: 「おすすめを調整」 제목 옆 전체 reset과 テーマ·展開·トーン・関係·作画 제목 옆 범주 reset을 제공한다. reset은 범위 안의 모든 추천 반영을 `自動`으로 돌리는 작업이다. 범주 reset은 해당 키만 제거하고 전체 reset은 axes/themes를 모두 비운다. 한 번의 저장으로 반영하며 다른 범주의 설정·분석 DNA·독서 기록·추천 정책은 유지한다. ジャンル은 분석 전용이므로 reset이 없다. 이미 모두 자동이면 해당 버튼은 disabled다. 44px icon button에 범위를 포함한 일본어 접근 이름/tooltip과 focus ring을 제공하며 펼침 button 안에 중첩하지 않는다. reset으로 범주를 열거나 닫지 않는다. 성공은 범위가 있는 저장 안내, 실패는 직전 설정 복원과 기존 오류 안내다.

### 정보 위계

2026-09-29 사용자 위임 개선: `/recommendations`를 디자인 기준으로 삼아 셸 폭·타이포·간격·카드 문법을 맞춘다. 셸은 `--layout-width-media`(1200px), 페이지 제목은 28px, 모든 섹션 제목(h2)은 subheading(20px)이며 섹션 간격은 `--space-shelf`/`--space-shelf-group`을 쓴다. 장식 아이콘·이미지 배너·표지 위 그라디언트/텍스트 합성은 쓰지 않는다.

1. 헤더: 공용 `PageHeader`의 「あなたの Manga DNA」 h1과 그 아래 근거 한 줄(「N作品から分析しました（大好き N・好き N…） · 分析の確信度: 高い/ふつう」, 0인 감상은 생략). `おすすめを見る`는 기존대로 reveal CTA에만 둔다.
2. 「好みの軸」의 동일 deterministic profile에서 known Axis를 강도 내림차순·동률 factorId 오름차순으로 최대 8개 표시한다. 같은 8축을 원형 휠과 선택 목록이 공유한다. 상위 3축의 이름을 ×로 잇는 문장과 순위 배지, 실제 정성 강도·각 축의 `anchorWorkIds`에서 찾은 작품명을 표시한다. 휠의 채움은 실제 0~4 값을 사용하며 숫자/백분율은 표시하지 않는다. known 0은 빈 트랙으로 남고 unknown을 0으로 보충하지 않는다. 확인된 축 0개면 분석 중 안내만 표시한다. 이 축 순위는 화면 요약이며 기존 전체 팩터 `topPreferences`·공유 카드·추천 산식을 재정의하지 않는다.
3. 휠 조각과 해당 목록 버튼은 같은 축 선택을 토글하고, 중앙에 축 이름·정성 강도를 표시한다. 다시 누르면 Manga DNA·실제 축 개수로 돌아온다. 선택은 임시 화면 상태이며 분석값·adjustment·추천 순위·저장값을 바꾸지 않는다. 긴 축 이름은 중앙 안에서 줄바꿈한다.
4. 「好みを代表する作品」은 기존 근거 우선 선택의 최대 5작품을 공용 `MediaShelf`의 펼침 카드로 보여 준다(`04` §2.10, 2026-11-11 사용자 결정(플랜 승인)으로 이전 반응형 grid를 대체). 접힌 카드는 공용 CoverImage의 원본 비율·시머·fallback과 표지 아래 제목 2줄이며, 표지·제목은 실제 상세 Link이고 모든 작품은 Tab으로 접근된다. 펼친 패널의 종이 말풍선은 그 작품이 만든 축을 말한다. 내용은 이전 근거 팩터 칩과 같은 출처(프로필 요약 `topPreferences`에서 그 작품이 `anchorWorkIds`에 든 실제 팩터)이고 근거 팩터가 없으면 이전처럼 감상을 말한다. 새 근거·수치·추천 이유를 합성하지 않는다. 이 화면의 주요 액션은 바뀌지 않으므로 패널에는 작품 상세 Link만 두고 기록을 바꾸는 액션은 두지 않는다. 펼칠 수 없는 환경(터치·768px 미만)에서는 `04` §2.10의 동등 경로 「クイック表示」로 같은 내용을 열며 이 열림 상태는 URL에 넣지 않는다. 같은 행의 표면 높이를 맞추고 표지 위 텍스트·hover lift를 추가하지 않는다.
5. 일반 진입에서 확신도가 `normal`일 때만 대표작 선반 뒤에 텍스트와 `/onboarding` 「作品を追加」 CTA의 배너를 둔다. 기존 surface·border·accent·radius 토큰을 사용한다. `high`와 최초 reveal에서는 숨기고 학습/AI 암시는 없다. 도달 불가능한 `low` 상태를 만들지 않는다.
6. 5개 범주(장르/테마/전개/톤·관계/작화)를 하나의 표면 안의 compact accordion row로 묶는다. 행 전체 disclosure는 범주명·실제 대표 factor·조정 상태 칩·chevron을 제공한다. 초기에는 모두 접고 한 번에 한 범주의 상세만 연다. 장르는 「分析のみ（10項目）」인 분석 전용 0~4 meter이고 보정 control은 없다. 나머지 네 범주는 분석 meter 아래에 기존 5단 값을 사용하는 공용 spring 세그먼트 radio를 둔다. 상태는 자동 또는 실제 수동 항목 수다.
   2026-09-29 개선: 보정 가능한 범주의 열린 상세은 분석값 내림차순(미확인은 끝, 동률은 factorId 오름차순)으로 정렬하고, 상위 6개와 `自動`이 아닌 항목만 먼저 보인다. 나머지는 범주명을 포함한 접근 이름의 44px 「すべて表示（N項目）」 disclosure(`aria-expanded`/`aria-controls`)로 연다. 숨긴 항목의 보정값·저장 계약은 그대로다. 분석 전용 장르는 10개를 모두 보인다.
7. 같은 최신 Catalog·기록·추천 정책에 페이지에서 처음 읽은 보정 설정과 현재 보정 설정을 각각 적용하는 preview. 동일 recommendation engine의 선두 최대 4개 work ID와 순서만 비교한다. 같으면 간결한 상태 노트와 「比較を見る」 disclosure만 먼저 표시하고 열면 현재 목록 하나를 보여 준다. 다르면 기준/현재 두 목록을 즉시 표시한다. 양쪽 0개는 빈 안내 한 번, 한쪽 0개는 비교와 빈 쪽 안내, 계산 불가는 별도 실패 안내를 유지한다. 기준은 방문 시 보정 설정이며 새로고침하면 저장된 현재 보정이 기준이 된다. 원시 ID·가짜 비교·새 산식은 사용하지 않는다.
8. `UserWorkRecord.updatedAt` 순서의 최근 최대 12건을 같은 상태끼리 묶고, 상태 라벨 아래 제목 중심의 compact Link 칩으로 표시한다. 실제 이유가 있으면 함께 제공한다. 제목 줄의 `ライブラリで見る`와 조건부 작품 추가 링크를 유지한다. coaching banner가 보이면 작품 추가 링크를 중복하지 않는다.

### 막대 규칙

- 값 = 사용자 positive anchor들의 가중 평균에서 추론된 선호 강도(엔진의 프로필 요약 출력).
- 확인값의 표시 레이블: `<0.5 → ごく控えめ`, `<1.5 → 控えめ`, `<2.5 → ほどほど`, `<3.5 → 強め`, 그 외 `とても強め`. 숫자 원값은 화면에 표시하지 않는다.
- **미확인 축: 빈 윤곽선 막대 + 「まだ分析中」. 0으로 그리지 않는다.**
- 보정 radio 5단: `とても好き / 好き / 自動 / 控えめに / 除外`. 기본 `自動`. 공용 ChoiceChipRadio의 keyboard/semantics와 SpringSelectionIndicator를 조합한 세그먼트를 사용한다. 선택은 indicator·굵기·`aria-checked`로 구분한다. positive는 accent/on-accent, auto/less는 surface/text, exclude는 기존 경고 토큰으로 표현한다. 모든 항목은 44px 이상이며 좁은 화면에서도 줄바꿈 없는 가로 스크롤과 focus 노출을 유지한다. 확인 다이얼로그 없이 기존 저장 함수로 즉시 적용한다.
- adjustment workspace의 visible contract는 「おすすめを調整」이다. 열린 상세의 설명과 각 control의 접근 이름은 분석값과 추천 반영을 구분하고 `自動`이 분석 결과를 따름을 명시한다. FactorBar는 read-only 분석 출력이며 radio 변경으로 값·길이·색을 바꾸지 않는다.

### 상태

- reveal(1회): §`04` 5.2의 시퀀스. `?reveal=1`을 발견하면 현재 mount의 reveal 여부를 local state/ref에 먼저 고정하고 같은 effect에서 query를 즉시 `replaceState`로 제거한다. 이후 A 시퀀스는 고정된 판정으로 계속하며 URL을 진행 중 상태나 재생 token으로 사용하지 않는다.
- 보정 변경 직후: 선택 indicator와 text 상태를 즉시 반영하고, 저장 성공 시 어떤 factor를 어떤 값으로 변경했는지 `aria-live` snackbar로 알린다. reset 성공은 전체/범주 범위를 알린다. FactorBar에는 보정 성공 highlight나 값 전이를 적용하지 않는다.
- 분석 확신도 `normal`: 일반 진입에서 헤더의 정성 레이블과 대표작 선반을 유지한 채, 대표작 뒤·조정 workspace 앞에 이미지 없는 coaching 배너(제목·설명·`/onboarding` CTA)를 둔다. 기존 `calculateProfileConfidence` + `getConfidenceLevel`만 사용하고 휠/근거 작품 takeover는 금지한다. 최근 feedback의 동일 목적 링크와 최초 reveal의 배너는 숨긴다. 확신도 `high`에서는 최근 feedback의 「作品を追加して精度を上げる」 링크도 숨긴다(2026-12-10 감사 [55]: 이미 높은 확신도에 '정확도를 올린다'는 말이 맞지 않는다). 그룹 상태 pill의 accent는 사용자가 바꾼 그룹에만 쓰고 기본 「すべて自動」은 중립 표면이다. 현재 profile guard에서 `low`는 도달 불가능하므로 별도 상태를 만들지 않는다.
- 분석 확신도 `high`: coaching banner를 표시하지 않는다.
- anchor < 5 (가드 통과 못함): /onboarding 리다이렉트.

### 반응형

- 전체 Taste shell은 loading/일반 화면 모두 `/recommendations`와 같은 최대 1200px다. 휠과 축 목록은 768px부터 2열, 그 미만에서는 휠→목록 순서의 1열이다. 색·font·radius·간격은 기존 시맨틱 토큰을 우선한다.
- mobile: 축 목록은 배지·이름·강도와 다음 줄 근거이며 긴 이름은 줄바꿈한다. 범주 행은 제목/상태/chevron 아래 요약을 둔다. 분석 막대 아래의 5단 control은 가로 스크롤할 수 있고 페이지 전체 가로 overflow를 만들지 않는다.
- desktop `>=768`: 분석 전용 장르는 2열 meter grid다. 편집 행은 meter→5단 control 순서이며 두 열의 중복 헤더를 제거한다. 대표작 5개와 compact 최근 기록은 각각 가로 선반의 펼침 카드와 줄바꿈 가능한 칩으로 표시한다.

### 접근성

- 확인된 막대는 축 레이블만 접근 가능한 이름으로 사용하고 `role="meter"` + `aria-valuemin/max/now`를 제공한다. `aria-valuetext`는 중복된 축 이름이나 숫자 없이 위 정성 레이블만 제공한다(예: 이름 `戦略的な展開`, `aria-valuetext="強め"`).
- DNA 휠의 SVG 조각과 목록은 축 이름·정성 강도·pressed 상태·근거 설명을 제공한다. SVG는 Enter/Space와 방향키/Home/End, 목록은 native button keyboard를 지원한다. 시각적 순서와 동일한 DOM 순서를 사용하고 focus와 선택을 색만으로 구분하지 않는다. 분석용 meter는 범주 상세에서 유지한다.
- 각 범주의 disclosure는 범주명을 포함한 accessible name, `aria-expanded`, `aria-controls`, visible focus를 가진 44px 이상 button이다. 장르는 분석 내역을 여는 의미를 사용한다. URL의 열린 범주가 바뀌어도 button을 다시 마운트하지 않아 포커스를 유지하며, 접힌 상세의 control은 accessibility tree에서 제외한다.
- 보정 선택은 `「{factor}」のおすすめへの反映を設定` 형식의 이름을 가진 radiogroup이며 각 선택은 44px 이상 target, visible label, 선택 indicator/굵기, `aria-checked`, visible focus를 제공한다. 미확인 막대는 가짜 0을 넣지 않고 축 이름과 「まだ分析中」을 함께 읽는 비수치 group 상태로 노출한다.
- 미리보기에서 현재 목록은 같은 컴포넌트 위치·작품 key를 유지한다. 갱신 상태 문장만 `aria-live`로 알리고 전체 작품 목록을 반복 낭독하거나 갱신을 이유로 보정 radio의 focus·스크롤을 강제로 이동하지 않는다. 키보드로 선택한 칩은 표시 레이블과 4px focus outline까지 스크롤 영역 안에 드러내며, 저장 스낵바가 현재 포커스와 실제로 겹칠 때만 스크롤로 가림을 해소한다. 포커스 대상은 바꾸지 않는다. 사용자에게 raw work ID를 출력하지 않는다.
- reveal 애니메이션은 정보 추가 없음 — reduced-motion 시 `04` §5.2의 opacity 대체 시퀀스(600ms 이내)로 같은 정보를 보인다.
- 2026-10-01: DNA 휠과 범주 상세 FactorBar는 각각 mount의 첫 viewport 진입에 한 번만 나타난다(`04` §5.2). 헤더의 분석 작품 수는 reveal에서 정수 count-up하며 DNA 축 값은 숫자로 표시하지 않는다. 2026-10-07 #22: 헤더도 휠·공유 카드와 같은 `analyzedWorkIds` 수를 사용하며 괄호 안 반응별 수는 분석에 사용된 favorite/liked만 포함한다. 미평가 읽음·중립·불호 기록을 분석 작품 수에 포함하지 않는다. 막대 진입 채움 중에도 `aria-valuenow`·`aria-valuetext`는 처음부터 최종 값이다.

### Manga DNA 공유 링크 (2026-10-01 사용자 결정 — 이미지 카드 대체)

2026-10-01 사용자 결정으로 PNG 카드 저장을 링크 공유로 바꾼다. 「カードで共有」 버튼 이름은 유지하고, dialog는 공유 페이지 링크를 만든다. URL 형식과 공유 페이지는 아래 「`/share` — 공유된 Manga DNA」(§4.1)가 단일 계약이다.

- 흐름: DNA 확인 → 「カードで共有」 → dialog 요약 미리보기 → 「ページに載せる作品」 확인 → 「私のDNAページリンクをコピー」(지원 환경에서 「ほかのアプリで共有」, 새 탭의 「ページを開いて確認」).
- 미리보기는 링크에 담기는 내용만 보인다: 상위 3축 문장, 분석 작품 수, 공개할 원본 작품명과 숨긴 수, 링크에 실을 추천 작품명. 축 상세에서 전송되는 축의 정성 단계를 확인할 수 있다. 백분율은 표시하지 않는다.
- 링크의 DNA는 `/taste` 휠과 같은 known Axis 최대 8개(강도 내림차순·동률 factorId 오름차순)와 순서, 같은 정성 단계(0~4)다. 추천은 `/taste` 미리보기와 같은 recommendation engine의 선두 최대 4작품이며, 근거 칩은 각 작품의 엔진 `contributions[]`에서 나온 첫 similarity 이유의 factor만 쓴다. 해당 이유가 없으면 칩을 싣지 않는다.
- 작품 선택 칩은 분석 작품(상위 3축 근거 우선) 중 링크에 이름을 실을 작품을 고른다. 뺀 작품은 이름 없이 수만 남고, 분석 작품 수 `N`은 바뀌지 않는다. `N`은 DNA 계산 입력과 같은 규칙(현재 Catalog의 recommendation eligible favorite/liked, 중복 제거)의 `analyzedWorkIds` 수다. external 작품·감상·독서 상태·보정 설정은 링크에 넣지 않는다.
- 확인된 휠 축이 없으면 링크를 만들지 않고 작품 추가(`/onboarding`)를 안내한다.
- 복사는 URL만 클립보드에 쓴다. 클립보드가 거부되면 읽기 전용 링크 칸을 보이고 선택한다. 별도 「紹介文とリンクをコピー」는 소개문과 URL을 복사한다. 공유 시트는 같은 소개문과 URL을 넘긴다. 이미지 파일 생성은 지원하지 않으며 LINE/X의 개별 DNA 미리보기는 보장하지 않는다. 미리보기가 없거나 공통 사이트 카드여도 소개문과 링크로 공유할 수 있다. 상태 문구는 「DNAページのリンクをコピーしました」「共有先のアプリに渡しました」처럼 실제로 일어난 동작만 말한다.
- 개인정보 안내: 링크에 DNA 단계·실은 작품·추천 작품이 들어가며 서버에는 저장되지 않는 작성 시점 스냅샷임을 dialog 하단에 명시한다.
- 기존 `/?landing=1&via=share-card` 링크(이전 PNG 카드)는 §1 계약대로 계속 동작한다.

### 수용 기준

- [ ] 공유 링크의 휠 축·순서·정성 단계·상위 3축·분석 작품 수가 현재 DNA와 일치하고, 링크에 실은 작품 수와 「ほか N作品」의 합이 분석 작품 수와 같다. 작품을 빼도 분석 작품 수가 바뀌지 않는다.
- [ ] 확인된 휠 축이 없으면 링크를 만들지 않고 입력 보강을 안내한다. 클립보드 거부 시 읽기 전용 링크 칸으로 복사를 이어 갈 수 있다.
- [ ] reveal이 온보딩 완료 직후 1회만 재생된다(뒤로가기·새로고침 시 재생 안 됨).
- [ ] reveal 판정 직후 `?reveal`이 즉시 제거되지만 anchors·요약·FactorBar A 시퀀스는 local decision으로 계속된다.
- [ ] 1200ms 전 뷰포트에 들어온 FactorBar는 전역 gate 뒤 시작하고, gate가 지난 뒤 처음 진입한 화면 밖 FactorBar는 추가 1200ms 지연 없이 섹션 내 60ms stagger만 적용해 각 1회 재생된다.
- [ ] 모든 막대 값이 엔진 프로필 출력과 일치한다(스냅샷 테스트).
- [ ] 초기 화면에는 5개 범주 summary가 모두 보이고 상세는 접혀 있다. disclosure를 열면 해당 범주의 상세만 노출되며 다른 범주의 상세는 닫힌다.
- [ ] 장르 상세은 desktop 2열/mobile 1열 meter grid이며 radiogroup이 없다. 다른 네 범주의 5단 보정 control에는 영향이 없다.
- [ ] 보정 radiogroup은 공용 spring indicator를 사용한 5단 세그먼트이며 키보드·44px target·선택값의 굵기/상태·좁은 화면 focus 노출을 유지한다. `除外` warning은 선택 시에만 표시된다.
- [ ] 열린 보정 범주는 분석 meter 아래 반영 control을 제공하고 workspace/상세 설명과 접근 이름은 분석값과 추천 설정을 별개로 설명한다. 행 전체 disclosure와 실제 수동 항목 수 칩을 제공한다.
- [ ] radio 변경 전후 해당 FactorBar의 `aria-valuenow`와 시각 길이는 동일하며, 막대 highlight 대신 구체적인 저장 `aria-live` message와 선두 최대 4작품의 recommendation preview가 해당 표시 범위의 영향을 전달한다.
- [ ] 열린 범주의 모든 기존 5단 보정 control을 keyboard로 접근할 수 있고 접고 다시 열어도 값이 유지된다.
- [ ] 보정 칩 변경 → Dexie 반영 → /recommendations 재진입 시 추천이 변한다.
- [ ] 전체/범주 reset은 표시되지 않은 항목까지 해당 범위를 모두 `自動`으로 저장하고 범주 reset에서 다른 범주를 보존한다. 이미 자동인 reset은 disabled, ジャンル reset은 없으며 펼침 상태를 바꾸지 않는다. 저장 실패 시 직전 선택을 복원하고 오류를 알린다.
- [ ] 미확인 축이 0값 축과 시각·접근성 DOM 시맨틱 모두에서 구분된다. 실제 스크린리더 낭독 검증은 제품 완료 후 선택적 접근성 감사 범위다.
- [ ] DNA 휠과 목록은 같은 실제 known Axis 최대 8개를 보여 주며 상위 3축의 순위·문장과 각 축의 실제 근거를 표시한다. 선택/해제와 SVG·목록의 상태가 일치하고 분석값은 변하지 않는다.
- [ ] 1440×900에서 셸 폭·페이지 제목 28px·섹션 제목 20px·섹션 간격 48/64px이 `/recommendations`와 같고, 장식 아이콘·이미지 배너·표지 위 그라디언트가 없다.
- [ ] 휠은 실제 값에 따른 채움과 정성 레이블을 사용하고 unknown·가짜 근거를 보충하지 않는다. known 0은 빈 트랙, 축 0개는 안내다. mobile에서도 긴 축 이름·근거·대표작 선반이 페이지 가로 넘침을 만들지 않는다.
- [ ] 「好みを代表する作品」은 가로 선반의 펼침 카드다. 200ms 호버 의도 또는 keyboard focus-visible로 열리고 Esc·바깥 누름·blur로 닫히며, 닫힌 패널은 `inert`이고 이웃 카드는 확장 폭만큼 비켜 준다. 표지·제목 Link는 작품 상세로 간다.
- [ ] 말풍선이 말하는 축은 프로필 요약 `topPreferences`에서 그 작품이 `anchorWorkIds`에 든 실제 팩터와 일치하고(근거 팩터가 없으면 감상), 열고 닫아도 분석값·adjustment·추천 순위·저장값이 바뀌지 않는다.
- [ ] 터치·768px 미만에서는 「クイック表示」로 같은 내용에 닿고, reduced-motion에서는 같은 정보가 이동 없이 즉시 나타난다.
- [ ] 테마처럼 7개 이상인 보정 범주는 열었을 때 상위 6개와 조정한 항목만 먼저 보이고 「すべて表示」로 나머지를 연다.
- [ ] 일반 진입의 `normal` coaching 배너는 대표작 선반 뒤에서 `/onboarding` 링크와 DOM 문구만 사용하고, 최근 feedback의 동일 목적 링크를 중복하지 않는다. `high`와 최초 reveal에서는 숨긴다. 도달 불가능한 `low` UI fixture는 추가하지 않는다.
- [ ] 보정 preview의 before/after work ID가 같은 최신 기록·정책에 각 보정 설정을 적용해 결정론적으로 계산되고 영속 추천 결과를 URL이나 Router context에 저장하지 않는다. 동일은 노트와 disclosure 뒤 현재 목록 하나, 변경은 두 목록 자동 표시이며 양쪽 빈 목록/한쪽 빈 목록/계산 불가를 구분한다. 사용자 표시는 제목·표지·선두 최대 4작품의 상태다.

---

## 4.1 `/share` — 공유된 Manga DNA (2026-10-01 사용자 결정)

### 목적

받는 사람이 공유자의 Manga DNA와 그 DNA에 맞는 추천 작품을 보고, 작품을 살펴보거나 자기 DNA를 만들러 가게 한다. URL이 곧 데이터이며 백엔드·저장소 없이 정적 셸이 query를 해석해 렌더한다.

### URL 형식 v1

`/share?v=1&dna=44433333&ax=…&top=012&n=…&e=…&r=…&w=…` — 값은 모두 URL-safe 문자이며 목록은 쉼표로 구분한다. 긴 작품 목록 `w`를 맨 끝에 두고 `n`은 그 앞에 항상 쓴다: 메신저 등이 링크를 자르면 `w`가 빠지거나 근거 위치가 사라져 열 수 없는 링크가 되고, 목록 안에서 잘려도 분석 작품 수는 그대로다(2026-12-10 감사 [53]). 파서는 순서를 따지지 않으며 이전에 만든 `n` 없는 링크도 연다.

| 키 | 필수 | 내용 |
|---|---|---|
| `v` | 예 | 형식 버전 `1`. 다른 값은 열 수 없는 링크다. |
| `dna` | 예 | 휠 순서의 known Axis 1~8개의 정성 단계 `0`~`4`(`<0.5`→0, `<1.5`→1, `<2.5`→2, `<3.5`→3, 그 외 4). `/taste` 막대 규칙의 레이블 구간과 같다. |
| `ax` | 예 | `dna`와 같은 길이의 Axis 코드. v1 코드표는 17개 Axis를 2026-10-01 `AXIS_IDS` 순서로 `0`~`9`,`a`~`g`에 고정한 것이며 이후 순서를 바꾸지 않는다. 휠 축은 사람마다 다르므로 사용자 예시(`dna`·`top`)에 이 키를 더했다. |
| `top` | 예 | 순위 배지를 붙일 휠 위치 1~3개(`012`). |
| `w` | 예 | 링크에 이름을 실은 분석 작품의 Catalog ID 1~30개. 상위 축 근거 작품이 먼저 온다. |
| `e` | 아니오 | `top` 순서별 근거 작품. 그룹은 쉼표, 그룹 안은 `w` 위치(36진 한 글자) 최대 3개. |
| `n` | 아니오(새 링크는 항상 씀) | 분석 작품 수. `w` 개수 이상이다. 2026-12-10부터 항상 `w`보다 앞에 쓴다. 이전 링크처럼 없으면 `w` 개수다. |
| `r` | 아니오 | 추천 Catalog ID 최대 4개. `id:factorId`이면 엔진 근거 칩의 factor(Axis·Genre·Theme)다. |

- 형식 위반(필수 누락, 길이 불일치, 중복, 범위 밖 위치, 알 수 없는 코드·factor, 개수 초과)은 링크 전체를 열 수 없는 상태로 보낸다. 형식은 맞지만 현재 Catalog에 없는 작품 ID는 이름 목록·추천에서만 조용히 생략한다. 분석 작품 수는 링크 값을 그대로 쓴다.
- 서버 route·server function·DB를 추가하지 않는다. 공유 데이터를 IndexedDB·provider cache·Export에 쓰지 않는다. 표지 조회는 기존 provider cache를 읽기만 하고 기존 `/api/rakuten/item`만 호출한다.

### 정보 위계

1. 「共有ページ」 표지, `MANGA DNA` pill, 「わたしの Manga DNA」(공유자 목소리) h1, 「N作品から分析しました」 한 줄.
2. DNA 휠 카드: `/taste` 휠과 같은 기하·토큰·진입 모션의 정적 휠. 채움은 링크의 정성 단계, `top` 위치에 순위 배지, 중앙에 `N`과 「作品から分析」. 옆에 상위 축을 ×로 잇는 문장과 축 목록(상위 축은 순위·근거 작품명, 나머지는 「·」와 정성 강도). 수치·백분율은 표시하지 않는다. 링크에 실은 작품은 「分析した作品」 칩으로 이름 붙이고 이름 없는 수는 「ほか N作品」으로 센다.
3. 「このDNAにおすすめの作品」: 카드는 모핑 등급이다(`04` §2.10, 공용 `DiscoveryCard`; 2026-11-11 사용자 결정(플랜 승인)으로 이전 자체 행 카드를 대체). 카드마다 공용 `CoverImage`(楽天 API 이미지 URL. 쉬는 상태는 타원으로 잘리고 hover·focus에서 원본 비율로 펴진다 — `04` §2.8의 Discovery 표지 예외를 이 위치에 적용), 작품명(작품 상세 Link), 작가, accent 왼쪽 선이 달린 이유 「『factor』が近い」(링크에 근거가 있을 때만, hover 없이 항상 보임), 「楽天ブックスで見る」(직접 URL이 없으면 「楽天ブックスで検索」) 새 탭 링크. 근거가 없는 작품은 이유 줄을 생략하고 문장을 합성하지 않는다. 표지 부재·실패 placeholder는 자르지 않는다. affiliate URL로 연결될 때만 「このリンクはアフィリエイトリンクです。」를 표시하고 `Supported by Rakuten Developers`를 섹션에 한 번 둔다. 유효한 추천이 없으면 섹션을 숨긴다.
4. CTA 배너: 방문자 상태(§1 표와 같은 판정)에 따라 신규 「あなたのDNAも、5作品でわかる」+「Manga DNAを作る」(`/onboarding`), 중단·복구는 §1의 CTA 문구로 `/onboarding`, 사용 가능한 프로필은 「自分の Manga DNA を見る」(`/taste`). 로컬 상태를 읽기만 한다.
5. 안내: 이 페이지는 공유용이며 취향 데이터는 URL에만 있고 서버에 저장되지 않는 작성 시점 스냅샷이라는 문장.

### 상태

- 정상: 위 위계. 진입 시 경로 표지 `share-card`를 §1과 같은 탭 메모리 규칙으로 기록한다.
- 열 수 없는 링크: 제목·설명과 신규/프로필 CTA만 보인다. 부분 렌더하지 않는다.
- 표지 조회 실패: 기존 `CoverImage` 폴백, 링크는 검색 URL로 유지된다.
- 페이지는 `noindex,follow`이며 OGP는 앱 공통 값만 쓴다(개인 DNA를 메타에 넣지 않는다).

### 반응형·접근성

- 셸은 `/taste`와 같은 시맨틱 토큰을 쓴다. 휠과 축 목록은 768px부터 2열, 추천은 640px부터 2열, 그 아래 1열이며 가로 overflow가 없다.
- 휠 SVG는 `role="img"`와 모든 축 이름·정성 강도를 담은 접근 이름을 가진다. 순위 배지는 장식이다. 추천 링크는 44px 이상 target과 focus-visible을 가진다. reduced-motion에서는 `/taste` 휠과 같은 opacity 대체를 쓴다.

### 수용 기준

- [ ] `/taste` dialog가 만든 링크를 열면 같은 휠 축·순서·정성 단계·상위 축·근거·분석 작품 수·추천 작품이 보이고, 링크 생성·해석은 왕복해도 같은 값이다.
- [ ] 형식 위반 링크는 열 수 없는 상태로, 현재 Catalog에 없는 작품은 생략으로 처리된다.
- [ ] 표지는 楽天 API 이미지 URL로 표시되고, affiliate URL일 때만 고지가 보이며, 페이지 방문이 공유 데이터·provider cache를 IndexedDB에 쓰지 않는다.
- [ ] 추천 작품 카드는 모핑 카드다. 링크에 근거가 있는 작품의 이유는 hover 없이 항상 보이고, 근거가 없는 작품에는 이유 줄이 없다. hover·focus에서 표지만 원본 비율로 펴지고 표면이 `--surface-2`가 되며 카드·이웃 카드의 위치와 크기는 변하지 않는다. placeholder는 자르지 않고 reduced-motion에서는 두 상태를 즉시 바꾼다.
- [ ] 수치·백분율이 화면·접근 이름 어디에도 없다.

## 5. `/recommendations` — 추천

2026-10-01 추가 승인: B의 유일한 추천 예외는 최초 resolved Featured 목록의 실제 보이는 canonical 카드 최대 4장에 대한 한 번의 AnimatedList다(`04` §6.1). 아래의 B 금지 원칙은 페이지 전체·나머지 선반·재정렬에 계속 적용하며 기존 C 제거·백필·focus·clone 계약은 유지한다.

### 목적

핵심 효용 전달: "아직 읽지 않은, 취향에 맞는 10작품 + 납득 가능한 이유".

### 주요 액션

카드별 3버튼: **読みたい**(주요) / 読んだ / 興味なし. 페이지 레벨 액션: 정책 선택 칩(완결 우선/숨은 작품/검증작), 「更新」 버튼(현재 입력의 유효 cache 재사용 또는 수동 재계산).

### 정보 위계

1. 페이지 h1 「あなたへのおすすめ」(desktop는 28px 한 줄). 중복 설명은 시각적으로 숨기고 접근성 DOM에 유지한다.
2. 근거 한 줄(기록 수·상위 팩터·`Manga DNA` 링크)과 장르·방침을 한 줄로 묶은 툴바. 2026-11-11 사용자 결정으로 기록 ledger와 DNA 조정 줄은 기본 접힌 「選び方の詳細」 안에 둔다(아래 「추천 헤더」).
3. plan order 상위 10작품의 `FeaturedRecommendationShelf` + cover-forward poster card(2026-10-12 사용자 결정: 「あなたのために選んだ作品」은 영향이 큰 섹션이므로 2026-10-01의 5작품 제한을 10작품으로 되돌린다. 제목은 실제 표시 수를 넣은 「あなたのために選んだ{N}作品」이며 0건·로딩 상태는 「あなたのために選んだ作品」이다. 장르 표시 필터가 있으면 필터 후 앞의 10작품이다.)
4. lead reason의 좋아한 작품·팩터로 묶은 관점 Shelf(아래 「관점 선반」)
5. engine plan에서 이미 discovery 성격인 항목을 추출한 Shelf
6. 상위 10작품에 이어지는 personalized 11~20위(`<ol>`, 제목 「あなたの 11〜20位」, 2026-10-12 사용자 결정으로 Featured와 같은 10작품을 반복하던 Top 10을 대체). 표시 중인 전체 장르 상위 10작품을 뺀 같은 무드 후보에 기존 `selectRecommendationPlanEntries` 목록 제약을 다시 적용한 10작품이며 순위는 11부터 붙인다. 상위 목록이 10작품 미만이면 제약을 완화하지 않고 이 선반을 생략한다.
   - 2026-11-11 사용자 결정(플랜 승인): 이 선반의 카드는 순위 배지를 단 펼침 카드다(`04` §2.10, 이전 `RankingCard`를 대체). 순위 배지는 hover·focus 없이 항상 보인다. 펼친 패널은 아래 「Anchor 옆 패널」과 같은 구성 — 해당 카드 `contributions[]`의 lead reason 말풍선(근거 작품명 굵게), 있을 때만 소개 발췌, 읽기 액션 — 과 같은 열기·닫기·포커스 동작을 쓰며, 한 페이지에서 동시에 열리는 패널은 관점 선반을 포함해 하나다. 펼칠 수 없는 환경에서는 제목 아래 「クイック表示」로 같은 이유와 액션에 닿는다. `<ol>`과 순위·선정 규칙·장르 선택 중의 전체 장르 순위 안내는 그대로다.
7. 피드백 반영 요약과 footer. `completed`+`hidden` 합이 0보다 클 때만 ranking 뒤에 이미지 없는 요약 줄로 표시한다.

선반 간격 (2026-09-29 사용자 위임 개선): 같은 묶음의 선반 사이는 `--space-shelf`(48px), 성격이 다른 묶음(Featured → 관점 선반 → 판매순 배너·Discovery·Top 10 → 피드백 요약) 사이는 `--space-shelf-group`(64px)을 쓴다. 두 토큰은 추천 화면 전용이며 다른 화면의 `--space-section`을 바꾸지 않는다. 선반 설명 문단은 제목만으로 의미가 부족한 Discovery·Top 10에만 두고 내부 용어(推薦エンジン・discovery・推薦プラン 등)를 쓰지 않는다.

Shelf grouping은 presentation-only selector다. main Shelf 사이에는 work ID를 dedupe할 수 있다. 11~20위는 상위 10작품과 겹치지 않지만 관점 선반·Discovery와는 순위 요약으로서 중복을 허용한다. Featured에 없는 plan 11위 이하가 관점 선반·Discovery 후보가 된다. 카드 제거·백필은 기존처럼 표시 중인 10작품 목록에서 수행하고 Featured는 그 10작품을 보여 준다. score를 다시 계산하거나 새로운 가중치·인기 순위를 만들지 않는다.

### 관점 선반 (2026-09-29 사용자 승인)

보조 선반은 같은 plan을 필터로 다시 보여 주지 않고, 행 제목 자체가 추천 이유가 되는 관점으로 묶는다. 기존 `好きな作品から広げる`·`完結作から選ぶ` 선반을 대체한다. 완결 선호는 기존 `完結作を優先` 방침으로 유지한다.

- 입력은 Featured에 표시한 작품을 제외하고 장르 표시 필터를 적용한 plan 항목 중 앞의 60개이며 plan 순서를 유지한다. 전체 plan에 설명을 생성하지 않는다. 각 항목의 lead reason은 카드와 같은 `generateTasteExplanation(...).positiveReasons[0]`이다. 점수·가중치·정렬을 새로 만들지 않고 순수 domain 함수로 결정론적으로 묶는다.
- **좋아한 작품 관점:** lead reason이 `similarity`이고 문장에 실제로 쓰인 첫 좋아한 작품(제목이 해석되는 첫 `anchorWorkIds`)이 같은 항목끼리 묶는다. 제목은 「『{작품명}』が好きなら」.
- **팩터 관점:** 좋아한 작품 관점에 배정되지 않았고, 표시된 좋아한 작품 관점의 작품을 근거로 하지 않으며, 표시된 좋아한 작품 관점 카드 문장에 이미 나온 레이블이 아닌 항목을 lead reason 문장의 팩터 레이블(Cluster 레이블 포함)로 묶는다. 제목은 「「{레이블}」で選ぶ」. 낮은 정도를 선호하는 Axis adjustment 문장(`控えめな点`)은 팩터 관점에 넣지 않는다.
- 한 선반은 3작품 이상일 때만 표시하고 최대 8작품을 담는다. 좋아한 작품 관점은 최대 2개, 팩터 관점은 최대 1개다. 여러 후보 묶음 중에서는 첫 항목의 plan 순위가 앞선 묶음을 고른다. 한 작품은 관점 선반 중 하나에만 나오며 이후 Discovery 선반에서도 제외한다.
- 행 제목의 작품명·레이블은 해당 행 모든 카드의 lead reason 문장에 그대로 포함된 값이어야 한다. 별도 설명 문단은 두지 않는다.
- 표시 순서는 좋아한 작품 관점 → 팩터 관점 → 판매순 발견 배너 → Discovery → Top 10이다. 조건을 만족하는 관점이 없으면 해당 선반을 생략한다.
- 모든 관점 선반 카드는 아래 「Anchor 옆 패널」 카드와 동작을 공유한다. 한 페이지에서 동시에 열리는 패널은 하나다.
- (2026-12-10 감사 [27]) 「読んだ」·「興味なし」로 카드를 빼도 관점 선반과 Discovery는 「更新」 전까지 묶음·순서·구성을 그대로 두고 뺀 카드만 없앤다. 3작품 미만이 된 선반도 그 방문의 「更新」까지 남기며, 비게 되면 생략한다. 다시 묶는 것은 「更新」·장르·무드 변경·되돌리기 때다. 읽던 선반이 재배치되어 페이지가 자동으로 스크롤되지 않게 하기 위해서다.

### 판매순 발견 배너 (2026-09-11 사용자 승인)

- `/recommendations`의 마지막 관점 선반 뒤·Discovery Shelf 앞, `/library`의 「作品を追加」 시트에서 검색어가 비어 있을 때 각각 한 개만 표시한다. 시안의 흰색 배너·왼쪽 입체 표지·가운데 질문·오른쪽 두 pill 답변을 공통 컴포넌트로 사용한다. 좁은 시트에서는 답변을 세로로, 모바일에서는 본문 아래로 배치한다.
- 2026-09-11 추가 사용자 결정: 추천 배너는 1280px 이상 데스크톱에서 본문 양쪽으로 최대 64px 확장하며 책·질문·답변의 기존 내부 정렬을 유지한다. 화면 여백이 부족하면 확장량을 줄이고, 1280px 미만 화면과 Library 시트에서는 기존 콘텐츠 폭에 맞춘다.
- 데스크톱(768px 이상) 판매순 발견 배너는 최소 높이 160px로 표시하고 내용을 세로 중앙에 배치한다. 표지는 사용자 추가 시안의 비율에 맞춰 기존보다 30% 크게 표시하되 질문·구분선 위치와 표지 원본 비율을 유지한다. 768px 미만 또는 콘텐츠 폭 640px 이하에서는 기존 표지 크기를 유지하고, 768px 미만에서는 기존 내용에 따른 높이를 유지한다.
- 확대된 책의 단면이 배너 하단 밖으로 조금 나오도록 표시한다. 표지를 배너 경계에서 자르지 않고 다음 선반과의 간격 안에서 표현한다. 데스크톱 추천 화면에서는 배너 하단에 16px 여백을 더해 다음 선반까지의 실제 간격을 32px에서 48px로 늘린다.
- 표지에는 누를 때 축소되는 버튼 효과를 적용하지 않는다. 작품 소개를 여는 동작과 키보드 focus 표시는 유지한다.
- `/api/rakuten/search?sort=sales`의 만화 판매순 상위 30건에서 이미 기록한 Catalog/external 작품을 제외하고 첫 적격 작품을 표시한다. 취향·장르·방침으로 재정렬하지 않는다. 「楽天ブックスで売れている作品」으로 출처를 밝히며 기간·순위·추천 적합도를 합성하지 않는다.
- 기존 external v1 정규화로 같은 작품의 다른 권을 비교한다. 표시 제목은 기존 권수·판본 토큰 제거 함수를 사용하며, 같은 제목·저자의 1권이 검색되면 해당 ISBN·표지·소개로 연결한다. 1권이 없거나 조회가 실패하면 판매순에 나온 실제 권을 표시하고 소개에 정확한 도서명을 남긴다. Catalog 연결·저장은 확인된 ISBN 일치에만 의존한다.
- 표지·제목은 저장 없이 작품 소개를 연다. 2026-10-09 #81: 「まだ読んでいない」는 질문을 닫으며 작품 소개를 열지 않는다. 미독 답변과 배너 닫기는 reaction·negativeReasons·hidden 상태를 만들지 않는다. 「読みたいに追加」를 눌러야 planned를 저장한다.
- 「読んだことがある」는 기존 독서 기록 편집기를 연다. completed 초깃값을 reading·dropped 등으로 바꿀 수 있고 감상은 선택 사항이다. 저장 버튼 전에는 기록을 만들지 않는다. Catalog/external 모두 기존 insert-only·authoritative readback 경로로 저장해 동시 변경을 덮지 않는다. `preserved-unknown`이면 성공을 표시하지 않고 편집기를 유지한다.
- 작품 추가 시트에서는 소개·편집을 같은 시트 안에 표시하고 중첩 dialog를 만들지 않는다. 뒤로 가면 답변 버튼으로 포커스를 복원한다. 추천 페이지에서는 기존 Dialog wrapper를 사용한다.
- 미독·닫기·저장 성공 뒤에는 해당 탭 세션에서 두 위치 모두 배너를 다시 묻지 않는다. 미독 응답·X 건너뛰기·저장한 작품의 Catalog ID(외부는 해당 ISBN)는 최근 1,000개까지 localStorage에 보존해 재방문에도 같은 대상을 묻지 않는다(전체 데이터 삭제 또는 브라우저 저장소 삭제 시 초기화, 장치별 질문 선호이며 독서 기록/Export와 별도 UI 상태). 편집 취소는 응답이 아니므로 질문으로 복귀한다. 성공 문구는 자동 닫히는 공용 Snackbar로 표시하고 실제 신규 저장은 조건부 Undo를 제공한다. 판매순 목록은 공용 24h cache를 재사용한다. 데이터가 없거나 공급자가 실패하면 배너를 생략하며 기존 추천·로컬 검색은 계속 동작한다.

수용 기준:

- [ ] 두 위치에서 같은 밝은 배너·입체 표지를 표시하며 검색어 입력 시 배너가 사라진다.
- [ ] 실제 판매순 응답을 사용하고 취향·추천 순위를 변경하지 않는다.
- [ ] 미독·소개·취소·닫기는 독서 상태나 불호 기록을 만들지 않는다.
- [ ] 읽기 상태 확인 또는 명시적 planned 추가 뒤 Catalog/external 기록의 authoritative readback이 일치한다.
- [ ] 중복·동시 저장은 기존 record를 보존하고 확인 불가 결과를 성공으로 표시하지 않는다.
- [ ] 키보드·390px/320px 화면에서 44px 답변·닫기, 소개와 편집 접근, 포커스 복원을 유지한다.
- [ ] 공급자 실패·닫힘 상태에서도 추천·Library 검색이 정상 동작한다.

### 오늘의 기분 (2026-09-29 개선 계획 Phase 3)

- 툴바 아래 한 줄: 「今日の気分」 제목 + 단일 선택 칩 「指定なし / 気持ちが軽い話 / あたたかい話 / テンポが速い話」. 조건·처리 순서·수명은 `02` §6.11이다. `md` 미만에서는 아래 「추천 헤더」의 줄바꿈 없는 가로 스크롤 행이다(2026-11-11).
- 선택 중에는 칩 아래 `aria-live`로 「「{무드}」に合う N作品から選んでいます。」, 무드가 보장하지 않는 점, 오늘 見送った 작품 수를 알린다. 메인·관점 선반·Discovery·Top 10은 같은 무드 후보만 보이며 11~20위 설명은 「今日の気分に合う作品の11〜20位です。」다.
- 무드 중에는 카드·Quick Preview·Anchor 패널 액션에 「今日はパス」가 추가된다. 저장하지 않고 해당 무드에서만 이번 방문 동안 제외하며, 빈자리도 같은 무드 후보로만 채운다. 390px 대표 카드 rail에는 「今日はパス」와 「読んだ」만 두고 「興味なし」는 Quick Preview에서 제공한다(데스크톱은 네 액션 모두).
- Quick Preview에는 취향 이유와 분리된 무드 충족 줄(예: 「今日の気分：精神的な重さが控えめ」)을 둔다.
- 후보가 10개 미만이면 기존 후보 부족 배너 대신 실제 개수와 「気分の指定をやめる」를, 0개면 미분석 작품을 판단하지 않는다는 안내와 같은 버튼을 보인다. 조건을 조용히 완화하지 않는다.
- 무드 해제 시 영구 입력이 바뀌지 않았다면 기존 기본 추천을, 바뀌었다면 기존 hash·「更新」 계약에 따른 최신 기본 추천을 보인다.

### 추천 헤더 (2026-09-10 사용자 위임 개선)

- 2026-11-11 사용자 결정 — 헤더 압축: 첫 화면에서 대표 카드가 밀리지 않도록 제목 아래에는 근거 한 문장(「好きな N作品の分析（…）から選んでいます。」)만 두고 `Manga DNA` 링크를 같은 문장 끝에 inline으로 잇는다(44px 타깃 유지). #68의 기록 ledger 문단(「全記録 …」으로 시작하는 기록·후보 제외 수와 안내)과 「おすすめの調整：…」 줄은 문구 변경 없이 기본 접힌 disclosure 「選び方の詳細」 안으로 옮긴다. 열림 상태는 저장하지 않고 펼침 모션을 두지 않는다. 표시할 내용이 없으면 disclosure를 생략한다.
  - 2026-11-11 위임 결정 — disclosure 트리거를 근거 문장 끝 inline으로(머리말 높이 압축): 「選び方の詳細」 트리거는 별도 줄이 아니라 근거 문장(`Manga DNA` 링크 포함) 바로 뒤에 같은 줄로 이어지는 버튼이다(문장이 줄바꿈되면 마지막 줄 끝). 접근 이름 「選び方の詳細」, `aria-expanded`, `aria-controls`로 내용 영역을 가리키고 Enter/Space로 열고 닫는다(button 기본 동작). 44px 이상 타깃과 focus-visible 링을 유지하되 음수 세로 여백으로 문장 줄 높이를 늘리지 않는다. 내용 영역은 근거 문장 바로 아래에 열리고 닫힌 동안에는 `hidden`이다(이전 native `<details>`/`summary` 구조를 대체). 열린 내용은 그대로 읽힌다.
  - 같은 결정으로 제목 → 근거 줄 → 툴바 → 기분 → Featured 제목의 세로 리듬은 기존 간격 토큰만으로 줄여 1440×900에서 h1 위끝부터 Featured 선반 제목 위끝까지 200px 이하로 맞춘다(아래 수용 기준).
- 2026-11-11 사용자 결정 — 좁은 화면의 필터 행: `md` 미만에서 장르·방침 툴바와 「今日の気分」은 각각 줄바꿈하지 않는 한 줄 가로 스크롤 행이다. 행은 페이지 좌우 여백까지 넓혀 끝의 칩이 잘린 채 다음 항목이 있음을 보이고, 페이지 자체에는 가로 넘침이 없다. select·칩은 44px 이상이며 focus 링이 잘리지 않는 여백을 두고, 키보드 focus를 받은 칩은 행 안에서 보이도록 스크롤된다. `md` 이상은 기존 줄바꿈 툴바다.
- 수용(2026-11-11): 390×844 첫 로드에서 1위 대표 카드의 표지 전체가 하단 내비게이션 위 첫 viewport 안에 보인다. 1440×900에서 제목·근거 문장·`Manga DNA`·disclosure·장르·방침·기분이 모두 그대로 보이거나 한 번의 조작으로 열린다.
- 2026-10-09 #69: 추천 입력 변경의 「更新」는 스크롤 위치와 무관하게 하단 고정 알림 위치에서 실행한다. 버튼은 계산 중 중복 실행을 막고 완료 후 헤더로 포커스를 복원한다. 갱신 후 Top 10 ID와 순서가 같으면 변경 적용과 목록 안정성을 함께 알린다. 숨은 작품 우선은 대표 권 review count 상위 20%(경계 동률 포함) 이외를 근접 취향 cohort 안에서 우선하는 기존 정책이며 무작위 교체·무명 보장은 하지 않는다.

- 2026-10-09 #68: 제목 아래 긍정 분석 수는 DNA `analyzedWorkIds.length`로 계산하여 「好きな N作品の分析（…）から選んでいます。」로 표시한다. 전체 기록(외부 포함), input projection의 distinct negativeRecords, anchors와 eligibilityExclusions 합집합에 따른 기록 기반 후보 제외 수를 별도 줄에 구분한다. planned 추가만으로 분석 수를 늘리지 않고 미평가/neutral은 긍정 분석에 포함하지 않으며 외부 작품은 분석 대상이 아님을 안내한다. 같은 줄 끝에 `Manga DNA` 링크를 둔다. 2026-11-11부터 별도 ledger 줄은 「選び方の詳細」 disclosure 안에 있고 `Manga DNA` 링크는 근거 문장 끝에 있다.
- 장르 선택과 `おすすめの方針` 칩은 하나의 툴바 줄에 둔다(장르 → 구분선 → 방침 칩). `おすすめの方針` 제목은 fieldset legend로 접근성 DOM에 유지하고 시각적으로 숨긴다. 칩은 독립된 44px 선택 칩이다.
- `検証済み作品を優先`의 표시 레이블은 추천·설정에서 공통으로 `評価・実績を重視`를 사용한다. `preferVerified` key와 Bayesian 평가·maturity tie-break 의미는 바꾸지 않는다.
- 장르는 별도 표시 제어이며 `ジャンル` label과 연결한 기존 공통 NativeSelect를 툴바 왼쪽에 둔다. 장르 줄에는 선반 점프 컨트롤을 두지 않는다. 기존 genre/shelf URL 복원 계약은 유지한다.
- 2026-10-09 #70: 장르 선택 시 대표 선반을 전체 plan(무드 적용 후)의 해당 장르 순서에서 채워 Top 10에 없는 유효 장르 후보도 탐색하게 한다. 0건이면 장르 선택의 전체 해제로 복구하며, 보조 선반도 같은 장르를 쓴다.
- 11~20위는 전체 장르 순위를 유지한다. 장르 선택 중에는 `11〜20位は全ジャンルの順位です。`를 표시해 적용 범위를 알린다.
- 방침의 기본 안내 문구는 표시하지 않는다. 자동 반영 중에는 툴바 끝의 고정된 상태 요소에서 `並べ直しています…`만 표시하며 줄이나 버튼 행을 추가하지 않는다. 저장부터 재계산까지 칩·장르·선반 제어를 비활성으로 표시하고, 계산 성공 후 표시된 plan을 교체한다.
- `更新`는 표시된 plan과 현재 입력의 hash가 다른 수동 갱신에만 나타나며 방침 자동 반영 중과 피드백(`読んだ`·`興味なし`)의 「元に戻す」 Snackbar 보류 중(아래 되돌리기 항목, 2026-11-11)에는 표시하지 않는다. 기존 hash/cache·busy·오류 복구 계약을 유지하며 성공 후 버튼이 사라지면 그 버튼에 있던 포커스를 페이지 제목으로 복원한다. 후속 시트의 기존 카드 복귀가 불가능하고 갱신 버튼도 없으면 페이지 제목에 복귀한다.
- 모바일에서도 방침·장르를 항상 표시한다. 2026-11-11부터 `md` 미만 툴바는 장르 → 구분선 → 방침 칩을 줄바꿈 없이 한 줄 가로 스크롤로 두며, 2026-10-07 #51의 접힌 방침 summary를 대체한다. 칩은 44px 영역과 체크/비선택 표식을 유지한다. 선택 정보를 접어 숨기지 않는다.

### 추천 선반 내비게이션 (2026-09-10 사용자 위임 조건)

- `/recommendations`에만 데스크톱(`md` 이상) 페이지 내 목차를 제공한다. 목적지가 두 개 미만이면 생략한다. 없는 선반은 목록에서 제외하고 모바일 점프 UI는 두지 않는다. 앱 셸·DNA·Library 내비게이션은 변경하지 않는다.
- 인트로의 끝이 GNB 아래 목차 영역의 하단을 통과하면 표시한다. 44px 목차는 높이 0인 sticky 홀더에서 겹쳐 표시하므로 첫 화면이나 표시 전환 시 Featured를 밀지 않는다. 상단으로 돌아오면 숨기고 포커스·접근 트리에서도 제외한다.
- 표시 라벨은 `上位` / 관점 선반의 `『{작품명}』`·`「{레이블}」` / `隠れた候補` / `11〜20位`이다. 관점 선반의 `?shelf` 값은 좋아한 작품 관점 `anchor`·`anchor-2`, 팩터 관점 `factor`다. 모든 선반이 계속 보이므로 ARIA tab/tabpanel 대신 nav의 링크와 `aria-current="location"`을 사용한다. 현재 선반은 밑줄·굵기·색으로 표시한다. 접근 이름에는 표시 라벨과 기존 선반 제목을 포함하되 중복 문구는 합친다.
- 명시적 링크 선택은 기존 search를 보존한 채 `?shelf`를 변경하고 `scrollIntoView` 뒤 목적지 `h2`에 포커스한다. 같은 선반도 다시 선택할 수 있다. 일반 스크롤은 현재 선반 강조만 갱신하며 URL·포커스를 변경하지 않는다. fragment를 별도의 URL 상태로 추가하지 않는다.
- 초기 진입·새로고침의 `?shelf`는 표시 가능한 목적지로 이동한다. 뒤로가기·앞으로가기는 URL 상태와 기존 Router의 저장된 스크롤 위치 복원을 유지한다. 같은 URL의 방침 재계산은 사용자의 현재 스크롤 위치를 보존한다. 모바일에서도 URL 복원을 유지한다.
- 데스크톱의 기존 전역 GNB scroll-padding을 재사용하고 추천 선반 scroll-margin에는 목차 높이와 추가 간격만 둔다. GNB 높이를 중복 계산하지 않는다. 모바일은 상단 GNB·목차가 없으므로 기본 간격만 둔다.
- 2026-11-11 위임 결정 — 선반 시작선과 넘김 버튼: 모든 선반(Featured 무대 선반·관점 선반·隠れた候補·11~20위, 홈의 샘플 선반·Top 10 포함)의 첫 카드는 모든 breakpoint에서 선반 제목의 왼쪽 시작선(페이지 gutter)에 맞춰 시작한다. 넘김 버튼은 gutter를 예약하지 않는 overlay로 트랙 양끝·표지 세로 중앙에 둔다. 시작 위치에서는 이전 버튼을, 끝 위치에서는 다음 버튼을 렌더하지 않는다(이전의 disabled 표시를 대체). fine pointer에서 버튼은 선반에 포인터가 올라오거나(hover) 선반 안에 포커스가 있을 때(focus-within) 나타나고, 키보드 Tab으로 계속 닿는다. 포커스된 버튼이 끝에 닿아 사라지면 반대쪽 버튼으로 포커스를 옮긴다. 오른쪽 fade는 뒤에 카드가 더 있을 때만, 왼쪽 fade는 스크롤한 뒤에만 보인다. 펼침 카드의 방향 선택·스크롤 보정·선반 밖으로 나가지 않는 규칙은 같은 트랙 가시 영역(`scroll-padding` 안쪽)을 기준으로 유지한다. 치수·겹침 순서는 `04` §7.
- 공용 선반의 위치 표시(`1–4 / 8作品`)와 스크롤 화살표는 트랙이 실제로 넘칠 때만 보인다(2026-10-13 사용자 결정). 브라우저가 트랙을 측정하기 전(서버 렌더·hydration 전)에는 위치 줄을 빈 자리로만 두어 넘치는 선반이 나중에 페이지를 밀지 않게 하고, 측정 값이 아닌 `0–0` 같은 초기값을 표시하지 않는다. 원형 아이콘 버튼 규칙(`04` §1)에 따라 화살표는 원형이다.

### Featured card·Quick Preview

- 카드에는 원본 비율 표지, 제목/저자/메타, 실제 `contributions[]` 기반 lead reason, 정성 confidence와 reading action을 표시한다.
- featured card는 외곽 344×448px desktop poster를 기준으로 한 고정 geometry다. 반응형 width/height, padding, title slot은 4px grid에 맞춘다. 정상 상태는 2줄 title slot → 상태·권수·정성 confidence → 원본 비율 표지 → contribution 기반 lead reason 순서다. 2026-11-11 위임 결정: desktop 쉬는 상태의 reason은 문장 중간에서 1줄로 끊지 않고 최대 2줄을 보이며, 1줄 reason도 2줄 자리를 예약해 카드마다 표지 크기와 외곽이 같다. 표지 URL이 있으면 같은 400px source를 `aria-hidden`·lazy decorative backdrop으로 재사용하고 작은 local blur와 72% `--hero-scrim` 아래에 둔다. 별도 palette 추출은 하지 않으며 URL이 없거나 실패하면 기존 accent/surface 배경으로 끝낸다. 카드·Shelf control에는 shadow를 두지 않고 표지에만 4px radius와 `--shadow-cover-featured`(`0 8px 24px / 50%`) local shadow를 둔다. desktop fine pointer hover/focus는 article 경계를 움직이지 않은 채 표지 영역을 약 71% 높이로 줄이고 reason을 최대 3줄로 늘리며 44px action rail을 연다. coarse pointer에서는 같은 정보와 action을 처음부터 표시한다.
- 2026-11-11 사용자 결정 — 카드 메타는 알려진 값만: 刊行状況 `unknown`(「刊行状況不明」)과 확인 권수 0(「巻数未確認」)은 데이터 없음이지 부정 신호가 아니므로 추천 카드 메타 줄에 쓰지 않는다. 알려진 상태·권수만 「 · 」로 잇고, 둘 다 없으면 정성 confidence만 남긴다. Quick Preview의 상태·권수 줄도 같은 규칙이며 표시할 값이 없으면 줄을 생략한다. 점수·순위·정책·필터 의미는 바꾸지 않는다.
- 표지 identity `Link`는 mouse·keyboard·touch·pen 모두 `/works/[workId]`로 이동한다. Quick Preview는 action rail의 별도 44px icon-only quiet control이며 `ScanSearchIcon`은 `aria-hidden`, 접근 이름은 `「{title}」をクイック表示`다. `読みたい`·`読んだ`·`興味なし`도 같은 rail에 둔다. 공용 `RankingCard`에는 Quick Preview가 없다(11~20위는 2026-11-11부터 `RankingCard`가 아니라 펼침 카드이므로 펼칠 수 없는 환경에서 「クイック表示」를 가진다). `matchMedia`로 identity 클릭을 가로채지 않는다.
- Quick Preview는 cover, lead reasons, caution, 정성 confidence, reading action, 상세 링크만 가진다. 닫으면 opener focus를 복원한다. 대상 work ID만 `?preview=<workId>`로 복원할 수 있고 animation/focus state는 local state다. (2026-12-10 감사 [28]) 앱 안에서 열면 history에 한 항목을 더하고, 닫으면 그 항목을 되돌린다(`history.back()`). 열린 미리보기에서 다른 미리보기로 바꾸면 항목을 교체하며, URL로 들어온 미리보기는 교체로 닫는다. 그래서 열고 닫기를 반복해도 Back이 화면 변화 없는 항목을 거치지 않는다.
- 2026-09-10 모바일 레이아웃 개선 요청에 따라 Quick Preview sheet는 상단의 작은 표지·작품명·권수/상태, 전체 폭의 추천 이유·주의점·확신도·상세 링크, 하단의 읽기 액션으로 구성한다. 기능 안내 문장은 모바일에서 시각적으로 생략하되 dialog의 접근성 설명은 유지한다. 닫기 버튼과 읽기 액션은 스크롤되는 본문 밖에 두고, 모든 액션은 44px 이상이며 하단 safe area를 확보한다. 좁거나 낮은 화면에서는 본문만 세로 스크롤하고 제목과 닫기가 겹치지 않는다. 처음 열 때 작품 제목으로 포커스를 옮겨 본문이 상세 링크까지 자동 스크롤되지 않게 한다. fine-pointer desktop의 표지 왼쪽·본문 오른쪽 배치는 유지한다.
- Discovery Shelf의 resolved 표지는 hover 최종 크기인 30:43 slot을 항상 예약한다. 기본은 같은 slot 중앙을 정확한 원으로 center-crop하고 fine-pointer hover·keyboard `focus-within`에서 4px radius의 전체 직사각형으로 펼친다. 원의 시작 radius는 30:43 frame의 실제 수평·수직 반경(`50% / 34.883721%`)이며 `clip-path`는 240ms linear로 보간해 pill radius 제한 때문에 마지막에 형태 변화가 몰리지 않게 한다. article·cover Link·형제 위치는 상태 전후 고정한다. 카드 표면은 personalized Top 10과 같이 transparent → `--surface-2`로 바꾸고 hover border·title accent는 추가하지 않는다. 문맥 없는 confidence 단독 레이블(`高い`/`ふつう`/`低め`)은 Discovery와 Anchor 접힌 카드에서 생략한다. Discovery의 lead contribution 설명과 Quick Preview는 유지한다. 표지 부재·실패 placeholder는 직사각형과 contain 경로를 유지한다. 2026-11-11: `md` 이상 표지 폭은 행 높이에서 역산하지 않고 고정 폭(`--control-min-size`×2, 30:43)으로 정한다. 카드 높이는 표지와 텍스트 열 중 큰 쪽을 따르므로 768~1440px에서 「クイック表示」 등 텍스트 열 액션이 잘리지 않으며, 원→직사각형 `clip-path` 전환과 상태 전후 rect 고정은 그대로다.
- 추천 카드 hover는 전역 계약대로 border color를 바꾸지 않는다. 관점 선반 카드는 personalized Top 10처럼 투명한 기본 표면에서 hover·keyboard focus 시 `--surface-2`로만 바뀌며 title accent를 추가하지 않는다. 2026-09-11 사용자 요청에 따라 Anchor의 펼침 상태도 같은 표면색을 유지하고 패널은 article의 배경을 상속한다. Featured card는 기존 기본 border·surface를 유지한다. keyboard focus 표현은 별도 접근성 상태로 유지한다.

### Anchor 옆 패널 (2026-09-10 사용자 승인)

2026-09-29부터 모든 관점 선반 카드에 적용한다. 아래의 Anchor는 관점 선반 카드를 뜻한다.


- 관점 선반의 `ExpandableMediaCard`는 세로 표지 크기와 카드 높이를 유지하면서 설명 패널 폭만큼 실제 article 폭을 늘린다. 뒤쪽 카드도 같은 폭만큼 이동해 이웃 표지를 가리지 않는다. 2026-09-10 후속 사용자 지시로 overlay 안을 대체한다. 한 번에 하나만 열고, 선반 안에서 다음 표지로 이동하는 동안 기존 패널을 유지한 뒤 새 카드로 전환한다.
- 접힌 카드는 동일한 30:43 표지 프레임과 표지 아래 2줄 높이를 예약한 제목으로 후보를 식별한다. 정사각형·세로 원본·placeholder에서도 제목 시작선과 카드 높이는 같다. 세로형 이미지는 원본 비율 `contain`이며, 2026-09-10 후속 사용자 지시에 따라 160×160 같은 정사각형 원본은 Anchor에서만 중앙 `cover`로 프레임을 채운다. 이미지를 변형·재저장하지 않으며 placeholder는 crop하지 않는다. 표지·제목은 하나의 작품 상세 Link다. 표지 위 제목·그라디언트·confidence·hover title accent는 제거하고, 확장 가능한 desktop의 접힌 카드에는 Quick Preview를 두지 않는다.
- desktop `min-width:768px` + fine pointer + hover에서 200ms 의도 확인 후 연다. 패널 폭은 `--control-min-size × 6`, 높이는 현재 카드 높이이며 기본 오른쪽, 트랙 오른쪽 공간이 부족하면 왼쪽으로 연다. 패널은 트랙 안에 두고 긴 문구는 패널 내부에서 스크롤할 수 있다. 표지 DOM·비율·상세 Link를 유지한다.
- 2026-09-11 사용자 요청에 따라 표지·제목·모바일 Quick Preview를 감싸는 안쪽 여백은 Discovery 카드와 같은 `--space-2`, `md` 이상 세로 여백은 `--space-3`이다. desktop 카드의 최소·최대 폭에는 가로 여백을 포함해 표지와 Quick Preview의 공간을 확보한다. 펼침 패널은 `--space-3` 여백으로 표지 상단과 맞춘다.
- 패널 상단에는 기존 `generateTasteExplanation(...).positiveReasons[0]` 문장을 표시하고 그 문장의 실제 좋아한 작품명만 강조한다. 별도 캡션·세로 가운데 정렬·Quick Preview는 없다. 좋아한 작품명과 공통 팩터는 해당 contribution에서만 나온다. 별도 추천 산식·목록 정렬·설명 문구 생성 경로를 추가하지 않는다.
- 2026-09-10 후속 사용자 요청으로 근거 아래에 작품 소개를 최대 3줄로 표시한다. 2026-11-11 위임 결정: 펼침 패널(관점 선반·11~20위·홈 샘플 선반·`/taste` 대표작)의 소개는 패널 높이 안에 온전히 들어가는 고정 2줄로 clamp하고 말줄임표(…)로 끝낸다. 줄 중간이나 패널 오른쪽 끝에서 잘린 채 보이지 않으며 가로로 넘치지 않는다. 작품 상세와 같은 라쿠텐 `itemCaption` 원문을 보조 텍스트로 발췌하며 재요약하지 않는다. 기존 대표권 ISBN·exact-workId·metadata TTL·가시성 요청 경로를 재사용하고 별도 요청이나 런타임 LLM을 추가하지 않는다. 소개가 없으면 해당 문단만 생략하고 근거는 유지한다.
- 2026-09-10 후속 사용자 요청으로 펼친 패널 아래에는 Quick Preview와 같은 `StateActionRow`의 `読みたい`·`読んだ`·`興味なし`를 둔다. 모든 타깃은 44px 이상이며 긴 근거·소개는 위쪽 텍스트 영역에서 스크롤하고 액션은 하단에 유지한다. 기존 busy·저장 상태·Dexie 저장·제외·후속 시트 처리를 공유하며, 후속 시트를 닫으면 같은 선반의 다음 카드(끝이면 이전 카드)로 포커스를 복원한다.
- keyboard focus-visible 진입에서도 열고, 선반 안 포인터 또는 카드 안 포커스가 유지되는 동안 읽을 수 있다. Escape와 바깥 클릭은 닫기를 수행한다. Escape를 패널 내부 액션에서 누르면 숨겨질 컨트롤 대신 같은 카드의 상세 Link로 포커스를 돌리고, 접힌 영역에 있는 포커스는 유지한다. 카드 밖으로 포커스가 이동하면 닫고, 한 expanded 카드에 포커스가 있으면 다른 카드의 hover 확장을 막는다. 선반 밖 포인터 이동과 페이지 화살표는 패널을 닫는다.
- 새 카드가 기존 열린 카드의 뒤에 있으면 왼쪽 패널로 공간을 이어받는다. 확장 방향과 가로 스크롤은 `scroll-padding` 안쪽의 가시 영역을 기준으로 정하며, 단독 진입과 카드 간 전환 모두 펼쳐진 카드 전체가 보이도록 폭 전환에 맞춰 위치를 보정한다. 사용자가 직접 가로 스크롤한 뒤에는 원래 위치로 되돌리지 않는다. 펼친 동안 snap을 일시 해제하고 닫으면 기존 유한 트랙 snap을 복원한다.
- 위 확장 조건을 만족하지 않는 환경은 펼치지 않는다. 제목 아래에는 다른 보조 선반과 같은 44px `ScanSearchIcon` + `クイック表示` quiet control을 표시하고, 기존 sheet에서 전체 이유·분석의 확신도·읽기 액션에 접근한다. 이전 1줄 출발 작품 단서는 이 컨트롤로 대체한다. 표지·제목 Link는 작품 상세로 이동하며, 넓은 coarse-pointer 화면과 768px 미만 fine-pointer 화면에도 같은 경로를 제공한다.
- 패널 공개는 D의 승인된 240ms 직접 피드백이다. article의 `width`만 보간하고 패널은 고정 폭으로 그린 뒤 article overflow로 드러낸다. 표지·문구 크기는 보간하지 않는다. reduced-motion에서는 즉시 표시한다.

### 리스트 동작 계약

- 진입 시: 프로필 입력 해시가 저장된 계산 해시와 다르면 재계산, 같으면 저장된 plan을 표시한다. 표시할 plan이 없는 최초 계산만 200ms 미만이면 로딩 UI를 생략하고, 이상이면 현재 Shelf/card silhouette의 skeleton을 표시한다. 2026-12-10 감사 [56]: 200ms 전에도 대표 영역은 같은 skeleton 크기의 보이지 않는 자리(`aria-hidden`, 상태 문구 없음)를 차지해, 카드가 도착할 때 아래 내용이 밀리지 않는다. 2026-11-11 사용자 결정: 저장소 초기화 대기(로컬 기록을 읽기 전)와 200ms 이상의 최초 계산은 문장 하나 대신 실제 배치의 skeleton — 대표 선반의 stage card 프레임(`--radius-media-card`, 표지 자리 30:43 `--radius-cover`)과 다음 선반의 표지 자리 — 를 공용 `skeleton-tone`으로 보인다. 상태 문구는 `role=status`로 보조 기술에 알리고 시각적으로 숨긴다. 반복은 로딩 중 한정이며 reduced-motion은 `04` §2.5의 띠 이동 없는 정적 망점 + opacity 변화다. 기존 plan을 갱신할 때는 Shelf와 계산 해시를 유지한다. 방침 자동 반영은 제목 줄의 「並べ直しています…」, 수동 갱신은 기존 버튼의 「更新しています…」 상태를 표시한 뒤 성공한 새 plan을 한 번에 교체하며, 실패하면 기존 plan을 보존한다.
- 2026-10-09 #77: Featured·관점·Discovery·Top 10은 모두 유한 scroll-snap 트랙이다. canonical 후보를 한 번씩만 렌더하고 후보 수·현재 보이는 범위를 표시한다. 화살표와 키보드는 끝에서 비순환하며 화살표가 disabled된다. 가로 스크롤·포커스 복원·네이티브 snap을 유지하며 전용 swipe 제스처는 도입하지 않는다.
- 렌더 대상 카드의 표지는 표시 순 `workId → representativeVolume ISBN` registry로 해석한다. 첫 `target[0]` metadata만 LCP lane에서 자동 시작하고, 나머지는 각 표지 root가 실제 viewport에 진입할 때 요청한다. 전체 해석 상한은 4이며 각 결과를 도착 즉시 commit한다. 가시성 수요는 target generation이 바뀌어도 유지해 백필 때 생존 카드 URL을 보존하고 새로 보인 카드만 해석한다. fresh no-image와 cache/provider 실패는 같은 `workId + ISBN`에서 재시도 없이 placeholder로 끝내되 카드·이유·액션을 제거하지 않는다.
- `読んだ` / `興味なし`: 영속 쓰기 성공 뒤 카드 제거(Motion layout, 240ms) → 최초 계산에서 보존한 전체 후보 plan의 다음 순위로 즉시 백필한다(점수 재계산 없음, 리스트는 항상 10개 유지, 후보 소진 시 예외). `読んだ`는 `completed`로 저장한 뒤 후속 시트의 `最高/良かった/普通/いまいち`를 `favorite/liked/neutral/disliked`에 대응하며 스킵은 reaction 없음이다. `興味なし`는 `hidden`으로 저장하고 기존 감상·진도를 보존하며 새 reaction·reason을 만들지 않는다. 2026-11-11 사용자 결정: `興味なし`에는 후속 시트를 두지 않는다. 한 번 누르면 바로 저장·제거·백필하고 결과는 「元に戻す」를 가진 공용 Snackbar 하나로만 알린다. 이전 시트는 확인 외 입력이 없었으므로 저장 record는 시트를 입력 없이 닫았을 때와 같고, 엔진·정책이 쓰는 선택 입력도 없었으므로 「理由を伝える」 같은 보조 액션은 두지 않는다.
- 2026-10-01 사용자 결정 — `読んだ`/`興味なし` 되돌리기: `読んだ`는 후속 시트를 닫으면(저장·스킵 모두), `興味なし`는 저장 직후(2026-11-11) 공용 `Snackbar`에 「「{title}」を読んだに記録しました。」/「「{title}」を興味なしにしました。」와 「元に戻す」를 8초 표시한다. 「元に戻す」는 이번 액션의 updatedAt이 그대로일 때만 실행한다. 기존 record가 있으면 조건부 저장으로 원래 상태·감상·진도를 원자적으로 복원하고, 없었으면 `removeUserWorkIfUnchanged`로 지운다. 다른 화면의 더 새로운 기록은 덮어쓰거나 지우지 않고 「ほかの画面で記録が更新されたため、元に戻しませんでした。」를 알린다. 성공하면 제외를 풀고, 그 사이 목록이 바뀌지 않았다면 제거 직전 목록(백필 전)을 그대로 되돌린다. 새 액션이 시작되면 이전 되돌리기는 사라진다. 2026-11-11: `興味なし`의 Snackbar 문장은 제거·백필 결과를 함께 담아(「「{title}」を興味なしにしました。新しい候補を追加しました。」 / 「…おすすめ候補が不足しています。」 / 그 밖에는 「「{title}」を興味なしにしました。」) 별도 live 줄을 비우므로 `興味なし` 결과 알림은 하나다. 2026-11-11 사용자 결정 — 피드백 뒤 알림 순서: 「元に戻す」 Snackbar를 띄우는 피드백(`読んだ`·`興味なし`)은 한 구현으로 같은 순서를 따른다. 피드백을 저장하는 동안과 `読んだ`의 후속 시트가 열려 있는 동안, 그리고 그 「元に戻す」 Snackbar가 보이는 동안에는 기록 저장으로 입력 hash가 바뀌어도 「おすすめに未反映の変更があります。」/「更新」 알림을 함께 띄우지 않고 보류한다. Snackbar가 8초 만료·다음 액션으로 사라진 뒤에도 표시 plan과 현재 입력 hash가 다르면 그때 「更新」 알림을 보인다. 「元に戻す」를 누르면 되돌리기 저장과 복원된 입력의 hash 계산이 끝날 때까지 계속 보류하고, 복원 뒤 hash가 표시 plan과 같으면 「更新」 알림을 띄우지 않는다. 저장·되돌리기가 실패·충돌하거나 시트를 닫아도 되돌릴 기록이 없으면 보류를 풀고 기존 규칙대로 판단한다. 따라서 두 알림은 동시에 보이지 않고 보조 기술에는 결과 알림 → (필요할 때) 「更新」 알림 순으로 하나씩 전달된다. Snackbar 자체가 `role=status` live 영역이다. 포커스는 저장 직후 기존 규칙대로 제거된 카드의 다음 카드(끝이면 이전 카드, 11~20위는 같은 선반)로 옮긴다.
- `読みたい`: 카드 유지, 버튼이 확정 상태로 변경 + Library(planned)에 추가.
- 「更新」: 현재 `inputHash`의 전체 plan이 탭의 Worker에 있으면 재사용하고, 없으면 전체 재계산한다. 이전 목록과 동일 입력이면 동일 결과(결정론)임을 전제로, 버튼은 입력 변경이 있을 때만 활성화.

### 상태

- 후보 부족(실제 표시 결과 1–9): Featured Shelf 직후·후속 shelves 앞에, snap list 밖의 콘텐츠 폭 full-width contextual banner를 둔다. 기존 shortage 안내와 `/onboarding`(好きな作品を追加)·`/taste`(好みを見直す)만 사용한다. 0건, 10건 이상, filter-empty, 계산 오류, 초기 오류에서는 표시하지 않는다.
- 2026-10-09 #68: 추천 끝의 독서 상태 요약은 전체 현재 기록의 reading/completed/dropped/hidden 수를 각각 실제 Library 필터 링크와 표시한다(0인 상태 생략). 제목은 `おすすめから外す読書状態`이며 긍정/부정 신호 수로 오인시키지 않는다. planned는 제외 상태가 아니다. 분석 대상·후보 제외 집합은 위 헤더에서 따로 안내한다.
- 후보 0: 빈 상태 일러스트 + 위 안내 + /taste 링크.
- 오프라인/이미지 실패: placeholder 표지, 이유·액션은 정상.
- 계산 오류(스키마 불일치 등): 오류 카드 + 再試行. Library는 영향 없음.

### 반응형

- mobile: Featured는 390×844에서 272×396px snap-aligned 활성 카드 1장과 다음 카드 peek가 보인다(2026-11-11 위임 결정: 이전 272×356px에서 표지 영역을 40px 키웠다. 1위 카드의 액션 행 전체가 첫 viewport에서 하단 내비게이션 위에 있어야 한다). hover가 없는 환경은 reason 최대 3줄과 preview/feedback action을 처음부터 표시하며 action target은 모두 44px 이상이다. Featured의 추가 상세 정보는 Quick Preview sheet에서 제공한다. Anchor는 위의 Quick Preview·작품 상세 경로를 사용한다.
- desktop: 최대폭 1200px에서 344×448px poster 약 3장과 다음 카드 일부가 보이는 Shelf를 사용한다. 페이지 h1은 28px 한 줄로 보이고 인접 설명은 숨긴다. canonical Top 10은 ranking Shelf/row로 순위를 명확히 표시한다.

### 인터랙션·접근성

- Top 10만 `<ol>`로 순위 의미를 부여한다. 카드 제거·백필 시 `aria-live="polite"`로 「1件を除外し、新しい候補を追加しました」. `興味なし`는 같은 결과를 위 「元に戻す」 Snackbar 문장으로 알린다(2026-11-11).
- 스와이프 제스처는 도입하지 않는다(발견 가능성 낮고 오조작 위험).

### 모션

카드 제거/백필은 해당 Shelf owner의 C만 사용한다. featured card는 desktop fine pointer hover/focus에서 article 경계를 바꾸지 않고 표지 stage·reason max-height·action rail을 400ms로 함께 전환한다. Discovery resolved 표지의 원→직사각형은 사용자 요청의 좁은 D 예외로 `clip-path`만 240ms ease-in-out 전환하고, 카드 표면색은 personalized Top 10과 같은 240ms ease-out을 쓴다. card/캐러셀 shadow와 generic hover Y축 lift는 사용하지 않는다. 2026-10-01 `04` §6 G: Featured 카드는 fine pointer hover에서 광택만 쓰고(각도 변화 없음) 기존 hover geometry 전환과 같은 family로 센다. Featured 카드의 reason은 말풍선 없이 기존 줄을 유지한다. 「読みたい」 저장 성공에는 확정 스탬프·스파크를 쓴다. Anchor 패널(표지 쪽 측면 꼬리)·Quick Preview의 이유는 `04` §2.9 말풍선으로 감싼다. 2026-11-11: 11~20위 펼침 카드의 패널 공개는 관점 선반과 같은 D 예외다(`04` §2.10·§6). reduced-motion은 `04` §6 대체 원칙에 따라 같은 최종 상태를 이동 없이 표시하고, C 제거·백필은 160ms opacity 크로스페이드다. Quick Preview는 진입 keyframe 없이 최종 상태로 열린다. 추천 화면에는 B 페이지 진입 모션을 적용하지 않는다.

### 수용 기준

- [ ] 동일 프로필 입력에서 새로고침해도 목록·순서가 동일하다.
- [ ] 무드 선택 시 메인·선반에 조건 밖 작품이 없고, 「今日はパス」는 해당 무드에만 적용되며 무드 재선택 시 다시 적용된다. 상세 왕복 후 유지되고 새로고침·Import·전체 삭제 후 초기화된다. 무드 상태는 Dexie·Export에 없다.
- [ ] desktop 첫 진입에서 344×448px featured card 3장 이상과 다음 카드 일부가 보이고, 정상 상태는 표지가 주된 면적이며 hover/focus는 외곽 geometry를 바꾸지 않고 reason과 action rail을 연다.
- [ ] `読んだ` 처리한 작품이 이후 어떤 추천에도 다시 나타나지 않는다.
- [ ] 각 카드의 이유가 해당 카드 contribution 데이터와 일치한다(E2E에서 data-attribute 대조).
- [ ] `読んだ`의 카드 제거→후속 시트→백필과 `興味なし`의 카드 제거→백필이 키보드 포커스를 잃지 않는다(시트가 열리면 내부로, 닫히거나 시트가 없으면 제거된 카드 다음 카드로 복귀). `興味なし`는 모달 없이 「元に戻す」 Snackbar 하나만 보이고 저장 record는 이전 시트를 입력 없이 닫은 결과와 같다. `読んだ`·`興味なし` 모두 저장·후속 시트·「元に戻す」 Snackbar가 보이는 동안 「更新」 알림은 보류되고, 만료 뒤 여전히 입력이 바뀌어 있으면 나타나며, 「元に戻す」로 입력이 표시 plan과 같아지면 나타나지 않는다.
- [ ] 390×844 첫 로드에서 1위 대표 카드의 표지 전체와 액션 행 전체가 하단 내비게이션 위 첫 viewport 안에 있다. 「選び方の詳細」는 근거 문장 끝의 inline 버튼(`aria-expanded`)으로 기본 접힘이며 키보드로 열 수 있고, 내용은 근거 문장 바로 아래에 열리며 기존 ledger·조정 줄과 같다.
- [ ] 1440×900과 390×844에서 모든 선반의 첫 카드 왼쪽 끝이 선반 제목의 왼쪽 끝과 같다. 넘김 버튼은 시작 위치에서 이전, 끝 위치에서 다음이 없고, fine pointer에서는 선반 hover·focus-within 때 보이며 키보드로 닿는다. 펼침 카드는 첫·중간·마지막 카드 모두 선반 가시 영역 안에서 열린다.
- [ ] desktop 대표 카드는 쉬는 상태에서 reason을 최대 2줄(1줄 reason도 2줄 자리 예약)로, hover·focus에서 최대 3줄과 액션 행을 보인다. 펼침 패널의 소개는 2줄 말줄임으로 끝나고 잘리거나 가로로 넘치지 않는다. `md` 미만의 툴바·기분 줄은 줄바꿈 없는 가로 스크롤이며 페이지 가로 넘침이 없다.
- [ ] 추천 카드·Quick Preview 메타에 「刊行状況不明」·「巻数未確認」이 나오지 않고, 알려진 값이 없으면 카드에는 확신도만 보인다.
- [ ] 저장소 초기화·최초 계산 로딩은 stage card 프레임과 선반 표지 자리 skeleton이며 상태 문구는 보조 기술에 알린다.
- [ ] Discovery 카드의 「クイック表示」가 768~1440px에서 카드 안에 완전히 보이고 원→직사각형 전환 전후 rect가 같다.
- [ ] 정책 칩 변경 시 목록이 재계산되고 칩 상태가 Dexie에 저장된다.
- [ ] 1위 카드 표지는 첫 viewport의 LCP 후보로 eager/high-priority 요청되고 나머지 표지는 lazy loading을 유지한다.
- [ ] 1위 `target[0]`의 exact-workId metadata만 첫 lane에서 자동 요청하고 나머지는 표지가 실제 viewport에 진입한 뒤 요청한다. 전체 동시 해석은 4개를 넘지 않고 각 결과를 도착 즉시 commit한다. 실제 `<img>` load/error는 기다리지 않으며 expired/mismatched/miss만 갱신하고 fresh exact-workId no-image와 실패 결과는 같은 `workId + ISBN`에서 재요청하지 않는다.
- [ ] Featured의 hover/focus로 card 외곽 크기와 형제 위치가 바뀌지 않고 표지 축소분이 reason/action 영역으로 전환되며 Quick Preview가 닫힌 뒤 opener focus가 복원된다.
- [ ] presentation Shelf를 추가해도 동일 fixture의 canonical Top 10 work ID 순서가 바뀌지 않는다.
- [ ] 관점 선반은 3~8작품이며 좋아한 작품 관점 최대 2개·팩터 관점 최대 1개다. 행 제목의 작품명·레이블이 그 행 모든 카드의 lead reason 문장에 포함되고, 한 작품은 관점 선반·Discovery 중 한 곳에만 나온다. 같은 입력이면 같은 선반·순서를 만든다.
- [ ] 피드백 요약은 0보다 큰 completed/hidden count만 해당 Library 목록 링크로 보여 주고 `/taste` 링크를 유지하며, 둘 다 0이면 표시하지 않는다. 장식 이미지는 없다.
- [ ] desktop 1440×900 첫 화면에서 헤더(제목·근거 줄·툴바)가 Featured 제목까지 200px 이내이고, 선반 사이는 48px, 묶음 사이는 64px다.
- [ ] Discovery 카드는 기본 정원과 hover/focus 직사각형 사이에서 article·cover Link·형제 rect가 변하지 않고, 표면색만 transparent → `--surface-2`로 바뀌며 단독 confidence 레이블을 표시하지 않는다. placeholder는 crop하지 않는다.
- [ ] Anchor 접힌 카드는 같은 높이의 표지 프레임과 표지 밖 2줄 제목 슬롯을 사용한다. 세로형은 contain, 정사각형 원본은 중앙 cover이며 placeholder를 crop하지 않는다. 단독 confidence·제목 overlay가 없고 표지·제목 Link는 작품 상세로 이동한다. 확장 가능한 desktop에서는 접힌 카드의 Quick Preview를 표시하지 않는다.
- [ ] Anchor 옆 패널은 contribution의 좋아한 작품·공통 근거와, 있을 때만 실제 `itemCaption` 소개(2026-11-11부터 고정 2줄 말줄임)를 상단부터 표시한다. 표지 크기·DOM·카드 높이를 유지하면서 확장 폭만큼 뒤쪽 카드를 이동시켜 다음 표지를 가리지 않는다. 연속 hover·keyboard 진입·Escape 닫기·reduced-motion을 유지하며, 오른쪽 끝의 왼쪽 확장 보정은 사용자 직접 스크롤을 덮어쓰지 않는다.
- [ ] Anchor 확장 패널의 44px 읽기 액션은 Quick Preview와 같은 저장·제외·후속 시트 처리를 수행한다. 텍스트가 길어도 액션은 패널 하단에서 접근 가능하며, 시트 종료 후 같은 선반의 인접 카드로 포커스가 복원된다.
- [ ] 확장 불가 환경은 제목 아래 Quick Preview를 표시한다. 기존 sheet에서 전체 이유·분석의 확신도·읽기 액션에 접근하고, 닫으면 opener로 포커스가 돌아온다. 표지·제목의 상세 진입도 유지한다.
- [ ] 모바일 Quick Preview는 표지 아래 전체 폭으로 이유를 표시한다. 320px 폭과 낮은 viewport에서도 가로 넘침 없이 본문을 읽을 수 있고, 스크롤 중 닫기·44px 읽기 액션·포커스 복원과 기존 저장/제외 경로를 유지한다.
- [ ] 11~20위는 `<ol>`의 펼침 카드이며 순위 배지(11부터)가 hover·focus 없이 항상 보인다. 200ms 호버 의도 또는 keyboard focus-visible로 열리고 Esc·바깥 누름·blur로 닫히며, 닫힌 패널은 `inert`이고 관점 선반을 포함해 한 번에 하나만 열린다.
- [ ] 11~20위 패널의 말풍선 이유는 해당 카드 `contributions[]`의 lead reason과 일치하고 44px 읽기 액션은 Anchor 패널과 같은 저장·제외·후속 시트 경로를 쓴다. 펼칠 수 없는 환경에서는 「クイック表示」로 같은 이유와 액션에 닿고, reduced-motion에서는 최종 상태를 즉시 표시한다. 순위·선정 규칙과 장르 선택 중의 전체 장르 순위는 바뀌지 않는다.

---

## 6. 작품 상세 — `/works/[workId]` · `/works/external?workId=<ExternalWorkId>`

2026-10-01 사용자 추가 승인: Catalog 상세의 `感想`(最高·良かった·普通·いまいち)은 실제 저장된 선택 배경만 spring 인디케이터로 이동한다(`04` §6.1). `aria-pressed`·44px 버튼·동일 감상 재탭 해제·현재 읽음 상태 보존·실패 시 기존 선택·Snackbar는 유지한다. 줄인 모션에서는 즉시 최종 선택이며 미선택에는 인디케이터를 만들지 않는다. external의 기존 select 편집기는 변경하지 않는다.

### 목적

Catalog 작품은 추천 근거를 깊이 확인하고 구매(라쿠텐)로 연결한다. external 작품은 같은 프레젠테이션 골격에서 로컬 서지 정보와 상태만 관리하며 추천 문맥 밖에서도 동작한다.

### 주요 액션과 표시 조건 (2026-10-01 상세 리디자인)

현재 사용자가 제공한 상세 스펙·HTML과 후속 지시가 이 절의 프레젠테이션 권위다. 샘플의 더미 문장·수치·표지·「표지 로딩 다시 보기」 버튼은 구현하지 않는다. 색·타입·간격·radius는 기존 semantic token을 우선한다. 표지는 공용 `CoverImage`의 실제 로딩 상태만 사용한다.

- 구매는 히어로의 「楽天ブックスで見る」 한 링크(없으면 기존 제목 검색 대체)와 이름이 「共有」인 44px 이상 아이콘 버튼이다. 별도 Kobo CTA는 두지 않는다. 실제 affiliate 링크일 때 고지를 버튼 아래에 유지하고 provider credit·오류 재시도·캐시 TTL을 보존한다. 판매 정보 조회가 실패하면 재시도 버튼 앞에 「価格と在庫を現在表示できません。」를 `role=status`로 표시해 가격이 사라진 이유를 알린다(2026-12-10 감사 [19]). 재시도로 다시 불러오면 키보드 포커스는 구매 링크로 돌아간다. 공유는 OS 공유에 작품 제목·소개문·현재 URL을 넘기며, 미지원 환경에서는 작품 제목이 포함된 소개문과 URL을 복사한다. 버튼의 접근 가능한 이름과 결과는 동작을 구분하며 취소는 실패로 알리지 않는다.
- 2026-11-11 사용자 결정(구매 전에 상성): 라쿠텐 구매 링크는 제품 자신의 주요 액션이 아니므로 accent 채움이 아니라 중립 보조 버튼(`outline` variant, `surface-2` 면)이다. 「あなたとの相性」(프로필 없음 안내 포함)은 desktop·mobile 모두 히어로 안에서 구매 블록보다 앞에 둔다. 구매 링크의 `href`·`target="_blank"`·`rel="noreferrer"`·접근 이름(「楽天ブックスで見る（新しいタブ）」/「楽天ブックスで検索（新しいタブ）」, 2026-12-10 감사 [13]: 보이는 문구로 시작해 WCAG 2.5.3을 지킨다)·보이는 문구·「新しいタブ」 표기, affiliate 고지·credit, 대표권 가격 이름(`N巻の価格`), 재고, 로딩/실패/재시도 상태는 그대로다.
- 2026-11-11 사용자 위임 디자인 결정(상세 히어로 압축): 상성 위의 무거운 네 칸 정보 패널, 패널 안의 패널이던 상성 블록(작은 표지 두 개와 화살표, 옆의 큰 표지와 겹치는 이 작품 표지), 카드와 다른 dark 말풍선, 첫 화면 아래로 밀린 읽기 상태 버튼을 정리한다. 히어로 정보 열(desktop 오른쪽 열, mobile 세로 쌓기)의 순서는 h1 제목 → 작가 → 한 줄 메타(아래 정보 위계 2) → 장르·테마 태그 → 「あなたとの相性」 → 「読書状態」 행 → 구매 링크(`outline`, desktop은 내용 폭) + 공유 → affiliate 고지·credit·재고 줄이다. 구매 링크의 속성·이름·고지·실패 상태는 위 조항 그대로다.
- 「読書状態」는 2026-11-11 사용자 위임 디자인 결정으로 히어로 안, 상성 다음·구매 앞에 오는 영역이다(2026-10-01 후속 사용자 요청의 「히어로 아래·あらすじ 앞 독립 영역」을 대체). 같은 컴포넌트·같은 영속 경로이며 영역 이름 「読書状態」(제목은 남기되 라벨 크기 12px), 「読みたい」 등 버튼의 접근 이름, 감상 공개·기록 해제·Undo·Snackbar·저장소 경고가 그대로 함께 이동한다. 다섯 상태 버튼(読みたい·読んでいる·読んだ·途中でやめた·興味なし)은 같은 행의 wrap 가능한 그룹이며 선택 상태는 accent 보더·accent-soft 배경이다. `aria-pressed`·44px target·busy mutation fence·저장 실패 피드백을 유지한다.
- 「感想」은 저장된 `readingState === reading 또는 completed`에서 펼친다. 다른 상태로 바꾸면 접근성 트리와 Tab 순서에서도 접히며 기존 reaction은 보존한다. 공용 `SegmentedControl`의 선택 인디케이터를 재사용한다. 같은 감상 재탭은 reaction만 해제한다. 현재 읽음 상태 재탭은 기존 조건부 record 해제·Undo이며 다른 화면의 최신 기록을 덮어쓰지 않는다. `negativeReasons`·`droppedReasons`의 유효 조건과 진행 표시를 보존한다.
- 결과는 기존 Snackbar에 표시한다. 저장 실패·저장소 degraded·잘못된 경로·동시 편집 안내는 사용자의 복구에 필요하므로 숨기지 않는다. 소개·메타·팩터·근거의 단순 부재를 내부 실패 문구나 빈 슬롯으로 대신하지 않는다.

### 정보 위계

1. 히어로: 원본 비율 표지 + 우측 정보 열(2026-11-11 순서: 제목 → 작가 → 한 줄 메타 → 장르·테마 태그 → あなたとの相性 → 読書状態 → 구매/공유 → 고지·재고). 28px 제목·20px 섹션 제목을 사용한다. 모바일은 표지를 축소하고 같은 순서로 쌓으며 메타 줄은 줄바꿈한다.
   - 2026-10-13 사용자 결정(상세 재구성): 히어로·같은 작가·두 캐러셀은 1200px media 컨테이너를 쓴다. 본문(読書状態·あなたとの相性·あらすじ·傾向·서지)은 desktop에서 히어로 제목 선(표지 열 `--layout-detail-cover` + 간격)에서 시작하는 최대 46rem(`--layout-detail-column`) 읽기 칼럼이며 표지만 왼쪽에 걸린다. mobile은 전체 폭이다. 섹션 순서는 読書状態 → あなたとの相性 → あらすじ → この作品の傾向 → 서지 → 같은 작가 → 近い作品 → 違う味わい다.
   - 2026-11-11 사용자 결정: 히어로 정보 열은 제목/저자·장르 → 메타 스트립 → 「あなたとの相性」 → 구매/공유 순이다. 같은 날 사용자 위임 디자인 결정(위 「주요 액션」)으로 読書状態도 히어로의 상성과 구매 사이로 올라가고, 본문 읽기 칼럼은 あらすじ → この作品の傾向 → 서지이며, 그 뒤 같은 작가 → 近い作品 → 違う味わい는 그대로다.
2. 메타는 값이 있는 출판사·권수·대표권 가격·리뷰만 표시한다. 2026-11-11 사용자 위임 디자인 결정으로 네 칸 상자 스트립 대신 상자·테두리 없는 한 줄 메타다: 「小学館 · 23巻 完結 · 1巻の価格 ￥1,375 · 楽天レビュー 4.4 / 5（130 件）」처럼 알려진 값만 가운뎃점으로 잇고 muted 글자이며, mobile에서는 줄바꿈한다. 출판사·권수·연재 상태의 항목 이름(「出版社」·「シリーズの巻数」·「刊行状況」)은 스크린리더 전용이고, 가격 이름(`N巻の価格`)과 「楽天レビュー」는 보인다(`<dl>` 구조 유지). external 상세도 같은 값이 있는 항목(ISBN)을 같은 한 줄 메타로 쓴다. 알려진 연재 상태는 권수와 함께 보조 표기한다. 가격은 셀 이름에 실제 대표권 `N巻の価格`을 밝히며(권 미확인은 `掲載版の価格`) 미확인 권수를 1권으로 만들어내지 않는다. Catalog 자체 권 번호를 넘지 않는 기록 권수는 시리즈 사실이 아니므로(`02` §6 volumeCount) 권수 셀은 확인된 권수가 있을 때만, 그렇지 않으면 알려진 연재 상태만 `刊行状況`으로 두고 둘 다 모르면 셀을 생략한다. 추천 카드·Quick Preview·Library 진행률도 같은 확인 권수를 쓴다. 2026-10-13 사용자 결정: 시리즈 상세가 1권 상품 페이지처럼 읽히지 않도록 히어로의 「表紙・紹介・購入リンク：第N巻」 줄은 두지 않고, 대표권 표기는 가격 셀 이름과 소개 출처 링크(「楽天ブックスの紹介（N巻）」)에만 둔다. 가격·평점·리뷰 수 0/null은 셀을 생략한다. 실제 재고는 구매 근처에서 표시한다.
3. 「読書状態」는 소개보다 먼저다. 2026-11-11 사용자 위임 디자인 결정으로 히어로 안(상성 다음·구매 앞)에 있다. 저장소 경고도 이 조작 영역과 함께 두고 상태 저장·감상·오류 안내 동작을 보존한다.
4. `あらすじ`: 기존 동일 Work·대표 ISBN의 라쿠텐/출판사 소개를 검토해 사용하며, 선택한 출처와 실제 권 기준을 밝힌다. 본문이 없으면 제목·카드·출처를 함께 생략한다. 5줄 초과 시에만 「続きを読む」/「閉じる」를 제공한다. 샘플 문구·관찰 팩터·추천 이유로 줄거리를 작성하지 않는다. 추가 수집은 사용자 확인 범위에서만 한다.
5. 장르·중심 Theme는 별도 섹션 없이 히어로의 둥근 태그 목록(`04` §1 정보 태그, 접근 이름 「ジャンル・テーマ」)으로 표시하고, 알려진 축만 표시하는 「この作品の傾向」은 あらすじ 다음이다. 2026-10-13 사용자 결정: 「この作品の傾向」은 요약을 먼저 보이고 축별 막대는 「詳しく見る」(`aria-expanded`·`aria-controls`) 뒤에 접어 둔다. Manga DNA가 있으면 작품과 DNA 모두 known인 축이 3개 이상일 때 평균 근접도(1 − |작품값 − 취향값| / 4)를 5단계 레이블(`離れている`~`とても近い`)과 장식용 5칸 표시로 크게 보이고, 작품이 실제로 가진(값 2 이상) 근접 축 최대 2개, 2단계 이상 벌어진 축 1개와 방향, 비교한 축 수를 문장으로 둔다(`workTasteOverlap`). 수치·백분율은 표시하지 않으며(`02` §6.5·결정 V4) 추천 점수나 추천 이유가 아니다. DNA가 없거나 공통 축이 3개 미만이면 작품의 「とても強め」 축 최대 3개를 요약한다. 저장 기록을 읽는 동안에는 요약을 비워 DNA 없는 요약이 먼저 보이지 않게 한다. unknown/notApplicable 축은 그 행을 생략하고 빈 그룹·전체 빈 섹션도 생략한다. 알려진 값 0은 표시하며 unknown을 0으로 바꾸지 않는다. 범주 수에 맞게 1~3열을 사용한다. 대표권 서지의 알려진 값은 보존한다.
6. 「あなたとの相性」: 2026-10-13 사용자 결정으로 근거 작품과 이유를 한 섹션에 담는다. 2026-11-11 사용자 위임 디자인 결정: 블록 뒤의 면은 많아야 하나이며(accent 그라데이션 패널·중첩 상자 없음) 이 작품 표지(장식)와 「근거 → 이 작품」 화살표는 두지 않는다. 근거 작품(7)의 표지(원본 비율, `--radius-cover`, desktop 약 72px·mobile 56px 폭, 아래 제목 캡션)·제목 링크 옆에 카드와 같은 종이 `ReasonBubble`을 두고 꼬리가 그 표지를 가리킨다(`04` §2.9 — 근거가 하나면 표지 오른쪽·왼쪽 측면 꼬리, 여럿이면 표지 줄 아래·위쪽 꼬리가 첫 표지). 근거 작품이 없으면 표지 없이 말풍선만 둔다. 문장 속 근거 작품명 굵게는 카드와 같은 공용 `LeadReasonText`로 하고, 종이 위에서 accent는 글자색이 아니다. 실제 첫 positive 이유 문장은 말풍선에서 한 번만 그대로 표시하고 결속된 작품명만 강조한다. 중복 없는 나머지 팩터/클러스터는 같은 말풍선 안에 「近いポイント」 텍스트 목록으로 둔다(칩·태그 없음). lower 방향·레이블 없는 이유는 원문을 유지한다. 실제 caution만 별도 `好みと異なる点` warn 블록에 표시한다. 이유가 전혀 없으면 빈 안내 대신 섹션을 생략한다. 다른 추천 화면의 설명 생성은 변경하지 않는다. 2026-11-11부터 이 블록은 히어로 정보 열 폭에서 読書状態·구매 블록 위에 온다(위 「주요 액션」).
   - 2026-12-10 감사 [57]: 독자가 이 작품을 「いまいち」(`reaction="disliked"`)로 기록했으면 근거·이유 대신 「「いまいち」と記録した作品なので、合いそうな理由は表示しません。この作品はおすすめにも出ません。」 한 문장을 보인다. 프로필이 없을 때의 안내는 그대로다.
   - 2026-11-11 위임 결정(근거 표지 캡션·구분점): 근거가 하나이고 말풍선 첫 문장이 그 작품명을 이미 굵게 말하면 표지 아래 제목 캡션을 두지 않고 표지 alt(「{title} 表紙」)를 링크의 유일한 이름으로 한다(시각·낭독 모두 중복 없음). 근거가 둘 이상이면 캡션을 보이되 단어 중간에서 끊지 않고(`word-break: keep-all`) 최대 2줄로 줄인다. 한 줄 메타와 「近いポイント」는 같은 구분점 목록(`.dot-separated`)이며 줄바꿈된 줄은 구분점으로 시작하지 않는다(구분점은 장식).
   - 2026-11-11 사용자 결정(프로필 없음): 저장 기록을 읽은 뒤 Catalog 기반 프로필(적격 好き·大好き 5개)이 없고 이 작품이 추천 적격이면, 같은 자리에 같은 제목 「あなたとの相性」 아래 짧은 안내 「好きな作品を5つ選ぶと、この作品があなたに合うかを理由といっしょに表示します。」와 `/onboarding` 링크 「好きなマンガを選ぶ」를 둔다. 엔진 출력이 없으므로 말풍선·근거 표지·「近いポイント」·caution을 만들지 않고 이유를 지어내지 않는다. 안내는 lit 패널이 아닌 조용한 `surface-1` 면이다. 기록을 읽는 중에는 아무것도 그리지 않아 안내가 먼저 깜박이지 않게 하고, 프로필은 있으나 계산 불가·이유 없음과 `libraryOnly` 작품은 지금처럼 생략한다.
7. 「あなたとの相性」 안의 근거 작품 목록(접근 이름 「根拠になった作品」): 렌더된 similarity 이유와 양수 consensus contribution의 실제 작품만 수집한다. 양수 similarity 기여 합과 실제 consensus 참여를 근거로 정렬하고 동률은 Work ID다. consensus를 임의 분배하거나 supporter별 팩터 설명을 발명하지 않는다. 별도 섹션·설명 부제·역할 배지·카드별 이유 반복 없이 표지와 제목만 보이며, 강한 순서가 곧 역할이다. 상위 3개만 먼저 표시하고 실제 4개 이상이면 `+N`으로 전체 목록 Dialog를 열며, Dialog에서만 순서·역할(「主な根拠」·「好みのつながり」)·작품별 이유를 보여준다. 현재 엔진은 best Anchor + 최대 2 supporter이므로 모달 노출을 위해 엔진·Library·가짜 근거를 확장하지 않는다. 0개면 섹션을 생략하며 빈 슬롯은 어느 viewport에도 없다.
8. 같은 작가 영역은 공통 `--surface-1` 배경 안에 대표작 배너와 작은 나머지 작품 선반을 담는다(2026-10-01 후속 사용자 요청). 2026-10-13 사용자 결정: 영역은 두 상세 캐러셀과 같은 1200px media 컨테이너에 두고, desktop의 배경 패널은 담긴 작품만큼만 넓어지며 선반이 넘칠 때만 전체 폭이 된다(작가 대부분은 다른 작품이 0~2개라 빈 영역을 액자로 두르지 않는다). 작은 카드는 표지 오른쪽에 제목과 장르/핵심 테마를 한 줄에 하나씩 텍스트로 두는 가로형이며 높이는 표지가 정한다. 보이는 「そのほかの作品」 소제목은 생략하되 목록·스크롤 버튼의 접근 이름을 유지한다. desktop에서는 좌우로, mobile에서는 대표작 아래에 작은 선반을 배치한다. 작품별 Link는 분리하며 기존 실제 저자·리뷰 수·Work ID 기반 선택을 유지한다. 작은 카드의 저자명은 상위 제목과 중복되므로 생략하고 대표작·작은 카드 모두 실제 장르와 핵심 테마를 최대 3개까지 표시한다. 제목은 두 줄 공간을 예약하고 같은 행 카드의 hover/focus 배경은 전체 높이가 일치한다.
   - 2026-10-15 작가 연결 개선: 같은 작가 연결은 서지 탐색이므로 출발 작품이 `libraryOnly`여도 허용한다. 상세의 작가 비교에만 기존 `normalizeCreator` 후 공백 제거를 적용하며, 동일 비교 키의 표시는 출발 작품의 첫 원문 표기를 유지한다. Catalog grouping·ID·external identity·추천 자격은 바꾸지 않는다. 실제 후보와 공통인 작가가 한 명이면 기존 「{作者}の作品」 제목과 카드의 중복 작가명 생략을 유지한다. 여러 명이면 「同じ作者のほかの作品」 제목을 쓰고 대표작·작은 카드에 각각 실제 공통 작가명을 출발 작품 순서대로 표시하며 링크의 접근 이름에도 포함한다. 공저자 전체의 연결·작품 중복 제거·리뷰 수 → Work ID 정렬·추천 가능 대표작 우선은 유지하고, 대표작이 없어도 나머지 목록을 표시한다. 후보 0개는 섹션을 생략한다. 상성·팩터·가까운 작품·대조 작품의 추천 자격 제한은 그대로이며, 복구된 작가 연결도 대조 선반의 중복 제외에 포함한다.
9. 「『{현재 작품명}』が好きなら」(2026-10-15 사용자 승인): `02` §6.13의 작품 중심 연관 선반이다. 이전 themeRanked·moodRanked 이어 붙이기를 현재 Work와 후보의 공용 유사도에 따른 단일 순위로 교체한다. 프로필 없이도 같은 Catalog·Work에서 같은 최대 16개 후보와 순서·근거를 보여 주며, 개인 취향·읽음 상태·추천 정책·시장 신호는 반영하지 않는다. 두 상세 캐러셀은 기존 1200px 공용 media 컨테이너·RankingShelf/RankingCard·overlay 화살표·양끝 fade·유한 scroll-snap을 유지한다. 순위/왕관/ordered 의미 없이 장르 metadata와 실제 첫 양수 비교 기여의 공통점을 카드에 함께 표시한다. 설명은 모바일에도 보이며 링크의 접근 이름에 포함한다. 공통 장르·테마와 축의 정도가 가까움을 구분하고 known 0을 소재의 존재로 표현하지 않는다. 제목의 두 줄 공간을 예약하지 않는 기존 배치는 유지한다. 적격 근거가 있는 후보가 1개면 1개만 표시하고, 0개면 섹션을 생략하며 external에는 만들지 않는다.
10. 「違う味わいの作品」은 바로 다음에 배치한다. `02` §6.12의 실제 대조 후보 최대 6개와 첫 ContrastContribution의 축/방향에서 만든 짧은 설명을 표시한다. `/recommendations` 「隠れた候補」의 공용 DiscoveryCard와 overlay 유한 캐러셀을 재사용하며 제목/표지/「作品を見る」가 실제 상세로 간다. 개인화 entry·이유·낮은 인지도 판정을 합성하지 않는다. 설명은 모바일에도 표시하며 현재 작품과의 비교라는 문맥을 명시한다. 후보 0개는 전체 생략, 화면 밖 표지는 기존 visibility 기반 조회/공통 shimmer를 유지한다.

### 근거 모달과 모션

- 전체 근거 Dialog는 공용 Base UI wrapper의 이름·`aria-modal`·focus trap·닫기 버튼·Esc·overlay 닫기·body scroll lock·trigger focus 복원을 사용한다. 목록에는 순서·역할·해당 작품에 결속된 기존 이유 또는 사실인 consensus 참여 설명만 표시하고 상세 링크를 유지한다.
- 감상 공개는 실제 콘텐츠 높이와 opacity의 유한 spring 공개이며, 접히면 조작할 수 없다. reduced-motion에서는 높이 이동 없이 상태가 바뀌며 짧은 opacity만 허용한다. 선택 인디케이터의 기존 spring/reduced 계약은 유지한다.
- 전역 표지의 실제 loading에서만 샘플의 16px 망점 이동·1.2s 시머를 사용한다. 성공 이미지로 opacity 크로스페이드하되 실패 placeholder는 즉시 표시한다. reduced-motion은 망점 이동을 제거한다. 가짜 지연·재생 버튼은 없다.

### 소개·서지 우선순위 (2026-09-11 사용자 승인)

- 같은 Work·대표권·ISBN에 결속된 유효한 항목별로 **소개는 출판사 수집 Catalog > TTL 내 라쿠텐 API**, 나머지 서지는 **TTL 내 라쿠텐 API > 출판사 수집 Catalog > 기존 Catalog 서지** 순으로 표시한다. HTTP 200만으로 모든 항목이 있다고 판단하지 않는다. 공백 문자열·null·누락은 결측이다. 팩터 값 0은 유효한 값이며, 상세 상업 메타의 가격·리뷰 평균·리뷰 수 0은 새 샘플 계약에 따라 표시하지 않는다.
- 2026-10-01 사용자 확정: 양쪽 소개가 있으면 출판사에 결속해 저장한 소개를 선택하고, 없으면 라쿠텐 소개를 사용한다. 2026-10-09 #63에 따라 둘 다 없으면 あらすじ 제목과 로딩/공급자 실패/소개 없음 상태를 표시한다. 명확한 회차 목록만 있는 값은 소개로 쓰지 않고 그 사유를 표시하며 유효한 다른 출처 소개로 fallback한다. 다른 서지 항목은 기존 라쿠텐 우선순위를 유지한다. 소개를 이어 붙이거나 길이로 고르지 않는다. 출처 URL·수집일을 원천별로 보존하고 수집 자료를 Rakuten 캐시에 쓰지 않는다. 소개 옆에는 실제 선택한 출처 링크를 같은 형식의 「楽天ブックスの紹介」 / 「出版社の紹介」로 표시한다. 출판사 요약 여부와 원문은 authoring 자료에 보존한다.
- 수집 서지는 빌드 전용 `source_book_metadata`에서 해당 Volume의 선택적 `metadata`로 생성한다. 표지는 원본 URL을 사용하며 이미지 파일을 복제하지 않는다. 발매일은 API의 「頃」 등 원래 정밀도를 유지한다.
- 가격·재고·리뷰·구매 링크는 기존 ProviderListing 경로만 사용한다. 수집값으로 만료된 상업 정보를 대체하지 않는다. 시리즈 전체 권수·상태와 canonical 제목·저자는 Catalog가 소유하며 단권 API 응답의 제목이나 권수를 시리즈 사실로 해석하지 않는다.

### 상태

- 추천 문맥 없이 진입(프로필 없음): 2026-11-11부터 상성 자리에 온보딩 안내와 링크만 표시한다(정보 위계 6, 말풍선 없음). 팩터 요약은 표시.
- ProviderListing 만료·실패: 가격·재고 숨김, 구매 버튼은 itemUrl 캐시가 있으면 유지, 없으면 「楽天ブックスで検索」(제목 질의 링크)로 대체.
- Catalog route는 bundled Catalog ID만 허용한다. 존재하지 않는 `/works/[workId]`는 실제 404 페이지 + /recommendations 링크이며 external ID를 이 route에서 해석하거나 리다이렉트하지 않는다.
- 2026-10-01 사용자 결정: Catalog 상세의 `<title>`·description·og/twitter title·description은 작품별로 「{제목} | konocomics」와 「『{제목}』（{작가}・{출판사}）の作品情報。…」 템플릿을 쓴다. og:image는 브랜드 이미지를 유지하고 표지·개인 기록을 메타에 넣지 않는다. external 상세는 공통 메타를 유지한다.
- external entry는 고정 정적 셸 `/works/external?workId=<ExternalWorkId>`만 사용하고 팩터·상성 섹션 없이 서지 정보와 상태 관리만 표시한다. query는 hydration 뒤 client feature가 읽으며 `workId`가 정확히 한 번 존재하고 `^ext:rakuten:v1:[0-9a-f]{64}$`를 만족한 뒤에만 IndexedDB를 조회한다.
- external query가 없거나 중복·비어 있음·namespace/version/digest 형식이 틀리면 in-page invalid-link 상태와 /library 이동만 표시한다. 해당 값을 `inspectExternalWork`에 넘기거나 Rakuten API를 호출하지 않고 404·Catalog route로 바꾸지 않는다. 전역 PersistenceProvider의 일반 초기화는 이 ID별 lookup과 별개다.
- 유효 ID가 이 브라우저에 없으면 저장되지 않은 로컬 작품 상태와 /library 이동을 표시한다. digest에서 작품을 복원하거나 제목 검색·빈 record 생성을 하지 않는다.
- 로컬 row의 strict schema, parent/nested ID, canonical key 또는 ID/digest가 맞지 않으면 서지 정보를 렌더하지 않는 local-data error를 표시한다. 자동 repair/re-key와 provider 요청은 하지 않는다. IndexedDB 자체를 읽을 수 없으면 missing/corrupt와 구분되는 unavailable 상태를 표시한다.

### 반응형

- mobile: 히어로 표지와 제목·정보는 세로로 배치하고 한 줄 메타는 줄바꿈한다(2026-11-11, 이전 2열 스트립 대체). 상성의 근거 표지는 56px이며 자르지 않는다. 구매 링크와 공유 아이콘은 같은 행이다. 본문·근거 카드·감상에 가로 넘침이 없다.
- desktop: dark backdrop 위 표지와 상·중·하 정보 2열이다. Catalog 상세의 뒤로 링크·히어로·같은 작가 영역과 「『{현재 작품명}』が好きなら」·「違う味わいの作品」 두 캐러셀은 추천 페이지와 같은 1200px media 컨테이너와 공용 page padding을 사용하고, 본문은 히어로 제목 선에 맞춘 46rem 읽기 칼럼이다. external 셸의 1200px 구성은 유지한다.

### 접근성

- 표지 `alt="{title} 表紙"`, 블러 배경 `alt=""` + `aria-hidden`.
- 외부 링크에 「楽天ブックスで見る（新しいタブ）」 어나운스(보이는 문구와 같은 이름).

### 모션

- 유효 Catalog 상세의 resolved content와 `found` external 상세의 resolved content에만 B를 적용한다. Catalog는 `workId`, external은 immutable external ID가 바뀐 새 route mount에서 다시 실행할 수 있다. loading·invalid-link·local-missing·corrupt·unavailable·error에는 적용하지 않는다.
- 블러 배경은 정적이다. 전경 표지의 loading→성공만 공용 크로스페이드 예외로 허용한다(`04` §4.1).
- 2026-10-01 후속 사용자 결정: 「あなたとの相性」의 포인터 추적 조명·스포트라이트를 제거한다. 이유는 정적 말풍선으로 표시한다(2026-11-11부터 카드와 같은 종이). 「読みたい」의 기존 확정 피드백과 reduced-motion 대체는 유지한다.

### 수용 기준

- [ ] 블러 배경과 전경이 동일 URL이며 추가 이미지 요청이 없다(같은 캐시 항목).
- [ ] `_ex=600x600` 로드 실패 시 200x200으로 자동 폴백된다.
- [ ] 상성 섹션 문구가 /recommendations 카드의 이유와 동일 소스(contribution)에서 생성된다.
- [ ] 소개는 기본 최대 5줄이며 넘칠 때만 「続きを読む」를 표시한다. 버튼으로 원문 전체를 펼치고 「閉じる」로 다시 접으며 출처 링크를 유지한다. 화면 폭이 바뀌면 넘침을 다시 판단하고 버튼은 키보드·44px 터치 타깃·확장 상태 안내를 제공한다.
- [ ] 읽음 상태 변경이 Library와 다음 추천에 반영된다.
- [ ] 선택된 읽음 상태·북마크를 다시 누르면 기록이 해제되고 「元に戻す」로 해제 직전 record를 복원한다. 다른 화면에서 갱신된 기록은 해제·복원 어느 쪽에서도 덮어쓰거나 삭제하지 않는다.
- [ ] 같은 브라우저에서 external 상세 URL을 새로고침해도 같은 로컬 record와 사용자 상태를 읽는다.
- [ ] 같은 URL을 해당 row가 없는 브라우저에서 열면 local-missing 상태가 되고 provider로 복원하지 않는다.
- [ ] malformed query는 해당 값으로 ID별 local lookup/provider 요청을 하지 않고, corrupt row는 provider 요청과 questionable 서지 렌더링을 하지 않는다.
- [ ] 정상 API 응답에서도 소개가 없으면 같은 ISBN의 수집 소개를 표시하며, 양쪽 소개가 있으면 저장된 출판사 소개를 우선하고, 다른 서지는 라쿠텐 우선순위를 유지한다. 다른 Work·ISBN의 수집 정보는 결합하지 않는다.
- [ ] 「{作者}の作品」의 대표작은 같은 입력에서 항상 같은 작품(리뷰 수 → Work ID)이고 실제 Catalog 상세로 이동한다. 본문 전체 폭의 공통 배경 안에 대표작과 작은 나머지 작품 선반이 들어가며 「そのほかの作品」 소제목은 보이지 않는다. 작은 카드의 중복 저자명을 생략하고 대표작·작은 카드에 실제 장르/핵심 테마를 최대 3개 표시하며, 같은 행의 hover/focus 배경 높이가 일치한다. 나머지 목록의 순서·접근 이름·키보드 조작을 유지하며, mobile에서도 대표작 책과 문구는 나란히 표시하고 페이지 가로 넘침·hover 전용 조작이 없다.
- [ ] 작가명 공백·전각 차이로 실제 같은 작가 연결이 누락되지 않는다. 복수 작가 연결은 단일 인물의 작품으로 표시하지 않고 각 카드의 실제 공통 작가명을 시각·접근 이름으로 제공한다. `libraryOnly` 출발 작품도 서지 연결을 제공하되 미검증 팩터를 DNA·개인화/관련/대조 추천에 사용하지 않는다. 새 작가 연결과 대조 선반의 작품은 중복되지 않는다.
- [ ] 값이 없는 소개·메타·장르·축·근거는 행/그룹/섹션 전체를 숨기며 실패 문구·빈 근거 슬롯·더미 데이터가 없다. 알려진 축 값 0은 유지한다.
- [ ] 히어로는 제목/저자·한 줄 메타(상자 없음, 알려진 값만)·구매/공유를 배치하고 공유 아이콘은 「共有」 이름과 44px target을 가진다. 가격은 실제 대표권 기준(`N巻の価格`이 보임)이며 Kobo 중복 CTA가 없다.
- [ ] 読書状態는 あらすじ보다 먼저 표시된다(2026-11-11부터 히어로 안, 상성 다음·구매 앞). あらすじ는 검토된 기존 소개와 실제 출처·판본만 사용하며 본문 없는 작품에는 섹션을 만들지 않는다.
- [ ] (2026-11-11) desktop·mobile 모두 「あなたとの相性」이 구매 블록보다 먼저(위, DOM 순서도 앞) 오고, 구매 링크는 accent 채움이 아닌 중립 보조 버튼이며 링크 속성·접근 이름·affiliate 고지·가격 셀·공급자 실패 상태가 이전과 같다.
- [ ] (2026-11-11) 기록 로딩 뒤 프로필이 없으면 상성 자리에 안내와 `/onboarding` 링크만 있고 말풍선·근거 표지·이유 문장이 없다. 로딩 중·`libraryOnly`·프로필 있으나 이유 없음은 자리 전체를 생략한다.
- [ ] 상성은 근거 표지 옆의 종이 말풍선(카드와 같은 `ReasonBubble`·`LeadReasonText`, 꼬리가 근거 표지를 가리킴)·중복 없는 「近いポイント」·실제 caution으로 구성하며 낮은 선호 방향과 원문 의미를 보존한다. 뒤의 면은 많아야 하나이고 이 작품 표지·화살표가 없으며, 종이 위 글자 대비는 4.5:1 이상이고 accent 글자색이 없다.
- [ ] (2026-11-11) 1440×900 첫 viewport에 제목·상성 말풍선·読書状態 행·구매 링크가 모두 들어오고, 390×844 첫 viewport에 「あなたとの相性」 제목과 말풍선의 시작이 들어온다(표지는 자르지 않고 줄인다). 프로필 없음·근거 없음·로딩·external 상태가 이전과 같다.
- [ ] 근거 작품은 「あなたとの相性」 안에서 실제 데이터만 최대 3개의 표지·제목 링크이며 이유 문장은 말풍선에 한 번만 나온다. 실제 4개 이상에서만 +N 모달이 나타나며 순서·역할·작품별 이유와 닫기/Esc/overlay/focus/scroll lock·전체 상세 링크를 제공한다.
- [ ] 감상은 読んだ에서만 조작 가능하고 다른 상태로 전환해도 reaction을 보존한다. 복귀·새로고침 후 기존 감상이 다시 선택되며 저장 오류는 숨기지 않는다.
- [ ] 알려진 축만 표시하며 빈 분류·전체 빈 성향 섹션을 만들지 않는다. 프로필 비교선의 값과 접근 이름은 기존 DNA를 유지한다.
- [ ] 「『{현재 작품명}』が好きなら」는 현재 Work와 후보의 공용 유사도순 최대 16개를 표시하며, 사용자 기록 로딩·감상·DNA 보정·추천 정책·읽음 상태 변경에도 목록·순서·이유가 같다. 현재 작품·추천 부적격 작품·중립 이하 또는 적격 양수 근거 없는 후보를 제외하고 부족한 수를 임의로 채우지 않는다. 카드의 장르 metadata·실제 비교 근거·상세 링크·접근 이름·키보드 조작·유한 양끝과 모바일 가독성을 유지하고 순위 숫자/왕관/ordered 의미는 없다. 대조 선반과 중복되지 않으며 0개면 제목까지 숨긴다.
- [ ] 違う味わいの作品은 가까운 작품 다음에 오고 隠れた候補의 공용 캐러셀/카드를 사용한다. 실제 비교 근거·중복/기록 제외·unknown 보호·최대 6개·0개 비표시를 지키며 모바일에서도 차이 설명과 상세 이동을 제공한다.
- [ ] 모든 CoverImage 소비자는 실제 loading에만 공통 망점 시머를 사용하고 성공 크로스페이드·lazy·200px fallback·실패 대체 표지를 유지한다. 로딩 재생 버튼·인위적 대기·tilt가 없다.
- [ ] 390px와 desktop에서 가로 넘침·읽을 수 없는 메타·숨은 감상 focus가 없으며 reduced-motion은 망점/높이/인디케이터 이동을 제거한다.

---

## 7. `/library` — 라이브러리

### 목적

내 책 찾기 → 상태 확인 → 기록 수정이 주 작업이다. 읽음/읽는 중/하차 기록과 추천 제외 상태를 투명하게 관리한다(가설 C).

### 주요 액션

「作品を追加」 버튼 → 검색 시트(로컬 Catalog 우선, 하단 「楽天ブックスで探す」 확장).

### 정보 위계 (2026-09-11 관리 흐름 개선 승인)

0. 2026-09-29 사용자 위임 개선: 공용 `PageHeader`(28px 제목)에 기록 요약 한 줄(「N作品を記録 · 最高 N作品」, 「最高」 0이면 생략. 2026-12-10 감사 [36]: 기록 편집기의 감상 「最高」와 같은 말로 요약·필터(「最高のみ」)를 부른다)과 「作品を追加」를 둔다. 카드는 `/recommendations` 관점 선반처럼 테두리·그림자 없는 투명 표면에 30:43 표지 프레임과 2줄 제목을 쓰고 hover/focus에서만 `--surface-2`로 바뀐다(2026-11-11부터 `04` §2.10의 표지 카드 공통 규격과 면). 카드마다 반복하던 「記録を編集」 문구는 두지 않고 접근 이름으로 동작을 전달한다.
   - 2026-11-11 사용자 결정(플랜 승인): grid에서는 폭이 넓어지는 펼침을 쓰지 않는다. 2026-11-11 설계 결정(플랜 범위 내): Library 카드는 hover·focus 뒤에 숨기는 정보를 만들지 않는다. 아래 4의 기록 정보는 포인터 종류와 관계없이 처음부터 보이고, 접근 반응은 표면이 `--surface-2`로 바뀌는 것뿐이다(`04` §2.10).
1. 간결한 제목과 「作品を追加」 → 내 기록 검색 → 상태 탭 → 즐겨찾기 조건·정렬·보기·표시 건수 → 하나의 작품 목록 순서다. 읽기 전용 count matrix와 중복 페이지 설명은 사용하지 않는다.
2. 모든 크기에서 `すべて`+readingState 5종(読みたい·読んでいる·読んだ·途中でやめた·興味なし, `02` §5.2)에 **전체 등록 수**를 붙인다. 편집 dialog의 読書状態 선택지도 같은 다섯 값이다. 이전 링크의 `?state=reading`도 「読んでいる」 탭으로 연다. mobile 탭은 높이 최소 44px로 wrap하며 검색·다른 조작과 겹치지 않는다. `favorite=1`은 `reaction === "favorite"`인 기록만 고르는 별도 조건이며 탭이나 readingState가 아니다. 잘못된 값은 무시한다.
3. 검색·상태·favorite 조건을 AND로 적용하고, `最近更新` / `タイトル順` / `評価順`(大好き→好き→ふつう→合わなかった→감상 없음, 동률은 최근 갱신)으로 정렬한 **동일 결과 배열**을 grid/list에 표시한다. 같은 기록을 최근·상태별·favorite Shelf에 반복하지 않는다. 결과 수는 목록 위에 짧게 표시하고 `aria-live`로 알린다. 기존 Catalog/external union과 identity는 유지한다.
4. 카드는 표지·제목·감상·있는 진행 기록을 보여준다. 2026-10-07 사용자 결정: 「いまいち」·「途中でやめた」·「興味なし」 기록은 표지 왼쪽 위에 먹 바탕 도장으로 이유를 표시해 추천에서 감점되는 작품임을 구별한다. 「最高」는 앰버 도장이다. 2026-11-11 사용자 결정(플랜 승인): 상태는 도장으로만 구분하고 표지를 흐리게(흑백·반투명) 하지 않는다. 2026-10-07의 표지 흐림은 폐기한다. 카드 아래 상태·감상 문구는 「読んだ・良かった」처럼 한 줄로 잇고, 도장이 이미 보여 주는 항목은 반복하지 않는다. 전체 보기에는 상태를 포함하고 단일 상태 필터에서는 같은 상태를 반복하지 않는다. Catalog/external/catalog-missing 구분은 유지한다. `reading`·`completed`·`dropped`의 진행 막대는 입력된 volume과 확인된 총 권수가 있을 때만 표시한다. 없는 메모·시간·날짜·진행을 만들지 않는다.
5. 카드/행 전체는 「記録を編集」 버튼이며 작은 문구로 동작을 보인다. 상세 시트에는 기존 기록의 `updatedAt`을 업데이트 날짜로 표시한다. Catalog는 `/works/{catalogWorkId}`, external은 `/works/external?workId={encodedExternalWorkId}` 링크를 사용한다.
6. 편집 dialog는 표지·제목 머리 아래에 読書状態(5개)와 感想(4개+「感想を記録しない」)을 셀렉트가 아닌 한 번에 고르는 선택 칩 그룹(radio)으로 보여 주고, 「いまいち」는 경고색으로 표시한다. 저장 버튼과 저장 결과는 dialog 하단에 고정된 바에 둔다(2026-10-07). 기존 기록은 실제 편집 값이 달라야 저장한다. 수정 후 원복하면 다시 비활성화하며 `updatedAt`만 바꾸는 저장을 실행하지 않는다. 판매순 발견의 신규 기록은 기본 상태를 확인하여 저장할 수 있어야 한다. 진행 입력은 「進み具合（任意）」로 접을 수 있고 읽는 중/기존 진행 값이 있으면 기본 펼침이다. 접기는 값을 삭제하지 않는다.
7. populated 목록 하단에는 이미지 없는 공용 `SummarySection` 「記録のバックアップ」(「N作品の記録は、このブラウザにだけ保存されています。」 + `/settings?section=data` 「データ設定を開く」)을 둔다. 검색 중이거나 표시 결과 0건이면 숨긴다.
8. 2026-09-11 추가 사용자 결정: 전체 기록에 검색·필터·정렬을 적용한 뒤 **24개 단위 페이지네이션**을 한다. 200개면 9페이지이며 한 페이지에 카드가 최대 24개다. 1페이지는 page를 생략하고 2페이지부터 `page`를 URL에 저장한다. q/state/favorite/sort 변경은 1페이지로, grid/list 변경은 현재 페이지를 유지한다. 잘못된 page는 무시하고 결과 범위를 넘으면 마지막 페이지로 replace 정규화한다. 2페이지 이상일 때 `1–24 / 200作品`처럼 표시 범위·전체 결과 수와 이전/페이지 선택/다음을 제공한다. 페이지 조작 후 목록에 포커스를 이동하고 목록 위로 스크롤한다.
9. Library cover resolver의 대상은 현재 페이지와 열린 편집/추가 검색 결과로 한정한다. 기존 visibility demand·cache·ISBN 요청 중복 제거·동시 요청 제한을 재사용한다. 페이지 이동은 이전 resolver generation의 대기 작업을 중단하며 이미 시작한 요청은 기존 제한 아래 완료한다. 모든 기록을 미리 렌더하거나 모든 표지 API를 동시에 호출하지 않는다.

### 서재 검색·진도 보완 (2026-10-07)

- 저장 목록은 추가 검색과 같은 가나·폭 정규화 및 titleKana/aliases를 사용하되 부분일치·기존 필터 의미를 유지한다.
- 진행 분모는 상세와 같은 검증된 recommendation context의 총권수다. 수집 판본 수를 쓰지 않는다. 미상·0·기록이 총권수보다 큰 경우 실제 기록만 표시하고 퍼센트/막대는 숨긴다. 확인된 발매 권수 대비임을 접근성 안내에도 밝힌다.
- 리스트의 상태 도장은 작은 표지 밖으로 돌출시키지 않고 본문 상태 행으로 제공한다. grid 도장은 유지하며 상태·감상은 접근 가능한 설명으로도 제공한다.
- 검색 draft/IME가 URL에 반영되기 전에 page 보정으로 검색어를 덮지 않는다. route 갱신은 최신 검색 상태를 기준으로 한다.
- 2026-10-09 #75: Catalog 상세에는 「この作品の登録を取り消す」와 독서 상태·감상·진도 삭제 범위를 표시한다. 조건부 삭제와 즉시 Undo로 복구하며 Catalog 원본은 유지한다. Library의 상세 링크는 등록 취소도 할 수 있음을 알린다. 상태·감상 저장은 화면이 편집한 updatedAt을 비교하며 충돌을 성공으로 안내하지 않는다.
- 외부 작품 상세의 보조 「ライブラリから削除」는 정확한 제목과 해당 등록·읽기 상태·감상·진행만 삭제함을 확인한다. 취소를 기본 포커스로 하며 최신 전체 row가 확인 시점과 일치할 때만 삭제한다. 변경 충돌은 최신 내용을 다시 표시하고, 결과 불확실은 성공으로 안내하지 않는다. 다른 작품·설정·external identity 계약을 유지한다. 되돌리기는 제공하지 않으므로 확인에서 삭제 범위를 명확히 밝힌다.

### 검색·추가 계약

검색어가 비어 있을 때 §5 판매순 발견 배너를 표시한다. 입력한 검색어의 처리와 Catalog/external 저장 경계는 아래 계약을 유지한다.

2026-10-09 #56 검색 개선 계약:
- 온보딩·저장 목록·추가 시트·URL·Rakuten title 요청은 같은 100 UTF-16 code unit 제한을 사용한다. 입력에 일본어 제한 안내를 연결하고 IME 조합 중에는 로컬 검색·URL 갱신을 미룬다. 초과 값은 비싼 로컬 검색과 공급자 요청에 전달하지 않으며 지우기·닫기를 유지한다.
- 로컬 검색 순서는 정규화된 제목/가나/별칭 정확 일치 → 제목/작가 접두 → 부분 → 퍼지다. 동급은 Catalog 순서를 보존한다. 폭·가나·공백만 검색용으로 정규화하고 원문 표시는 보존한다. 긴 제목은 정확/접두/부분 검색을 유지하되 32 unit 초과는 Fuse 다중 chunk 퍼지를 생략한다.
- 추가 시트의 기존 10개 장르 선택은 로컬 Catalog에만 명시적으로 적용한다. 검색 문자열을 자동으로 장르로 바꾸거나 근거 없는 BL 분류를 추가하지 않는다. 빈 문자열+장르는 해당 장르 상위 20작품을 표시한다.
- 공급자는 명시적 버튼 조작 때만 호출한다. 요청 중/오프라인/길이 초과에는 버튼을 비활성화하고 진행/오류를 전달한다. 검색 변경·닫기는 요청을 취소하고 늦은 결과를 무시한다. 10초 timeout 뒤에는 로컬 결과를 유지하며 별도 재시도 문구를 제공한다. 0건은 정상 결과이고 502를 quota로 단정하지 않는다.
- 새 등록은 추가 전에 `読みたい`(기본)·`読んでいる`·`読んだ`를 선택하며 버튼·성공 안내가 같은 상태를 명시한다. 기존 등록은 상태 선택과 관계없이 원자적 insert-only로 보존한다. 검색 미리보기는 이번 범위에 추가하지 않는다.


1. 시트 내 검색은 우선 로컬 Catalog(Fuse). 결과에 있으면 그 Work로 추가.
2. 없으면 「楽天ブックスで探す」 → `/api/rakuten/search?title=` 호출 → 결과 각 항목을 ISBN으로 Catalog 대조 → 일치 시 Catalog Work로, 불일치 시 versioned external identity를 생성한다.
3. 작품 추가는 stale tab이 기존 상태를 기본 `planned`로 덮지 못하는 원자적 insert-only 작업이다. `added` 또는 authoritative `already-exists` readback 뒤에만 성공을 알리고, 쓰기 결과를 확정할 수 없으면 `preserved-unknown`으로 남겨 재시도를 안내한다. 같은 external key/ID는 기존 record를 보존하고 새 ISBN만 distinct union으로 합치며 same-ID/different-key는 거부한다. (2026-12-10 감사 [35]) 검색 결과는 ISBN뿐 아니라 같은 external key로도 등록 여부를 판정한다. 이미 등록한 external 작품의 다른 권은 「同じ作品を登録済み」(비활성)로 보이고 새 작품처럼 추가하지 않는다. ISBN union은 stale tab·동시 insert처럼 같은 key의 insert가 저장 단계에 닿을 때 적용된다. 새 external record의 표시 제목은 목록의 권 표시(「（180）」「第3巻」「 12」 같은 끝부분)를 뺀 작품명이며, 제목에 붙은 숫자(「サイボーグ009」)와 판 표시는 남긴다. identity(key·ID)는 바뀌지 않는다.
4. external 상태·감상 편집은 전체 `ExternalWorkRecord`를 upsert하지 않는다. transaction이 최신 row를 읽어 identity를 확인하고 nested `record`만 갱신하며 최신 title·creators·cover와 ISBN union을 보존한다. stale 삭제·손상·key 충돌은 재생성·repair 없이 실패하고, 결과를 확정할 수 없는 primary write는 memory mirror에 재실행하지 않는다.
5. external entry 행에는 「カタログ外」 배지. 추천·DNA에 사용되지 않음을 상세 시트에 명시.

### 상태

- 전체 빈 상태: 승인된 `library-empty-shelf` image-half + 「読んだ作品を記録すると、おすすめから自動的に外れます」 + 추가 버튼. data-portability banner와 동시에 쓰지 않는다.
- populated: 검색어가 없고 표시 결과가 있을 때 목록 뒤의 이미지 없는 「記録のバックアップ」 요약. DOM 제목/설명, `/settings?section=data` 「データ設定を開く」. 별도 export/import/delete UI와 중복 tools 카드는 두지 않는다.
- 등록 기록은 있지만 표시 결과가 0이면 원인과 다음 행동을 안내한다. 검색어가 있으면 그 검색어와 「検索をクリア」를 표시하고, 상태/favorite 조건이 있으면 적용 조건과 「絞り込みを解除」를 함께 제공한다. 검색어가 없으면 상태/favorite의 빈 안내와 「すべての作品を見る」를 제공한다. 검색 해제는 q만, 조건 해제는 state/favorite만 지우고 sort/view를 보존한다.
- 라쿠텐 검색 실패/오프라인: 「今はカタログ内の作品だけ追加できます」 안내, 로컬 검색은 정상.

### 반응형

- mobile: 검색 위에 탭을 겹쳐 놓지 않는다. 상태 탭은 44px 이상 높이로 wrap하고 count를 레이블에 붙인다. grid는 두 열의 세로 목록, list는 조밀한 행이다. 즐겨찾기 조건은 정렬·보기와 별도 행으로 wrap할 수 있다. 상세는 bottom sheet이며 마지막 카드·포커스 조작의 하단 navigation clearance를 보장한다.
- desktop: 기존 media 최대폭 안의 단일 grid/list와 건수가 있는 상태 탭을 사용하고 상세는 dialog다. grid/list 전환으로 ID·순서·필터는 바뀌지 않는다.

### 접근성

- 상태 탭은 `role="tablist"`이며 keyboard·`?state=` 계약을 유지한다. 표시 방법 컨트롤은 `role="group"`, 즐겨찾기는 눌림 상태를 가진 별도 조건 버튼이다. 행은 버튼(전체 탭 가능). 편집창의 초기 포커스는 제목(`tabIndex=-1`), 추가 시트는 검색 입력이다. 포커스 트랩과 Escape 닫기를 유지하고 원래 카드가 없어졌으면 활성 상태 탭으로 돌아간다. 편집 표지는 목록에서 이미 로드한 URL·크기를 재사용하며 200px fallback을 유지한다.

### 모션

Library와 상세 panel·bottom sheet·dialog는 조용한 표면이다. panel/sheet 진입 keyframe 없이 최종 위치·상태로 즉시 표시한다. 공용 CoverImage의 실제 loading→성공 크로스페이드는 `04` §4.1을 따른다. 2026-10-01 상태 탭의 선택 배경만 `04` §6.1 D spring으로 이동한다. 가변 너비·wrap·키보드·URL 선택은 유지하고 reduced-motion은 즉시 최종 배경이다. 2026-11-11: grid 카드의 표면 전환은 `04` §2.10·§6 D의 직접 반응이며, 폭 확장·제자리 공개·포인터 광택(G)은 쓰지 않는다. reduced-motion에서는 최종 상태를 즉시 표시한다.

### 수용 기준

- [ ] 브라우저 재시작 후 모든 기록이 유지된다.
- [ ] 読んだ/途中でやめた/非表示 작품이 추천 후보에서 제외된다.
- [ ] external entry가 Export에 포함되고 Import로 복원된다.
- [ ] 하차 이유 편집이 다음 추천 감점에 반영된다.
- [ ] Catalog 행 링크는 기존 `/works/{catalogWorkId}`를 유지하고 external 행만 canonical fixed-query URL을 사용한다.
- [ ] 상태 count는 등록 기록, 결과 count/범위는 필터 결과와 현재 페이지에 일치한다. 전체 기록을 필터·정렬한 뒤 최대 24개를 표시하며 grid/list의 ID·순서·페이지가 같다. 페이지 이동/새로고침/범위 초과를 복원·정규화하고 현재 페이지 밖 표지를 일괄 요청하지 않는다. `updatedAt`/reaction/progress 외의 memo·시간 통계를 합성하지 않는다.
- [ ] 모바일 검색·wrap 탭·정렬·보기와 마지막 카드가 조작 가능하고 겹치지 않는다.
- [ ] 검색 0건·빈 상태/favorite 조건을 구분하고 해제 시 관련 URL 조건만 변경한다. (2026-12-10 감사 [33]) 상태 탭과 「最高のみ」가 함께 걸린 0건은 두 조건을 모두 말하고(「「{상태}」のうち、感想が「最高」の作品はありません。」), 「最高のみ」만 푸는 「「最高のみ」を解除」와 전체 해제를 함께 둔다.
- [ ] 무변경 저장과 수정 후 원복 저장을 막고, 접힌 진행 값을 보존한다. 신규 기록의 명시적 확인·저장은 유지한다.
- [ ] 편집 제목/추가 검색으로 초기 포커스가 이동하고 Escape·포커스 복귀가 동작한다. 추가 검색 결과와 편집창에 같은 작품의 표지가 표시된다.
- [ ] `評価順`은 감상 순위 뒤 최근 갱신 순이며 grid/list·페이지와 같은 결과 배열을 쓴다.
- [ ] populated 「記録のバックアップ」 요약은 이미지 없이 `/settings?section=data`만 열고 overall-empty image-half·검색 중·필터 결과 0건과 동시에 보이지 않는다.
- [ ] 어떤 상태·감상의 기록도 표지가 흑백·반투명으로 흐려지지 않는다. 상태는 grid의 도장과 list의 상태 행, 접근 가능한 설명으로 구별된다.
- [ ] grid 카드는 표지 카드 공통 규격(30:43 표지 프레임, 2줄 제목, 투명 면 → hover/focus `--surface-2`)이며 hover/focus로 카드 외곽 크기와 이웃 카드 위치가 변하지 않는다(폭 확장 없음). 기록 정보는 hover 없이 처음부터 보이고 카드·행 전체의 「記録を編集」 동작은 유지된다.

---

## 8. `/settings` — 설정

2026-10-01 추가 승인: 추천 정책 Switch의 thumb만 `04` §6.1 D spring으로 이동한다. 저장 중 busy·실패 복구·기존 policy 쓰기 경로를 유지하며 실행 중 reduced-motion 변경도 즉시 반영한다.

### 목적

추천 정책, 데이터 주권(Export/Import/삭제), 서비스 정보. **취향 보정은 여기 없다**(→ /taste).

### 주요 액션

섹션별 개별 액션. 위계상 첫 섹션은 추천 정책.

### 구성

2026-10-01 사용자 샘플 기반 개선(2026-09-29 구성을 대체): 공용 `PageHeader`(28px) 아래에 다섯 섹션(おすすめの方針 · Manga DNA · データ · 危険な操作 · このアプリ)을 항상 한 페이지의 `surface-1` 카드로 둔다. 카드 간격은 `--space-6`, 섹션 제목은 20px, 행 제목은 16px이며 카드 안의 행은 `--line` 구분선으로 나눈다. 섹션 목차는 하나의 `<nav aria-label="設定セクション">`다. desktop(`md` 이상)은 왼쪽 sticky 세로 목차(아이콘+레이블, 현재 섹션은 `--accent-soft` 필)와 오른쪽 본문 2열, `md` 미만은 페이지 상단에 붙는 sticky 가로 탭 바(현재 섹션 accent 밑줄, 가로 스크롤 시 현재 탭을 보이게 유지)다. 현재 섹션은 스크롤 위치(뷰포트 상단 30% 선을 지난 마지막 섹션, 페이지 끝에서는 마지막 섹션)로 정하고 `aria-current="location"`으로 표시한다. 목차 선택과 `?section=policies|dna|data|danger|app` 진입은 해당 섹션으로 즉시 스크롤하고, 사용자가 스크롤할 때까지 그 섹션을 현재로 유지한다. router scroll restoration 뒤에도 `?section` 위치를 다시 적용한다. 별도 「ローカルデータとプライバシー」 섹션은 두지 않고 데이터 섹션 설명에 합친다.

1. dark card 기반 **おすすめの方針**: 현재 네 boolean policy control(노출 여부는 `02` 계약) — 즉시 저장.
2. **Manga DNA**: 현재 adjustment 요약과 `/taste?mode=adjust` 링크. 별도 자동학습/intensity slider는 없다.
3. **データ**:
   - 「保存の状態」: 작품 기록 수(카탈로그 외 수), 가능하면 `navigator.storage.estimate()` 사용 용량, `navigator.storage.persisted()` 보호 상태. `persist()`가 있고 승인 전이면 「自動削除の抑制をリクエスト」로 브라우저에 요청하며 승인·거부·미확인·미지원 상태를 구분한다. 승인도 수동 삭제·시크릿/게스트 창 종료·기기 간 동기화·백업을 보장하지 않는다. 모드 탐지는 하지 않으며 조건부 제한과 Export 경로를 항상 설명한다. session-only면 요청 버튼을 생략한다. 사용량은 캐시 등을 포함한 origin 추정치로 백업 크기와 구분한다.
   - 「エクスポート」 → 온보딩 전에도 `konocomics-export-YYYYMMDD.json` 다운로드(날짜는 기기 현지 날짜, `exportedAt`도 기기 오프셋을 담은 ISO 8601, 2026-12-10 감사 [59]). 준비 중·다운로드 시작·오류/충돌을 시각적 상태 및 live region으로 알린다. 디스크 저장 완료/사용자 다운로드 취소는 확인할 수 없으므로 브라우저 다운로드 목록 확인을 안내한다. 작품 기록·external identity·adjustments·네 정책 전부·nullable 완료 시각·nullable draft를 포함한다. profile row가 아직 없으면 앱 기본 adjustments/policies를 쓰되 없는 완료 시각은 합성하지 않는다.
   - add 초안과 저장된 기록이 겹쳐 Export가 막힌 경우 충돌 작품·초안 감상을 먼저 보여 준다. 명시 확인 후 백업 사본에서 승인한 workId+reaction의 겹친 선택만 제외하며 저장된 기록·다른 선택·브라우저 원본 초안은 보존한다. 그 사이 새 충돌이 생기면 다시 확인하고 Import의 모순 거부는 유지한다.
   - 가져오기 전 안내부터 병합이 아닌 전체 교체임을 알리고, 먼저 백업할 수 있으며 파일 선택만으로 변경하지 않음을 설명한다.
   - 「インポート」 → 파일 선택 → mutation 전 whole-file 검증 → 미리보기(작품 수·내보낸 날짜·Catalog version 불일치 경고) → 「置き換える」 확인 다이얼로그(현재 데이터가 대체됨을 명시).
   - Import 검증 실패는 Import 행 바로 아래, Export 실패는 Export 행 아래에 표시한다. 검증 통과 미리보기는 선택한 파일 이름을 함께 보여 준다.
4. **危険な操作**: 데이터 카드와 분리된 danger 톤 카드(`--line-danger`·`--surface-danger-soft`). 「すべて削除」 행에 삭제 범위 설명, 「先にエクスポート」(Export와 같은 경로) 보조 버튼, 「すべて削除」 버튼을 둔다.
   - 「すべて削除」 → 타이핑 확인(「削除」 입력) 다이얼로그 → 일곱 store를 한 트랜잭션으로 비우고 현재 runtime meta만 재생성 → authoritative readback 뒤 랜딩으로. 인라인 2단계 확인으로 낮추지 않는다. 2026-11-11 사용자 결정: 삭제가 성공하면 판매순 발견 질문 기록처럼 기기 표시 설정인 accent 선택도 지워 기본 `butter`로 되돌린다(§0 「accent 선택」). 확인 다이얼로그의 「設定」이 이 초기화를 포함한다.
5. **このアプリ**: 버전, 데이터 저장 위치(「このブラウザのみ」, session-only면 그 상태), `Supported by Rakuten Developers`, 楽天ブックス 링크에 어필리에이트 정보가 포함될 수 있다는 정적 고지를 레이블·값 행으로 표시하고, 「使い方をもう一度見る」(/?landing=1 — write-free 리다이렉트 우회)를 둔다. 사용자가 바꿀 수 없는 빌드 설정(Affiliate ID 설정 여부)과 앱 자체 라이선스 행은 표시하지 않는다. `package.json`의 `private: true`를 라이선스로 해석하지 않는다.

계정·이메일·알림·weekly report·cloud sync·표면 테마 전환은 없다. 제품은 dark-only다. accent 선택은 설정 화면이 아니라 헤더의 selector에 있다(§0 「accent 선택」).

### 상태

- Import 검증 실패: 구체 오류 — 「バージョンが新しすぎます(v2)。アプリを更新してください」 / 「ファイル形式が正しくありません(details)」. external row 하나, profile/draft 교차 필드 하나라도 잘못되면 mutation 전 전체 거부하며 **부분 적용 절대 금지**다.
- Catalog version 불일치: 오류가 아니라 경고다. 현재 Catalog에 없는 기록도 보존하고 Library에서 「カタログ外」로 표시한다.
- Import 성공: imported userWorks/externalWorks/profile/draft, 빈 recommendation/provider cache, 현재 runtime meta의 exact readback 뒤에만 스낵바를 표시한다. 추천 cache가 비었으므로 usable profile의 다음 진입에서 재계산한다.
- Import·삭제 결과를 primary readback으로 확정할 수 없으면 성공이나 기존 상태 불변을 주장하지 않는다. 자동 memory replay 없이 확인 불가 상태와 재로딩 후 확인 방법을 표시한다. 의도적 memory-only 모드를 제공한다면 영속 성공과 다른 session-only 안내가 필요하다.

### 수용 기준

- [ ] 다섯 섹션이 한 페이지에 보이고 desktop 세로 목차·mobile 가로 탭 바에 스크롤 위치 기준 현재 섹션이 표시된다. `?section`은 탭 전환 없이 해당 섹션으로 이동한다.
- [ ] 「すべて削除」는 데이터 카드가 아닌 별도 「危険な操作」 카드에 있고, 같은 카드에서 먼저 Export할 수 있다.
- [ ] 「保存の状態」는 실제 기록 수·사용 용량·보호 상태만 보여 주고, 보호 요청의 허용/거부 결과를 그대로 표시한다.
- [ ] usable profile에서 Export → 전체 삭제 → Import로 추천·Library·정책·canonical external URL/identity가 온보딩 없이 원상 복구된다(E2E #5).
- [ ] pre-profile의 nullable 완료 시각과 first-run draft도 Export/Import되고, 없는 완료 시각을 합성하지 않는다.
- [ ] 손상 JSON·external identity·profile/draft 모순 Import는 mutation 전 전체 거부되고 기존 일곱 store가 조금도 변하지 않는다.
- [ ] Catalog version 불일치 경고 뒤에도 out-of-current-catalog 기록이 보존되고 「カタログ外」로 표시된다.
- [ ] 전체 삭제 readback은 여섯 data/cache store가 비고 meta만 현재 값임을 확인하며, 이후 /recommendations 접근은 first-run 온보딩으로 유도된다.
- [ ] 전체 삭제가 성공하면 `localStorage`의 accent 키가 없어지고 `<html>`의 accent가 기본 `butter`로 돌아온다.

---

## 8.1 `/about` — このサイトについて (2026-10-01 사용자 결정)

### 목적

무료·로컬 저장 서비스의 운영자·데이터 처리·아피리에이트·면책·문의처를 한 페이지에서 밝힌다. 별도 プライバシーポリシー·利用規約 페이지를 두지 않고 이 페이지가 두 역할을 겸한다. 特定商取引法 표기는 판매가 없어 두지 않는다.

### 정보 위계

1. `PageHeader` 「このサイトについて」와 서비스 한 줄 소개(무료·회원가입 불필요).
2. 섹션 순서: 運営者(`Konocomics`) · ブラウザに保存されるデータ · 外部に送信される情報 · アフィリエイトについて · 表紙・作品情報 · 免責事項 · お問い合わせ(GitHub Issues 새 탭 링크) · 制定日.
3. 외부 송신은 사실만 적는다: 검색어·ISBN이 서버 route를 거쳐 楽天ウェブサービス로 전송되고 독서 기록·취향을 Rakuten 검색에 보내지 않는다. 사용자가 만드는 DNA 공유 URL은 선택 작품명·요약·축·분석 작품수·추천 정보를 담으며, 작품명 전체 해제 후에도 요약·분석 수·추천은 남는다. URL 열기 요청에는 이 query가 포함되고 수신자도 볼 수 있음을 About/공유/설정 안내에 일치시킨다. 확인하지 않은 query 로그 보관 여부는 단정하지 않는다. 호스팅(Vercel)의 일반 접속 로그 가능성, 접속 분석 도구·광고 Cookie 미사용을 밝힌다. 기능을 바꾸면 이 문구를 함께 갱신한다.

### 렌더링·라우팅

- SSR prerender되는 정적 route이며 Dexie·profile을 읽지 않는다. 프로필 가드 없이 누구나 열 수 있고 canonical·`og:url`을 붙이는 indexable 경로다.
- 문자열은 `src/lib/strings.ts`의 `aboutStrings`만 사용한다.

### 수용 기준

- [ ] `/about`이 prerender되고 프로필 유무와 무관하게 같은 내용을 표시한다.
- [ ] 모든 크기의 footer에서 「このサイトについて」로 이동할 수 있고 터치 타깃이 44px 이상이다.
- [ ] 문의 링크는 새 탭으로 열리며 `rel="noopener noreferrer"`다.

## 9. 공유 컴포넌트 계약 (요약)

Base UI primitive는 shadcn CLI로 `src/components/ui/**`에 생성하고 `src/components/design-system/**` wrapper가 dark token, 44px target, focus/disabled/busy contract를 적용한다. feature는 wrapper를 통해서만 primitive를 사용한다.

| 컴포넌트             | 책임                     | 핵심 규칙                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CoverImage`         | 모든 표지 렌더           | 원본 비율(object-contain), radius 4px, 1px `--line` 테두리, 로드 실패 시 타이포 placeholder, `_ex` 크기 프리셋(thumb 200/card 400/hero 600), lazy loading                                                                                                                                                                                                                    |
| `MediaShelf`         | 가로 탐색                | CSS scroll-snap + ResizeObserver. 모든 Shelf는 유한 후보를 한 번씩 표시하고 범위/전체 수·끝에서 비활성 화살표·키보드 비순환을 제공한다. overlay variant는 track 시작선을 콘텐츠 shell에 유지한 채 좌우 fade 폭만큼 viewport와 fade를 negative gutter로 확장한다. reduced-motion instant scroll, Embla/Swiper 없음 |
| `RecommendationCard` | 추천 featured 탐색       | 4px-grid 고정 poster(Desktop 344×448), 2줄 title slot·메타/confidence·원본비율 표지·lead reason. fine pointer hover/focus는 외곽 고정 상태에서 표지를 줄이고 최대 3줄 reason+44px icon action rail을 열며 coarse pointer는 rail을 상시 표시한다. identity는 상세, Quick Preview는 작품 단위 접근 이름을 가진 ScanSearch icon control                                         |
| `RankingShelf`       | Top 10·상세의 가까운 작품 | Top 10은 `<ol>` + 화면에 보이는 텍스트 순위, canonical plan 순서 유지. 상세의 unranked는 같은 카드/유한 트랙을 `<ul>`로 제공하며 순위/왕관을 제외한다. `RankingCard`에는 Quick Preview 없음. 추천 11~20위는 같은 `<ol>` 선반에 순위 배지를 단 펼침 카드를 쓴다(§5, 2026-11-11) |
| `DiscoveryCard`      | 숨은 후보·다른 맛 탐색    | 공용 크기·표지 원형→사각 hover/focus·표면·접근성 경로. 이유와 액션은 호출자가 실제 근거와 함께 제공한다. 추천은 contribution + Quick Preview, 상세는 ContrastContribution + 상세 Link이며 비교 설명은 모바일에도 표시한다. `/share` 추천작은 링크에 실린 근거 factor + 楽天 링크다(§4.1, 2026-11-11) |
| `QuickPreview`       | 상세 전 주요 정보/action | desktop Dialog/mobile Sheet wrapper, `?preview` 대상만 URL, focus trap/opener 복원. opener는 동일 ScanSearch+「クイック表示」 quiet 컨트롤이며 identity `Link` 밖에 둔다. `RankingCard`에는 없다                                                                                                                                                                                    |
| `ReasonChips`        | 이유·주의점 표시         | contribution 데이터에서만 생성, cluster당 1개, 최대 3+1                                                                                                                                                                                                                                                                                                                      |
| `ConfidenceLabel`    | 확신도 표시              | 3단 레이블만, 숫자·퍼센트 금지                                                                                                                                                                                                                                                                                                                                               |
| `WorkSearchSheet`    | 검색·추가                | 로컬 우선 → 라쿠텐 확장, ISBN 대조                                                                                                                                                                                                                                                                                                                                           |
| `StateActionRow`     | 読みたい/読んだ/興味なし | 44px 타깃, `読んだ`만 처리 후 후속 시트(스킵 가능), `興味なし`는 「元に戻す」 Snackbar(2026-11-11)                                                                                                                                                                                                                                                                                                                                      |
| `FactorBar`          | DNA 막대                 | 확인값=meter 시맨틱, 미확인=이름 있는 비수치 상태+윤곽선, 값 표기는 레이블                                                                                                                                                                                                                                                                                                   |
| `PageHeader`         | 페이지 제목 블록         | `/recommendations`·`/taste`·`/library`·`/settings` 공통. 28px h1, 선택적 스크린리더 설명, 제목 아래 근거 한 줄, 제목 줄의 주요 액션. 필요하면 포커스 복원용 `tabIndex=-1` 제목 |
| `Notice`             | 인라인 안내·경고·오류 상자 | 2026-11-11 위임 결정. info(`note`)·warn(`status`)·danger(`alert`) 세 톤, 좌측 보더·아이콘·토큰 색(`04` §2.5). 온보딩·상세·Library·Taste·설정의 손으로 만든 상자를 대체한다. 추천 화면은 범위 밖 |
| `SummarySection`     | 닫는 한 줄 요약          | 이미지 없는 border-top 섹션. 20px 제목, 한 줄 본문, accent 텍스트 링크. 추천 기록 요약·Taste coaching·Library 백업 요약이 공유하며 장식 이미지 배너를 대체한다 |

표지 카드의 등급(무대·펼침·모핑), 공용 컴포넌트(`StageCard`·`ExpandableMediaCard`·`DiscoveryCard`)와 적용 위치는 `04` §2.10 선반 카드 문법이 정한다(2026-11-11 사용자 결정(플랜 승인)). 위 표의 `RecommendationCard`는 무대 카드에 `contributions[]` → 문장 변환을 연결하는 추천 화면의 소비자다.

## 2026-10-01 `/taste` 비동기 로딩 계약

DNA·근거·보정은 사용자 작품 데이터가 준비되면 먼저 표시한다. 전체 추천 준비/갱신 상태는 추천 미리보기 영역에서 aria-live로 알리고, 준비 중을 계산 실패나 빈 추천으로 표시하지 않는다. 추천 오류는 해당 영역에서 재시도하며 DNA·보정 저장·페이지 이동을 막지 않는다. 부분 작품 조회 자체의 실패는 재시도 가능한 Catalog 오류다. 가드는 조회 실패를 5작품 미만으로 간주하지 않는다.

- 방문 시 기준 보정값은 고정하고 현재 보정값만 최신으로 계산한다. 빠른 조작의 오래된 결과는 최신 상태를 덮어쓰지 않는다. 최신 추천이 준비되기 전 공유 URL을 만들거나 복사하지 않는다.
- 추천 갱신 중 기존 목록은 유지할 수 있지만 갱신 상태를 명시하고 공유에는 사용하지 않는다. 보정 radio의 포커스·스크롤은 유지한다.
- [ ] 추천이 늦거나 실패해도 DNA를 보고 보정하고 저장할 수 있다.
- [ ] 준비 중/실패/성공 0개가 구분되고 재시도는 실제 작업을 다시 수행한다.
- [ ] 최신 추천과 contributions가 준비된 뒤에만 기존 공유 계약에 따라 URL을 만든다.
- [ ] 전체 적격 후보에 대한 기존 추천 순위·근거 및 DNA 분석 결과가 유지된다.

### 2026-10-07 이슈 묶음의 화면 보완

- 온보딩은 48rem 이상·높이 50rem 이하에서 환영 안내와 단계 패널 간격을 줄인다. 현재 단계의 5~10개/선택 단계 안내·계정 불필요·로컬 저장·검색/선택 트레이는 유지한다. 1165×747, 1280×720, 1366×768 및 모바일을 비교한다.
- 추천의 좁은 화면은 보조 정책을 native disclosure로 접되 활성 정책 요약과 보류/저장/갱신 상태는 밖에 표시한다. 장르·기분과 해제 경로·키보드 접근은 유지한다.
- 추천 헤더는 추론 DNA를 변경하지 않고 현재 제외/약화한 축을 긍정적인 선택 근거에서 빼며 적용 중인 조정과 DNA 편집 경로를 보여 준다. 대표 추천 0건은 해당 영역의 빈 상태만 설명하고 다른 선반 후보까지 없다고 단정하지 않는다. 보조 선반 제거 후 Top 10이 가득 차 있으면 부족 알림을 내지 않는다.
- 상세 왕복 후 추천 비동기 로딩 동안 Router 저장 스크롤 높이를 보존한다. 늦은 강제 스크롤로 새 사용자 탐색을 덮지 않는다. URL 미리보기 복원 후 닫기는 현재 유효한 같은 작품 버튼 또는 관련 제목으로 포커스를 돌리고 inert 복제에는 포커스하지 않는다.
- 선반은 실제 넘침이 있을 때만 이동 버튼을 노출하고 카드를 복제하지 않는다. desktop 이동 버튼은 카드 텍스트 밖 여백에 둔다. 기록 편집 하단은 호스트 여백을 넘어 확장하지 않는다. 선택 칩은 hover에서도 선택 배경·대비·focus를 유지한다.

2026-10-09 #78: DNA 원본 분석과 추천 반영 조정을 구분하고 장르는 분석 전용임을 명시한다. 그룹/전체 리셋은 기존 자동 저장·성공 live 알림·실패 rollback을 유지하며 변경이 없으면 disabled다. 원본 DNA와 독서 기록을 바꾸지 않는다.
