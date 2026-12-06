# Running the app while developing

One-time setup on a Mac:

1. Install Node 24 from https://nodejs.org/en/download (macOS installer, v24). Check with `node -v`.
2. `corepack enable` (this gives you pnpm 10).
3. In the repo: `pnpm install`.
4. Android Studio, with an emulator set up (Device Manager) or a phone with USB debugging on
   (Settings, About phone, tap Build number 7 times, then Developer options, USB debugging).

With no `VITE_API_URL` set, the app runs in demo mode: any email and password signs in and
everything stays on the device. No server is needed.

## 1. In the browser (fastest)

```
cd apps/mobile
pnpm dev
```

Open http://localhost:5173 in Chrome. Changes show instantly. Use Chrome's device toolbar
(Cmd+Shift+M) for a phone-sized screen and its Console for errors. Secure storage is memory
here, so a reload signs you out; the Keystore and other native parts only work on Android.

## 2. On the emulator or a phone, with live reload

Two terminals, both in `apps/mobile`:

```
pnpm dev            # terminal 1: the dev server
pnpm dev:android    # terminal 2: builds, installs and opens the app
```

`dev:android` asks which device to use, points the app at the dev server through USB
(`adb reverse`, so the phone needs no Wi-Fi setup) and reloads it whenever code changes.
The native side (Java plugins, crashes) shows in Android Studio's Logcat.

To build and run from Android Studio instead: `pnpm android:sync`, then `pnpm android:open`
and press Run. Do the sync again after any change to the web code.

## 3. Debugging an APK that is already installed

Debug APKs from the `Mobile APK` workflow can be inspected:

1. Connect the phone by USB (USB debugging on) and open the app.
2. On the Mac, open `chrome://inspect/#devices` in Chrome.
3. Click "inspect" under the app's WebView. You get the app's screen, Console and Network.

Errors from the app are logged with the prefix `[optiq]`.

## Using a local server instead of demo mode

See `apps/api/README.md` to run the server on port 4000. Then start the app in the browser
with `VITE_API_URL=http://localhost:5173 pnpm dev`: the dev server forwards `/v1` calls to the
server, so the browser needs no CORS setup.
