# TİD Hybrid

**Turkish Sign Language (TİD) translation that works on-device, in the cloud, and offline.**

Type a sentence in English or Turkish. TİD Hybrid turns it into a sequence of TİD signs and plays them on a signing figure in the browser. Short English sentences are translated by **Gemini Nano on your device**, with no internet and no data leaving the laptop. Turkish and longer sentences go to **Gemini in the cloud**. With no network at all, a local dictionary still answers.

Built for the Google **#BuildHybridAI 2026** hackathon with **Firebase AI Logic** hybrid inference.

> Demo: https://tid-hybrid.web.app · Video: https://youtu.be/_tsvVgScKwY

---

## Why

Deaf people in Turkey communicate in TİD, and hearing people around them rarely know it. Qualified interpreters are scarce. _(Figures with sources: see [docs/impact.md](docs/impact.md).)_

The moments where a quick translation matters most (a pharmacy, a hospital desk, a police station) are also where you can't count on connectivity or want to send private sentences to a server. That is why this app is **hybrid**: private and offline where possible, cloud where needed.

## How it uses Firebase AI Logic

All model calls go through the Firebase AI Logic Web SDK (`firebase/ai`). See [`src/translate.ts`](src/translate.ts).

| Situation | Route | Why |
|---|---|---|
| Sentence seen before | **Cache** (localStorage) | Instant, works offline |
| Short English sentence | **Gemini Nano on-device**, `InferenceMode.PREFER_ON_DEVICE` | Private, free, offline. Falls back to the cloud automatically if the device can't run Nano |
| Turkish, or long/complex sentence | **Gemini in the cloud**, `InferenceMode.ONLY_IN_CLOUD` (`gemini-3.5-flash-lite`) | Nano's supported output languages don't include Turkish; complex grammar needs the bigger model |
| Offline and the input is Turkish/long, or all models failed | **Local dictionary** (no model) | The app never leaves the user with nothing |

Every response shows a badge: 🟢 On-device · 🔵 Cloud · ⚪ Cached · 🟠 Offline dictionary.

**Constrained output.** The models may only answer with gloss IDs from our 221-sign vocabulary, so they can't invent signs the figure can't play:
- on-device: `onDeviceParams.promptOptions.responseConstraint` with a JSON schema whose glosses are an **enum of the 221 IDs**;
- in the cloud: `inCloudParams.generationConfig.responseSchema` (a plain string array, since a 221-value enum is too large for the cloud schema), followed by validation against the vocabulary.

**Dictionary hints.** Before calling a model, a fast Turkish/English dictionary matches what it can (Turkish suffix stripping including stacked suffixes and consonant softening, English inflections, negation) and passes those matches to the model as hints. The model handles the rest: synonyms, words with no direct match, and TİD word order. A deterministic grammar rule then moves time expressions to the front, as TİD requires.

**Grounded, self-checked additions.** Small on-device models tend to fill unknown words with unrelated signs. So a sign the model adds beyond the dictionary is kept only if the model names the sentence word it comes from, and, on-device, only if a second short Gemini Nano call confirms that the word really means that sign. The cloud model may also correct a wrong dictionary match (e.g. *kaç* = "how many", not "run away").

**Other Firebase products**
- **App Check** (reCAPTCHA Enterprise in production, debug provider on localhost) protects the Gemini API.
- **Remote Config** controls routing without a redeploy: `max_device_words`, `cloud_model`, `enable_cloud`.
- **Firebase Hosting** serves the app.

## Architecture

```
 text ──► detect language ──► cache? ──yes──► ⚪ result
                                │no
            English & short ────┼──── Turkish / long
                  │                         │
        Gemini Nano (on-device)       Gemini (cloud)        ◄─ Firebase AI Logic
        enum-constrained JSON         schema + validation      + App Check + Remote Config
                  │                         │
                  └──── offline / error ────┴──► local dictionary 🟠
                                │
                     gloss IDs (221-sign vocab)
                                │
                public/data/signs.bin (landmarks) ──► signing figure (Three.js)
```

## How the signing figure works

The avatar replays real sign recordings instead of generating motion: each sign comes from the AUTSL dataset as MediaPipe landmarks (33 body points and 21 points per hand, 64 frames). Before playback, every clip is cleaned in the browser: resting frames at the start and end, where the hands are low or still, are trimmed, each hand is re-attached to its wrist, and short gaps where a hand was not detected are filled from neighbouring frames. Because every sign was recorded by a different person, clips are normalised to one shoulder width, level shoulders and a fixed hip position, so the figure does not change size between words. Consecutive signs are joined with an eased transition whose length depends on how far the hands travel (8–13 frames), with an ease-in from the current pose and an ease-out back to rest. The landmarks are drawn as a stylised 2D figure in Three.js: capsule arms, a torso, a fixed-proportion head with a simple face, and hands with filled palms and outlined fingers drawn 1.3× larger, because handshape carries most of the meaning in sign language. When the hands overlap, the one closer to the camera is drawn on top. While idle, the figure breathes and blinks at only 15 fps, leaving the GPU free for Gemini Nano.

## Run it locally

Requirements: Node 20+, Chrome desktop 139+.

```bash
git clone https://github.com/Ramismaill/tid-hybrid.git
cd tid-hybrid
npm install
cp .env.example .env      # Windows: copy .env.example .env
npm run dev               # http://localhost:5173
```

