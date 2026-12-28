<p align="center">
  <img src="Assets/Nightframe.png" width="92" alt="Nightframe icon">
</p>

<h1 align="center">Nightframe for Android</h1>

<p align="center">Discover films and series, track what you watch, and play media from your phone or Jellyfin.</p>

<p align="center">
  <a href="https://github.com/solah438-hub/Nightframe-Android/releases/latest/download/Nightframe-Android.apk"><strong>Download APK</strong></a>
  · <a href="#install">Setup guide</a>
  · <a href="https://github.com/solah438-hub/Nightframe-Android/releases">Release notes</a>
  · <a href="https://github.com/solah438-hub/Nightframe">Windows edition</a>
</p>

![Nightframe's Arrival artwork](Assets/Arrival.png)

## Inside Nightframe

| Discover | Watch | Keep track |
| --- | --- | --- |
| Browse rotating features, poster shelves, TMDB films and series, and Marvel and DC release guides. | Play local files and Jellyfin videos, add SRT or WebVTT subtitles, and use picture-in-picture on supported devices. | Save titles to My List, resume native playback, browse Watch History, and keep Jellyfin downloads for offline use. |

Backdrops and progress bars in Continue Watching let you resume with a tap. Edit Home shelves to pin, hide, or reorder them. Playback options are available beside the Play button. The native player supports touch seeking, a screen lock, brightness and volume gestures, and caption replay. Jellyfin episodes and downloaded series can offer the next episode when available.

Nightframe includes Gold, Midnight Blue and Oxblood themes, plus custom backgrounds. Jellyfin appears in the bottom navigation after sign-in. Search can include titles from your server alongside TMDB results.

## Install

1. Download the current signed APK from [GitHub Releases](https://github.com/solah438-hub/Nightframe-Android/releases/latest). Nightframe requires Android 8.0 or later.
2. Open the APK on your phone and confirm installation. Android may ask you to allow installs from the app that opened the file.
3. Select **Open a video** to play a local file. For Jellyfin, open **Settings → Jellyfin** and enter a server address reachable from your phone.
4. For the TMDB catalog, open **Settings → TMDB** and verify your own [TMDB API key or read access token](https://www.themoviedb.org/settings/api).

If you installed the original debug test APK, export any media you need before switching. Android requires uninstalling that build before installing the GitHub edition. Uninstalling clears local settings, lists, history and private downloads.

## Home and catalog

Open **Settings → Home screen** to edit shelves or enable personal media shortcuts. Swipe featured titles and press and hold a poster for quick actions. The episode layout applies to all series.

Nightframe prepares the initial TMDB shelves on first launch with a connected account. Catalog responses and artwork are stored for five days. Use **Settings → About & Updates → Clear cache** to refresh manually.

## Update

Nightframe checks the mobile GitHub repository on launch, at most once a day after a successful check. Open **Settings → About & Updates → Check for updates** to check immediately. Select **Download update** to start a background transfer. After verification, select **Install update** and confirm in Android. You can return through the notification when notifications are enabled.

Use **Settings → About & Updates → Backup and restore** to move lists, viewing history, and preferences to another phone. A backup contains no credentials or downloaded video files.

The app checks the GitHub asset digest, package ID, version and signing certificate before handing the APK to Android's installer.

## Build and release

Use JDK 21, Android SDK platform 36 and Android Build Tools 36.0.0. On Windows, set `JAVA_HOME` and `ANDROID_HOME`, then run these commands from the repository root.

```powershell
.\gradlew.bat assembleDebug lintDebug
node .\tests\screens.cjs
```

Release builds use the `nightframe` signing alias. Supply `NIGHTFRAME_KEYSTORE` and `NIGHTFRAME_STORE_PASSWORD` through your private signing environment, then run `.\gradlew.bat assembleRelease`. Back up the signing key and password securely and reuse the same key for future releases.

Increase `versionCode` and `versionName` in `build.gradle` for each release. Publish a regular GitHub release tagged `vMAJOR.MINOR.PATCH`, matching the APK version name, and upload the signed APK as `Nightframe-Android.apk`.

## Playback compatibility

Jellyfin uses direct play, so format support depends on the device. Skip Intro and Skip Credits appear when the server supplies markers. Web players have their own controls and availability. Use only sources you have permission to watch.

This product uses the TMDB API but is not endorsed or certified by TMDB.
