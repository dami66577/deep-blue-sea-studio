# 검푸른바다 | DEEP BLUE SEA STUDIO

1인 인디 게임 스튜디오 **검푸른바다(Deep Blue Sea Studio)**의 공식 반응형 포트폴리오 사이트입니다.  
별도 서버나 유지비 없이 GitHub Pages로 운영되며, 사이트 안에 내장된 **관리 모드**에서 직접 게임을 추가·수정·발행할 수 있습니다.

## 직접 게임 추가 / 수정하는 방법

### 방법 1. 웹사이트에서 바로 관리 (추천)
1. 사이트 우측 상단 **`관리`** 버튼(또는 하단 **`사이트 관리`**)을 클릭합니다.
2. **게임 목록** 탭에서 `+ 새 게임 추가` 또는 기존 게임의 `편집`을 눌러 내용을 수정합니다.
   - `서비스 중인 웹게임` / `제작 중인 게임` 분류를 자유롭게 바꿀 수 있습니다.
   - 대표 이미지가 있으면 URL을 넣거나 이미지 파일을 직접 첨부할 수 있습니다(없어도 깔끔하게 표시됩니다).
3. **스튜디오 정보** 탭에서 상호·대표자명·사업자등록번호·이메일 등을 언제든 수정할 수 있습니다.
4. **저장 · 발행** 탭에서:
   - **GitHub 원클릭 발행**: GitHub Fine-grained Personal Access Token(`deep-blue-sea-studio` 저장소의 `Contents: Read and write` 권한)을 입력하고 **`GitHub에 바로 저장 & 배포`**를 누르면 약 1분 뒤 사이트에 자동 반영됩니다.
   - **토큰 없이 수동 반영**: `JSON 복사` 또는 `portfolio.json 다운로드` 후 GitHub의 `data/portfolio.json`에 붙여넣고 커밋하면 바로 반영됩니다.

### 방법 2. GitHub에서 `data/portfolio.json` 직접 수정
- GitHub 웹에서 `data/portfolio.json` 파일을 열어 연필 아이콘(Edit)으로 바로 수정하고 커밋해도 즉시 반영됩니다.

## 구조

```
├── index.html          # 메인 포트폴리오 및 내장 관리 UI
├── css/style.css       # 미니멀 반응형 디자인 시스템
├── js/app.js           # 렌더링, 상세 모달, 관리 모드 및 GitHub 발행 로직
├── data/portfolio.json # 스튜디오 정보 및 게임 목록 데이터
├── assets/logo/        # 검푸른바다 공식 로고 세트
└── favicon.ico         # 파비콘
```
