/** How loud the microphone is, for the level bar that shows the visitor that it hears something. */

/** Loudness of one block: 0 at -55 dBFS or less, 1 at -15 dBFS or more. */
export function micLevel(pcm: Int16Array): number {
  let sum = 0;
  for (const sample of pcm) sum += sample * sample;
  if (sum === 0) return 0;
  const dbfs = 20 * Math.log10(Math.sqrt(sum / pcm.length) / 32768);
  return Math.min(1, Math.max(0, (dbfs + 55) / 40));
}

/** One value per 100 ms of sound: the loudest block of that time. */
export class MicMeter {
  private samples = 0;
  private loudest = 0;

  public push(pcm: Int16Array, sampleRate: number): number | null {
    this.samples += pcm.length;
    this.loudest = Math.max(this.loudest, micLevel(pcm));
    if (this.samples < sampleRate / 10) return null;
    const level = this.loudest;
    this.reset();
    return level;
  }

  public reset(): void {
    this.samples = 0;
    this.loudest = 0;
  }
}
