# Phase 0: test protocol

What to run on the test phones, and when. The app is `apps/phase0` ("Phase 0 data test").

## Install

1. Open the latest successful **Phase 0 APK** run in GitHub Actions and download the
   `phase0-apk` artifact (a zip holding `app-debug.apk`).
2. Copy the APK to the phone and open it. Android asks to allow installs from that app once.
3. Do this on two phones: one recent and one low-end.

## Once

1. Paste the Analytics token and tap **Save and test**. It should show the Nifty price.
2. Tap **Contracts and instrument list**, **Expired contracts** and **Phone data and battery**.
3. Android settings > Apps > Phase 0 data test > Battery: leave it on the default
   ("Optimised") so the background job is tested as a normal user would have it.

## Each market day (about 2 weeks, including one Nifty expiry day)

| When (IST)                | Do                                                                                                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before 9:15 AM            | Open the app, choose a connection, tap **Start** under Live session. Leave the app open with the phone unplugged; the screen may turn off. Alternate webview and native sockets by day. |
| Around 11 AM              | Tap **Candles: today and last 5 days**.                                                                                                                                                     |
| 3:31 PM                   | The session stops by itself.                                                                                                                                                                |
| 3:35 PM, 4:00 PM, 6:00 PM | Tap **After the close: are today's candles complete?**                                                                                                                                      |
| Next morning before 9 AM  | Tap it once more, then **Show background runs** and **Export all results**, and share the file.                                                                                             |

Battery saver: keep it off for the first week and on for the second, so the background job
is measured both ways. On the expiry day, also tap **Expired contracts** after 6 PM.

## What the report answers

- Contracts: count, expiries, lot and tick sizes; instrument master size and load time.
- Candles: 1-minute candles with OI today and for past days, and any missing minutes.
- Completeness: when the day's candles are all there, including expiry evening.
- Expired contracts: whether the Analytics token can read them at all.
- Live feed: data used, battery per hour, reconnects, and whether the webview socket works.
- Live versus candles: how often the live minute's close equals the official candle close.
- Background: how often the 15-minute job really runs, with and without battery saver.

Run `pnpm phase0:report <export files>` to get the numbers.
