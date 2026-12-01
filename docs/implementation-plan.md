# 논문 지도 — 구현 계획

> 기획: [paper-map-plan-v0.2.md](paper-map-plan-v0.2.md). 목표: 16주차 데모에서 3분 시나리오 무정지 시연.

## 구현 현황 (2026-12-01)

13~16주차 범위의 코드를 한 번에 구현했다. 남은 일은 **실제 에이전트 실행으로 검증**하는 것과 데모 데이터 확보다.

| 항목 | 상태 | 비고 |
|---|---|---|
| SQLite 스키마·ingest API·zod 검증 | 완료 | `node:sqlite` 내장 모듈 사용 (Drizzle·better-sqlite3 대신, 네이티브 빌드 없음) |
| Semantic Scholar 보강·인용 엣지 | 완료 | 시드 8편 → 인용선 7개. 키 없이도 동작하나 429 재시도로 느림 |
| 지도·논문/인용선 패널·반려 토글·이웃 논문·공통 참고문헌 | 완료 | 배치는 dagre 대신 "x = arXiv 공개일, 줄 = 분야" 직접 계산 (인용 없는 논문도 시간순 배치) |
| 에이전트 지시문 v2 반영 | 완료 | `npm run agents:apply -- v1`로 되돌림 가능 |
| 주제 구독·티켓 생성·진행 상태·실행 상한 | 완료, **실제 실행 미검증** | 티켓 생성은 에이전트 사용량이 들어 아직 누르지 않음 |
| ① Watcher | 완료, 실데이터 검증 | 데모 스냅샷에서 SDPO를 OpenReview 기준 ICML 2026 억셉 후보로 감지, 나머지 7편 오탐 없음 |
| ② 관계 해석·방법론 카드 | 완료, **실제 실행 미검증** | 대체 표시(S2 인용 의도·문장)는 동작 |
| 데모 모드·진행 재생 | 완료 | DIG-4 실제 단계 시각을 Paperclip에서 복원 |
| 구독 실행 경량화 (CEO가 `/api/lookup` 1회, 요약은 Summarizer가 직접 저장) | 완료, 실제 실행 검증 | DIG-14: 수집 4분 15초 + 검수·저장 1분 51초 + 요약 1분 53초 ≈ 8분 30초 |
| ④ 코드 저장소 감사 | 완료, **실제 실행 미검증** | 아래 "MVP 이후 추가분" |
| ⑤ 지도 해설·연구 갭 + 방법 묶음 | 완료, **실제 실행 미검증** | 아래 "MVP 이후 추가분" |

계획과 달라진 점
- **DBLP → OpenReview**: DBLP 검색 API가 봇 차단 페이지를 돌려줘 코드로 쓸 수 없음. OpenReview API는 억셉 논문의 `venueid`가 `ICML.cc/2026/Conference`처럼 학회 그룹으로 끝나는 규칙으로 판별 가능.
- **재검수 자동 전송은 기본 꺼짐** (`AUTO_DISPATCH=0`): 사용량이 드는 일은 버튼으로 시작.
- **재시도 버튼 대신 Paperclip 티켓 링크**: 막힌 실행은 Paperclip에서 Retry (API `/issues/:id/retry`는 있으나 이번엔 링크로 대체).

다음 할 일
1. Semantic Scholar API 키 받아 `.env.local`의 `S2_API_KEY`에 넣기
2. OPSD 주제 "지금 실행" 1회 → 수집·검수·요약·저장이 웹까지 오는지 확인 (지시문 v2 첫 실행)
3. "재검수 요청 보내기" 1회 (현재 대기 3건: 인용 15회 도달한 U-OPSD·OPD-V, B 근거가 없던 Self-Distilled Reasoner)
4. "관계 해석 요청" 1회 → 인용선 라벨 확인
5. VLA 단독 주제 추가·실행 → 데모 노드 15개 이상

## 0. 시작 전 준비

- [ ] `git init` (지시문·코드·스키마를 같이 버전 관리)
- [ ] Semantic Scholar API 키 신청 (무료, 이메일 발급 — 승인까지 시간이 걸릴 수 있으니 가장 먼저). 키 없이도 개발 가능
- [ ] 현재 Paperclip 지시문 3개를 `agents/v1/`에 백업
- [ ] 노션 "OPSD 논문 지도"의 기존 3편을 JSON으로 옮겨 두기 (시드 데이터, 노션 접근 가능할 때 1회)

