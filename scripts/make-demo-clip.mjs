// Makes the clip of "Play demo": public/demo/demo-hello.wav and demo-hello.json. To replace the clip, run one of the
// two ways in the root of the repository and commit the two files. The sound is stored as it was recorded.
//
// 1. With the ElevenLabs API. Costs credits. Needs ELEVENLABS_API_KEY; ELEVENLABS_VOICE_ID and ELEVENLABS_MODEL_ID
//    are optional.
//      node scripts/make-demo-clip.mjs --generate
// 2. From a finished fal.ai job with timestamps and output_format pcm_24000. Needs no key and no network.
//      node scripts/make-demo-clip.mjs --result result.json --pcm sound.pcm
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const TEXT =
  "Hello! I'm a digital person, and I live in your browser. My lips follow every sound of my voice. In a real conversation, you can interrupt me at any time, and I will stop and listen.";
const RATE = 24000;
/** Bit rates of MP3 by their number in the frame header, for MPEG 1 and for MPEG 2 and 2.5. */
const MP3_KBPS_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MP3_KBPS_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

/** An error whose text may be shown. All others may contain details of the request. */
class ClipError extends Error {}

const USAGE = `Usage:
  node scripts/make-demo-clip.mjs --generate                             record with the ElevenLabs API (costs credits)
  node scripts/make-demo-clip.mjs --result <file.json> --pcm <file.pcm>  use a finished fal.ai job`;

/** The command line is wrong: exit code 2, and nothing was sent. */
class UsageError extends ClipError {}

try {
  const options = readArguments();
  if (options) await makeClip(options);
  else console.log(USAGE);
} catch (error) {
  console.error(error instanceof ClipError ? error.message : 'Could not generate the demo clip.');
  process.exitCode = error instanceof UsageError ? 2 : 1;
}

async function makeClip({ result, pcm: pcmFile }) {
  const { text, pcm, alignment } = result ? await fromFal(result, pcmFile) : await fromElevenLabs();
  const metadata = { text, sampleRate: RATE, alignment: toMilliseconds(alignment) };
  if (!pcm.length || pcm.length % 2 || pcm.length > 0xffffffff - 36) throw new ClipError('Invalid PCM audio');

  await mkdir('public/demo', { recursive: true });
  await writeFile('public/demo/demo-hello.wav', Buffer.concat([wavHeader(pcm.length, RATE), pcm]));
  await writeFile('public/demo/demo-hello.json', JSON.stringify(metadata));
  console.log('Created public/demo/demo-hello.wav and demo-hello.json');
}

/** `null` when there is no option at all. An empty value is a mistake, never a silent choice of the paid way. */
function readArguments() {
  let values;
  try {
    ({ values } = parseArgs({ options: { generate: { type: 'boolean' }, result: { type: 'string' }, pcm: { type: 'string' } } }));
  } catch {
    throw new UsageError(USAGE);
  }
  const { generate, result, pcm } = values;
  if (generate === undefined && result === undefined && pcm === undefined) return null;
  const isFromFiles = !generate && Boolean(result) && Boolean(pcm);
  const isPaid = generate === true && result === undefined && pcm === undefined;
  if (!isFromFiles && !isPaid) throw new UsageError(USAGE);
  return values;
}

async function fromElevenLabs() {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new ClipError('Set ELEVENLABS_API_KEY');
  const voice = process.env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb';
  const model = process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2';
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=pcm_${RATE}`,
    {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: TEXT, model_id: model }),
    }
  );
  if (!res.ok) throw new ClipError(`ElevenLabs request failed (HTTP ${res.status})`);
  const { audio_base64: audio, alignment } = await res.json();
  if (typeof audio !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(audio)) {
    throw new ClipError('Invalid audio returned by ElevenLabs');
  }
  return { text: TEXT, pcm: Buffer.from(audio, 'base64'), alignment };
}

async function fromFal(resultFile, pcmFile) {
  const pcm = await readFile(pcmFile).catch(() => {
    throw new ClipError(`Cannot read ${pcmFile}`);
  });
  if (['ID3', 'RIFF', 'OggS'].some((start) => pcm.toString('latin1', 0, start.length) === start) || startsWithMp3(pcm)) {
    throw new ClipError('Ask fal.ai for output_format pcm_24000');
  }
  let result;
  try {
    result = JSON.parse(await readFile(resultFile, 'utf8'));
  } catch {
    throw new ClipError(`Cannot read ${resultFile} as JSON`);
  }
  const parts = [result?.timestamps ?? []].flat();
  const join = (name) => parts.flatMap((part) => part?.[name] ?? []);
  const alignment = {
    characters: join('characters'),
    character_start_times_seconds: join('character_start_times_seconds'),
    character_end_times_seconds: join('character_end_times_seconds'),
  };
  return { text: alignment.characters.join(''), pcm, alignment };
}

/** Two frames in a row. One header alone proves nothing: quiet sound also begins with the bytes FF FF or FF 00. */
function startsWithMp3(bytes) {
  const length = mp3FrameLength(bytes, 0);
  return length > 0 && mp3FrameLength(bytes, length) > 0;
}

/** Length of the MP3 frame (MPEG audio, layer III) whose header stands there, 0 when there is none. */
function mp3FrameLength(bytes, offset) {
  if (offset + 4 > bytes.length) return 0;
  const header = bytes.readUInt32BE(offset);
  const version = (header >>> 19) & 3; // 3: MPEG 1, 2: MPEG 2, 0: MPEG 2.5
  const layer = (header >>> 17) & 3; // 1: layer III
  if (header >>> 21 !== 0x7ff || version === 1 || layer !== 1) return 0;
  const kbps = (version === 3 ? MP3_KBPS_V1 : MP3_KBPS_V2)[(header >>> 12) & 15];
  const rate = [44100, 48000, 32000][(header >>> 10) & 3] / { 3: 1, 2: 2, 0: 4 }[version];
  if (!kbps || !rate) return 0;
  const padding = (header >>> 9) & 1;
  return Math.floor(((version === 3 ? 144 : 72) * kbps * 1000) / rate) + padding;
}

/** Checks the times of the letters and gives them the form that the app reads. */
function toMilliseconds(alignment) {
  const chars = alignment?.characters;
  const startSeconds = alignment?.character_start_times_seconds;
  const endSeconds = alignment?.character_end_times_seconds;
  if (
    !Array.isArray(chars) ||
    !chars.length ||
    !Array.isArray(startSeconds) ||
    !Array.isArray(endSeconds) ||
    chars.length !== startSeconds.length ||
    chars.length !== endSeconds.length ||
    chars.some((c) => typeof c !== 'string' || !c.length) ||
    startSeconds.some((s, i) => !Number.isFinite(s) || s < 0 || (i > 0 && s < startSeconds[i - 1])) ||
    endSeconds.some((e, i) => !Number.isFinite(e) || e < startSeconds[i])
  ) {
    throw new ClipError('Invalid character alignment');
  }
  const starts = startSeconds.map((s) => Math.round(s * 1000));
  const durations = endSeconds.map((e, i) => Math.max(0, Math.round(e * 1000) - starts[i]));
  return { chars, char_start_times_ms: starts, char_durations_ms: durations, source: 'elevenlabs' };
}

function wavHeader(dataLen, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + dataLen, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(dataLen, 40);
  return h;
}
