# 오디오 엔진

## 기본 신호 경로

```text
FileInput / LiveInput / TestSignalInput
  → 소스 레벨 → 입력 Analyser
  → Input Gain → Noise Gate → Compressor → Overdrive → Distortion → NAM → Cabinet IR
  → 3-band EQ → Chorus → Tremolo → Delay → Reverb
  → Master·Mute → 출력 보호 → 출력 Analyser → 출력 장치
```

합성 기타도 TestSignalInput을 이용한다. 전체 Dry 경로는 첫 이펙터 앞에서 분기하고 Master 직전에 합류한다. Dry와 Wet에 같은 소스 레벨·Master·보호단을 적용한다. 개별 바이패스는 병렬 경로의 두 게인을 8 ms에 걸쳐 반대로 램핑한다. 코러스·딜레이·리버브는 동일한 구조로 드라이/처리 비율을 제어한다.

Input Gain과 Master 사이의 열한 슬롯은 프리셋의 `order` 순서로 연결한다. 실행 중에는 Wet 게인을 8 ms 동안 내리고 오디오 시계의 종료 이벤트에서 슬롯 사이의 연결을 교체한 뒤 8 ms 동안 올린다. 이벤트를 기다리는 동안 들어온 순서 편집은 마지막 값으로 합친다. 오프라인 엔진과 새로 시작한 엔진은 처음부터 선택한 순서로 연결한다. [ADR 0004](../adr/0004-editable-signal-chain.md)

## 수명과 전환

Practice Room 반주는 별도 FileInput에서 반주 게인을 거쳐 Master 입력에 합류한다. 라이브 모니터 스위치는 기타 체인의 출력 게인에 적용한다. 반주도 같은 Master·Mute, 출력 보호단과 미터를 통과한다. 반복 시작과 끝은 버퍼 소스의 오디오 시계에서 처리한다. [ADR 0010](../adr/0010-practice-backing.md)

현재 반주의 원본 File 참조는 교체·해제·엔진 중지 시 놓는다. 사용자가 곡 목록에 저장한 사본은 IndexedDB에 남는다. 목록에서 다시 열면 저장소 읽기부터 디코딩 완료까지 같은 요청 번호를 사용하며, 새 반주가 준비된 뒤 재생 소스를 교체한다. [연습 곡 저장 방식](../adr/0013-practice-song-library.md)

반주가 1배속일 때는 버퍼 소스가 반주 게인에 직접 연결된다. 다른 속도에서는 SoundTouchJS를 사용하는 AudioWorklet이 같은 게인으로 원래 음높이의 반주를 출력한다. 파형·A–B·탐색은 원곡의 초 단위를 공유한다. [배속 재생](../adr/0014-practice-playback-speed.md)

메트로놈도 독립 게인으로 Master에 연결된다. 기타 튜너는 사용자가 켰을 때만 소스 레벨 뒤에서 연주 입력을 읽는다. 반주와 클릭은 이 분석기로 들어가지 않는다. [연습 도구의 오디오 경로](../adr/0011-practice-click-and-tuner.md)

기본 소스 선택·노브 편집에는 장치 접근이 필요 없다. 시작 시점에 컨텍스트, 그래프와 입력을 만든다. 소스에는 공통 `disconnect()`가 있다. 파일은 pause에서 위치를 보존하고 재생할 때 새 AudioBufferSourceNode를 만든다. 자연 종료는 재생 끝 위치를 기록한다.

라이브 입력은 권한을 명시적으로 요청한다. 늦게 도착한 스트림은 요청 번호를 비교한 뒤 모든 트랙을 중지한다. 장치 종료 시 연결·모니터링을 해제한다. 종료와 NAM의 비동기 로딩은 직렬화하며, 컨텍스트 세대와 파일 요청 번호로 늦은 디코딩 결과를 걸러낸다. 종료할 때 리스너, 스트림, 노드와 컨텍스트를 정리한다. 같은 탭에서 다시 재생할 수 있도록 선택된 파일과 IR의 디코딩 버퍼만 보관한다. 파일 해제로 버퍼를 놓을 수 있다.

## 생성·분석·렌더

기본 테스트 루프는 2초, Sweep은 기준 주파수에서 최대 18 kHz 또는 나이퀴스트의 90%까지 상승한다. Impulse는 루프 첫 샘플에 한 번 발생한다. Karplus–Strong은 시드가 고정된 노이즈로 지연선을 여기하고 반초마다 다시 튕긴다.

실시간 미터는 2048 샘플 분석 창에서 최대 20 Hz로 Peak와 RMS를 읽는다. 스펙트럼은 동일 Analyser의 주파수 빈을 표시한다. 분석기는 브라우저가 혼합한 채널을 보여준다. 순간적인 모든 피크를 포착하는 전용 멀티채널 true-peak 계측기는 후속 과제다.

오프라인 렌더는 현재 엔진 샘플레이트의 OfflineAudioContext에 같은 DspGraph를 생성한다. 초기값은 램핑 없이 지정하고 Chorus·IR·Delay·Reverb의 꼬리를 포함한다. 실시간 청취용 Mute는 파일 생성에 적용하지 않는다. 출력 진폭과 렌더 메모리 한도는 [DSP 사양](../audio/dsp-effects.md)을 따른다.