## 1. 디렉터리 구조

```
paper_digger/
├─ docs/                      # 기획서·계획 (현재 md 파일들 이동)
├─ agents/
│  ├─ v1/                     # 현재 지시문 백업
│  └─ v2/                     # 주제 일반화 + 웹 저장 버전 (Paperclip에 반영하는 원본)
├─ src/
│  ├─ app/
│  │  ├─ page.tsx             # 지도 (주제 선택, 토글, 필터)
│  │  ├─ feed/                # 소식 피드 (①)
│  │  ├─ topics/              # 구독 목록·등록·실행 상태
│  │  └─ api/
│  │     ├─ ingest/route.ts            # CEO → 검수·요약 결과 저장
│  │     ├─ ingest/relations/route.ts  # Summarizer → 관계 해석 저장 (②)
│  │     ├─ graph/route.ts             # Graph JSON
│  │     ├─ papers/[id]/route.ts       # 상세, 읽음 표시
│  │     ├─ topics/…                   # 구독 등록, "지금 실행"
│  │     ├─ runs/[id]/route.ts         # 진행 상태
│  │     ├─ events/route.ts            # 소식 피드
│  │     └─ lookup/route.ts            # 에이전트용 S2 인용수 조회 (B 기준 근거)
│  ├─ components/             # GraphView(Cytoscape), PaperPanel, Feed, RunProgress
│  ├─ lib/
│  │  ├─ db/                  # Drizzle 스키마·마이그레이션
│  │  ├─ sources/             # s2.ts, arxiv.ts, dblp.ts, openreview.ts
│  │  ├─ paperclip.ts         # 티켓 생성·조회 클라이언트
│  │  ├─ graph.ts             # DB → Graph JSON
│  │  └─ ingest-schema.ts     # zod 스키마 (에이전트 계약)
│  └─ worker/
│     ├─ index.ts             # node-cron 진입점
│     ├─ enrich.ts            # 새 논문 S2 보강 + 엣지 생성
│     ├─ watcher.ts           # ① 억셉·인용·버전·새 엣지 감지
│     └─ run-status.ts        # Paperclip 진행 상태 폴링
├─ scripts/                   # seed.ts, snapshot-demo.ts
├─ data/                      # paper-map.db, demo.db (git 제외)
└─ tests/                     # vitest
```

실행: `pnpm dev` 하나로 Next.js와 worker를 같이 띄움 (concurrently).

## 2. 주차별 작업

### 13주차 — 기반 + 데이터 파이프라인 (UI 없이 끝까지)

**확인 작업 (각 반나절 이내, 결과를 `docs/spikes.md`에 기록)**
- [ ] Paperclip API: 목표 티켓 생성, 하위 티켓·담당자·상태 조회, 실행 기록 조회, 세션 초기화 가능 여부 → §3.3 단계 매핑 확정
- [ ] 에이전트에서 `curl localhost:3000` 호출 가능 여부 (테스트 티켓 1개)
- [ ] Semantic Scholar: arXiv ID 조회, 참고문헌의 인용 문장·인용 의도, venue 필드, batch 조회
- [ ] 억셉 감지 정확도: 이미 억셉된 논문 5편·프리프린트 5편으로 S2 venue / DBLP / OpenReview가 각각 맞히는지

**구현**
- [ ] Next.js + TS + Tailwind + Drizzle 프로젝트 생성, 스키마·마이그레이션 (기획서 6장 테이블 전부. ②용 컬럼도 지금 만들어 둠)
- [ ] `ingest-schema.ts` + `POST /api/ingest`: 검증 → 논문 upsert(arXiv ID 기준) → 판정 이력 추가 → 보강 대기열 등록. 토큰 헤더로 보호
- [ ] `sources/s2.ts` + `worker/enrich.ts`: 메타·인용수·참고문헌 → DB 안 논문끼리 인용 엣지 (인용 문장·의도 저장)
- [ ] `scripts/seed.ts`: 기존 3편 투입
- [ ] `GET /api/graph`
- [ ] 테스트: zod 검증(정상·오류), Graph JSON 변환, upsert 중복 방지

**완료 기준**: 시드 3편 + S2 보강 후 `/api/graph`가 노드 3개와 S2 기반 엣지를 반환

