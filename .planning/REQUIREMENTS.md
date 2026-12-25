# Requirements: Avatar

**Defined:** 2026-09-01
**Core Value:** Płynna rozmowa głosowa z realistycznym awatarem — usta idealnie zsynchronizowane z mową, naturalne przerwania bez zamrożonej miny.

> Źródło prawdy technicznej: `docs/0-roadmap-poc-mvp.md` (kryteria akceptacji etapów) oraz `docs/1-6`. Każde wymaganie nawiązuje do konkretnych sekcji dokumentacji.

## v1 Requirements

### Konwersacja (CONV)

- [x] **CONV-01**: Użytkownik może rozmawiać z awatarem głosem w czasie rzeczywistym — mikrofon → ElevenAgents (STT+LLM+TTS+turn-taking) → odpowiedź słowna (docs/2, Tryb A)
- [x] **CONV-02**: Start odpowiedzi audio < 1,5 s od zakończenia wypowiedzi użytkownika (mierzalne: `user_transcript` → pierwszy event `audio`; docs/0)
- [x] **CONV-03**: Użytkownik może przerwać wypowiedź awatara w dowolnym momencie — serwer wykrywa mowę, klient obsługuje event `interruption` (docs/4)
- [x] **CONV-04**: Po przerwaniu: audio zamiera < 50 ms, twarz w stanie neutralnym < 300 ms, zero "uwięzionych" chunków (epoch; docs/4)
- [x] **CONV-05**: Rozmowa 10 min bez wycieków pamięci (sprzątanie `AudioBufferSourceNode` w `onended`), bez trzasków między chunkami (PCM gapless + prebuffer; docs/4)

### Lip-Sync (LIPS)

- [x] **LIPS-01**: Usta zsynchronizowane z mową EN — brak wyraźnego dryfu w wypowiedzi 30 s (alignment → scheduler wizemów na osi `AudioContext.currentTime`; docs/3, docs/4)
- [x] **LIPS-02**: Spółgłoski wargowe M/B/P domykają wargi w momencie dźwięku (`mouthClose: 1.0` z priorytetem; docs/3) — test kontrolny PoC
- [x] **LIPS-03**: Koartykulacja: płynne przejścia między wizemami (blend-in/hold/blend-out, additive blending, damping niezależny od FPS, wygaszanie do zera; docs/3)
- [x] **LIPS-04**: Lip-sync PL: dwuznaki (sz, cz, rz, ch, dź, dż, th-like), nosówki ą/ę oraz heurystyka C (moduł PL tabeli mapowań; docs/3)

### v1.1 — Naprawa lip-syncu EN (Faza 7)

Diagnoza (2026-09-02): mowa EN wizualnie płaska — trzy nałożone przyczyny: (a) podwójna attenuacja amplitud w schedulerze, (b) lambda wygładzania za wolna dla spółgłosek, (c) mapowanie liter (nie fonemów) bez G2P dla angielskiej ortografii. Szczegóły: `.planning/phases/07-fonemowy-lip-sync-en/07-CONTEXT.md`.

- [x] **LIPS-05**: Fonemowa interpretacja EN: warstwa G2P (leksykon CMUdict + reguły dla słów spoza leksykonu/OOV) między alignmentem znaków a wizemami — litery nieme nie generują ruchów ust; timing słów pochodzi z alignmentu ElevenLabs; degradacja do ścieżki char gdy G2P niedostępny
- [x] **LIPS-06**: Wyrazistość amplitud: wartości wizem z tabeli są efektywne (jedno mnożenie × scale profilu, default 1.0) — M/B/P osiąga widoczne pełne domknięcie (efektywny mouthClose ≥ 0.85); lambda wygładzania per grupa mięśni (domknięcie ~1.7×, żuchwa ~1.55×, okrągłe ~1.0×, smile ~0.45×)
- [x] **LIPS-07**: Diagnostyka źródła alignmentu: telemetria + HUD dev pokazuje per chunk źródło (ElevenLabs vs fallback); fallback akustyczny jaw-only (tylko `jawOpen` ∝ energia RMS, bez fałszywych samogłosek)

### Awatar / Render (AVAT)

- [x] **AVAT-01**: Model MetaPerson `.glb` renderuje się w Three.js z walidacją fail-fast: brakujące blendshape'y ARKit → czytelny błąd + lista braków (docs/1)
- [x] **AVAT-02**: 60 FPS @ 1080p na GPU klasy GTX 1060 / Apple M1 podczas aktywnej mowy (docs/0, docs/5)
- [x] **AVAT-03**: Model < 25 MB; pierwszy render < 5 s @ 20 Mbps (docs/0, docs/1)
- [x] **AVAT-04**: Skóra bez efektu plastiku w PoC: `MeshPhysicalMaterial` + sheen/clearcoat + oświetlenie 3-point + environment + ACES (docs/5, etap 1)
- [x] **AVAT-05**: SSS pre-integrated na uszach/nosie/wargach w MVP: `onBeforeCompile` (wrap diffuse + translucency term + maska grubości), A/B zrzuty referencyjne (docs/5, etap 2)
- [x] **AVAT-06**: Ożywienie: proceduralne mruganie, sakkady oczu, mikroruchy głowy (szum Perlina), idle sway (docs/6)

### Twardość / Produkt (ROB)

