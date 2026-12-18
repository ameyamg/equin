/**
 * Which captured frames carry a voice, measured against the room rather than
 * against one fixed level: a frame is voice when its RMS stands
 * {@link VOICE_OVER_FLOOR} above the room's floor (and above
 * {@link VOICE_RMS_MIN}). The floor is what the microphone hears between
 * words: it follows the quietest frames at once, and rises toward louder ones
 * only slowly ({@link FLOOR_RISE_DB_PER_S}), so a voice never becomes the
 * floor in the time it speaks, while a fan turned on, a louder room or the
 * browser's processing settling (its gain moves the floor 20 dB within a
 * capture, measured 2026-12-18) moves it within seconds.
 *
 * A fixed level (stage 4's −40 dBFS) held a loud room's pause open: its noise
 * was voice to it, so a turn never ended.
 */

/** Never voice below this, however quiet the room (≈ −50 dBFS). */
export const VOICE_RMS_MIN = 0.003;

/** A voice stands this far above the room's floor (×4, 12 dB). */
export const VOICE_OVER_FLOOR = 4;

/** How fast the floor rises toward louder frames. */
export const FLOOR_RISE_DB_PER_S = 3;

/** Floor kept above zero: a digital-silence frame must not pin it at nothing. */
const FLOOR_MIN = 0.0002;

export interface VoiceGate {
  /** The room's floor (RMS), null before the first frame. */
  floor: number | null;
}

export const NEW_VOICE_GATE: VoiceGate = { floor: null };

/** One frame of `ms` milliseconds at `rms`: whether it carries voice, and the gate after it. */
export function gateFrame(
  gate: VoiceGate,
  rms: number,
  ms: number,
): { voice: boolean; gate: VoiceGate } {
  const level = Math.max(FLOOR_MIN, rms);
  const before = gate.floor ?? level;
  const voice = rms > VOICE_RMS_MIN && rms > before * VOICE_OVER_FLOOR;
  const risen = before * 10 ** ((FLOOR_RISE_DB_PER_S * ms) / 1000 / 20);
  const floor = level <= before ? level : Math.min(level, risen);
  return { voice, gate: { floor } };
}

/** A frame's RMS (full scale 1). */
export function frameRms(samples: Float32Array): number {
  let sum = 0;
  for (const v of samples) sum += v * v;
  return samples.length === 0 ? 0 : Math.sqrt(sum / samples.length);
}