### 14주차 — 지도 화면 + 실제 에이전트 연결

**화면**
- [ ] GraphView: Cytoscape + dagre(왼→오), 색 = 분야, 크기 = log(인용수), 테두리 = 선정 근거, 줌·클릭
- [ ] PaperPanel: 3줄 요약, figure, 학회·억셉 상태·근거 링크, 인용수(출처·확인일), 코드, 검수표 행, 판정 이력, 티켓 번호, 읽음 토글
- [ ] 반려·순위 외 토글(회색 노드), 분야 필터

**에이전트**
- [ ] `agents/v2/` 작성 (기획서 7장): CEO 주제 일반화 + 웹 저장 + 재검수 절차, Digger 인용 조사 제거, Summarizer 방법론 카드 추가
- [ ] Paperclip에 반영하고, 노션 도구 권한 제거
- [ ] OPSD를 v2로 1회 실행 → ingest 성공 확인

**완료 기준**: 실제 실행 결과(반려 후보 포함)가 지도에 보이고, 노드 클릭 시 상세가 표시됨

### 15주차 — 구독 · 진행 상태 · ① Watcher

**구독·상태**
- [ ] 주제 등록 폼 → 목표 티켓 본문 템플릿 생성 → Paperclip 티켓 생성
- [ ] "지금 실행" 버튼 + 주 N회 상한 (구독·재검수·관계 해석 실행 모두 집계)
- [ ] `worker/run-status.ts`: 진행 상태 폴링 → RunProgress 단계 표시

**① Watcher (§3.4 규칙)**
- [ ] `sources/arxiv.ts`, `dblp.ts`, `openreview.ts` (13주차 확인 결과로 쓸 소스 확정)
- [ ] `worker/watcher.ts` 매일 1회: 감지 → events 기록 → 판정이 바뀔 수 있는 건은 묶어서 재검수 티켓 1개
- [ ] 재검수 결과 ingest → 판정 이력·노드 테두리 갱신, "억셉 확인" 이벤트
- [ ] 소식 피드 화면 (읽음 표시 논문 상단 강조)

**완료 기준**: 새 주제 1개가 끝까지 돌아 지도에 반영 + 실제로 억셉된 논문 1건을 Watcher가 감지 → CEO 재검수 → 근거 A 반영

### 16주차 — ②(가능하면) + 데모 준비

**② 관계 해석** (Should — 시간 부족 시 대체안으로 마감)
- [ ] 보강 후 새 엣지가 생기면 Summarizer에게 관계 해석 티켓 (인용 문장 + 양쪽 초록 전달)
- [ ] `POST /api/ingest/relations` → 엣지 라벨·설명, 엣지 클릭 패널
- [ ] 방법론 카드 패널 (데이터는 14주차부터 쌓여 있음)
- 대체안: S2 인용 의도 + 인용 문장만 엣지 패널에 표시

**데모**
- [ ] 데모 데이터: 주제 2~3개, 노드 15개 이상
- [ ] `scripts/snapshot-demo.ts`: `data/demo.db` 고정 + `DEMO_MODE=1`이면 스냅샷 사용, 진행 표시는 실제 실행 기록을 빠르게 재생
- [ ] ① 시연용: 실제로 억셉된 논문을 프리프린트 상태로 둔 스냅샷에서 Watcher를 라이브로 돌려 감지 (실제 데이터 기반)
- [ ] 리허설 2회 + 장애 대비 녹화본

**완료 기준**: 3분 시나리오 무정지 2회

## 3. 인터페이스 정의

### 3.1 에이전트 → 웹 저장 (`POST /api/ingest`)

CEO가 실행 1회당 1번, **모든 후보**를 보낸다. 헤더 `X-Ingest-Token`.

```json
{
  "topic": "opsd",
  "paperclipIssue": "DPO-42",
  "kind": "review",
  "candidates": [
    {
      "arxivId": "2601.18734",
      "title": "Self-Distilled Reasoner ...",
      "field": "LLM",
      "verdict": "approved",
      "criteria": {
        "A": { "met": true,  "venue": "ICLR 2026", "evidence": "https://openreview.net/forum?id=..." },
        "B": { "met": true,  "evidence": "https://www.semanticscholar.org/paper/..." },
        "C": { "met": false, "evidence": null }
      },
      "score": 5,
      "reason": "A, B 충족",
      "codeUrl": "https://github.com/...",
      "affiliations": ["..."],
      "summary": { "problem": "...", "method": "...", "result": "..." },
      "figure": { "url": "https://arxiv.org/html/2601.18734/x1.png", "caption": "Figure 1: ..." },
      "methodCard": { "teacherInput": "...", "studentInput": "...", "sampling": "on-policy", "loss": "...", "domain": "LLM 추론" }
    }
  ]
}
```

