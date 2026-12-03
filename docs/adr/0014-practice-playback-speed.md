# ADR 0014 · 반주 음높이를 유지하며 연습 속도를 바꾼다

기타리스트가 느린 반주에서도 같은 운지를 쓰려면 곡의 음높이가 유지되어야 한다. 버퍼 소스의 재생률만 바꾸면 음높이도 함께 바뀐다. HTML 미디어 요소는 브라우저의 음높이 보정을 제공하지만 현재 파형과 동일한 버퍼의 A–B 경계에서 반복할 때 별도의 탐색·동기화가 필요하다. 곡 전체를 배속마다 미리 변환하는 방식은 속도를 바꿀 때마다 새 버퍼를 기다려야 한다. [Web Audio 버퍼 소스](https://www.w3.org/TR/webaudio/#AudioBufferSourceNode) · [HTML 미디어 재생](https://html.spec.whatwg.org/multipage/media.html#dom-media-preservespitch)

1배속은 기존 오디오 경로를 사용한다. 다른 속도를 처음 선택할 때 엔진이 AudioWorklet에 디코딩된 채널을 복사한다. 워크릿은 SoundTouchJS 2.1.1의 `Stretch`로 재생에 필요한 분량을 만들어 반주 게인에 보낸다. 이때 버퍼 소스는 오디오 시계에 맞춰 현재 위치와 자연 종료를 추적한다. 반복은 원곡의 프레임 경계에서 입력을 되감아 처리한다. 탐색·배속 변경·구간 변경 시 처리기에 남은 표본을 비우고 새 위치부터 읽는다. [Stretch 구현](https://github.com/cutterbl/SoundTouchJS/blob/master/packages/core/src/Stretch.ts) · [의존성과 라이선스](../dependencies-and-licenses.md)

현재 곡의 PCM 사본과 채널 쌍별 처리 버퍼를 추가로 사용한다. 속도를 바꿀 때 같은 사본을 재사용하고 곡 교체·반주 해제·엔진 중지 때 해제한다. 워크릿 등록 실패는 현재 재생을 보존하며 같은 속도를 재시도할 수 있다. DSP 처리 중 오류가 나면 원래 속도로 돌아간다.

검증 기준은 실제 브라우저 출력의 음높이와 반복 주기, 배속 전환 시 위치 연속성, A–B 경계, 일시정지·재개·자연 종료·재시도와 프로덕션 번들에서의 워크릿 로딩이다. 장시간 청취와 실기기 부하는 별도로 확인한다.
