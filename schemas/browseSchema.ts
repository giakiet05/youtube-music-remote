/** Discriminated resources in the enhanced Pear browsing contract. */
export type ContentKind = 'song' | 'album' | 'artist' | 'playlist';

/** Navigable artist metadata, where a missing ID remains display-only. */
export type ContentArtist = { id?: string; name: string };

/** Artwork metadata allowlisted by the desktop session. */
export type ContentImage = { url: string; width?: number; height?: number };

/** Normalized content; occurrence/global indices are retained independently of video identity. */
export type ContentItem = {
  kind: ContentKind;
  id: string;
  title: string;
  subtitle: string;
  thumbnails: ContentImage[];
  artists: ContentArtist[];
  videoId?: string | null;
  playlistId?: string;
  duration?: string;
  durationSeconds?: number;
  index?: number;
  playable?: boolean;
  setVideoId?: string;
  saved?: boolean;
  followed?: boolean;
  editable?: boolean;
};

/** One account shelf without losing repeated cards in another shelf. */
export type ContentSection = { title: string; items: ContentItem[] };

/** Opaque-cursor page, optionally including detail metadata or grouped recommendations. */
export type BrowseDocument = {
  items: ContentItem[];
  nextCursor: string | null;
  sections?: ContentSection[];
  id?: string;
  kind?: ContentKind;
  title?: string;
  subtitle?: string;
  description?: string;
  thumbnails?: ContentImage[];
  artists?: ContentArtist[];
  playlistId?: string;
  saved?: boolean;
  followed?: boolean;
  editable?: boolean;
};

/** Explicit resource/query inputs for the enhanced desktop browsing API. */
export type BrowseRequest = {
  resource:
    | 'playlists'
    | 'liked-songs'
    | 'albums'
    | 'artists'
    | 'home'
    | 'history'
    | 'search'
    | 'album'
    | 'artist'
    | 'artist-releases'
    | 'playlist';
  id?: string;
  q?: string;
  type?: 'all' | 'songs' | 'albums' | 'artists' | 'playlists' | 'singles';
};

/** Playback submission preserving album or playlist context supplied by the server. */
export type PlaybackSelection = {
  videoId?: string;
  playlistId?: string;
  albumId?: string;
  index?: number;
  shuffle?: boolean;
};

/** Mutation acknowledgement; UI confirmation requires both confirmed and verified. */
export type BrowseMutation = {
  status: 'confirmed' | 'submitted';
  verified: boolean;
  resource?: BrowseDocument;
};
