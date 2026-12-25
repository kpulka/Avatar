# Letter times by voice model

Measured on 2026-12-25 with the real agent of the avatar, three calls of 10 to 20 s, format `pcm_16000`.

| Model | Answers | What arrives |
| --- | --- | --- |
| `eleven_flash_v2` | 2 | Packets of about 1 s and more. The letters of each packet cover its sound (0.99 to 1.02) |
| `eleven_v4_turbo` | 5 | Packets of 47 to 947 ms. The first two to five have no letters. The letters of one packet cover 0.3 to 8.5 times its sound |

**What the times of `eleven_v4_turbo` mean.** They do not count from the start of the packet but from the end of the
letters before. In all five answers the sum of the letter spans is the length of the sound plus 80 ms. So the letters run
on a timeline of their own, and the letters of a packet begin up to about 0.3 s before its sound.

**What the app does today.** It takes the start of the packet as zero and stretches the letters to the length of the
packet (`src/audio/alignment-rescale.ts`). Packets without letters move the mouth by loudness. The observation of
2026-09-02 in that file ("ratio 0.56-2.5x") fits this explanation.

**Decision.** The agent of the avatar uses `eleven_flash_v2`. The code of the lips was not changed.

**If the livelier voice is wanted**: keep a running position of the letters for each answer, begin with it as soon as one
packet does not fit, allow letters before the start of their packet, and do not move the mouth by loudness when letters
come later. First find out with the recorded sound where the 80 ms belong (start or end). The recorded messages are on
the computer of the owner in `captures/real-call-2026-12-25/` (not in git).

Other facts from these calls: the first sound of an answer came about 1 s after a typed question (`gpt-6-luna`);
`set_emotion` was called and answered; "goodbye" ended the call by the tool `end_call`; `agent_response_complete` came
only after the sound had been played, and no packet had `is_final: true`. Refused calls close with the code 3000.
