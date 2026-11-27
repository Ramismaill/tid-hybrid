# Demo video: recording script for Ram (raw ~4 min → cut to under 2:55)

## Before you press record (15 min)
1. Close WhatsApp and other apps. Windows: Settings → System → Notifications → **Do not disturb ON**.
2. In Chrome, open these tabs **in this order** (left to right):
   - Tab 1: https://tid-hybrid.web.app/demo (or the main page if Maaz's UI is merged)
   - Tab 2: https://github.com/Ramismaill/tid-hybrid/blob/main/src/translate.ts (scroll to `InferenceMode.PREFER_ON_DEVICE`)
   - Tab 3: Firebase console → **AI Logic**
   - Tab 4: Firebase console → **App Check** → Apps
   - Tab 5: Firebase console → **Remote Config**
   - Tab 6: https://tid-hybrid.web.app/eval (already run, results visible)
3. Tab 1: zoom **125%** (Ctrl +). Click the page once, translate `Hello` (warm-up, not recorded).
4. Clear the cache: F12 → Application → Local storage → tid-hybrid.web.app → delete `tid-cache-…` → close F12.
5. Translate `Thank you, goodbye` once (this one must be **cached** for scene 6). Don't translate any other sentence from the list.
6. OBS: Window Capture on Chrome, mic on, desktop audio muted. Hotkeys: F9 start, F10 stop.

**How to speak:** slowly, short sentences, smile. Pause 1 second after each sentence. If you make a mistake, stop, wait 2 seconds and say the sentence again; Gemini cuts the bad part.

---

## Scene 1: The problem (≈25 s) · Tab 1, page idle
**Do:** nothing, just the app on screen with the figure visible.
**Say:**
> "Hi, I'm Ram, and this is TİD Hybrid.
> In Turkey, deaf people use Turkish Sign Language, TİD.
> But most hearing people don't know any signs, and interpreters are very rare.
> At a pharmacy or a hospital, that is a real problem."

## Scene 2: What it is (≈20 s) · Tab 1
**Do:** move the mouse slowly over the text box and the sample buttons.
**Say:**
> "TİD Hybrid translates English or Turkish into sign language, directly in Chrome.
> It runs on the device when it can, in the cloud when it needs to,
> and it keeps working with no internet at all."

## Scene 3: On-device (≈35 s) · Tab 1
**Do:** type `I need medicine, where is the pharmacy?` → Enter. Point the mouse at the green badge, then at the chips while the figure signs.
**Say:**
> "Let's try a short English sentence."
> (wait for the result)
> "The green badge says on-device. This was translated by Gemini Nano, here on my laptop. Nothing left my computer.
> The figure signs: I, medicine, pharmacy, where. Each sign lights up while it is played."

## Scene 4: Cloud (≈35 s) · Tab 1
**Do:** type `Yarın annemle hastaneye gideceğim, doktor bekliyor` → Enter. Point at the blue badge.
**Say:**
> "Now a Turkish sentence. Gemini Nano cannot write Turkish,
> so Firebase AI Logic sends this one to Gemini in the cloud.
> Blue badge: cloud. Tomorrow, mother, hospital, doctor, wait.
> Same app, same code: it chooses the best model for every sentence."

## Scene 5: Offline, the key scene (≈45 s) · Tab 1 + Windows taskbar
**Do:** say the first line, then click the Wi-Fi icon in the taskbar and **turn Wi-Fi off slowly** so it's visible. Back to Chrome. Type `I am not sick` → Enter. Then type `Polisi ara, kaza oldu` → Enter. Point at the orange badge.
**Say:**
> "Now the most important test. I turn off the Wi-Fi."
> (turn it off)
> "No internet. English still works, because Gemini Nano runs on the device.
> And look: 'I am not sick' becomes I, sick, NO. That is how negation works in TİD.
> Now Turkish, still offline… The orange badge: our offline dictionary answers. The app never leaves you with nothing."

## Scene 6: Cache (≈10 s) · Tab 1, still offline
**Do:** click the sample button `Teşekkür ederim, hoşça kal` (or type `Thank you, goodbye`). White badge, instant.
**Say:**
> "And anything translated before comes back instantly from the cache."

**Then turn Wi-Fi back on** (you can cut this part).

## Scene 7: Under the hood (≈50 s) · Tabs 2–6
**Do:** Tab 2 (code), 5 s → Tab 3 (AI Logic) 4 s → Tab 4 (App Check) 4 s → Tab 5 (Remote Config) 4 s → Tab 6 (eval results), point at the "unseen" line.
**Say:**
> "Under the hood: everything runs on Firebase AI Logic hybrid inference.
> Prefer on-device for short English, cloud for Turkish and long sentences.
> App Check protects the Gemini API, and Remote Config lets us change the routing without a new release.
> Small models sometimes invent signs, so every answer is limited to our 221 signs and checked against the sentence.
> On sentences we never tuned on, we got 97 percent recall and 100 percent precision."

## Scene 8: Closing (≈20 s) · Tab 1
**Do:** click `Hello, how are you?` and let the figure sign while you speak.
**Say:**
> "TİD Hybrid: private on your device, powerful in the cloud, and there even without internet.
> Built by Ram, Muhammet and Maaz. Try it at tid-hybrid dot web dot app. Thank you!"

---

## After recording
1. Give Gemini (CLI) the recording(s) with this instruction:
   > "This is a hackathon demo video. Cut it to under 2:55 with ffmpeg. Keep scenes 3, 4, 5 (Wi-Fi off) and 7 complete. Remove pauses, mistakes and repeated sentences, and the part where Wi-Fi is turned back on. Re-encode so audio stays in sync. Export MP4, 1080p, 30 fps."
2. Watch the result once fully. Check: under 3:00, Wi-Fi-off moment visible, badges readable.
3. YouTube → Upload → title **"TİD Hybrid: Turkish Sign Language translation, on-device + cloud (#BuildHybridAI)"** → **Public** → after processing, turn on auto-captions and fix wrong words.
4. Open the link in an Incognito window to make sure everyone can see it.
5. Put the link on Devpost (**Demo video URL**) and in the README (`Video:` line).
