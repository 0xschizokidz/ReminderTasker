# Notification test (Phase 0, Spike B)

Goal: prove that each family phone can receive a notification from our app before we build reminders.
About 20 minutes. You need a laptop with **Node.js 18 or later** (check with `node --version`; install from nodejs.org if missing). No other installs.

## 1. Make the keys (laptop, once)
Open a terminal in this folder and run:

```
node tools/push.js keys
```

- Open `tools/vapid-keys.json` and change `subject` to `mailto:` plus your email, e.g. `mailto:izzah@example.com`.
- Copy the **public** key it printed into `push-test-app/config.js`.
- Keep `vapid-keys.json` private. Never upload it.

## 2. Put the test app online (free)
Go to **app.netlify.com/drop** and drag the `push-test-app` folder onto the page. You get an `https://…netlify.app` address.
(Any free static host with HTTPS works. Upload only `push-test-app`, never `tools`.)

## 3. On each phone
**iPhone** (iOS 16.4 or later): open the address in **Safari** → Share → **Add to Home Screen** → open **Family test** from the Home Screen icon.
**Android**: open the address in **Chrome** (installing is optional).

Then tap **Turn on notifications** → **Allow**. Tap **Show a test on this phone** to check permission.
Tap **Copy** (or Share) and send that text to your laptop. Save it as `subscription.json` in this folder.

## 4. Send a real push (laptop)

```
node tools/push.js send subscription.json "Hello from the family app"
```

A ✓ means the push service accepted it; the notification should appear within seconds, even with the app closed.

## What to report back
For each phone: model, iOS/Android version, and whether the notification arrived (app open / app closed / phone locked).
The script explains any error (403 = public key in config.js doesn't match; 404/410 = subscribe again).

Spike passes when at least one iPhone and one Android phone receive the notification with the app closed.
