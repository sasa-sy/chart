# s.candle

**s.candle**은 오픈소스 차트 앱 [Kandle](https://github.com/Kernel-Hunter/kandle)을 베이스로 드로잉 도구, 국내 주식 시세, 기기 간 동기화, 텔레그램 알림 등을 추가해 개선·보완한 개인용 버전입니다.

## Kandle에 대하여

[Kandle](https://github.com/Kernel-Hunter/kandle)은 [Karim Masmoudi(Kernel-Hunter)](https://github.com/Kernel-Hunter)가 만든 무료 오픈소스 차트 앱입니다. 설치나 계정 없이 브라우저에서 코인·주식·외환 차트를 볼 수 있습니다.

원본은 다음 기능을 제공하며, s.candle은 v0.11.0을 베이스로 합니다.

- 기본 드로잉 도구와 지표 36종
- 지표·전략 스크립트와 백테스트
- 종목 비교, 알림, 봉 리플레이, 분할 화면
- 공유 링크와 임베드
- AI 에이전트 연결(MCP)

원본 앱은 [kernel-hunter.github.io/kandle](https://kernel-hunter.github.io/kandle/)에서 바로 사용할 수 있습니다. 스크립트 문법 등 공통 기능의 설명은 [Kandle v0.11.0 README](https://github.com/Kernel-Hunter/kandle/blob/v0.11.0/README.md)에 있습니다.

## s.candle에서 추가·개선한 기능

| 분류 | 추가·개선한 내용 |
| --- | --- |
| 드로잉 도구 | 엘리어트 파동 5종(파동 비율·규칙 위반 표시), XABCD·사이퍼 등 차트 패턴, 헤드 앤 숄더, 추세 기반 피보나치 확장, 매수·매도 포지션, 브러시·경로·곡선 |
| 드로잉 관리 | 오브젝트 트리(폴더·잠금·순서), 여러 개 선택, 복사·붙여넣기, 실행 취소, 템플릿, 지표 선 스냅 |
| 차트 | 렌코·라인 브레이크·카기·포인트 앤 피겨, 3분~12달 봉과 직접 만드는 기간, 수식(스프레드) 차트, 로그 스케일 보정, 캔버스 색 설정 |
| 분석 (베타) | 캔들 패턴 인식, 자동 피보나치 되돌림, 오토 차트 패턴, 시간 가격 기회(TPO) |
| 시세 데이터 | 한국투자증권(국내·미국 주식, 지수, 환율), Bitstamp, 바이비트 무기한 선물, CSV 이어 붙이기 |
| 관심종목·노트 | 섹션과 색깔 깃발, 모아보기, 종목별 메모와 사진 노트 |
| 동기화·백업 | PC와 휴대폰 간 클라우드 동기화, 변경 이력 되돌리기, 파일 백업 |
| 알림 | 다중 조건, 앱을 닫아도 오는 텔레그램 알림(지표 조건 제외) |
| 화면 | 한글 화면, 휴대폰 전용 배치, 홈 화면 앱(PWA) |

## 이용 안내

개인 사용을 위해 만든 수정판이며, 원본 Kandle과는 별개로 관리됩니다. 배포용 보안·안정성을 보증하지 않습니다.

## 라이선스와 출처

[MIT 라이선스](LICENSE)를 따릅니다. 원저작권은 Karim Masmoudi에게 있으며, 저작권 표시와 라이선스 전문은 [LICENSE](LICENSE)에 있습니다.

차트 엔진은 [KLineChart](https://github.com/klinecharts/KLineChart)(Apache-2.0), 스크립트 편집기는 [CodeMirror](https://codemirror.net)(MIT)를 사용합니다. 각 고지는 [`public/third-party-notices.txt`](public/third-party-notices.txt)에 있습니다.
