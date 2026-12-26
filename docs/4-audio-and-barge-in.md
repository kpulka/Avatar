# 4. Audio and Interruption Handling ("Barge-in")

## 📌 Two areas of responsibility

In Mode A ([docs/2](2-elevenlabs-wss-integration.md)) **the server detects the interruption** (the agent listens all the time; when the user starts speaking while the agent's utterance is in progress, ElevenLabs stops the generation and sends the `interruption` event + `agent_response_correction`). The client is responsible only for:

1. **Immediate stop of playback** of the scheduled audio.
2. **Cancelling the viseme queue** and a smooth relaxation of the face.
3. Clean-up of scheduled but not yet played chunks.
4. **Dropping audio of the old answer that arrives late** ([docs/2](2-elevenlabs-wss-integration.md#which-audio-is-dropped)).

The "Skip" button does the same without the server, which then goes on sending the old answer.

In Mode B (our own pipeline) we additionally need our own VAD and closing of the TTS stream — see the section at the end.

---

## 🎵 AudioEngine — Web Audio API

### Why Web Audio, not `<audio>`?

* **Gapless**: we schedule chunks on the precise `ctx.currentTime` axis — no seams between packets.
* **Immediate stop**: `node.stop()` without pop/click + clean-up of scheduled nodes.
* **Shared time axis for lip-sync**: visemes and sound are scheduled on the same clock — this is the condition for synchronization ([docs/3](3-lip-sync-and-coarticulation.md)).

### PCM, not mp3 — important

The ElevenAgents agent streams **raw PCM 44.1 kHz** by default (`agent_output_audio_format` from `conversation_initiation_metadata` — we read it at startup, we do not hardcode it). We avoid `decodeAudioData` (designed for files; decoding mp3 on chunks can add gaps/breaks from the encoder):

```javascript
class AudioEngine {
  constructor() {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.activeNodes = [];
    this.tailTime = 0;     // end of the last scheduled audio
    this.epoch = 0;        // "generation" number — see below
  }

  // After a user gesture (click "Talk") — browser autoplay policy!
  async unlock() { if (this.ctx.state === 'suspended') await this.ctx.resume(); }

  playChunk(pcmBytes, sampleRate = 44100) {
    const buffer = this.ctx.createBuffer(1, pcmBytes.length / 2, sampleRate); // mono, 16-bit
    buffer.copyToChannel(this.toFloat32(pcmBytes), 0);

    // Gapless: exactly at the end of the queue. The prebuffer is only for a queue that has run empty
    const now = this.ctx.currentTime;
    const start = this.tailTime > now + 0.005 ? this.tailTime : now + 0.08;
    this.tailTime = start + buffer.duration;

    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.master);
    node.start(start);                     // may be "in the future" — that is OK
    this.activeNodes.push(node);
    node.onended = () => {
      const i = this.activeNodes.indexOf(node);
      if (i !== -1) this.activeNodes.splice(i, 1);   // no node leaks
    };
    return start;                          // !! FaceController schedules visemes relative to THIS time
  }

  toFloat32(bytes) {
    const out = new Float32Array(bytes.length / 2);
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    for (let i = 0; i < out.length; i++)
      out[i] = view.getInt16(i * 2, true) / 32768;
    return out;
  }
}
```

**Prebuffering**: the first chunk of a queue starts 80 ms after it arrives (`PREBUFFER_SEC` in `src/audio/audio-engine.ts`), which absorbs small network jitter. Every further chunk starts exactly at the end of the queue, also when less than 80 ms are left: a second prebuffer would be heard as a gap. The buffer does not adapt to the network. When a chunk comes too late, the queue runs empty and the next chunk is a first one again.

---

## When the browser stops the sound

A telephone call, another app or a policy of the browser can suspend the audio context during a call (`suspended`, in Safari also `interrupted`). Its clock stands then: nothing is heard, no answer ends, and the microphone, which runs in the same context, sends nothing. `watchSound` (`src/features/sound-watch.ts`) treats every state but `running` alike:

| When | What |
| :--- | :--- |
| at once, and at every click, touch and key on the page | `resume()`. Outside of a click its promise can stay open for ever, so nobody waits for it; `statechange` tells the result |
| after 0.5 s, during a call | the state says "Sound is paused. Click anywhere to go on" |
| after 20 s in the foreground | a call ends with the error `sound-lost`; a demo, a sample or a comparison ends without an error |

In a hidden page the visitor can repair nothing, so the 20 s begin when the page is seen again. Until then the limits of the agent end the call. A call is watched from its first click to its end, except while the browser asks for the microphone.

---

## 🔇 Mute

Nothing that was said while muted leaves the computer, also not after "Unmute". `MicCapture.setMuted` raises a generation number and sends it to the audio worklet with the new state. While muted the worklet records nothing, and at each change it forgets the chunk that it had begun. Every chunk carries the number of the time in which it was cut; `MicCapture` drops the others, for example one that waited in the queue of a busy page. The mute survives the replacement of a lost microphone, and every new call starts unmuted.

---

## 🛑 Barge-in — revised architecture

### Bugs we are fixing (they were in the previous version of this document)

1. **The `isInterrupted` flag + `setTimeout(200 ms)` reset** — race condition: a new utterance started within the 200 ms window would be **silently rejected**. Fix: an **epoch** — every start of an utterance increments a counter; all scheduled audio/visemes store the epoch in which they were created; after an interruption everything with the old epoch is ignored and cleaned up. Zero timers, zero time windows. (Audio that *arrives* after the interruption is another matter, see "Late audio".)
2. **Two modules write to `morphTargetInfluences`** (`updateMorphTargets` and a separate `smoothResetFace`) — the conflict between the writers caused the expression to jitter. Fix: **a single owner — `FaceController`** (state machine).
3. **AudioEngine managed the viseme queue separately** — visemes were outside interruption control. Fix: the viseme scheduler lives in `FaceController`, which listens to interruptions through the shared epoch.

### FaceController — state machine (single owner of the face)

```
IDLE ──(first audio chunk, epoch++)──► SPEAKING
SPEAKING ──(interruption / end of queue)──► RELAXING
RELAXING ──(all weights ≈ 0)──► IDLE
```

```javascript
class FaceController {
  constructor(faceDriver, audioEngine) {
    this.driver = faceDriver;
    this.engine = audioEngine;
    this.state = 'IDLE';
    this.epoch = 0;
    this.queue = [];                 // scheduled visemes (docs/3)
    this.relaxStartedAt = 0;
  }

  // Called on every audio event (docs/2)
  onAudioChunk(alignment, chunkStartTimeSec, epoch) {
    if (epoch !== this.epoch) return;               // defensive check
    if (this.state === 'RELAXING' || this.state === 'IDLE') {
      this.state = 'SPEAKING';                       // new utterance
      this.epoch = epoch;                            // = engine.epoch
    }
    for (let i = 0; i < alignment.chars.length; i++) {
      this.queue.push({
        epoch,
        shapes: mapCharToShapes(alignment.chars, i),  // table from docs/3 (with lookahead)
        startTimeSec: chunkStartTimeSec + alignment.char_start_times_ms[i] / 1000,
        durationSec:  alignment.char_durations_ms[i] / 1000,
      });
    }
  }

  // Called on the interruption event (docs/2) — idempotent (see the transition rules below)
  onInterruption() {
    this.queue.length = 0; this.frameBuffer = [];    // clear both tracks
    if (this.commitPendingMode()) return;            // a deferred mode switch lands on this boundary
    if (this.state === 'IDLE') return;               // nothing to relax from
    this.state = 'RELAXING';                         // SPEAKING relaxes, RELAXING re-anchors its timer
    this.relaxStartedAt = this.nowMs();
  }

    // Single loop — from the Three.js render loop, dt in seconds
  render(dt) {
    if (this.state === 'SPEAKING') {
      // algorithm from docs/3: sum of active visemes + damping, on the AUDIBLE audio clock
      const heardSec = this.audibleClock();
      this.renderSpeaking(heardSec, dt);
      if (this.queue.length === 0 && !this.engine.hasPendingAudio(heardSec)) {
        this.state = 'RELAXING';                     // natural fade-out when the last sound was heard
        this.relaxStartedAt = this.nowMs();          // injectable wall clock (see "Timebase contract")
      }
    } else if (this.state === 'RELAXING') {
      // Smooth return to neutral: ~150 ms cosine ease (decay-to-zero rule from docs/3)
      const t = (this.nowMs() - this.relaxStartedAt) / 150;
      if (this.renderRelax(Math.min(1, t)) === 0) this.state = 'IDLE';
    }
    // IDLE: the same procedural blinks/micro-movements (docs/6)
  }
}
```

### Interruption sequence (end-to-end)

```
User starts speaking while the agent's       User presses "Skip"
utterance is in progress                        │
        │ (detection on the ElevenAgents        │
        │  side — server VAD/turn-taking)       │
        ▼                                       ▼
{ "type": "interruption",                  ConversationController.skip()
  "interruption_event":                         │
    { "event_id": 12 } }                        │
        │                                       │
        │ audio below id 12 is dropped          │ the rest of this answer is dropped
        ├───────────────────────────────────────┘
        ▼
SpeechOutput.cancel(reason)          the only caller of hardStop()
        │
   ┌────┴──────────────────────────┐
   ▼                               ▼
AudioEngine.hardStop()        FaceController.onInterruption()
   • epoch++                     • epoch ignored in the check
   • stop() all nodes            • clear the viseme queue and the frame buffer
   • tailTime = 0                 • state → RELAXING (150 ms ease; IDLE stays IDLE)
                                  • mouth returns to neutral
                                     — never a "frozen face"
   └────┬──────────────────────────┘
        ▼
speech:interruption(reason)          only when sound was cut that had not been heard yet
```

The live answers, a sample phrase and a comparison share one output, `SpeechOutput` (`src/features/speech-output.ts`). Whoever wants to speak claims it, and the new claim ends the old one with the same steps. So nobody else calls `playChunk` or `hardStop`, and an answer that begins during a comparison is heard from its first chunk.

After its own `interruption` the server also stops generating. After the button it does not know that anything happened.

```javascript
hardStop() {
  this.epoch++;                       // invalidates everything scheduled (audio and visemes)
  for (const node of this.activeNodes) {
    try { node.onended = null; node.stop(); node.disconnect(); } catch (e) {}
  }
  this.activeNodes = [];
  this.tailTime = 0;
}
```

### What `agent_response_correction` does (and does not do)

After an interruption ElevenLabs sends `agent_response_correction` with the text the agent actually got to say. It goes only to an embedding page, as one more `avatar:transcript` of the agent. The page itself gets no event for it, and the emotion stays as it is. The page does not need it for the captions either: at `speech:interruption` it cuts the caption to the words that were heard (`src/features/caption-timeline.ts`), and answers that were queued behind it are not shown. It never touches audio or visemes either. Those are already invalidated by the epoch bump at the interruption: chunks and visemes of the old epoch are ignored, so a late correction cannot resurrect or re-time anything.

### Transition rules (hardened in Phase 16)

Every state × event cell has a defined, tested behavior (`tests/face-controller-transitions.test.ts`, `tests/race-condition-epoch.test.ts`, `tests/face-controller-clock.test.ts`). The rules that matter:

| Situation | Behavior |
| :--- | :--- |
| Interruption in `IDLE` | stays `IDLE`; a pending (deferred) mode switch is still committed |
| Interruption in `SPEAKING` | both tracks cleared → `RELAXING` from the current weights |
| Interruption in `RELAXING` (double barge-in) | stays `RELAXING`, the relax timer is **re-anchored** (bounded at 2 × 150 ms, never frozen) |
| Valid chunk / `feedFrames` in `RELAXING` | → `SPEAKING` (resume). Speech paths never zero-write morphs, so rapid turn-taking has no one-frame flicker |
| Stale-epoch chunk / frames in any state | ignored |
| Mode switch (viseme ↔ frames), immediate or deferred | always lands on a turn boundary and eases through `RELAXING` from the current weights — never a snap to neutral. Mid-turn requests are deferred to the end of the turn or the next interruption; `SpeechOutput` switches at once to the track that fits the data of a chunk (letters: `viseme`, a clip: `frames`), which drops a pending deferred switch by design |
| `testPhoneme` / `previewViseme` while `SPEAKING` | ignored — a calibrator button cannot cut a live turn |

### Single writer and per-frame layer order

`FaceController` is the **only** module that writes face morphs (`FaceDriver.applyWeight`); the driver's own rAF "relax" loop was deleted precisely because it was a second writer. Procedural layers are *providers* that hand values in: blink (`setBlinkProvider`) and gaze (`setGazeProvider`, eyeLook\* weights computed by `SceneController`, applied by `FaceController`). Bone regions have their own single owners: eyeball bones — `GazeSaccades` (via `SceneController`), head/chest — `HeadMicroMovements`. When an A2F clip `carriesEyes`, **all** procedural eye writers are switched off — blink, gaze morphs *and* eyeball bones.

Write order inside `FaceController.render` (later writers win):

1. blink → `eyeBlink*` (skipped when frames carry the eyes)
2. gaze morphs → `eyeLook*` (same `carriesEyes` gate)
3. scheduler → **speech subset only** (`jaw*`, `mouth*`, `tongue*`, `cheek*`, `nose*`), so the decay-to-zero rule of docs/3 can never zero eye or brow regions
4. emotion mix → `emotion.mixFactorSpeaking` (0.3) on speech shapes and on the non-speech emotion shapes (frames mode: clip-absolute shapes first, then the same mix on the rest)
5. manual overrides (HUD sliders / previews) — only while not `SPEAKING`

Per frame the app also runs `animationController.update` **before** `sceneController.update` (which calls `renderer.render`), so the picture shows this frame's pose, not the previous one.

### Timebase contract

One clock per concern, **no arithmetic across clocks**:

| Clock | Owns | Why |
| :--- | :--- | :--- |
| Audio clock (`audibleClock`: `AudioContext` time compensated for output latency) | viseme scheduling, frames playback (`baseSec + timeSec`), the end-of-turn test | lips must match what is *heard*, not what is queued |
| Wall clock (`nowMs`, default `performance.now`, injectable) | `RELAXING`, turn-boundary re-anchoring, blinking | the 150 ms ease-out is a UI-time ramp and a blink is not lip-synced: neither may stand still while the audio context is suspended, as it is before the first click; injectable so tests drive it by hand |
| rAF timestamp / `dt` (capped at 0.1 s by the render loop) | damping `1 − exp(−λ·dt)`, the part of the ease-out that one frame applies (`ease^(60·dt)`), emotion cross-fade, gaze/saccade scheduling | FPS-independent by construction; the cap makes integrators run in deliberate slow motion under very long frames |

All tuning constants live in `src/realism/anim-config.ts` ([docs/3](3-lip-sync-and-coarticulation.md)).

### Late audio: what the epoch does and what it cannot do

The epoch invalidates everything that was **scheduled before** the interruption: sound, visemes and frames that carry the old number are ignored. It cannot recognise a chunk that **arrives after** it. Such a chunk gets the new epoch like every other one, so the old answer would simply go on.

That decision is made on arrival, in `VoiceSession`, before anything is scheduled:

* **Interruption by the server**: its `event_id` is the first valid one. Audio with a lower id is dropped.
* **"Skip" button**: the rest of the answer is dropped, and the same happens when a sample phrase or a comparison cuts an answer, until its end is seen (`is_final`, `agent_response_complete`, the next `user_transcript`, an interruption by the server), or until no chunk has come for 2 s.

The complete table is in [docs/2](2-elevenlabs-wss-integration.md#which-audio-is-dropped). When both ways are possible, an old word that is still heard is better than a new answer that is lost.

---

## 🎤 Mode B: own interruption pipeline (Phase 2, outline only)

Without ElevenAgents we have to do the following ourselves:
1. **VAD**: Silero VAD (WASM) or WebRTC VAD on the microphone stream; threshold + hysteresis (300 ms hangover) so it does not fire on breathing.
2. **Interrupting the generation**: close the TTS WS (or `flush` + ignore the remaining chunks via the epoch).
3. **Turn-taking**: the decision "user is done vs. just breathing" — the hardest element; frameworks: Pipecat / LiveKit Agents / Speech Engine ([docs/6](6-opensource-analysis-and-future.md)).

---

## ✅ Audio quality checklist (PoC)

- [ ] `AudioContext` unlocked by a user gesture (autoplay policy).
- [ ] PCM chunks 44.1 kHz mono 16-bit (`agent_output_audio_format` read from the metadata).
- [x] 80 ms prebuffer before the first chunk of a queue, no gap between the chunks after it (`tests/audio-engine.test.ts`).
- [ ] All `AudioBufferSourceNode`s cleaned up in `onended` (no leaks in a 10-minute conversation).
- [x] Interruption: audio stop < 50 ms, face neutral < 300 ms, zero "trapped" chunks — verified by automated tests: `hardStop()` stops and disconnects every node synchronously (`tests/barge-in-pipeline.test.ts`), the face reaches `IDLE` at the 150 ms relax duration on the injected wall clock (`tests/face-controller-clock.test.ts`), stale-epoch chunks are dropped (`tests/race-condition-epoch.test.ts`), and so is audio of the old answer that arrives late (`tests/voice-session.test.ts`). Real-device latency (output device buffers) and the "interrupt 10× at random moments" feel check remain a manual UAT item.