- [x] **ROB-01**: Reconnect WSS z backoffem + obsługa błędów: brak mikrofonu, brak WebGL, restart rozmowy bez przeładowania strony (docs/2, docs/4)
- [x] **ROB-02**: Telemetria dev: TTFB odpowiedzi, drift lip-syncu (log różnic czasów), FPS counter (docs/0)
- [ ] **ROB-03**: Agent prywatny przez signed URL z backendu — `xi-api-key` niewidoczny w sieci przeglądarki (MVP; docs/2)
- [ ] **ROB-04**: Konfiguracja agenta as code (ElevenLabs CLI, wersjonowana w repo) — zmiany promptu przez PR (MVP; docs/2). Partly done (27-04): the settings that the page needs are in `agent_configs/` and are compared with the code; prompt, voice and model are not versioned, and nothing was pushed to the agent
- [ ] **ROB-05**: Emocje sterowane agentem: client tool `set_emotion` → baza emocjonalna blendshape'ów nakładana pod wizemy mowy, wolniejszy damping (MVP; docs/6)
- [x] **ROB-06**: UI: przycisk Talk (unlock AudioContext), mute mikrofonu, wskaźnik stanu (listening/speaking), transkrypcja live (MVP; docs/2)

## v2 Requirements

### Rozszerzenia mowy i realizmu (Faza 2)

- **EXP-01**: Własny pipeline mózgu (Tryb B: Speech Engine / Multi-Context WS / Pipecat; docs/2, docs/6)
- **EXP-02**: Gestykulacja ciała z animacjami Mixamo (crossfade `AnimationMixer`; docs/1, docs/6)
- **EXP-03**: Lip-sync akustyczny (Rhubarb WASM / MFCC) dla języków bez fonetycznego zapisu (docs/3, docs/6)
- **EXP-04**: Alternatywny renderer: MetaHuman + Unreal Pixel Streaming lub HeyGen LiveAvatar (macierz docs/1, docs/6)
- **EXP-05**: Dodatkowe moduły językowe (tabela znak→wizem per język; docs/6)

### v2.1 — Zunifikowana animacja + NVIDIA Audio2Face (Fazy 8–10)

Decyzja kierunkowa (2026-09, potwierdzona po review-unifikacji 2026-09-02): zachowujemy LIVE wizemy jako domyślny, real-time tor; dodajemy **neuronowy tor A2F-3D** (SDK MIT, offline/batch dla tur EN) pod wspólnym interfejsem animacji i wspólnym barge-in (epoka). Smoothing/koartykulacja per-źródło; wspólne: state machine, epoka, safety rigu. Emocje: A2E prowadzi mimikę w turach A2F; EmotionLayer pozostaje bazą IDLE i toru wizemowego. Lokalnie na RTX 3090 → dopiero potem Cloud Run **tylko w modelu scale-to-zero** (płacimy wyłącznie za przetworzenie). Szczegóły: `docs/7-audio2face-cloudrun.md`, `.planning/phases/08-*/08-CONTEXT.md`.

- [x] **UNA-01**: FaceController ma dwa tryby animacji (`viseme` / `frames` — wartości bezwzględne z ramek) przełączalne w runtime (per-tura z odroczeniem na granicę); wspólna epoka barge-in i jedyny właściciel morphów w obu; wspólne safety rigu (clamp, cap mouthClose) (docs/4, docs/7)
- [x] **A2F-01**: Parser/normalizer wyjścia A2F (JSON ramek, ARKit PascalCase 52 shape'y → camelCase przez dekapitalizer parsera) → `FramesClip` (ramki relatywne, meta shapes/carriesEyes/carriesEmotion); nieznane shape'y pomijane + zliczane (docs/7 §5)
- [ ] **A2F-02**: Lokalny Audio2Face-3D SDK (MIT; wagi HF NVIDIA Open Model License) na RTX 3090 + solver blendshape na rigu ARKit-52 z naszego `avatar.glb` + REST wrapper `/predict` (wav → JSON ramek, gzip, bez capu) — docs/a2f-local-setup.md
- [ ] **A2F-03**: E2E offline w aplikacji: audio + ramki zsynchronizowane (playback gapless trybem `frames`), przełącznik A/B `LIVE / A2F` w HUD z degradacją bez dziury (EN-only dla A2F)
- [ ] **A2F-04**: Porównanie jakości na zdaniach kontrolnych EN (docs/en-visemes §6) + barge-in w trybie A2F (stop <50 ms, neutral <300 ms) + rozstrzygnięcie v3.0/v2.3; go/no-go do chmury (09-VERIFICATION.md)
- [ ] **A2F-05**: (MVP cloud, po go/no-go) Wrapper na Cloud Run GPU L4 **wyłącznie scale-to-zero (płacimy tylko za przetworzenie; min-instances=0 bez wyjątków; no-gpu-zonal-redundancy)**, autoryzacja, asynchroniczny front na cold start, alarm budżetowy; przełącznik `A2F (cloud)`; jeśli cold start wymagałby warm instancji → NO-GO (docs/7)

### v1.2 — UI dual-persona i modularny frontend (Faza 11)

Decyzje (2026-09-10): dwie warstwy — `user` (ładna scena + rozmowa + porównywarka algorytmów) i `studio` (schowane narzędzia tweakera, dostęp `?studio=1`/skrót); porównywarka działa na ostatniej turze (to samo audio+alignment; A2F z tym samym PCM); pełny, etapowany refaktor modułowy; realizacja równolegle z Fazą 9 po UAT 08-04. Szczegóły: `.planning/phases/11-*/11-CONTEXT.md`.

- [x] **UI-01**: Dwie warstwy UI: `user` (dock rozmowy, captions, status, segment algorytmu) i `studio` (Animacja, Wizemy, Inspektor, A2F, Sesja, Scena) — dostęp `?studio=1` / skrót / persisted; funkcje deklarują warstwę przez `panel-registry` (`visibleIn`), przeniesienie funkcji między personami = zmiana jednego pola (amended 2026-12-25, audit D-05: compare and the LIVE / A2F switch move to the Studio with plan 22-01; to be confirmed by the owner)
- [x] **UI-02**: Porównywarka algorytmów: segment `LIVE | A2F` + „Porównaj" odtwarzające tę samą wypowiedź w obu torach (to samo audio+alignment; A2F zasilony tym samym PCM), chipsy A/B, opcjonalny tryb blind („który lepszy?"); przełączenie mid-turn bez cięcia twarzy (deferToTurnEnd) (amended 2026-12-25, audit D-05: compare and the LIVE / A2F switch move to the Studio with plan 22-01; to be confirmed by the owner)
- [x] **UI-03**: Scene presets: min. 3 presety tła/oświetlenia/kadru (studio-dark / studio-soft / cinema + sync z motywem jasnym), przełączalne w runtime i wybieralne przez usera; domyślny preset trzyma 60 FPS @ 1080p
- [x] **UI-04**: Modularny frontend: `SettingsStore` (jeden schemat + precedencja defaults → profil tweakera → user), kontrolery w `src/features/`, panele zamiast god-object `hud.ts`, `main.ts` ≤ ~100 linii (composition root `app/container.ts`), markup paneli w modułach
- [x] **UI-05**: Profil tweakera: export/import JSON, blokady ustawień dla usera (niewidoczne/disabled), zero martwych ustawień (`micSensitivity` podpięte albo usunięte)