- `verdict`: `approved` | `rejected` | `ranked_out` | `out_of_scope`. 승인이 아니면 `summary`·`figure`·`methodCard` 생략
- `kind: "rereview"`면 바뀐 기준만 보냄 → 판정 이력에 추가
- 검증 실패 시 400 + 어떤 필드가 왜 틀렸는지 반환 → CEO가 고쳐서 재전송 (지시문에 명시)

### 3.2 Graph JSON (`GET /api/graph?topic=&rejected=&edges=cites,similar`)

```json
{
  "nodes": [{ "id": "2601.18734", "title": "...", "field": "LLM", "date": "2026-01",
              "citations": 561, "citationSource": "S2", "basis": ["A","B"],
              "venueStatus": "accepted", "verdict": "approved", "topics": ["opsd"],
              "read": true, "external": false }],
  "edges": [{ "source": "2608.05131", "target": "2601.18734", "type": "cites",
              "intent": "methodology", "label": "extends", "note": "..." }]
}
```

### 3.3 진행 단계 매핑 (13주차 확인 후 확정)

| 단계 | 판단 기준 (초안) |
|---|---|
| 대기 | 목표 티켓 생성, 하위 티켓 없음 |
| 수집 | Digger 하위 티켓 진행 중 |
| 검수 | Digger 티켓 in_review/done, Summarizer 티켓 아직 없음 |
| 요약 | Summarizer 티켓 진행 중 |
| 저장 | 해당 티켓 번호로 ingest 수신 |
| 완료 / 실패 | 목표 티켓 done / 실행 오류·시간 초과 |

### 3.4 ① Watcher 규칙

| 감지 | 소스 | 조치 | 에이전트 사용 |
|---|---|---|---|
| 억셉 후보 | S2 venue 변화, DBLP 제목 매칭, OpenReview venue | 소식 "억셉 후보" + 재검수 티켓(A 기준만, 공식 링크 확인) → 확인되면 "억셉 확인" | 재검수만 |
| 인용 기준 통과 | 반려·순위 외 논문의 S2 인용수 15회 이상 | 재검수 티켓(B 기준) | 재검수만 |
| 새 버전 | arXiv API 버전 증가 | 소식만 | 없음 |
| 새 인용 연결 | DB 안 논문 사이의 새 인용 | 엣지 추가 (+② 관계 해석 대기열) | ②에서만 |

- 매일 1회 실행. 재검수 대상이 여러 편이면 티켓 1개로 묶음, 실행 상한에 포함
- 호출 간격: S2 초당 1회(키 기준, batch 조회 활용), arXiv 요청 간 3초

## 4. 리스크와 대응

| 리스크 | 대응 |
|---|---|
| 에이전트가 localhost를 못 부름 | 대체안: CEO가 최종 리포트 댓글에 JSON 블록 → worker가 Paperclip API로 읽어 저장 |
| 에이전트 JSON 형식 오류 | zod 오류 메시지로 재전송 유도, 성공 응답 받은 뒤에만 done |
| 최신 프리프린트의 S2 참고문헌 누락·지연 | 엣지 없음으로 두고 Watcher가 매일 다시 시도 |
| 억셉 감지 오탐 | 코드는 "후보"까지만, 확정은 CEO가 공식 링크로 확인 |
| Codex 사용량 한도 | 후보 8편, 인용 조사 이관, 재검수 묶음, 주 N회 상한 |
| 실행 10~20분 · 시연 중 장애 | 데모 모드(스냅샷 + 진행 재생) + 녹화본 |
| 15주차 과부하 | ① 중 "새 버전"·"새 인용 연결"은 16주차로 밀 수 있음. 억셉 감지 → 재검수가 핵심 |

## 5. MVP 이후 추가분 (2026-12-01)

원칙은 그대로 "사실은 코드가, 판단은 에이전트가". 둘 다 버튼으로 시작하고, `AUTO_DISPATCH=1`일 때만 자동.

