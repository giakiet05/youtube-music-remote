/** Minimal authoritative player snapshot used to verify a submitted selection. */
export type PlayerSnapshot = {
  isPlaying: boolean;
  position: number;
  volume: number;
  muted: boolean;
  sampledAt: number;
  song?: { videoId: string; playlistId?: string; title: string };
};

/** Validates the enhanced player contract without trusting optional song pause/progress fields.
 * @param value Untrusted JSON from the selected player's /player endpoint.
 * @returns Allowlisted state in server seconds; throws a safe compatibility error on malformed data.
 */
export function parsePlayerSnapshot(value: unknown): PlayerSnapshot {
  const invalid = () => new Error('Incompatible player snapshot');
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw invalid();
  const data = value as Record<string, unknown>;
  if (
    typeof data.isPlaying !== 'boolean' ||
    typeof data.muted !== 'boolean' ||
    typeof data.position !== 'number' ||
    !Number.isFinite(data.position) ||
    data.position < 0 ||
    typeof data.volume !== 'number' ||
    !Number.isFinite(data.volume) ||
    data.volume < 0 ||
    data.volume > 100 ||
    typeof data.sampledAt !== 'number' ||
    !Number.isFinite(data.sampledAt) ||
    data.sampledAt < 0
  )
    throw invalid();
  let song: PlayerSnapshot['song'];
  if (data.song !== undefined) {
    if (!data.song || typeof data.song !== 'object' || Array.isArray(data.song))
      throw invalid();
    const item = data.song as Record<string, unknown>;
    if (
      typeof item.videoId !== 'string' ||
      !item.videoId ||
      typeof item.title !== 'string' ||
      (item.playlistId !== undefined && typeof item.playlistId !== 'string')
    )
      throw invalid();
    song = {
      videoId: item.videoId,
      title: item.title,
      playlistId: item.playlistId as string | undefined,
    };
  }
  if (data.isPlaying && !song) throw invalid();
  return {
    isPlaying: data.isPlaying,
    position: data.position,
    volume: data.volume,
    muted: data.muted,
    sampledAt: data.sampledAt,
    song,
  };
}
