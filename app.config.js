/** Applies a separate install identity and reduced permissions to review builds.
 * @param context Expo's resolved static configuration.
 * @returns Normal app config, or an Android variant safe to install alongside upstream.
 */
module.exports = ({ config }) => {
  if (process.env.PLAYLIST_REVIEW_BUILD !== '1') return config;
  return {
    ...config,
    name: 'YT Music Remote Playlists',
    scheme: 'ytmusicremote-playlists',
    android: {
      ...config.android,
      package: 'com.giakiet05.youtubemusicremote.playlists',
      permissions: ['android.permission.POST_NOTIFICATIONS'],
      blockedPermissions: [
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.REQUEST_INSTALL_PACKAGES',
      ],
    },
    extra: { ...config.extra, playlistReviewBuild: true },
  };
};