### ④ 코드 저장소 감사 — Paper Digger
- **코드(사실)**: worker가 1분마다 승인 논문 GitHub 저장소를 2개씩 조회해 별 수, 최근 커밋, 라이선스, 보관 여부, 학습 스크립트 후보, README의 "coming soon" 문구, 가중치 링크를 `repo_audits.facts`에 저장 (7일마다 갱신, 키 없이 시간당 60회).
- **에이전트(판단)**: `[코드 감사]` 티켓. 커밋 SHA에 고정된 저장소를 읽고 방법 카드의 핵심 요소 3~6개를 파일·줄 범위에 연결, 학습 코드 유무, 공개 상태(`complete / partial / inference_only / empty`), 공개 가중치, 재현할 때 걸리는 점.
- **저장 검증**: `POST /api/ingest/audits`가 각 파일·줄을 커밋 고정 raw 파일로 다시 열어 줄 수를 확인. 없는 파일이나 범위 밖 줄이면 400 → Digger가 고쳐 재전송.
- **화면**: 논문 상세 "코드" 섹션. 감사 전에는 사실 + "코드 분석 요청" 버튼, 감사 후에는 상태 배지·요소별 커밋 고정 라인 링크·가중치.

### ⑤ 지도 해설·연구 갭 + 방법론 유사 묶음 — Paper Summarizer
- **코드**: 주제의 승인 논문, 방법 카드, 인용 관계(라벨 포함), 이전 갭 제목을 모아 `[지도 해설]` 티켓으로 보냄. 승인 2편 이상일 때만.
- **에이전트**: ① 방법 묶음(분야가 아니라 방법 카드 축 기준, 승인 논문을 빠짐없이 한 묶음에만) ② 흐름 해설 3~5문장 ③ 연구 갭 후보 0~3개: 지도 안 논문 2편 이상의 요소 조합만, 검색어 2개 이상으로 직접 찾아보고 가장 가까운 선행연구와 차이를 적음. 이미 있는 조합이면 버림.
- **저장 검증**: `POST /api/ingest/insights`가 묶음이 승인 논문을 정확히 한 번씩 덮는지, 갭 조합 논문이 지도 안에 있는지, 선행연구 arXiv ID가 실제로 있는지 확인.
- **화면**: 지도 위 반투명 묶음 영역 + 이름(툴바 "방법 묶음"으로 켜고 끔, 같은 묶음끼리 가깝게 배치), 툴바 "지도 해설" → 오른쪽 패널(흐름 / 방법 묶음 / 연구 갭 후보), 소식에 "지도 해설" 항목, 논문 상세 "방법 묶음" 줄.
- **자동**: worker가 매주 월 09:30(`INSIGHT_CRON`)에 해설 이후 새 승인 논문이 생긴 주제만 티켓 생성 (`AUTO_DISPATCH=1`일 때).

### 매일 자동 실행 + 로그인 시 자동 시작
- `npm run autostart:install`이 macOS LaunchAgent 두 개(`com.papermap.web`, `com.papermap.worker`)를 등록한다. 로그인하면 켜지고, 죽으면 다시 켜진다. 로그는 `~/Library/Logs/paper-map/`. 해제는 `npm run autostart:uninstall`.
- worker는 cron 시각 대신 1분마다 "오늘(이 컴퓨터 날짜) 아직 안 돌았나"를 본다. 안 돌았고 Paperclip이 응답하면 Watcher + 주제마다 새 논문 찾기(`DAILY_SEARCH=1`)를 한 번 실행하고 `settings.daily:last_date`에 날짜를 적는다. 노트북이 꺼져 있거나 잠들어 있다가 켜져도 그때 한 번, 같은 날 다시 켜도 다시 안 돈다.
- 매일 실행 티켓(`[매일]`)은 지난 실행 이후 arXiv에 새로 올라온 논문만 보고, 이미 지도에 있는 논문 목록을 같이 보낸다. 새 후보가 없으면 Digger·CEO 모두 "새 논문 없음"으로 끝내고, 웹은 이를 저장 없는 정상 완료로 처리한다.
- 주간 지도 해설도 같은 방식(ISO 주마다 한 번, `AUTO_DISPATCH=1`일 때만).

## 6. 남은 백로그

③ 교차 검수, ⑥ 사용자 피드백 반영, 외부 알림.