- **On-device mode:** enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, restart Chrome, and check in DevTools that `await LanguageModel.availability()` returns `"available"`. Without this, the app uses the cloud.
- **Cloud mode:** fill `.env` with your Firebase web config, register the App Check debug token printed in the console (Firebase console → App Check → Apps → Manage debug tokens), and enable the Gemini Developer API in AI Logic. With an empty `.env`, on-device and offline modes still work.
- **Evaluation:** open `/eval.html`, click the page once, then **Run evaluation**. It translates 30 fixed English and Turkish sentences (cache off) and reports route, latency, recall and precision.

## Results

Measured with [`/eval.html`](https://tid-hybrid.web.app/eval) (Chrome 157, Windows laptop, Gemini Nano on-device, `gemini-3.5-flash-lite` in the cloud, cache off). Recall = share of the expected signs that were produced; precision = share of produced signs that were expected.

| Test set | Sentences | Recall | Precision | Avg latency |
|---|---|---|---|---|
| **Unseen, first run** (Nov 24): written after all tuning, never used to change the code | 10 (5 EN, 5 TR) | **97%** | **100%** | 2.1 s |
| Unseen, after general grammar fixes (Nov 25): negation, stacked suffixes, consonant softening; no sentence-specific changes | 10 | 100% | 100% | 2.5 s |
| Tuned: the sentences we improved the dictionary on (Nov 25) | 20 (10 EN, 10 TR) | 100% | 99% | 2.9 s |

By route (Nov 25, all 30 sentences): cloud Gemini ~1.3 s, on-device Nano ~4 s including the self-check of model-added signs. The self-check ran on 9 of 15 English sentences and rejected most of the extra signs Nano proposed.

The first on-device request after opening the page takes 13–18 s while Chrome loads Nano into memory; the app starts this warm-up on the first click or key press.

**Known limitations**
- **Vocabulary:** 221 playable signs (of AUTSL's 226 classes; 5 recordings with technical defects are excluded, see `docs/bad_signs.txt`). Common words such as *go*, *come* or *here* have no sign; they are shown as text under the figure instead of being guessed.
- **Grammar:** output is a sequence of isolated signs in a simplified TİD order: time words first, and negation as the sign *hayır* right after the negated sign ("I don't like coffee" → BEN SEVMEK HAYIR …). Facial grammar (e.g. the head shake that also marks negation), classifiers and spatial verbs are not modelled.
- **Turkish morphology offline:** the dictionary strips common suffixes but misses some combinations (e.g. *arkadaşımla*, "with my friend").
- **On-device language:** Gemini Nano supports English but not Turkish output, so Turkish input goes to the cloud when online and to the dictionary when offline.
- **Rate limits:** on the free tier, bursts of cloud requests can be rejected; the app then pauses the cloud for 30 s and answers from the dictionary.

## Data

`public/data/signs.bin` holds all 226 AUTSL signs (221 are offered by the app) × 64 frames × 225 values (MediaPipe Holistic pose 33 + left hand 21 + right hand 21 keypoints, xyz, shoulder-centered, float16), about 6.5 MB, loaded once and cached for offline use. For each sign we picked the medoid recording, preferring takes where both hands were detected, so the figure plays a clean, typical version of every sign. `public/data/vocab.json` maps gloss IDs to Turkish and English. Both are built by [`tools/make_signs.py`](tools/make_signs.py) from the AUTSL dataset (see Credits).

## What was built during the submission period (from Nov 23, 2026)

The code in this repository was written during the hackathon, except the pre-existing work listed in the next section. All commits are dated within the submission period.

- Hybrid translation layer on Firebase AI Logic (`src/translate.ts`): routing, on-device/cloud constrained output, dictionary hints, cache, fallback chain, warm-up via `initializeDeviceModel()`
- App Check, Remote Config and Hosting setup
- Offline Turkish/English dictionary with suffix stripping and TİD time-first ordering (`src/lexicon.ts`)
- Playable vocabulary expanded from 15 to 221 signs (of AUTSL's 226 classes; every sign was visually checked by the team for animation quality, and 5 technically broken ones were excluded) (`tools/`, `public/data/`)
- Browser signing figure and player, with no backend (`src/avatar/`)
- UI, PWA/offline support, evaluation page

## Pre-existing work we reused

From our earlier university project on TİD ([TID_Turkish-sign-language](https://github.com/Ramismaill/TID_Turkish-sign-language)) (2026, before the hackathon), **not** counted as new work:
- MediaPipe landmark extraction for AUTSL (`extract_landmarks.py`), which produced the landmark arrays we sample from
- The idea and Turkish suffix list of a 15-word text-to-sign prototype (Python/FastAPI), rewritten here in TypeScript for the browser
- A Three.js stick-figure renderer (`skeleton.ts`), which we port and extend in `src/avatar/`

Our sign **recognition** models (camera → text) are not part of this submission.

## Team

- **Ram İsmail**: hybrid AI layer, Firebase
- **Muhammet Ay**: TİD data and signing figure
- **Maaz Arish**: UI/UX, PWA, docs and video

## Credits

Sign keypoints are derived from **AUTSL**, the Ankara University Turkish Sign Language dataset: O. M. Sincan and H. Y. Keleş, *IEEE Access*, vol. 8, 2020. Thank you to its authors and signers. Data terms: [`public/data/DATA_LICENSE.md`](public/data/DATA_LICENSE.md).

## License

[Apache-2.0](LICENSE)
