# Roadmap: Avatar

## Overview

Podróż od zera do działającego MVP awatara konwersacyjnego, podzielona na 6 epików-faz. Epiki 1-4 realizują **PoC** (wertykalny slice: render → głos → usta → przerwania, wg `docs/0-roadmap-poc-mvp.md`), epiki 5-6 podnoszą go do **MVP** (realizm, PL, emocje, produktyzacja). Każda faza kończy się działającym, demoowalnym produktem. **Kontrakt na koniec każdej fazy**: ostatni plan to retrospekcja i obowiązkowa korekta następnej fazy — rzeczywistość implementacyjna zawsze zdryfuje wobec planu, więc roadmapa żyje i poprawia się po każdym epiku. Kanon techniczny: `docs/1-6` (każdy plan nawiązuje do konkretnych sekcji).

## Phases

**Phase Numbering:**

- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Fundament 3D** - Scena Three.js + MetaPerson GLB + oświetlenie studiem (PoC) (completed 2026-09-01)
- [x] **Phase 2: Kanał głosowy ElevenAgents** - Surowy WSS + mikrofon + odtwarzanie PCM gapless (PoC) (completed 2026-09-01)
- [x] **Phase 3: Lip-Sync i FaceController** - Alignment → wizemy ARKit + koartykulacja + mruganie (PoC) (completed 2026-09-01)
- [x] **Phase 4: Barge-in i szlif PoC** - Przerwania, twardość, metryki, kryteria akceptacji PoC (PoC) (completed 2026-09-01)
- [x] **Phase 5: Realizm i ożywienie** - SSS pre-integrated + PL lip-sync + proceduralne ożywienie (MVP) (completed 2026-09-01)
- [x] **Phase 6: Produktyzacja MVP** - Emocje, agent as code, signed URL, UI, kryteria MVP (MVP) (completed 2026-09-01)
- [ ] **Phase 7: Fonemowy lip-sync EN — naprawa płaskości** ⏸ (PAUZA — UAT 07-04 odroczony; resume po Fazie 10) - G2P + amplitudy + diagnostyka alignmentu (fix MVP EN)
- [ ] **Phase 8: Zunifikowany tor animacji + barge-in** - dwa źródła animacji (wizemy / ramki A2F), wspólna epoka barge-in (rdzeń, bez GPU)
- [ ] **Phase 9: Lokalny PoC NVIDIA Audio2Face (RTX 3090)** - Audio2Face-3D SDK (MIT, TensorRT) + rig z avatar.glb + REST wrapper + E2E offline + przełącznik A/B + go/no-go
- [ ] **Phase 10: A2F w chmurze — Cloud Run MVP (L4)** - po lokalnym go/no-go: deploy serverless GPU scale-to-zero (płacimy tylko za przetwarzanie), cold start, koszty, UAT
- [ ] **Phase 11: UI dual-persona i modularny frontend** - user/studio, porównywarka algorytmów, scene presets, refaktor modułowy (równolegle z Fazą 9)
- [ ] **Phase 11.1: Hardening & bugfix pack (INSERTED)** - embed-bridge security (public repo), agentId single source, chunk sampleRate, avatar GPU dispose, A/B compare lanes (v1.1)
- [ ] **Phase 11.2: Showcase wow pack (INSERTED)** - demo "Listen" without agent, visible error states, skin SSS + shadows + eyes, latency-aware lip clock, bilabial closure, committed avatar, hero capture (v1.1) — PARTIAL: 7/9 executed; 11.2-03 and 11.2-09 blocked (owner)
- [ ] **Phase 12: English language (i18n)** - docs, UI strings, comments, tests, runtime messages → English; language gate (v1.1)
- [ ] **Phase 13: README — recruiter showcase** - English, truthful, verified quickstart, visual assets, badge slots (v1.1) — PARTIAL: 3/4 executed; 13-03 blocked (owner), 13-04 partial; manual UAT pending
- [ ] **Phase 14: Architecture — documentation, strictness, guards** - ARCHITECTURE.md, full typecheck, layering gate, lifecycle test, dead code (v1.1) — executed 6/6; automated PASS; manual UAT pending
- [ ] **Phase 15: Web UI refactor** - design tokens, light theme, states matrix, a11y, microcopy (v1.1) — executed 7/7; automated PASS; manual UAT pending
- [ ] **Phase 16: Animation mechanics refactor** - state machine, single writer, timebase, config extraction, hot path, extensibility (v1.1) — PARTIAL: executed 7/7; automated PASS; manual UAT and behavior sign-off DEFERRED-HUMAN
- [ ] **Phase 17: Lip-sync phonemes refactor** - pruned CMU lexicon, PL G2P, table-doc reconciliation, quality harness (v1.1) — PARTIAL: executed 6/6 (17-05 partial); live UAT DEFERRED-HUMAN
- [ ] **Phase 18: CI, security, license, deploy, hygiene** - secrets scan, CI+badge, project rights notice, offline Pages demo, ESLint/Prettier, `npm run verify` (v1.1) — PARTIAL: 5/7 executed; 18-05 and 18-06 blocked (owner); 18-03 and 18-07 partial
- [x] **Phase 19: Safety net and true documents** - names checked by the compiler, browser check in the repo and in CI, current build tools, documents that match the code (v1.3) — executed 4/4; automated PASS; first CI run pending
- [x] **Phase 20: Correct signal path** - protocol, playback and mouth timing, comparison, settings, shell, microphone, loader, spoken numbers, emotion words, renderer details (v1.3) — executed 11/11 (20-11 from the code review); automated PASS
- [x] **Phase 21: One owner each** - one owner of the sound, one owner of the conversation, one interface for a voice provider, the agent tool `set_emotion` (v1.3) — executed 3/3 (21-03 from the code review); automated PASS
- [x] **Phase 22: User layer and public demo** - first screen that says it is an AI, state text and dock, one message per error, Play demo, captions that follow the voice, Studio polish, public build without the owner's agent (v1.3) — executed 10/10 (22-08 to 22-10 from the code reviews); automated PASS
- [x] **Phase 23: No dead ends** - a call and an answer never stand still without a word; Compare, captions, latency and emotion mean the same answer (v1.4) — executed 4/4; automated PASS (23-03 and 23-04 from the code reviews)
- [x] **Phase 24: First view** - no freeze when the avatar appears; a first screen for small frames and screen readers (v1.4) — executed 2/2; automated PASS, VIEW-01 partly
- [x] **Phase 25: Evidence** - the browser probes in the repository and in CI; recorder and player for one real call (v1.4) — executed 3/3; automated PASS (25-03 from the code review); first CI run and a real call pending
- [x] **Phase 26: Ready to embed** - frame rules, identity and end of a call for the host, guide (v1.4) — executed 1/1; automated PASS
- [x] **Phase 27: Easier to change** - face layer in three parts, settings from one table, `Scope`, agent settings as code (v1.4) — executed 4/4; automated PASS

## Phase Details

### Phase 1: Fundament 3D

**Goal**: Statyczny, realistyczny awatar renderuje się w przeglądarce z walidowanym rigiem ARKit — baza pod wszystko.
**Depends on**: Nothing (first phase)
**Requirements**: AVAT-01, AVAT-03, AVAT-04
**Docs refs**: `docs/1-architecture-and-3d-models.md` (loader, REQUIRED_SHAPES, sub-meshy, zasady), `docs/5-shaders-and-realism.md` (etap 1: stock PBR, oświetlenie 3-point + environment + ACES, anizotropia, budżet FPS)
**Success Criteria** (what must be TRUE):

  1. Awatar MetaPerson `.glb` (bust/head) renderuje się po kliknięciu "Load" w aplikacji Vite+TS+Three.js
  2. Brakujące blendshape'y z REQUIRED_SHAPES → czytelny błąd z listą braków (fail-fast, nie cicha degradacja)
  3. Skóra renderuje się z sheen/clearcoat + 3-point lighting + environment + ACES — brak efektu plastiku na zrzucie referencyjnym
  4. Scena utrzymuje 60 FPS @ 1080p (statyczna) na GPU klasy GTX 1060/M1; model < 25 MB ładuje się < 5 s

**Plans**: 4 plans

Plans:

- [x] 01-01: Szkielet aplikacji Vite + TypeScript + Three.js (pętla render, kamera, resize, HUD statusu, obsługa braku WebGL)
- [x] 01-02: Loader MetaPerson GLB — GLTFLoader/DRACO/KTX2, walidacja fail-fast REQUIRED_SHAPES, normalizacja nazw, synchronizacja sub-meshy mowy, `frustumCulled=false` (docs/1)
- [x] 01-03: Oświetlenie studiem PoC — 3-point + RoomEnvironment/HDRI + ACES + sheen/clearcoat skóry + anizotropia tekstur (docs/5, etap 1)
- [x] 01-04: **Retrospekcja i korekta Fazy 2** — learnings z loadera/rigu (realne nazwy blendshape'ów, rozmiar, tekstury) → aktualizacja szczegółów i planów Fazy 2 w ROADMAP.md + sync `docs/1`/`docs/5` z rzeczywistością

### Phase 2: Kanał głosowy ElevenAgents

**Goal**: Awatar "umie mówić i słuchać": pełna pętla głosowa z agentem ElevenAgents bez animacji ust — audio gapless po naszej kontroli.
**Depends on**: Phase 1
**Requirements**: CONV-01, ROB-01
**Docs refs**: `docs/2-elevenlabs-wss-integration.md` (Tryb A: endpoint, protokół C2S/S2C, signed URL/public agent, PCM 44.1 kHz, ping-pong), `docs/4-audio-and-barge-in.md` (AudioEngine: createBuffer/copyToChannel, prebuffer, unlock AudioContext, `onended` cleanup), `docs/6-opensource-analysis-and-future.md` (SDK do testów agenta)
**Success Criteria** (what must be TRUE):

  1. Agent skonfigurowany w dashboardzie (prompt, głos EN, client_events) i zwalidowany przez `@elevenlabs/client` przed własnym WSS
  2. Klient mówi z awatarem przez surowy WSS `/v1/convai/conversation`: mic (AudioWorklet → PCM 16 kHz → base64) → odpowiedź audio z agenta
  3. Audio odtwarzane gapless przez AudioEngine (PCM 44.1 kHz, prebuffer 2-3 chunki, zero trzasków) po geście użytkownika (autoplay policy)
  4. Ping/pong utrzymuje połączenie; reconnect z backoffem działa po zerwaniu sieci (ROB-01)

**Plans**: 5 plans

Plans:

- [x] 02-01: Konfiguracja agenta ElevenAgents w dashboardzie (prompt systemowy, głos EN, model, client_events) + test dymny przez SDK `@elevenlabs/client` (docs/2, docs/6)
- [x] 02-02: Client surowego WSS — połączenie (public `agent_id`), `conversation_initiation_client_data`, parsowanie eventów (`audio`, `user_transcript`, `agent_response`, `ping`, `interruption`), reconnect z backoffem (docs/2)
- [x] 02-03: Przechwytywanie mikrofonu — AudioWorklet → resampling 16 kHz → base64 → `user_audio_chunk`; przycisk Talk odblokowujący AudioContext (docs/2, docs/4)
- [x] 02-04: AudioEngine — PCM → AudioBuffer (`createBuffer`+`copyToChannel`), harmonogram gapless na `ctx.currentTime`, prebuffer 2-3 chunki, sprzątanie `onended`, HUD transkrypcji z `user_transcript`/`agent_response` (docs/4)
- [x] 02-05: **Retrospekcja i korekta Fazy 3** — rzeczywisty kształt alignmentu (znaki znormalizowane, realne `char_durations_ms`), jitter sieci vs prebuffer, TTFB → aktualizacja planów Fazy 3 + sync `docs/2`/`docs/4`

### Phase 3: Lip-Sync i FaceController

**Goal**: Usta awatara mówią w synchronizacji z głosem — rdzeń produktu.
**Depends on**: Phase 2
**Requirements**: LIPS-01, LIPS-02, LIPS-03
**Docs refs**: `docs/3-lip-sync-and-coarticulation.md` (tabela mapowań EN z dwuznakami i lookahead, koartykulacja, easing, damping, reguła fundamentu), `docs/4-audio-and-barge-in.md` (FaceController state machine, epoch, jedyny właściciel morphów), `docs/1` (interfejs FaceDriver, synchronizacja sub-meshy)
**Success Criteria** (what must be TRUE):

  1. `FaceController` (state machine IDLE→SPEAKING→RELAXING) jest jedynym modułem piszącym do `morphTargetInfluences`
  2. Wizemy planowane z `audio_event.alignment` na tej samej osi czasu co audio — brak wyraźnego dryfu w wypowiedzi 30 s (LIPS-01)
  3. M/B/P domyka wargi w momencie dźwięku (`mouthClose: 1.0` z priorytetem) — test kontrolny (LIPS-02)
  4. Przejścia płynne: blend-in/out, additive blending z clampem, damping FPS-niezależny, wygaszanie do zera — zero skoków pozycji ust (LIPS-03)
  5. Awatar mruga proceduralnie podczas mowy (2,5-6 s, zamknięcie 80 ms / otwarcie 200 ms) — sygnał "żywości"

**Plans**: 5 plans

Plans:

- [x] 03-01: FaceController — state machine, epoch, jedyny właściciel morphów; interfejs `FaceDriver` (applyTargets/relaxToNeutral) implementowany na Three.js z synchronizacją sub-meshy mowy (docs/4, docs/1)
- [x] 03-02: Tabela mapowań EN → ARKit (znaki, dwuznaki z lookahead SH/CH/TH/PH/QU/WH/NG, heurystyka C, interpunkcja → mikropauza z domknięciem) — znormalizowany moduł danych (docs/3)
- [x] 03-03: Scheduler wizemów — kolejka z alignmentu, easing blend-in/hold/blend-out, additive blending z limitem, priorytet `mouthClose`, damping `1-exp(-λ·dt)`, reguła fundamentu (klucze bez wkładu → 0) (docs/3)
- [x] 03-04: Proceduralne mruganie + neutral idle między wypowiedziami (blinki podczas SPEAKING nie wyłączone) (docs/3 anty-robotyczność, docs/6)
- [x] 03-05: **Retrospekcja i korekta Fazy 4** — jakość wizemów na realnych głosach (co się nie zgadza w tabeli), tuning λ/dampingu, artefakty sub-meshy → aktualizacja planów Fazy 4 + sync `docs/3`

### Phase 4: Barge-in i szlif PoC

**Goal**: PoC kompletny: naturalne przerwania, twardość, metryki — spełnione wszystkie kryteria akceptacji PoC z docs/0.
**Depends on**: Phase 3
**Requirements**: CONV-02, CONV-03, CONV-04, CONV-05, AVAT-02, ROB-02
**Docs refs**: `docs/4-audio-and-barge-in.md` (sekwencja przerwania, epoch++, hardStop, RELAXING 150-300 ms, race conditions), `docs/0-roadmap-poc-mvp.md` (kryteria akceptacji PoC + rejestr ryzyk), `docs/2` (`agent_response_correction`, vad_score w UI)
**Success Criteria** (what must be TRUE):

  1. Przerwanie użytkownika w dowolnym momencie wypowiedzi: audio stop < 50 ms, twarz neutral < 300 ms, zero zamrożeń miny — 10/10 losowych przerwań (CONV-03, CONV-04)
  2. Opóźnione eventy audio po `interruption` (race WS) ignorowane przez epoch — zero "uwięzionych" chunków
  3. TTFB < 1,5 s od końca wypowiedzi użytkownika (telemetria: `user_transcript` → pierwszy `audio`; CONV-02)
  4. Rozmowa 10 min: 60 FPS w mowie (AVAT-02), brak wycieków audio nodes (CONV-05), reconnect działa (ROB-01 z F2)
  5. HUD telemetrii dev: TTFB, drift log, FPS, `vad_score`, transkrypcja z `agent_response_correction` po przerwaniu (ROB-02)

**Plans**: 4 plans

Plans:

- [x] 04-01: Obsługa `interruption` end-to-end — epoch++ w AudioEngine i FaceController, `hardStop()` węzłów, RELAXING twarzy, `agent_response_correction` w transkrypcji HUD (docs/4)
- [x] 04-02: Telemetria + obsługa błędów — TTFB/drift/FPS w HUD, `vad_score` wskaźnik, reconnect backoff, graceful degrade (brak mic/WebGL) (docs/0, docs/2)
- [x] 04-03: Przebiegka akceptacyjna PoC — checklist z docs/0 (latencja, dryf 30 s, 10× barge-in, 10 min leak-free, FPS, rozmiar modelu) — wyniki zapisane w VERIFICATION.md fazy
- [x] 04-04: **Retrospekcja PoC i korekta Fazy 5** — decyzja go/no-go MVP na danych (nie na vibes): realne wąskie gardła (GPU vs sieć vs mowa), co z listy MVP wypadło/doszło → aktualizacja zakresu i planów Fazy 5 + sync `docs/0`/`docs/4`; ekstract learnings (decyzje → PROJECT.md)

### Phase 5: Realizm i ożywienie

**Goal**: Awatar MVP cz. 1: skóra "prześwituje" (SSS), mówi po polsku, żyje między zdaniami.
**Depends on**: Phase 4
**Requirements**: AVAT-05, AVAT-06, LIPS-04
**Docs refs**: `docs/5-shaders-and-realism.md` (etap 2: pre-integrated SSS przez `onBeforeCompile` — wrap diffuse, translucency term, maska grubości, `customProgramCacheKey`; presety jakości GPU; realizm detali: oczy/włosy/zęby), `docs/3` (moduł PL: dwuznaki sz/cz/rz/ch, dź/dż, nosówki ą/ę), `docs/6` (sakkady, mikroruchy głowy szumem Perlina, idle sway, kolejność ROI ożywienia)
**Success Criteria** (what must be TRUE):

  1. SSS widoczny na uszach/nosie/wargach pod kontr-światłem (A/B zrzuty przed/po — LIPS… AVAT-05) z presetem wyłączanym na słabych GPU (60 FPS utrzymane)
  2. Pełny flow PL: pytanie po polsku → odpowiedź z poprawnym lips-synciem dwuznaków i nosówek (LIPS-04, kontrola wzrokowa `szczypczyzna`)
  3. Oczy patrzą "żywo": sakkady + shared attention (na użytkownika gdy mówi agent, w bok gdy "myśli") (AVAT-06)
  4. Mikroruchy głowy (1-2°, 0,2-0,5 Hz) i idle sway — amplituda redukowana podczas mowy (AVAT-06)

**Plans**: 5 plans

Plans:

- [x] 05-01: Pre-integrated SSS — `onBeforeCompile` (wrap diffuse + translucency term + maska grubości z albedo), uniformy tuningu, `customProgramCacheKey`, preset GPU quality-gate, A/B zrzuty referencyjne (docs/5)
- [x] 05-02: Moduł mapowań PL — dwuznaki (sz, cz, rz, ch, dź, dż), nosówki ą/ę, ł/ś/ć/ń/ź/ż; test wzrokowy na zdaniach kontrolnych PL (docs/3)
- [x] 05-03: Sakkady + shared attention — `eyeLook*` proceduralnie, cele co 1-4 s, koordynacja ze stanem agenta (docs/6)
- [x] 05-04: Mikroruchy głowy (Perlin na kościach Neck/Head, redukcja w mowie) + idle sway oddechu (docs/6)
- [ ] 05-05: **Retrospekcja i korekta Fazy 6** — koszt FPS SSS na realnym sprzęcie, jakość PL, czy ożywienie nie koliduje z mową → aktualizacja planów Fazy 6 + sync `docs/5`/`docs/6`

### Phase 6: Produktyzacja MVP

**Goal**: MVP kompletny: emocje sterowane agentem, bezpieczeństwo (signed URL), agent as code, UI produktowe, kryteria akceptacji MVP z docs/0.
**Depends on**: Phase 5
**Requirements**: ROB-03, ROB-04, ROB-05, ROB-06
**Docs refs**: `docs/6-opensource-analysis-and-future.md` (wariant 1 emocji: client tool `set_emotion` + prompt instrukcje; baza emocjonalna pod wizemy, wolniejszy damping), `docs/2` (signed URL z backendu, konfiguracja CLI as code, client_events), `docs/0` (kryteria akceptacji MVP)
**Success Criteria** (what must be TRUE):

  1. Awatar wyraża emocje: agent wywołuje `set_emotion` → mimika bazowa pod wizemami mowy (bez przeskoków), test na scenariuszu emocjonalnym (ROB-05)
  2. Klucz API niewidoczny w DevTools/Network; rozmowa idzie przez signed URL z backendu; agent prywatny (ROB-03)
  3. Prompt/głos/model agenta wersjonowane w repo przez ElevenLabs CLI (ROB-04)
  4. UI: mute, wybór urządzeń we/wy, wskaźnik stanu (listening/speaking/thinking), transkrypcja (ROB-06)
  5. Checklist akceptacyjny MVP z docs/0 w całości zielony (cold load, barge-in 10/10, PL, prywatność, SSS A/B)

**Plans**: 5 plans

Plans:

- [x] 06-01: Emocje — client tool `set_emotion` (rejestracja w konfiguracji agenta, instrukcje w prompcie) → FaceController emotionBase pod wizemami, damping λ~3-6, `client_tool_result` zwrotny (docs/6)
- [x] 06-02: Agent as code + prywatność — konfiguracja przez ElevenLabs CLI w repo; backend endpoint `/signed-url` (xi-api-key server-side) → klient (docs/2)
- [x] 06-03: UI produktowe — mute mikrofonu (`setMicMuted`), wybór urządzeń, wskaźniki stanu, transkrypcja live z korekcjami (docs/2, docs/6)
- [x] 06-04: Przebiegka akceptacyjna MVP — pełny checklist z docs/0 + testy 10× barge-in, 10 min rozmowy, zapis wyników w VERIFICATION.md fazy
- [ ] 06-05: **Zamknięcie milestone'u MVP i plan Fazy 2** — retrospekcja całości (PoC→MVP): outcome'y decyzji w PROJECT.md (✓ Good / ⚠️ Revisit), wymogi → Validated, sync całości docs/, decyzje zakresowe dla Fazy 2 (Tryb B? gesty? MetaHuman?) → sekcja v2/EXP w REQUIREMENTS.md

### Phase 7: Fonemowy lip-sync EN — naprawa płaskości ⏸ (WSTRZYMANA)

> **Status (2026-09-02):** prace nad A2F (Fazy 8–10) mają priorytet. Plany 07-01..07-03 wykonane;
> **07-04 (manualny UAT) odroczony — resume po Fazie 10**. Kod fazy 7 pozostaje aktywny domyślnie
> (LIVE wizemy), nic nie jest cofane.

**Goal**: Mowa EN ma widoczną charakterystykę fonemów — domknięcia M/B/P, odróżnialne F/V, S/Z, O/U, A — bez fantomowych ruchów na literach niemych, z timingiem nadal zakotwiczonym w alignmentcie ElevenLabs.
**Depends on**: Phase 6
**Requirements**: LIPS-05, LIPS-06, LIPS-07 (+ re-walidacja LIPS-01, LIPS-02)
**Docs refs**: `docs/3-lip-sync-and-coarticulation.md` (tabela mapowań, koartykulacja — zaktualizowana w 07-04), `.planning/phases/07-fonemowy-lip-sync-en/07-CONTEXT.md` (diagnoza: podwójna attenuacja amplitud + za wolna lambda + char→viseme bez G2P)
**Success Criteria** (what must be TRUE):

  1. Badge HUD dev pokazuje źródło alignmentu per sesję; ALIGN: EL potwierdzone (fallback wykrywalny, nie cichy) (LIPS-07)
  2. M/B/P: efektywny mouthClose ≥ 0.85 — widoczne pełne domknięcie warg w mowie (LIPS-06, re-walidacja LIPS-02)
  3. Litery nieme ("know", "though", "listen") nie generują ruchów ust bez dźwięku; "question" = 2 wizemy dla /ʃən/, nie 4 (LIPS-05)
  4. Wartości tabeli wizem są efektywne (jedno mnożenie × scale profilu, default 1.0); lambda per grupa mięśni (domknięcie ~1.7×, żuchwa ~1.55×, okrągłe ~1.0×, smile ~0.45×) (LIPS-06)
  5. Fallback bez alignmentu = tylko jawOpen ∝ energia RMS, bez fałszywych samogłosek (LIPS-07)
  6. Timing bez regresji: 30 s wypowiedzi bez dryfu (oś `AudioContext`), barge-in < 300 ms do neutralu, 60 FPS (re-walidacja LIPS-01, CONV-04, AVAT-02)
  7. G2P leniwie ładowane (osobny chunk, nie blokuje startu); degradacja do ścieżki char gdy niedostępne — awatar zawsze mówi

**Plans**: 4 plans

Plans:

- [x] 07-01: Diagnostyka źródła alignmentu — telemetria + badge HUD (EL vs fallback) + fallback akustyczny jaw-only bez fałszywych samogłosek (LIPS-07)
- [x] 07-02: Amplitudy — usunięcie podwójnej attenuacji w schedulerze (wartości tabeli = efektywne), pełne domknięcie M/B/P (closeScale ~1.0, usunięcie capa 0.28+0.5×jaw), lambda per grupa mięśni, presety = mnożniki 0.85/1.0/1.15 (LIPS-06)
- [x] 07-03: Warstwa fonemowa EN — CMUdict (`cmu-pronouncing-dictionary`, leniwy import) + reguły OOV, merge czasu (timing słów z EL, litery nieme wchłaniane), tabela ARPAbet→wizemy, integracja w FaceController z degradacją do char-path (LIPS-05)
- [ ] 07-04: Weryfikacja — przełącznik A/B phoneme/char w HUD, manualny UAT na agencie EN (fonemy, domknięcia, dryf, barge-in, FPS, badge ALIGN), zapis 07-VERIFICATION.md + sync docs/3

### Phase 8: Zunifikowany tor animacji + barge-in (rdzeń, bez GPU)

**Goal**: Jeden mechanizm napędzania twarzy dla dwóch źródeł animacji — (a) LIVE wizemy (obecne) i (b) absolutny strumień ramek (A2F/neuronowe) — ze wspólnym barge-in (epoka), jednym właścicielem morphów i state machine. Całość czysto kliencka, testowalna bez GPU (ramki syntetyczne).
**Depends on**: Phase 6 (Faza 7 wstrzymana) — **start po review-unifikacji A2F↔wizemy** (wynik przeglądu może zmienić zakres)
**Requirements**: UNA-01, A2F-01
**Docs refs**: `docs/7-audio2face-cloudrun.md` (architektura docelowa), `docs/4-audio-and-barge-in.md` (epoka/barge-in), `.planning/phases/08-unified-animation-core/08-CONTEXT.md`
**Success Criteria** (what must be TRUE):

  1. FaceController ma dwa tryby animacji: `viseme` (scheduler + koartykulacja) i `frames` (wartości bezwzględne z ramek, bez wygładzania) — przełączalne w runtime
  2. Barge-in działa IDENTYCZNIE w obu: `epoch++` → drop ramek/queue + relaks twarzy <300 ms; brak pisarzy poza FaceController
  3. W trybie `frames` proceduralne mruganie jest wyłączalne (A2F niesie własne oczy) — domyślnie OFF w tym trybie
  4. Parser/normalizer wyjścia A2F (ARKit PascalCase, 52 shape'y) → nasz słownik morphów; nieznane shape'y pomijane bez błędu; JSON → tablica ramek `{timeSec, weights}`
  5. Playback ramek na osi `AudioContext.currentTime` (gapless z audio) — test z syntetycznym audio+ramkami: twarz trafia w ramki z dokładnością < 1 klatki
  6. Pełne pokrycie testami (`npm test`): nowe moduły + regresja faz 1–7

**Plans**: 4 plans

Plans:

- [x] 08-01: Absolutny tor ramek w FaceController — tryb `frames` (`feedFrames`/ramki wg `ctx.currentTime`), przełącznik trybu, barge-in (epoka) dla ramek, wyłączanie proceduralnego mrugania, state machine RELAXING po końcu ramek (testy)
- [x] 08-02: Parser/normalizer A2F — JSON `{fps, frames[{frame_time, blendshapes}]}` → `PoseFrame[]`, mapowanie ARKit PascalCase → nasz słownik (`shape-normalizer`), pomijanie nieznanych, walidacja (testy)
- [x] 08-03: Playback E2E (bez GPU) — nagranie ramek z pliku + audio → odtwarzanie gapless przez AudioEngine i FaceController(frames); tryb demo "frames" w HUD z syntetycznymi danymi (testy integracyjne)
- [ ] 08-04: Weryfikacja rdzenia (⏳ UAT przez Studio → Animacja po F11; 08-VERIFICATION.md przy domknięciu) — checklist: oba tryby, barge-in <300 ms, brak dryfu 30 s (syntetyczne), 60 FPS, regresja `npm test`; zapis 08-VERIFICATION.md

### Phase 9: Lokalny PoC NVIDIA Audio2Face (RTX 3090)

**Goal**: Działający lokalnie, bezgłowy Audio2Face (kontener NVIDIA/Docker) wystawiony przez REST wrapper — E2E offline: wav → ramki → playback w aplikacji, przełącznik A/B (LIVE wizemy vs A2F), porównanie jakości i barge-in. Zero kosztów chmury.
**Depends on**: Phase 8
**Requirements**: A2F-02, A2F-03, A2F-04
**Docs refs**: `docs/7-audio2face-cloudrun.md` (§4C lokalnie, §5 format), `docs/en-visemes.md` (§6 zdania kontrolne)
**User setup**: RTX 3090 (24 GB) + CUDA 12.8+/TensorRT 10.13+ (Windows, bez kontenerow lokalnie; obraz produkcyjny Fazy 10 buduje Podman Desktop), konto Hugging Face (click-through licencji A2E; wagi NVIDIA Open Model License — darmowe), narzędzia `gcloud` niepotrzebne (później w Fazie 10)
**Success Criteria** (what must be TRUE):

  1. Audio2Face-3D SDK (MIT) działa lokalnie na RTX 3090 (TRT engines prebuild); realne wyjście zdumpowane do fixture; rig ARKit-52 wyekstrahowany z `avatar.glb` dla solvera
  2. Wrapper REST (FastAPI) `/predict`: wejście `.wav` (mono 16–44.1 kHz) → wyjście JSON ramek (52 ARKit wg solvera na naszym rigu, PascalCase, gzip, bez capu długości) wg formatu z docs/7 §5; RTF < 1× długość audio na RTX 3090
  3. Aplikacja odtwarza offline: audio + ramki zsynchronizowane (playback gapless); przełącznik HUD `LIVE visemes` / `A2F (lokalny)` działa bez przeładowania
  4. Barge-in w trybie A2F: stop audio <50 ms, twarz neutral <300 ms (drop reszty ramek przez epokę)
  5. Porównanie jakości na zdaniach kontrolnych (docs/en-visemes.md §6) — raport 09-VERIFICATION.md + go/no-go do chmury
  6. Testy: pytest (wrapper: walidacja wejścia/wyjścia na syntetycznym audio), regresja `npm test` (klient)

**Plans**: 5 plans

Plans:

- [ ] 09-01: Środowisko lokalne A2F — klon SDK (MIT) + modele HF (v3.0 primary) + TRT engines prebuild, rig ARKit-52 z avatar.glb (extract_rig.py), dump realnego wyjścia do fixture; notatka setupu w docs (a2f-local-setup.md)
- [ ] 09-02: Wrapper REST `/predict` (FastAPI) — akceptacja wav (resample mono 16 kHz), A2F v3.0 + IBlendshapeSolver na naszym rigu, konwersja na JSON ramek (gzip, carriesEyes, emotions[]); pytest na fixture z 09-01
- [ ] 09-03: Integracja offline w aplikacji — konfiguracja URL lokalnego serwisu, generowanie demo wav (ElevenLabs lub gotowy plik), POST → zapis ramek, playback trybem `frames` z Fazy 8
- [ ] 09-04: Przełącznik A/B + UX — HUD `LIVE / A2F`, te same zdania kontrolne, metryki czasu przetwarzania; barge-in w trybie A2F (test 10×)
- [ ] 09-05: Ocena jakości i go/no-go — nagrania obu rozwiązań, checklist naturalności/rozróżnialności wizemów, zapis 09-VERIFICATION.md, decyzja o Fazie 10

### Phase 10: A2F w chmurze — Cloud Run MVP (po lokalnym go/no-go)

**Goal**: Przeniesienie sprawdzonego wrappera A2F do Google Cloud Run z GPU L4 — **wyłącznie scale-to-zero (płacimy tylko za przetwarzanie; min-instances=0 bez wyjątków)** — z obsługą cold startu, autoryzacją i kontrolą kosztów; przełącznik `A2F (cloud)` w aplikacji. **Start wyłącznie po pozytywnym go/no-go z Fazy 9.**
**Depends on**: Phase 9 (go/no-go)
**Requirements**: A2F-05
**Docs refs**: `docs/7-audio2face-cloudrun.md` (§1–4, §6), `.planning/phases/10-a2f-cloud-mvp/10-CONTEXT.md`
**User setup**: konto GCP + quota L4 w regionie, `gcloud` (deploy przez agenta AI z CLI/MCP), budżet/alarm
**Success Criteria** (what must be TRUE):

  1. Kontener z wrapperem (SDK MIT, TRT prebuild) zdeployowany na Cloud Run (L4, scale-to-zero, no-zonal-redundancy, concurrency=1); `/status` i `/predict` odpowiadają po cold starcie
  2. Strategia cold startu: asynchroniczny front + pomiar czasu do 1. ramki (5×, budżet 0,5–1,5 min) — **bez prewarm/min-instances**; jeśli cold start nieakceptowalny → NO-GO chmury (polityka kosztowa)
  3. Autoryzacja: endpoint niepubliczny (IAM/klucz przez proxy) + CORS tylko dla naszej domeny; brak sekretów w kliencie
  4. Kontrola kosztów: metryki requestów/czasu do 1. ramki + alarm budżetowy; koszt per request ≈ $0,02–0,1 (min 1 min billable)
  5. E2E w aplikacji przez przełącznik (audio → cloud /predict → playback), barge-in <300 ms; `npm test` zielone; 10-VERIFICATION.md

**Plans**: 4 plans

Plans:

- [ ] 10-01: Deployment kontenera na Cloud Run (L4) — Dockerfile prod, `gcloud run deploy --gpu`, healthcheck, `/status`; pomiar cold startu
- [ ] 10-02: Bezpieczeństwo i topologia — niepubliczny endpoint + klucz/IAP, CORS, konfiguracja URL w aplikacji (`settings`), tryb "cloud"
- [ ] 10-03: UX cold startu + koszty — asynchroniczny front (bez prewarm/min-instances — polityka pay-per-processing), komunikaty oczekiwania w UI, telemetria requestów+czasu do 1. ramki, alarm budżetowy
- [ ] 10-04: UAT chmury — E2E, porównanie z lokalnym (jakość/latencja/koszt), barge-in, zapis 10-VERIFICATION.md

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6, następnie **8 → 9 → 10** (A2F), a **Faza 7 ⏸ (UAT) wznawia się po Fazie 10**.
**Phase 11 (UI) startuje po UAT 08-04 i biegnie równolegle z Fazą 9** (która czeka na instalacje sprzętowe po stronie człowieka); Faza 10 dokłada źródło „A2F (cloud)" do rejestru źródeł animacji z F11.

**v1.1 (Fazy 11.1–18)**: kolejność rekomendowana — **18-01 (secrets scan) najpierw** (repo publiczne), potem **11.1 → 11.2 → 12 → 13 → 15 → 16 → 17 → 14 → 18 (reszta)**.
- [ ] 18-01 — security scan, policy and production CSP reviewed. Embed verified after 11.1-01; headless browser loaded the showcase GLB after the CSP fix. Listen and compressed GLBs still require production verification.
Fazy wstawione 2026-11-19 (refactoring.md, Rewizja/Rewizja 2): 11.1 (bezpieczeństwo embed + bugi spoza planów 12–18) przed 11.2 (efekt „wow” dla widza); obie przed 12, bo 12 tłumaczy kod, a nowy kod z 11.x pisany jest od razu po angielsku. Kolejność 12–18 bez zmian (12-CONTEXT §6.2).
Uzasadnienie: 12 przed 13/14/15/16/17 (tłumaczenie komentarzy przed refaktorami — 12-CONTEXT §6.2); 15 przed 13-03 (screenshoty czekają na naprawiony light theme); 16/17 przed 14-05 (ARCHITECTURE.md pisany po ich zmianach) i przed promocją deep-dive'ów (16-07/17-06); 14-01/14-02 przed 18-03/18-04 (CI i ESLint konsumują typecheck + layering-rules); 13-03 i 18-05/18-06/18-07 zamykają milestone.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Fundament 3D | 4/4 | Complete    | 2026-09-01 |
| 2. Kanał głosowy ElevenAgents | 5/5 | Complete    | 2026-09-01 |
| 3. Lip-Sync i FaceController | 5/5 | Complete    | 2026-09-01 |
| 4. Barge-in i szlif PoC | 4/4 | Complete    | 2026-09-01 |
| 5. Realizm i ożywienie | 4/4 | Complete    | 2026-09-01 |
| 6. Produktyzacja MVP | 4/4 | Complete    | 2026-09-01 |
| 7. Fonemowy lip-sync EN | 3/4 | Paused (UAT deferred → po Faze 10) | - |
| 8. Zunifikowany tor animacji | 3/4 | Kod 08-01..03 done ✅; 08-04 UAT ⏳ przez Studio (razem z UAT F11) | - |
| 9. Lokalny PoC Audio2Face | 0/5 | Not Started (czeka na środowisko) | - |
| 10. A2F Cloud Run MVP | 0/4 | Not Started (po go/no-go z Fazy 9) | - |
| 11. UI dual-persona | 6/7 | Executed — kod 7/7, automated PASS; UAT manualny pending (11-VERIFICATION §3) | - |
| 11.1. Hardening & bugfix pack (INSERTED) | 5/5 | 11.1 automated gates passed. Manual UAT pending. Next: 11.2 wave 1. | - |
| 11.2. Showcase wow pack (INSERTED) | 7/9 | PARTIAL — executed 01, 02, 04-08; 03 (Listen recording) and 09 (hero capture) blocked on owner | - |
| 12. English language (i18n) | 7/7 | Executed; automated PASS; manual UAT pending (12-VERIFICATION §3) | - |
| 13. README recruiter showcase | 3/4 | PARTIAL — 13-01/02 complete, 13-04 partial, 13-03 blocked (visual capture, owner); READ-02 stale count FAIL; manual UAT pending | - |
| 14. Architecture guards | 6/6 | Executed; automated PASS; manual UAT pending (14-VERIFICATION §4) | - |
| 15. Web UI refactor | 7/7 | Executed; automated PASS; manual UAT pending (15-VERIFICATION §2-5) | - |
| 16. Animation mechanics refactor | 7/7 | PARTIAL — automated PASS; manual UAT and 5 behavior-change sign-offs DEFERRED-HUMAN | - |
| 17. Lip-sync phonemes refactor | 6/6 | PARTIAL — 17-05 live UAT DEFERRED-HUMAN; T-8 a2f-parser gap unowned | - |
| 18. CI/security/license/deploy | 5/7 | PARTIAL — 18-05 (demo) and 18-06 (hygiene) blocked (owner); 18-03 first CI run DEFERRED-HUMAN; 18-07 partial | - |
| 19. Safety net and true documents | 4/4 | Executed; automated PASS; first CI run of the browser check pending (needs a push) | 2026-12-25 |
| 20. Correct signal path | 11/11 | Executed; automated PASS; a real call by a person pending | 2026-12-25 |
| 21. One owner each | 3/3 | Executed; automated PASS; `set_emotion` waits for its entry in the dashboard (owner) | 2026-12-25 |
| 22. User layer and public demo | 10/10 | Executed; automated PASS; words, voice and a screen reader wait for a person | 2026-12-25 |
| 23. No dead ends | 4/4 | Executed; automated PASS; open points in 23-VERIFICATION | 2026-12-25 |
| 24. First view | 2/2 | Executed; automated PASS; open points in 24-VERIFICATION | 2026-12-25 |
| 25. Evidence | 3/3 | Executed; automated PASS; open points in 25-VERIFICATION | 2026-12-25 |
| 26. Ready to embed | 1/1 | Executed; automated PASS; open points in 26-VERIFICATION | 2026-12-25 |
| 27. Easier to change | 4/4 | Executed; automated PASS; open points in 27-VERIFICATION | 2026-12-25 |

### Phase 11: UI dual-persona i modularny frontend — user/studio, scene presets, porównywarka algorytmów

**Goal**: Przebudowany frontend z dwiema warstwami — czysty, ładny widok *user* (rozmowa + widoczne porównanie algorytmów LIVE/A2F na tej samej wypowiedzi) i schowane *studio* dla tweakera (`?studio=1`/skrót) z kalibracją, wizemami, inspektorem, A2F i telemetrią; pod spodem modularny frontend (SettingsStore z profilami i blokadami, panel registry, cienki `main.ts`), a scena dostaje presety tła/oświetlenia. Start po UAT 08-04, równolegle z Fazą 9.
**Depends on**: Phase 8 (klient frames/A2F gotowy + UAT 08-04 zamknięty); równolegle z Phase 9; Phase 10 dokłada źródło `A2F (cloud)` do rejestru źródeł (bez zmian shella).
**Requirements**: UI-01, UI-02, UI-03, UI-04, UI-05
**Docs refs**: `.planning/phases/11-ui-dual-persona-i-modularny-frontend-user-studio-scene-prese/11-CONTEXT.md` (decyzje), `docs/1` (warstwy abstrakcji), `docs/5` (oświetlenie/presety), `docs/6` (demo/prezentacja), `docs/0` (kryteria MVP), `TODO_humanInTheLoop.md`
**Success Criteria** (what must be TRUE):

  1. Domyślnie startuje tryb `user`: scena + dock rozmowy (Rozmowa/Stop, Wycisz, Przerwij) + segment algorytmu + captions; zero narzędzi dev na wierzchu. `?studio=1` lub skrót (Ctrl+Shift+D) odsłania studio; wybór persystuje (UI-01)
  2. „Porównaj" odtwarza **tę samą** wypowiedź w obu torach (to samo audio + alignment; A2F zasilony tym samym PCM) z chipsami A/B i opcjonalnym trybem blind „który lepszy?"; przełączenie algorytmu mid-turn nie tnie twarzy (deferToTurnEnd) (UI-02)
  3. Scena ma min. 3 presety (studio-dark / studio-soft / cinema + sync z motywem jasnym) przełączalne w runtime i wybieralne przez usera; domyślny preset trzyma 60 FPS @ 1080p (UI-03)
  4. Modularność: `main.ts` ≤ ~100 linii (composition root w `app/container.ts`); `hud.ts` rozbity na panele wg `panel registry` (`{id, title, mount, visibleIn: 'user'|'studio'}`); przeniesienie funkcji między personami = zmiana jednego pola; markup paneli w modułach, `index.html` tylko shell (UI-04)
  5. Jeden `SettingsStore`: wszystkie klucze localStorage w jednym schemacie, precedencja defaults → profil tweakera → user; profil export/import JSON; zablokowane ustawienia niewidoczne/disabled dla usera; `micSensitivity` podpięte albo usunięte (UI-05)
  6. `npm test` zielone (nowe: store precedencja/locki, ui-mode, panel registry, compare controller) + `npm run build` przechodzi; UAT F11 zapisany w 11-VERIFICATION.md

**Plans**: 7 plans

Plans:
**Wave 1**

- [x] 11-01: Fundament modułowy — `SettingsStore` (schemat v1 + `scenePresetManual`, precedencja defaults→studio→user, locki, write-through migracja legacy bez utraty kalibracji/wizemów), `UiMode` (`?studio=1`, Ctrl+Shift+D, persisted, `body[data-mode]`), `TypedEventBus` + shared UI primitives; bootstrap bez zmian wizualnych (UI-04, UI-05, UI-01)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 11-02: Composition root + kontrolery — `src/features/*` (conversation, animation, telemetry, scene), `AppEvents`/`AppServices`, `audio:chunk` z `sampleRate` (+ `getOutputSampleRate` w speech-backend), `src/app/container.ts`; `main.ts` ≤ ~100 linii (UI-04)

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 11-03: Shared UI + PanelRegistry + StudioShell — `dom/toast/loader/modal`, kontrakt `{id,title,icon,mount,visibleIn}`, lazy taby, per-panel error boundary, testy (UI-01)

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 11-04: Panele studia — Animacja/Wizemy/Inspektor/A2F/Sesja/Scena (1:1 z `hud.ts`) + nowe powierzchnie: ładowanie modelu (demo/.glb), locki ustawień, export/import profilu; usunięcie `hud.ts`, `settings-modal.ts`, markupa z `index.html` (UI-01, UI-05)
- [x] 11-05: Rdzeń porównywarki — `encodeWav`, `LastTurnBuffer` (jedno źródło PCM + sampleRate), `AnimationSourceRegistry` (F10 = wpis danych), `CompareController` (sekwencja A/B, blind, cancel, partial) + testy (UI-02)

**Wave 5** *(blocked on Wave 4 completion)*

- [x] 11-06: Warstwa user — dock rozmowy, status, captions, segment + Porównaj A/B, ustawienia z respektowaniem locków, mikrofon end-to-end (`deviceId`), a11y i stan błędu połączenia (UI-01, UI-02, UI-05)

**Wave 6** *(blocked on Wave 5 completion)*

- [ ] 11-07: Scene presets + szlif + UAT (kod gotowy; ⏳ UAT manualny pending — 11-VERIFICATION.md §3) — `SCENE_PRESETS` (studio-dark/soft/cinema/light) z tweenem 280 ms, tło/gradient z dispose, reduced-motion, picker usera, winieta CSS; docs + 11-VERIFICATION.md (60 FPS backstop, RMS < 1%) + retro F9/F10 (UI-03 + weryfikacja UI-01..UI-05)

### Phase 11.1: Hardening & bugfix pack (INSERTED) — v1.1

**Goal**: The public repo's embed widget cannot be driven by foreign pages (no opener attack, no remote agent change, no production wildcard), the agent id has one source of truth, every audio chunk carries its real sample rate, replaced avatars free their GPU memory, and the A/B comparison animates both lanes and reports failures honestly.
**Depends on**: 18-01 recommended first (secrets scan); no code dependency
**Requirements**: HARD-01..07
**Docs refs**: `11.1-CONTEXT.md` (threat model + locked decisions D-1..D-12); `refactoring.md` (Rewizja R2/R3/R9)
**Success Criteria** (what must be TRUE):

  1. Inbound postMessage accepted only from `window.parent` of a framed widget with an allowlisted/same origin; `document.referrer` unused; `avatar:set_agent` gone; `?allow_any_origin` dev-only
  2. Agent id = URL `?agent_id=` > Settings > default; nothing writes `elevenlabs_agent_id`
  3. `audio:chunk.sampleRate` equals the rate the PCM was generated at (demo 44100, live negotiated)
  4. `clearAvatar` disposes geometry/materials/textures/skeletons (never envMap); `avatarInfo` set before `avatar:loaded`
  5. A/B: LIVE lane in viseme mode, A2F lane in frames mode, mode restored; `run()` false on failure; empty turn → error toast

**Plans**: 5 plans

- [x] 11.1-01: Embed bridge hardening — framed-parent source check, no referrer, empty-origin reject, `set_agent` removed, dev-only wildcard, reply-to-origin, say cap (HARD-01..03) — wave 1
- [x] 11.1-02: agentId single source — pure `resolveAgentId`, injected getter, store-only writes, container reorder (HARD-04) — wave 2
- [x] 11.1-03: sampleRate threaded through `onAudioChunk` + first speech-backend tests (HARD-05) — wave 3
- [x] 11.1-04: `disposeObject3D` + `clearAvatar` wiring + `avatarInfo` ordering (HARD-06) — wave 1
- [x] 11.1-05: Compare lanes mode handling + honest results (HARD-07) — wave 1

### Phase 11.2: Showcase wow pack (INSERTED) — v1.1

**Goal**: A first-time viewer is impressed within 30 seconds without any setup: the real avatar loads with progress, can speak a recorded line with captions at the press of "Listen", looks better lit (working SSS, head-centred shadow, proper eyes/lashes/hair, softbox reflections), its lips close on P/B/M and stay in sync with the audible sound on any output device, and every failure is visible and recoverable.
**Depends on**: Phase 11.1 (sampleRate path, agentId source); owner accepted the MetaPerson license responsibility (2026-11-19)
**Requirements**: SHOW-01..10
**Docs refs**: `11.2-CONTEXT.md`; `refactoring.md` (Rewizja 2: R9/R10)
**Success Criteria** (what must be TRUE):

  1. User mode has a "Listen" action that plays a recorded TTS clip with real alignment and captions, through the same lip-sync path as live speech
  2. Mic denial, WSS failure, avatar load failure and missing WebGL each produce a visible, honest message; `?studio=1` does not persist
  3. Before/after screenshots show SSS on the face, head-centred shadows, eye/lash/hair fixes and softbox catchlights at ≥ 60 FPS on the reference machine (adaptive pixel ratio below)
  4. Lip clock uses audible time; P/B/M read as closed lips in Studio checks ("mama", "baby", "pop")
  5. `public/models/avatar.glb` committed; cold clone renders the real avatar; hero clip recorded for README

**Plans**: 9 plans

- [x] 11.2-01: Real avatar committed (`!public/models/avatar.glb`) + load progress + honest load error (SHOW-09) — wave 1
- [x] 11.2-02: Visible failure states — mic denied, WSS onError + max retries, loader on fallback failure, WebGL fallback copy, `?studio=1` session-only (SHOW-02) — wave 1
- [ ] 11.2-03: "Listen" demo — recorded TTS clip + real alignment JSON (`scripts/make-demo-clip.mjs`), same lip-sync path, captions (SHOW-01) — wave 2
  - Generator reviewed; original WAV and ElevenLabs alignment JSON pending at the blocking checkpoint.
- [ ] 11.2-04: Skin SSS from key light (view-space uniforms) + head-centred key shadow (SHOW-03, SHOW-04) — wave 3
- [ ] 11.2-07: Audible-time lip clock `src/audio/audible-clock.ts` + reduced `syncOffsetMs` (SHOW-05) — wave 3
- [ ] 11.2-05: Eyes keep GLB maps, cornea override removed, lashes/hair alphaToCoverage (SHOW-07) — wave 4
- [ ] 11.2-08: Bilabial closure via jaw≈0 + press + roll, low mouthClose (SHOW-06) — wave 4
- [ ] 11.2-06: Softbox PMREM environment + adaptive pixel ratio (SHOW-08) — wave 5
- [ ] 11.2-09: Hero capture for README (SHOW-10) — wave 6

### Phase 12: English language (i18n) — v1.1

**Goal**: The repository reads as English — docs, UI strings, comments, test titles, runtime messages, TODO — everything except README content (13) and repo plumbing (18), with functional Polish data (PL phoneme tokens, sentiment keywords, PL test phrase) explicitly protected by a gate.
**Depends on**: Nothing (first v1.1 phase; recommended before 13–17)
**Requirements**: I18N-01..08
**Docs refs**: `.planning/phases/12-english-language/12-CONTEXT.md` (inventory with grep evidence; decisions D1–D6), `12-DRAFT-glossary.md` (normative EN↔PL)
**Success Criteria** (what must be TRUE):

  1. 8 canonical doc renames via `git mv` (history preserved, rename-only commit); 10/10 docs translated; link integrity green
  2. All ~120 user-visible UI strings + ~40 dev strings English per the 12-05 map; `lang="en"`; functional PL data untouched (suite green proves it)
  3. `tests/language.test.ts` gate (diacritics + links) enforced in `npm test`; English `.planning/README.md` with rename map; archives 01–11 stay Polish by policy

**Plans**: 7 — 12-01 renames+gate · 12-02..04 docs waves + living-doc path repair · 12-05 UI strings · 12-06 comments · 12-07 tests + TODO + .planning index

### Phase 13: README — recruiter showcase — v1.1

**Goal**: An English README a reviewer can scan in 30 seconds and trust on every line — verified quickstart, honest status table, decision matrix, docs index on canonical names, with visual assets gated on 15 and badge/demo slots wired for 18.
**Depends on**: Phase 12 (canonical doc names; gate scope); 13-03 gated on Phase 15
**Requirements**: READ-01..06
**Docs refs**: `13-CONTEXT.md` (truthfulness audit — the current README claims "documentation stage, no code"; reality: 78 modules/204 tests), `13-DRAFT-README.md` (full draft)
**Success Criteria** (what must be TRUE):

  1. README rewritten from the draft; every factual claim verified at writing (truthfulness checklist in SUMMARY); zero stale claims
  2. Quickstart proven by a cold clone (13-02): install → dev → avatar renders (GLB in repo) with no setup; conversation = agent_id + mic; troubleshooting matches real error wording
  3. Visual assets (after 15): hero ≤ 300 kB, barge-in GIF ≤ 3 MB, light-theme shot, social card 1200×630 — slots swapped, alt text present
  4. Badge/demo/license slots documented with exact URLs for 18 to fill

**Plans**: 4 — 13-01 rewrite · 13-02 cold-clone quickstart · 13-03 assets (gated on 15) · 13-04 docs truthfulness sweep + retro

### Phase 14: Architecture — documentation, strictness, guards — v1.1

**Goal**: The architecture becomes visible (ARCHITECTURE.md at root), strict (full-project typecheck, `noUncheckedIndexedAccess`, zero `any`), and guarded (layering gate, lifecycle regression test) — plus dead modules removed. Document-and-guard, not restructure (16/17 own the surgery).
**Depends on**: Phase 12 recommended first (comment translation); 14-05 after 14-01..04; feeds 18-03/18-04
**Requirements**: ARCH-01..08
**Docs refs**: `14-CONTEXT.md` (measured import graph — zero module cycles; the app-contracts vs app-root split; 3 `any` casts; dead-code census), `14-DRAFT-ARCHITECTURE.md`
**Success Criteria** (what must be TRUE):

  1. `tests/layering.test.ts` enforces the measured layer stack as data (`layering-rules.ts` — single source, ESLint-ready for 18-04); baseline passes unchanged; negative self-test bites
  2. `npm run typecheck` covers src+tests (tsconfig.test.json); zero `any`; container dispose leaves zero bus handlers (regression test)
  3. `eleven-client-smoke.ts` + `model-cache.ts` deleted; legacy-bridge carries removal criteria; ARCHITECTURE.md published with event catalog, lifecycle table, 5 extension recipes — every claim file:line-verified

**Plans**: 6 — 14-01 strictness · 14-02 layering gate · 14-03 lifecycle · 14-04 dead code · 14-05 ARCHITECTURE.md · 14-06 retro

### Phase 15: Web UI refactor — v1.1

**Goal**: Design-token system (dark + working light theme), states matrix for every interactive surface, a11y (aria-live, targets), microcopy via `copy.ts`, icons, CSS hygiene — the user layer looks designed, not engineered.
**Depends on**: Phase 12 recommended first (UI strings EN before rewrite)
**Requirements**: UIX-01..11
**Docs refs**: `15-CONTEXT.md` (audit: 150 raw hex colors, 0 aria-live, broken light theme, ~120 PL strings), `15-DRAFT-ui-spec.md` (tokens, themes, states matrix)
**Success Criteria** (what must be TRUE):

  1. `style.css` driven by custom properties; light theme correct end-to-end; dead rules removed; ≥ 44 px targets; no text < 12 px
  2. aria-live on captions/status/algo status; inline error banners with retry; routine changes stop toast-spamming
  3. All user-visible strings flow through `src/app/copy.ts`; gates (ui-tokens + aria) enforce the contracts in `npm test`

**Plans**: 7 — 15-01 tokens · 15-02..0x per 15-CONTEXT waves · 15-VERIFICATION (visual UAT po fazie = wejście dla 13-03)

### Phase 16: Animation mechanics refactor — v1.1

**Goal**: The animation runtime deserves its showpiece status: exhaustive race-proof state machine (23-cell matrix), single-writer restored (gaze via provider), documented timebase, all 28 magic-number groups → named config, allocation-free hot path, third-source extensibility seam, dead code removed.
**Depends on**: Phase 12 recommended first; conscious sequencing with 14 (container.ts:285-287)
**Requirements**: ANIM-01..10
**Docs refs**: `16-CONTEXT.md` (transition matrix with coverage, G-1/G-2 gaze, census §6, allocations §7, dead code §9), `16-DRAFT-animation-runtime.md` → `docs/animation-runtime.md`
**Success Criteria** (what must be TRUE):

  1. All 23 state×event cells defined + tested incl. every race; interruption idempotent; dev tools can't cut a live turn
  2. FaceController the only morph writer again (gaze provider seam, carriesEyes gating, dead rAF relax loop removed); emotion-mix 0.3 in both tracks (intentional frames-mode change, parity-tested)
  3. Zero per-frame allocations in SPEAKING (both tracks) by construction; constants in one typed defaults module; `docs/3`/`docs/4` synced; runtime deep-dive promoted

**Plans**: 7 — 16-01 state machine · 16-02 single writer + render order · 16-03 timebase · 16-04 config+dead code · 16-05 hot path · 16-06 extensibility · 16-07 docs sync + deep-dive

### Phase 17: Lip-sync phonemes refactor — v1.1

**Goal**: The phoneme pipeline gets honest and lean: build-time-pruned CMU lexicon (~10k words, ≥ 95% hit-rate gate) instead of the 961 kB-gzip full dictionary, rule-based PL G2P (digraphs, softness-i, final devoicing, nasals), table-doc reconciliation, and a repeatable quality harness with UAT protocol.
**Depends on**: Phase 12 (functional PL data protection; file relocations update the 12-01 gate allowlist); table lane distinct from 16
**Requirements**: LIP-01..07
**Docs refs**: `17-CONTEXT.md` (A.1–A.12 with CMU measurements), `17-DRAFT-lipsync-deep-dive.md` → `docs/lipsync-deep-dive.md`
**Success Criteria** (what must be TRUE):

  1. G2P lexicon ships pruned (build-time script, hit-rate gate in tests); OOV rules cover word-internal silent letters; merge timing keeps phoneme spans inside word windows
  2. PL phoneme path rule-based (no dictionary), degrading to the char path honestly; jaw-only fallback surfaces its state to the user, never fakes vowels
  3. `phoneme-visemes.ts` is the documented source of truth (table-doc reconciliation); quality harness committed (fixture corpus + metrics + UAT protocol)

**Plans**: 6 — 17-01 lexicon · 17-02 merge+tables · 17-03 quality harness (automated) · 17-04 PL G2P · 17-05 UAT protocol · 17-06 fallback honesty + docs sync

### Phase 18: CI, security, license, deploy, hygiene — v1.1

**Goal**: The repo is credible at a glance and safe by construction: full-history secrets scan (public repo — priority 1), CI + badge, project rights notice + third-party notices + CONTRIBUTING + SECURITY, ESLint/Prettier (consuming 14's rule data), GitHub Pages demo (no live conversation by default — quota protection), `npm run verify` umbrella, and the hygiene/metadata close-out.
**Depends on**: 14-01 (typecheck) + 14-02 (layering-rules) for CI/ESLint; 13-01 slots; 13-03 social card
**Requirements**: QUAL-01..08
**Docs refs**: `18-CONTEXT.md` (license audit — package-lock: all permissive, zero copyleft; Pages feasibility + quota decision; hygiene inventory)
**Success Criteria** (what must be TRUE):

  1. Secrets: full git-history scan clean; SECURITY.md published; `.env` ignored; public-agent-id policy stated
  2. CI green on main (`npm ci` → typecheck → test → build), ≤ ~3 min, badge live; lint/format adopted with two labeled commits, layering rule single-sourced from 14-02
  3. All Rights Reserved LICENSE (owner-confirmed) + THIRD-PARTY-NOTICES + CONTRIBUTING; Pages demo live in demo mode (avatar + demo speech + synthetic A2F + bring-your-own agent_id); `npm run verify` reproducible from a cold clone; hygiene dispositions executed; milestone close-out prep delivered

**Plans**: 7 — 18-01 secrets (FIRST) · 18-02 license+contributing · 18-03 CI · 18-04 lint/format · 18-05 Pages demo · 18-06 hygiene+metadata · 18-07 verify umbrella + milestone close prep

### Phase 19: Safety net and true documents — v1.3

**Goal**: A browser check runs the real app in the repo and in CI, names are checked by the compiler, and no document claims what the code does not do.
**Depends on**: Phase 18 (`npm run verify`, CI)
**Requirements**: BASE-01..08
**Docs refs**: `19-CONTEXT.md`; `.planning/research/v1.3/01-architecture-analysis.md`; `.planning/research/v1.3/03-lead-audit.md` (D-05, D-14)
**Success Criteria** (what must be TRUE):

  1. A misspelled event name, a wrong payload and an unknown text slot do not compile
  2. `npm run smoke` opens the production build in Chrome, talks with a scripted agent and reports eight checks; CI runs it on every pull request
  3. Every reference in `ARCHITECTURE.md` names an existing file and name, and a test proves it
  4. Requirements, `README.md` and `SECURITY.md` claim only what the code does
  5. The build is at least twice as fast, and the page and the 3D picture are the same

**Plans**: 4 in waves 0 and 1 — 19-01 trace level, English leftovers, checked names · 19-04 current build tools (wave 0, one after the other) · 19-02 browser check in the repo and in CI · 19-03 documents tell the truth (wave 1; 19-03 is merged last)

### Phase 20: Correct signal path — v1.3

**Goal**: What the server, the microphone and the settings say arrives correctly: in the sound, on the lips, in the face and on the page.
**Depends on**: 19-01 (checked names); 19-04 (build tools)
**Requirements**: SIG-01..17, SIG-21..22
**Docs refs**: `20-CONTEXT.md` (decisions 20-D1 to 20-D10); `.planning/research/v1.3/03-lead-audit.md` (D-01, D-02, D-03)
**Success Criteria** (what must be TRUE):

  1. After an interruption nothing of the old answer is heard, and the next answer plays; a hang-up by the agent is final
  2. The lips move when the sound is heard, chunks follow each other without a gap, numbers are spoken as words
  3. The comparison names its tracks truthfully and asks no server before somebody wants it
  4. A wrong settings file cannot wipe the settings, and a failing panel takes only itself down
  5. The microphone is released after every error, and the server gets clean speech
  6. The page works under a sub-path and says honestly when the avatar is missing
  7. The 3D picture is the same as before (10 frames)

**Plans**: 10 in wave 1, at the same time, without a shared file (only 20-02 waits for 20-01) — 20-01 protocol truth · 20-02 mouth and playback timing · 20-03 spoken form for the mouth · 20-04 truthful comparison · 20-05 safe settings · 20-06 shell fixes · 20-07 microphone · 20-08 avatar rig and honest loader · 20-09 emotion words and even easing · 20-10 renderer details

### Phase 21: One owner each — v1.3

**Goal**: Whoever speaks last is heard completely, and the page always tells the truth about the conversation.
**Depends on**: Phase 20 (all plans); 19-02 (browser check); 19-03 (documents)
**Requirements**: OWN-01..11 (and the open ROB-05)
**Docs refs**: `21-CONTEXT.md` (decisions, contract with Phase 22, order); `.planning/research/v1.3/01-architecture-analysis.md` (section 6); `.planning/research/v1.3/03-lead-audit.md` (D-03, D-06, C1 to C6)
**Success Criteria** (what must be TRUE):

  1. One object starts and stops all sound; a sample and a comparison can be heard before the first conversation
  2. The page names microphone question, connecting, whose turn it is, muted and reconnecting, and the turn changes when the last sound was heard
  3. A server that does not answer gives a clear error within 11 s; Start, cancel, Start leads to one conversation
  4. After a lost connection and after a hang-up the sound that has arrived is heard to its end
  5. Without an avatar nothing starts a conversation, also not an embedding page
  6. The agent can choose the expression of the avatar
  7. The browser check knows no failure any more, and the 3D picture is the same as before (10 frames)

**Plans**: 2, one after the other — 21-01 one owner of playback (wave 2) · 21-02 one owner of the conversation (wave 3)

### Phase 22: User layer and public demo — v1.3

**Goal**: A visitor without microphone and without agent understands the page, knows before the first click that this is an AI, and makes the avatar speak with one click. A visitor in a conversation always sees whose turn it is and reads the words that are heard. A public build contains no agent of the owner.
**Depends on**: 21-02 (one owner of the conversation, `voice:session`); 20-03 (stage directions leave the written text); 20-08 (base path, missing avatar); 19-02 (browser check)
**Requirements**: USER-01..11
**Docs refs**: `22-CONTEXT.md` (decisions, contract with Phase 21, state table, layout, order of the plans); `.planning/research/v1.3/02a-ui-ux-analysis.md`; `.planning/research/v1.3/03-lead-audit.md` (D-05, D-07, D-08, D-10, D-15)
**Success Criteria** (what must be TRUE):

  1. The first screen says what the page is and that the character is an AI, in visible text and for screen readers, in the normal build, in the public build and inside an iframe; no button works before the avatar stands there
  2. One click on "Play demo" gives voice, matching lips and captions within 2.5 s, without microphone, agent or connection
  3. During a conversation the text above the dock names every state, the dock shows only buttons that do something now, and each error appears once with the next step
  4. The caption always shows the words that are heard now, never an old answer, and after an interruption only what was heard
  5. The developer comparison is a tab of the Studio; the page loads without a console error; the accessibility check finds nothing in the user layer and in the Studio
  6. `npm run build:public` builds the page for strangers and proves that it contains no agent id
  7. The 3D picture is the same as before (10 frames)

**Plans**: 7 in waves 4 to 6 — 22-01 comparison in the Studio · 22-02 state, dock and errors · 22-06 Play demo (wave 4, one after the other) · 22-03 first screen and presentation mode · 22-04 captions that follow the voice (wave 5, one after the other) · 22-05 Studio polish and own agent in Settings · 22-07 public build without a live agent (wave 6, at the same time)

---
*Roadmap konwencja: każda faza kończy się planem "Retrospekcja i korekta następnej fazy" — implementacja zawsze zmienia rzeczywistość; ten plan przenosi learnings do ROADMAP.md i docs/ zanim startuje kolejny epik.*