## v1.1 Requirements — Hardening & Showcase (Fazy 11.1–11.2, INSERTED 2026-11-19)

Źródło: `refactoring.md` (Rewizja, Rewizja 2), `11.1-CONTEXT.md`, `11.2-CONTEXT.md`.

### Hardening (Faza 11.1)

- [x] **HARD-01**: Embed bridge przyjmuje wiadomości wyłącznie od `window.parent` osadzonego widgetu z originu z allowlisty (lub same-origin); `document.referrer` nie wpływa na zaufanie; pusty origin nigdy nie jest zaufany; odpowiedzi idą na origin ostatniej zaufanej wiadomości
- [x] **HARD-02**: Brak zdalnej zmiany agenta (`avatar:set_agent` usunięte); `avatar:say` przycinane do 500 znaków; martwe `theme/autostart/model_url` usunięte
- [x] **HARD-03**: `?allow_any_origin` działa tylko w trybie dev (`import.meta.env.DEV`); poza dev targetOrigin nigdy nie jest `'*'`
- [x] **HARD-04**: agentId ma jedno źródło: URL `?agent_id=` > SettingsStore (`studio.agentId`) > domyślny; nic nie zapisuje `elevenlabs_agent_id`
- [x] **HARD-05**: Każdy `audio:chunk` niesie rzeczywisty sampleRate PCM (demo/say 44100, live wynegocjowany); obsługa `pcm_<rate>`, ostrzeżenie dla `ulaw_*`
- [x] **HARD-06**: Wymiana awatara zwalnia geometrie/materiały/tekstury/szkielety (bez envMap); `avatarInfo` ustawione przed `avatar:loaded`
- [x] **HARD-07**: Porównanie A/B: tor LIVE w trybie viseme, tor A2F w trybie frames, tryb przywracany; `run()` zwraca false przy porażce; pusta tura → błąd z toastem

### Showcase (Faza 11.2)

- [ ] **SHOW-01**: Widz bez agenta i mikrofonu uruchamia mowę awatara przyciskiem „Listen” (nagrany klip TTS + prawdziwy alignment + napisy, ten sam tor lip-sync co live)
- [x] **SHOW-02**: Widoczne, uczciwe stany błędów: odmowa mikrofonu, błąd/wyczerpanie prób WSS, błąd ładowania awatara (loader nie wisi), brak WebGL; `?studio=1` nie utrwala trybu studio
- [x] **SHOW-03**: SSS skóry liczony od key light (uniformy kierunku/koloru w przestrzeni widoku), działa na przodzie twarzy
- [x] **SHOW-04**: Cień key light wycentrowany na głowie (target + frustum ±0,35 m), cienie na wszystkich meshach awatara
- [x] **SHOW-05**: Zegar lip-sync oparty na czasie słyszalnym (kompensacja `outputLatency`/`getOutputTimestamp`); `syncOffsetMs` zredukowany do reszty
- [x] **SHOW-06**: Spółgłoski P/B/M czytelnie domykają usta (jaw≈0 + press + roll, `mouthClose` nisko — ochrona MetaPerson)
- [x] **SHOW-07**: Oczy zachowują mapy normal/roughness z GLB; rogówka bez martwego override; rzęsy/włosy z alphaToCoverage
- [x] **SHOW-08**: Środowisko softbox (PMREM) zamiast RoomEnvironment + adaptacyjny pixelRatio przy spadku FPS
- [x] **SHOW-09**: `public/models/avatar.glb` w repo (licencja po stronie właściciela); postęp ładowania; świeży klon pokazuje prawdziwego awatara
- [ ] **SHOW-10**: Nagranie hero (10–15 s) awatara mówiącego klip demo, gotowe dla README (faza 13)

## v1.1 Requirements — Portfolio Polish (Fazy 12–18)

Milestone v1.1 (2026-11): publiczne repo jako produkt rekruterski — język angielski, README pokazujący projekt z najlepszej strony, architektura udokumentowana i pilnowana testami, dopracowany UI, refaktor mechaniki animacji i lip-syncu na fonemach, oraz CI/licencja/deploy/higiena. Artefakty 12+ po angielsku (decyzja D2 w 12-CONTEXT); archiwa 01–11 zostają po polsku jako zapis historyczny. Każda faza ma własny CONTEXT z dowodami pomiarowymi.

### English-ization (I18N, Faza 12)

