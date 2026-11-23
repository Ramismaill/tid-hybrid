# TİD Hybrid

**Turkish Sign Language (TİD) translation that works on-device, in the cloud, and offline.**

Type a sentence in English or Turkish. TİD Hybrid turns it into a sequence of TİD signs and plays them on a signing figure in the browser. Short English sentences are translated by **Gemini Nano on your device**, with no internet and no data leaving the laptop. Turkish and longer sentences go to **Gemini in the cloud**. With no network at all, a local dictionary still answers.

Built for the Google **#BuildHybridAI 2026** hackathon with **Firebase AI Logic** hybrid inference.

> Demo: _link coming (Firebase Hosting)_ · Video: _link coming (YouTube)_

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

**Constrained output.** The models may only answer with gloss IDs from our 226-sign vocabulary, so they can't invent signs the figure can't play:
- on-device: `onDeviceParams.promptOptions.responseConstraint` with a JSON schema whose glosses are an **enum of the 226 IDs**;
- in the cloud: `inCloudParams.generationConfig.responseSchema` (a plain string array, since a 226-value enum is too large for the cloud schema), followed by validation against the vocabulary.

**Dictionary hints.** Before calling a model, a fast Turkish/English dictionary matches what it can (with Turkish suffix stripping) and passes those matches to the model as hints. The model handles the rest: synonyms, words with no direct match, and TİD word order. A deterministic grammar rule then moves time expressions to the front, as TİD requires.

**Other Firebase products**
- **App Check** (reCAPTCHA v3, debug provider on localhost) protects the Gemini API.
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
                     gloss IDs (226-sign vocab)
                                │
                public/data/signs.bin (landmarks) ──► signing figure (Three.js)
```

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
- **Evaluation:** open `/eval.html`, click the page once, then **Run evaluation**. It translates 20 fixed English and Turkish sentences (cache off) and reports route, latency, recall and precision.

## Results

_Filled in from `/eval.html` (online and offline runs)._

## Data

`public/data/signs.bin` holds 226 TİD signs × 64 frames × 225 values (MediaPipe Holistic pose 33 + left hand 21 + right hand 21 keypoints, xyz, shoulder-centered, float16). For each sign we picked the medoid recording of the AUTSL test split, preferring takes where both hands were detected. `public/data/vocab.json` maps gloss IDs to Turkish and English. Both are built by [`tools/make_signs.py`](tools/make_signs.py).

The landmarks are derived from the **AUTSL** dataset:
> O. M. Sincan and H. Y. Keleş, "AUTSL: A Large Scale Multi-Modal Turkish Sign Language Dataset and Baseline Methods," *IEEE Access*, vol. 8, pp. 181340–181355, 2020.

**Data license is separate from the code license.** AUTSL is provided for academic and research purposes only; commercial use is not allowed. The files in `public/data/` are derived from AUTSL and are **not** covered by the Apache-2.0 license of this repository. See [`public/data/DATA_LICENSE.md`](public/data/DATA_LICENSE.md). TİD Hybrid is a free, non-commercial research prototype.

## What was built during the submission period (from Nov 23, 2026)

Everything in this repository was written during the hackathon. All commits are dated within the submission period.

- Hybrid translation layer on Firebase AI Logic (`src/translate.ts`): routing, on-device/cloud constrained output, dictionary hints, cache, fallback chain, warm-up via `initializeDeviceModel()`
- App Check, Remote Config and Hosting setup
- Offline Turkish/English dictionary with suffix stripping and TİD time-first ordering (`src/lexicon.ts`)
- 226-sign vocabulary and landmark pack, up from 15 signs in our earlier prototype (`tools/`, `public/data/`)
- Browser signing figure and player, with no backend (`src/avatar/`)
- UI, PWA/offline support, evaluation page

## Pre-existing work we reused

From our earlier university project on TİD (2026, before the hackathon), **not** counted as new work:
- MediaPipe landmark extraction for AUTSL (`extract_landmarks.py`), which produced the landmark arrays we sample from
- The idea and Turkish suffix list of a 15-word text-to-sign prototype (Python/FastAPI), rewritten here in TypeScript for the browser
- A Three.js stick-figure renderer (`skeleton.ts`), which we port and extend in `src/avatar/`

Our sign **recognition** models (camera → text) are not part of this submission.

## Team

- **Ram İsmail**: hybrid AI layer, Firebase
- **Muhammet Ay**: TİD data and signing figure
- **Maaz Arish**: UI/UX, PWA, docs and video

## License

Code: [Apache-2.0](LICENSE). Sign data in `public/data/`: AUTSL terms (academic/research, non-commercial), see [`public/data/DATA_LICENSE.md`](public/data/DATA_LICENSE.md).
