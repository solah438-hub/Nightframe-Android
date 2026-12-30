<h1 align="center">
  <img src="docs/readme/masthead.svg" width="1120" alt="Nightframe for Android">
</h1>

<p align="center">
  <a href="https://github.com/solah438-hub/Nightframe-Android/releases/latest/download/Nightframe-Android.apk"><img src="docs/readme/download.svg" width="210" height="48" alt="Download Android APK"></a>
  <a href="#install"><img src="docs/readme/setup-guide.svg" width="137" height="48" alt="Setup guide"></a>
  <a href="https://github.com/solah438-hub/Nightframe-Android/releases"><img src="docs/readme/releases.svg" width="140" height="48" alt="Release notes"></a>
</p>

<p align="center">
  The Android edition of <a href="https://github.com/solah438-hub/Nightframe">Nightframe for Windows</a> brings the same library and playback experience to your phone. Discover films and series, track what you watch, and play local files, Jellyfin videos, or supported web streams.
</p>

## Features

### Discover and organize

- **Home and catalog** bring together TMDB films, series, new releases and Jellyfin shelves. Open **Settings → Home screen → Edit shelves** to pin, reorder or hide rows.
- **Browsing transitions** carry artwork into title details. Back restores your place in the shelf. Nightframe follows the device’s reduced motion setting.
- **Search** across TMDB, Jellyfin and downloads as you type. Filter by format, year, genre, language, rating and watch status. Leaving Search clears the query and filters. Recent queries remain available as shortcuts.
- **Marvel and DC guides** track watched titles and highlight the next unwatched entry. With TMDB connected, the guides check for new studio releases and keep the last successful results offline.
- **Custom lists** let you group titles in My List. Press and hold a poster or open its details to add it to a named list.
- **My Nightframe** keeps My List, Continue Watching, Downloads and Watch History together. Tap a landscape card to resume or press and hold a poster to see its actions.

### Play and personalize

- **Playback options** beside Play or Resume let you choose a source, available edition, audio language and subtitles. The native player supports SRT and WebVTT files, picture-in-picture and a screen lock.
- **Touch controls** let you double-tap to seek 10 seconds and tap again to extend the jump. Swipe up or down on the left for brightness or on the right for volume.
- **Series** share a single list or grid preference. Jellyfin and downloaded episodes can show a next-episode countdown. Set autoplay separately for each series.
- **Appearance** includes Nightframe Gold, Midnight Blue, Oxblood and custom backgrounds.

## Install

1. Download the current signed APK from [GitHub Releases](https://github.com/solah438-hub/Nightframe-Android/releases/latest). Nightframe requires Android 8.0 or later.
2. Open the APK on your phone and confirm installation. Android may ask you to allow installs from the app that opened the file.
3. Select **My List → Open a video** to play a local file. For Jellyfin, open **Settings → Connections → Jellyfin** and enter a server address reachable from your phone.
4. For the TMDB catalog, open **Settings → Connections → TMDB** and verify your own [TMDB API key or read access token](https://www.themoviedb.org/settings/api).

If you installed the original debug test APK, export any media you need before switching. Android requires uninstalling that build before installing the GitHub edition. Uninstalling clears local settings, lists, history and private downloads.

## Personal media setup

- **Jellyfin** appears in the navigation bar after sign-in. Use **Test connection** in Connections to check server access.
- **Local files** are available from My List. Turn on **Settings → Home screen → Personal media** to show shortcuts on Home.
- **Downloads** are stored on your device. Open a Jellyfin title and select **Download** to save it for offline playback.

Home opens as soon as a shelf is ready. The remaining shelves load independently. Catalog responses and artwork are stored for five days. Open **Settings → Storage** to review and clear downloads, artwork, TMDB data or update files separately.

## Update

Nightframe checks the mobile GitHub repository on launch, at most once a day after a successful check. Open **Settings → About & Updates → Check for updates** to check immediately. Select **Download update** to start a background transfer. After verification, select **Install update** and confirm in Android. You can return through the notification when notifications are enabled.

Use **Settings → About & Updates** to export a backup or preview a restore. Choose which lists, viewing history and preferences to restore. A backup contains no credentials or downloaded video files.

When a download is interrupted, retry to resume from the saved partial file if the server supports byte ranges. Nightframe checks the GitHub asset digest, package ID, version and signing certificate before handing the APK to Android's installer.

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