- [x] **I18N-01**: Kanoniczne angielskie nazwy plików docs/ — 8 rename'ów przez `git mv` (rename-only commit, historia zachowana, `git log --follow` sięga sprzed rename)
- [x] **I18N-02**: 10/10 plików docs/ przetłumaczone na EN (proza, nagłówki, tabele, komentarze w blokach kodu; struktura i numeracja sekcji zachowana; terminologia wg 12-DRAFT-glossary; polskie dane fonetyczne zostają z glossami)
- [x] **I18N-03**: Integralność linków — każde odwołanie do ścieżki docs w egzekwowanym zakresie resolnowało; archiwa 01–11 wyłączone polityką, resolwowane przez rename-map w `.planning/README.md`
- [ ] **I18N-04**: Stringi UI po angielsku — wszystkie etykiety, przyciski, captions, status pill, aria-labels, toasty, loader/modale, panele, `lang="en"` w index.html; mapa dokładnych zastąpień w 12-05-PLAN
- [ ] **I18N-05**: Stringi deweloperskie po angielsku — console/Error/validate; tokeny techniczne nietknięte (testy zielone)
- [x] **I18N-06**: Komentarze kodu EN w src/, style.css, vite.config.ts, index.html, nie-vendored a2f/; dane funkcjonalne (wizemy PL, keywords, test phrase) nietknięte
- [x] **I18N-07**: Suite testowy EN — wszystkie describe/it i komentarze; fixture'e fonetyczne PL zachowane; 204+ testów zielonych
- [x] **I18N-08**: Gate językowy `tests/language.test.ts` (diakrytyki z allowlistą + linki) w `npm test`; angielskie `.planning/README.md` (proces GSD, mapa faz, polityka językowa, rename-map); TODO_humanInTheLoop przetłumaczone in-place

### README showcase (READ, Faza 13)

- [ ] **READ-01**: Angielski README w repo root — struktura rekruterska: hero + wizual, zweryfikowany quickstart (≤ 4 komendy), highlights, tabela decyzji (wybór + odrzucona alternatywa + dlaczego), architektura ≤ 10 linii + link, indeks docs, status, proces (GSD), licencja; ≤ ~150 linii body
- [x] **READ-02**: Truthfulness — zero nieaktualnych twierdzeń (usuń "etap dokumentacji / brak kodu" i "wymagany eksport modelu"); każde twierdzenie weryfikowalne w dniu pisania; wiersze statusu z datą "Verified"; praca eksperymentalna (A2F) oznaczona designed-not-running
- [ ] **READ-03**: Quickstart reprodukowalny — komendy wykonane na zimnym klonie i zapisane (13-02); troubleshooting pokrywa 3 realne frictions (agent_id, mic, port 5310)
- [ ] **READ-04**: Indeks docs — 10 kanonicznych nazw + 2 deep-dive'e (`docs/animation-runtime.md`, `docs/lipsync-deep-dive.md` z markerem do 16-07/17-06)
- [ ] **READ-05**: Zasoby wizualne (po Fazie 15) — hero ≤ 300 kB (dark), GIF talk+barge-in ≤ 3 MB/≤ 6 s, shot light-theme, social preview 1200×630; alt-teksty; budżety rozmiarów dotrzymane
- [x] **READ-06**: Sloty wiarygodności — badge CI (18-03), licencja (18-02), demo (18-05) z dokładnymi URL w komentarzach placeholderów; linki wzajemne README ↔ ARCHITECTURE.md ↔ .planning/README.md

### Architecture guards (ARCH, Faza 14)

