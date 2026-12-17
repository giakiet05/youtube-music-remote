/** Allowlisted artwork returned by the enhanced Pear API. */
export type LibraryImage = { url: string; width?: number; height?: number };

/** Account playlist metadata; subtitle remains server-localized display text. */
export type LibraryPlaylist = {
  id: string;
  title: string;
  subtitle: string;
  thumbnails: LibraryImage[];
};

/** Playlist row retaining the server's global index, including unavailable rows. */
export type LibraryTrack = {
  videoId: string | null;
  title: string;
  subtitle: string;
  duration: string;
  index: number;
  playable: boolean;
  thumbnails: LibraryImage[];
};

/** Metadata page with an opaque continuation, null when browsing is complete. */
export type LibraryPage<T> = { items: T[]; nextCursor: string | null };

/** Track page tied to the exact requested playlist. */
export type LibraryTrackPage = LibraryPage<LibraryTrack> & { id: string };