- [x] **ARCH-01**: Kontrakt warstw — zmierzony stack (14-CONTEXT §1.1) udokumentowany i pilnowany przez `tests/layering.test.ts` (reguły modułowe jako dane w `layering-rules.ts`; wyjątki: para audio↔lipsync, features→app-contracts, app/store→domena); naruszenie = red `npm test`
- [x] **ARCH-02**: Typecheck całego projektu — `tsconfig.test.json` (src+tests) + `npm run typecheck`; `noUncheckedIndexedAccess` ON; zero `any`/`@ts-ignore` w src (3 casty wyprowadzone); decyzja `exactOptionalPropertyTypes` zapisana (OFF, revisit v1.2)
- [x] **ARCH-03**: Gwarancja lifecycle — po `container.dispose()` bus ma zero handlerów (regresja w container.test.ts przez test-only `handlerCount()`); wzorzec `disposables()`/Unsub udokumentowany jako obowiązkowy
- [x] **ARCH-04**: Katalog eventów — 16 eventów AppEvents z payload/producer/consumer w ARCHITECTURE.md (wygenerowany z grepów `emit(`, nie z pamięci); konwencja nazw `domain:action`; invariants busa udokumentowane + testowane
- [x] **ARCH-05**: Dead code usunięty — `eleven-client-smoke.ts`, `model-cache.ts` (+test) skasowane; `legacy-bridge.ts` z kryteriami usunięcia; one-shot sweep nieużywanych exportów z dyspozycjami (owned-by-16 przekazane)
- [x] **ARCH-06**: Dyscyplina composition root — container.ts jedynym miejscem wiringu; zakaz module-level side-effect imports poza app/ui (reguła w gate'cie); main.ts ≤ ~100 linii
- [x] **ARCH-07**: Seamy rozszerzeń udokumentowane — 5 przepisów "how to add" (panel, źródło animacji, preset sceny, event, speech backend) z listami plików
- [x] **ARCH-08**: ARCHITECTURE.md w repo root (EN) — każde twierdzenie z dowodem file:line na moment pisania; linkowane z README i .planning/README.md; sekcje z datą "verified"

### Web UI refactor (UIX, Faza 15)

- [x] **UIX-01**: Design tokens & theming — style.css sterowany custom properties (15-DRAFT-ui-spec); light theme działa end-to-end
- [x] **UIX-02**: Typografia & targets — brak tekstu < 12 px; role typograficzne wg spec; targets ≥ 44 px
- [x] **UIX-03**: Kontrakt shared primitives — toast `role=status` (błędy `role=alert`), loader, modal wg spec
- [x] **UIX-04**: Accessibility — aria-live (polite) na captions/status/algo status; focus management w modale; contrast WCAG AA
- [x] **UIX-05**: Stany & recovery — błąd połączenia = inline banner z retry (nie toast); każda powierzchnia ma zdefiniowany stan pusty/ładowanie/błąd
- [x] **UIX-06**: Higiena feedbacku & compare UX — rutynowe zmiany stanu nie toastują; przebieg porównania A/B czytelny (który tor, kiedy, cancel widoczny)
- [ ] **UIX-07**: Integralność responsive — min viewport 1152×648 deklarowany; brak nakładania/ucięcia przy 125%/150% zoom
- [x] **UIX-08**: Discoverability & first-run — ustawienia eksponują lock-respecting agent_id; studio wykrywalne ale nie nachalne
- [x] **UIX-09**: Sloty microcopy — każdy string user-visible przez `src/app/copy.ts`
- [x] **UIX-10**: System ikon (user layer) — dock/gear/close/presentation/status jako inline SVG (sprajt), bez zależności
- [x] **UIX-11**: Higiena CSS — martwe reguły usunięte; glass/button zdeduplikowane; brak raw hex poza tokenami (gate)

### Animation mechanics refactor (ANIM, Faza 16)

- [x] **ANIM-01**: Poprawność state machine — każda komórka macierzy 23 przejść zdefiniowana i testowana; żadna ścieżka nie tnie/twarzy twarzy na sztywno; interruption idempotentne; dev tools nie przecinają żywej tury
- [x] **ANIM-02**: Single writer — FaceController jedynym modułem piszącym morphTargetInfluences; gaze przez provider seam; carriesEyes gate'uje każdego procedural eye writera; martwa pętla rAF relax usunięta
- [x] **ANIM-03**: Kontrakt timebase — jedna udokumentowana polityka zegarów (audio dla mowy/ramek/blink; wall dla relax; rAF dla gaze); zegary iniektywalne; damping niezależny od FPS (testy)
- [x] **ANIM-04**: Kompozycja warstw — jawna kolejność zapisu per-frame (udokumentowana w kodzie); scheduler dostaje subset kształtów mowy (foundation rule nie zeruje okolic oczu/brwi); jedna polityka emotion-mix w obu torach (0.3 — świadoma zmiana w frames, test parzystości); mouthClose priority raz
- [x] **ANIM-05**: Ekstrakcja configu — wszystkie stałe tuningu w jednym typowanym module defaults; zero gołych magic numbers w logice runtime; CalibrationProfile bez zmiany schematu
- [x] **ANIM-06**: Wydajność hot-path — zero alokacji per-frame w ścieżce SPEAKING (oba tory); scratch structures, in-place pruning; debug counters w testach
- [x] **ANIM-07**: Ekstensybilność — trzecie źródło animacji rejestruje się i działa bez edycji FaceController; brak zamkniętych unionów w source specs; seam regionowy AvatarDirector udokumentowany
- [x] **ANIM-08**: Dead code & naming — purgeStaleEpochs, relaxToNeutral, rodzina adaptive-prebuffer, epoch mirror, martwy fallback λ, unreachable emotion loop usunięte; zduplikowane stałe scalone; API queue-length spójnie nazwane
- [x] **ANIM-09**: Pokrycie testami — pełna macierz przejść łącznie ze wszystkimi wyścigami (podwójne interruption, chunk/frames w RELAXING, mode-switch races, pendingMode drop); deterministyczne zegary zamiast fake-timer coupling
- [x] **ANIM-10**: Sync docs — docs/4 sekwencja przerwania + docs/3 tabela wygładzania zaktualizowane do implementacji; deep-dive runtime gotowy do promocji; 16-VERIFICATION wykonany

### Lip-sync phonemes refactor (LIP, Faza 17)

- [x] **LIP-01**: Pruned EN lexicon — leksykon G2P jako artefakt build-time (~10k słów) zamiast pełnego słownika (961 kB gzip); skrypt pruningu w repo; gate hit-rate ≥ 95% w testach
- [x] **LIP-02**: Pokrycie reguł OOV — słowa z word-internal silent letters (island, listen…) przechodzą przez reguły poprawnie; testy na korpusie edge-case'ów
- [x] **LIP-03**: Poprawność merge timingu — fony nie wychodzą poza okno czasowe słowa; reguły wchłaniania liter niemych testowane na alignmentach
- [x] **LIP-04**: Rekoncyliacja tabela-dokument — phoneme-visemes.ts jako udokumentowane source of truth (tabela w docs zgadza się z kodem, drift wykrywalny)
- [x] **LIP-05**: Ścieżka fonemowa PL — rule-based G2P (dwuznaki, softness-i, final devoicing, nosówki) bez słownika; degradacja do ścieżki char jawnie wykrywana
- [x] **LIP-06**: Fallback honesty — jaw-only fallback bez fałszywych samogłosek; user mode pokazuje stan fallbacku (badge), nie udaje pełnego toru
- [ ] **LIP-07**: Quality harness — powtarzalny pomiar jakości w repo: fixture corpus + metryki (automatyczne) + protokół UAT (manualny) na zdaniach kontrolnych docs/en-visemes §6

### CI, security, license, deploy, hygiene (QUAL, Faza 18)

- [x] **QUAL-01**: Sekrety & security — skan pełnej historii git (gitleak lub równoważne wzorce) → zero findings; `.env` w .gitignore; SECURITY.md (kanał disclosure, polityka public-agent-id); `xi-api-key` wyłącznie w kontekście polityki negatywnej
- [ ] **QUAL-02**: CI — `.github/workflows/ci.yml`: npm ci → typecheck → test → build na push/PR (ubuntu, Node 22, cache); zielony na main; badge w README; ≤ ~3 min
- [x] **QUAL-03**: Licencja — LICENSE (wszystkie prawa zastrzeżone, decyzja właściciela) + THIRD-PARTY-NOTICES (audyt 2026-11-18: wszystkie permissive, zero copyleft) + sekcja licencyjna README
- [x] **QUAL-04**: CONTRIBUTING — setup (Node 20+, 4 komendy), bramki (testy/language/layering/typecheck), proces GSD, zasady PR
- [x] **QUAL-05**: Lint/format — ESLint (flat, typescript-eslint) z regułą layering z `layering-rules.ts` (single source z 14-02); Prettier; `lint`/`format:check` zielone; dwa osobne commity (fix violations / one-shot format); CI je uruchamia
- [ ] **QUAL-06**: Pages demo — build demo (`npm run build:public`, base-path override) deployowany na push do main; demo = avatar + demo speech + synthetic A2F + bring-your-own agent_id (bez live conversation, chyba że owner zaakceptował koszt kwoty — D4); link w README
- [ ] **QUAL-07**: Higiena & metadane — dyspozycje `.bak`/config.json wykonane (decyzje ownera); `.gitignore` audytowany (dist, .env, a2f/sdk, a2f/.venv — `git ls-files` czysty); description/topics/social preview ustawione; TODO header przyjazny visitorowi
- [x] **QUAL-08**: Anyone-can-verify — `npm run verify` (typecheck+test+build+lint+format) w package.json i README §Verification; zimny klon z samym Node.js przechodzi wszystkie bramki

## v1.3 Requirements — Truthful conversation (Phases 19–22)

Milestone v1.3 (planned 2026-12-25): what the page shows, says and moves is what really happens. Source: `.planning/research/v1.3/`, decisions in `03-lead-audit.md`. A requirement is one sentence about behaviour that somebody can check.

### Safety net (BASE, Phase 19)

- [x] **BASE-01**: A misspelled event name, a wrong event payload and an unknown text slot do not compile
- [x] **BASE-02**: The browser console of a visitor is quiet: trace messages appear only at the level "Verbose"
- [x] **BASE-03**: A test finds Polish words outside the lexicons and samples, also words without Polish letters
- [x] **BASE-04**: One command (`npm run smoke`) opens the production build in Chrome, talks with a scripted agent and reports eight checks
- [ ] **BASE-05**: CI runs the browser check on every pull request
- [x] **BASE-06**: `ARCHITECTURE.md` cites files and names instead of line numbers, and a test fails when a cited name no longer exists
- [x] **BASE-07**: The requirement list, `README.md` and `SECURITY.md` claim only what the code does
- [x] **BASE-08**: The build tools are current versions, the build is at least twice as fast, and the page is the same

### Correct signal path (SIG, Phase 20)

- [x] **SIG-01**: After "Interrupt", or when the visitor speaks over the avatar, nothing of the old answer is heard, and the next answer plays
- [x] **SIG-02**: When the agent hangs up, the call is over: no new call and no open microphone; the attempts to reconnect are limited
- [x] **SIG-03**: The messages to the voice server follow its protocol: only documented fields, a ping is answered at once, a tool call always gets an answer
- [x] **SIG-04**: Every call starts with the microphone on, and while it is muted no voice reaches the server
- [x] **SIG-05**: Letter times from the server that fit the sound are used unchanged; others are scaled to the sound
- [x] **SIG-06**: Chunks of an answer follow each other without a gap
- [x] **SIG-07**: The mouth closes after the last heard sound, and the avatar blinks from the first second
- [x] **SIG-08**: In a comparison track A is the track heard first, nothing plays when the A2F server does not answer, and no server is asked before a comparison
- [x] **SIG-09**: A wrong settings file changes nothing and says so; a right one takes effect at once
- [x] **SIG-10**: The browser stores only settings that differ from the defaults
- [x] **SIG-11**: A failing panel takes only itself down, closing the Studio leaves it also after a reload, and the settings dialog shows present values
- [x] **SIG-12**: The microphone is released after every error, and a missing stored device does not block the start
- [x] **SIG-13**: The server gets clean 16 kHz speech, also when the page is busy
- [x] **SIG-14**: The page shows the real avatar at every address, also under a sub-path
- [x] **SIG-15**: An avatar that cannot be loaded gives a clear message and a way to try again
- [x] **SIG-16**: The loading percentage is true and never goes back
- [x] **SIG-17**: The renderer sets materials and frees resources correctly without a change of the picture
- [x] **SIG-21**: The mouth speaks numbers, amounts, percentages and times as words, and never forms a stage direction such as `[laughs]`
- [x] **SIG-22**: The emotion of the face follows whole words and negations ("I am not happy" gives no smile), and a change of emotion looks the same at 30, 60 and 144 frames per second

### One owner each (OWN, Phase 21)

- [x] **OWN-01**: Whoever speaks last is heard completely; one object starts and stops all sound of the avatar
- [x] **OWN-02**: A sample phrase and a comparison can be heard before the first conversation
- [x] **OWN-03**: A comparison plays each track to its heard end, also with late headphones, and stopping it never stops somebody else
- [x] **OWN-04**: An interruption is reported once, exactly when queued sound was cut before it was heard
- [x] **OWN-05**: The page always knows the true phase of the conversation (off, microphone question, connecting, live, reconnecting), whose turn it is and whether the microphone is off
- [x] **OWN-06**: The turn goes back to the visitor when the last sound of an answer was heard, with and without an end marker, and never in the middle of an answer
- [x] **OWN-07**: A conversation that cannot start or breaks off ends with one clear error code; a server that does not answer leads to it within 11 s
- [x] **OWN-08**: Start, cancel and Start again, also during the microphone question, leads to exactly one conversation
- [x] **OWN-09**: After a lost connection and after a hang-up by the agent the sound that has arrived is heard to its end; mute survives a reconnect
- [x] **OWN-10**: Without an avatar nothing starts a conversation, and an embedding page learns why a conversation failed
- [x] **OWN-11**: The agent can choose the expression of the avatar with the tool `set_emotion`

### User layer and public demo (USER, Phase 22)

- [x] **USER-01**: The page loads without a console error and without a request to another computer, and a visitor sees no developer panel; the comparison is a tab of the Studio
- [x] **USER-02**: During a conversation a text above the buttons always says what happens: microphone question, connecting, your turn, thinking, speaking, muted, reconnecting, ended
- [x] **USER-03**: The dock shows only buttons that do something now, with their text on every screen width, and no element covers the face or another element
- [x] **USER-04**: Every conversation error appears once, in plain words, with the next step
- [x] **USER-05**: The first screen explains the page in a few sentences, and no button works before the avatar stands there
- [x] **USER-06**: Esc never hides the interface, the presentation mode keeps the captions and leaves no invisible control in reach of the keyboard, and the automatic accessibility check finds nothing
- [x] **USER-07**: The caption shows the words that are heard now, never an old answer, and after an interruption only what was heard
- [x] **USER-08**: One click on "Play demo" makes the avatar speak a recorded text with matching lips and captions, without microphone, agent or connection (code part of SHOW-01)
- [x] **USER-09**: One command builds a public page that contains no agent id, works under a sub-path, promises no conversation and accepts the visitor's own agent ID in Settings (code part of QUAL-06)
- [x] **USER-10**: The Studio has drawn icons, readable names, gaps between its sections and one left drawer at a time, and the accessibility check finds nothing in any of its tabs
- [x] **USER-11**: Before the first interaction the page says in visible text, and in the description of "Start conversation" and "Play demo" for screen readers, that the visitor meets an AI; also in the public build and inside an iframe

## v1.4 Requirements — No dead ends, ready to embed (Phases 23–27)

Milestone v1.4 (planned and executed 2026-12-25). Source: `.planning/research/v1.4/04-lead-audit.md` and the three reports next to it.

- [x] **CALL-01**: An answer that does not come is said after 12 s, and the visitor knows what to do
- [x] **CALL-02**: Suspended sound is named, repaired at the next click, or ends the call after 20 s with its own message
- [x] **CALL-03**: After Skip the next answer is always heard, whatever empty packets came before
- [x] **CALL-04**: After a reconnect the visitor learns that the conversation has begun again
- [x] **CALL-05**: Compare, captions, latency and emotion refer to the same single answer and the same speaker
- [x] **CALL-06**: Changing the avatar never leaves sound without a moving mouth
- [ ] **VIEW-01**: On a first visit no block of the page is longer than 1.5 s
- [x] **VIEW-02**: The page asks for one WebGL context only
- [x] **VIEW-03**: The first screen covers no part of the face down to 320x480
- [x] **VIEW-04**: A screen reader hears loading once, and the visitor decides whether it reads the answers
- [x] **VIEW-05**: The page says that the voice service may store the conversation
- [x] **PROOF-01**: `npm run acceptance` runs all browser probes from the repository
- [ ] **PROOF-02**: CI checks the public build and the size of the page
- [ ] **PROOF-03**: A real call can be recorded without the voice of the visitor and played again in a test
- [x] **EMB-01**: A page of another origin can embed the avatar with the guide alone
- [x] **EMB-02**: In a frame nobody uses the agent of the owner by accident, and no visitor opens the Studio
- [x] **EMB-03**: The host learns the id, the end, the reason and the length of each conversation
- [x] **EMB-04**: Every error for the host has a code and a sentence
- [x] **EMB-05**: The allowed parents can be fixed at build time
- [x] **EASY-01**: A new source of mouth movement needs no change in the state machine of the face
- [x] **EASY-02**: A wrong name or type of a setting does not compile, and stored settings survive
- [x] **EASY-03**: A locked setting is neither stored nor applied, and Settings show which agent really counts
- [x] **EASY-04**: After `dispose()` no listener is left, kept by a test
- [x] **EASY-05**: The settings that the avatar needs from its agent stand in the repository and are compared with the code

## Out of Scope

| Feature | Reason |
|---------|--------|
| Własne STT/VAD/LLM w v1 | ElevenAgents dostarcza całą pętlę serwerowo — pisanie własnego turn-taking to najtrudniejszy element, świadomie odraczamy (docs/2) |
| Full-body gestykulacja w MVP | Idle sway wystarczy do "żywości"; gesty wymagają retargetingu Mixamo — Faza 2 (docs/0) |
| WebGPU / DLSS5 / neural rendering | Brak dostępu do natywnych bibliotek GPU w sandboxie przeglądarki (docs/5) |
| Mobile (iOS Safari) w v1 | Polityka autoplay/mikrofonu na mobile wymaga osobnych testów; desktop-first (docs/0 ryzyka) |
| Gotowe UI produktowe w PoC | PoC używa minimalnego HUD; branded UI dopiero w F6 (docs/0) |
| Odtwarzanie audio przez SDK (`@elevenlabs/client`) | SDK gra audio sam → brak wspólnej osi czasu → dryf lip-syncu; surowy WSS daje pełną kontrolę (docs/2 decyzja) |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| AVAT-01 | Phase 1 | Complete |
| AVAT-03 | Phase 1 | Complete |
| AVAT-04 | Phase 1 | Complete |
| CONV-01 | Phase 2 | Complete |
| ROB-01 | Phase 2 | Complete |
| LIPS-01 | Phase 3 | Complete |
| LIPS-02 | Phase 3 | Complete |
| LIPS-03 | Phase 3 | Complete |
| CONV-02 | Phase 4 | Complete |
| CONV-03 | Phase 4 | Complete |
| CONV-04 | Phase 4 | Complete |
| CONV-05 | Phase 4 | Complete |
| AVAT-02 | Phase 4 | Complete |
| ROB-02 | Phase 4 | Complete |
| AVAT-05 | Phase 5 | Complete |
| AVAT-06 | Phase 5 | Complete |
| LIPS-04 | Phase 5 | Complete |
| ROB-03 | Phase 6 | Open: no code. Needs a server that signs (audit D-13) |
| ROB-04 | Phase 6 | Partly done (27-04): needed settings in `agent_configs/`; prompt not versioned, push is the owner's step |
| ROB-05 | Phase 6 | Code complete (21-02); open until the tool is registered in the ElevenLabs dashboard (owner) |
| ROB-06 | Phase 6 | Complete |
| LIPS-05 | Phase 7 | Complete (code+testy; UAT wizualny w 07-04) |
| LIPS-06 | Phase 7 | Complete (code+testy; UAT wizualny w 07-04) |
| LIPS-07 | Phase 7 | Complete (code+testy; UAT wizualny w 07-04) |
| UNA-01 | Phase 8 | Complete (code + tests, 08-01; manual UAT 08-04 pending) |
| A2F-01 | Phase 8 | Complete (code + tests, 08-02; per-frame emotions dropped in 16-02, owner sign-off pending) |
| A2F-02 | Phase 9 | Not Started |
| A2F-03 | Phase 9 | Not Started |
| A2F-04 | Phase 9 | Not Started |
| A2F-05 | Phase 10 | Not Started (po go/no-go z Fazy 9) |
| UI-01 | Phase 11 | Complete (code + tests, 11-VERIFICATION; manual UAT pending) |
| UI-02 | Phase 11 | Complete (code + tests, 11-VERIFICATION; manual UAT pending) |
| UI-03 | Phase 11 | Complete (code + tests, 11-VERIFICATION; manual UAT pending) |
| UI-04 | Phase 11 | Complete (code + tests, 11-VERIFICATION; manual UAT pending) |
| UI-05 | Phase 11 | Complete (code + tests, 11-VERIFICATION; manual UAT pending) |
| HARD-01..07 | Phase 11.1 | Verified by automated tests and drift reviews; manual UAT pending |
| SHOW-01..10 | Phase 11.2 | Partial: 02, 03-09 complete (code; visual UAT deferred); 01, 10 pending (11.2-03, 11.2-09 blocked) |
| I18N-01..08 | Phase 12 | 01-03,06-08 Complete; 04-05 automated-complete, manual UI/console UAT pending |
| READ-01..06 | Phase 13 | Partial: 13-01/02 complete; READ-02, READ-06 complete (test count refreshed, ARCHITECTURE link; demo slot awaits 18-05); READ-04 partial, READ-05 pending (13-03 blocked) |
| ARCH-01..08 | Phase 14 | Complete (automated PASS; manual UAT pending) |
| UIX-01..11 | Phase 15 | Partial: 01-06, 08-11 complete (automated; 02/04 static gates in 15-UIX-STATIC-CHECKS.md, manual UAT pending); 07 manual (zoom/responsive) |
| ANIM-01..10 | Phase 16 | Complete (automated PASS; manual UAT and behavior sign-off pending) |
| LIP-01..07 | Phase 17 | LIP-01..06 complete (automated); LIP-07 partial (17-05 UAT deferred) |
| QUAL-01..08 | Phase 18 | Partial: 01, 03, 04, 05, 08 complete (08: verify gate + cold-export check by the auditor); 02 partial (CI green on draft PR #1, 2026-11-24; green on master after merge still pending); 06, 07 pending (18-05, 18-06 blocked) |
| BASE-01..08 | Phase 19 | Complete, except BASE-05: the first CI run is pending (19-VERIFICATION) |
| SIG-01..17 | Phase 20 | Complete (20-VERIFICATION); a real call by a person pending |
| SIG-21..22 | Phase 20 | Complete (20-VERIFICATION) |
| OWN-01..11 | Phase 21 | Complete (21-VERIFICATION); OWN-11 works for a visitor when the owner has registered the tool |
| USER-01..11 | Phase 22 | Complete (22-VERIFICATION); words and voice to be approved by the owner |
| CALL-01..06 | Phase 23 | Complete (23-VERIFICATION); a real call by a person pending |
| VIEW-01..05 | Phase 24 | Complete, except VIEW-01: met in most loads, not in all (24-VERIFICATION) |
| PROOF-01..03 | Phase 25 | PROOF-01 complete; PROOF-02 waits for the first CI run, PROOF-03 for one real call (25-VERIFICATION) |
| EMB-01..05 | Phase 26 | Complete (26-VERIFICATION) |
| EASY-01..05 | Phase 27 | Complete (27-VERIFICATION) |

**Coverage:**

- v1 requirements: 21 total
- v1.1 requirements (fix EN): 3 total
- v2.1 requirements (unified anim + A2F): 6 total
- v1.2 requirements (UI dual-persona): 5 total
- v1.1.x requirements (Portfolio Polish, Fazy 12–18): 58 total (I18N 8, READ 6, ARCH 8, UIX 11, ANIM 10, LIP 7, QUAL 8)
- v1.3 requirements (Truthful conversation, Phases 19–22): 49 (BASE 8, SIG 19, OWN 11, USER 11). The numbers SIG-18 to SIG-20 are not used
- v1.4 requirements (No dead ends, ready to embed, Phases 23–27): 24 (CALL 6, VIEW 5, PROOF 3, EMB 5, EASY 5)
- Mapped to phases: 166 (93, 49 of v1.3 and 24 of v1.4)
- Unmapped: 0 ✓

---
*Requirements defined: 2026-09-01*
*Last updated: 2026-12-25 — requirements of v1.3 added (BASE, SIG, OWN, USER); earlier 2026-11-24 — implement run 20261122-071333 results (ticks per SUMMARY/VERIFICATION); earlier 2026-11-18 — dodano v1.1 Portfolio Polish (Fazy 12–18: I18N/READ/ARCH/UIX/ANIM/LIP/QUAL, 58 wymagań)*

