<!-- Paste into Devpost → Project details → "About the project". Fill the [TODO] lines first. -->

## Inspiration

Deaf people in Turkey communicate in Turkish Sign Language (TİD), and most hearing people around them don't know a single sign. Turkey's national disability database lists about 228,000 registered deaf and hard-of-hearing people (2021), and a census-based survey puts the number of people who cannot hear or have great difficulty hearing at about 836,000. The Ministry of Family and Social Services reports only 75 TİD interpreters across 53 provinces, and we could not find a published national total. Sources: [docs/impact.md](https://github.com/Ramismaill/tid-hybrid/blob/main/docs/impact.md).

The moments where a quick translation matters most (a pharmacy counter, a hospital desk, a police station) are also the moments where you can't count on a signal, and where you don't want private sentences sent to a server. That is exactly the problem hybrid AI solves: private and offline where possible, cloud where needed.

## What it does

Type a sentence in **English or Turkish**. TİD Hybrid turns it into a sequence of TİD signs and plays them on a signing figure in the browser, highlighting each sign as it is performed.

- **Short English sentences** are translated by **Gemini Nano on your device**: private, free and offline.
- **Turkish and longer sentences** go to **Gemini in the cloud** (Nano's output languages don't include Turkish).
- **No network at all?** A built-in Turkish/English dictionary still answers.
- **Sentences you translated before** come back instantly from a local cache.

A badge shows every time where the answer came from: 🟢 On-device · 🔵 Cloud · ⚪ Cached · 🟠 Offline dictionary. Words with no sign are shown as text under the figure instead of being guessed.

## How we built it

Everything runs in the browser; there is no backend of our own.

**Firebase AI Logic hybrid inference** is the core (`src/translate.ts`):
- one `getGenerativeModel` with `InferenceMode.PREFER_ON_DEVICE` for short English sentences; it falls back to the cloud automatically when a browser has no Nano;
- one with `InferenceMode.ONLY_IN_CLOUD` (`gemini-3.5-flash-lite`) for Turkish and long sentences;
- `initializeDeviceModel()` is triggered on the first click, so the first real translation doesn't pay for loading Nano;
- **structured output** keeps the models honest: on-device, `responseConstraint` restricts every gloss to an enum of our 221 sign IDs; in the cloud, `responseSchema` plus validation does the same.

**Small models make things up, so we built guardrails around them.** A fast dictionary (Turkish suffix stripping, consonant softening, negation, English inflections) matches what it can first and passes its matches to the model as hints. Any sign the model adds beyond the dictionary must name the sentence word it comes from, and on-device, a second short Nano call checks that the word really means that sign. Before this, Nano would happily fill unknown words with "food".

**TİD grammar rules** are applied deterministically: time expressions first, and negation as the sign HAYIR right after the negated sign ("I don't like coffee" → BEN SEVMEK HAYIR …).

**Other Firebase products:** App Check (reCAPTCHA Enterprise) protects the Gemini API, Remote Config lets us change routing thresholds and the cloud model without a redeploy, and Firebase Hosting serves the app. A service worker makes it a PWA that opens and translates with Wi-Fi off.

**The signing figure** is drawn with Three.js from MediaPipe pose and hand keypoints for 221 signs of the AUTSL dataset. For each sign we picked the most typical recording; the player trims rest frames, normalises body size, anchors hands to the wrists and blends signs smoothly into each other.

## Challenges we ran into

- **Nano invents signs.** Constrained output stops invalid IDs, not wrong ones. The grounding rule plus the on-device self-check took several iterations to get right without blocking good synonyms ("exhausted" → tired).
- **Turkish is agglutinative.** *Kardeşimin*, *tatildeler*, *ağlamasın* stack suffixes; a naive dictionary either misses them or produces false matches (*kaç* = "how many" is not *kaçmak*, "run away"). We let the cloud model overrule the dictionary, but not the weaker on-device model.
- **The cloud schema limit:** Gemini in the cloud rejects a 221-value enum ("too much branching"), so the cloud uses plain strings plus validation.
- **Cold starts and rate limits:** Nano takes 13–18 s to load the first time, and free-tier bursts can be rejected. We warm Nano up early, skip the warm-up in browsers without Nano, and pause the cloud for 30 s on rate limits while the dictionary answers.

## Accomplishments that we're proud of

- On 10 sentences written after all tuning, the first run reached **97% recall and 100% precision** (`/eval.html`, reproducible in the browser).
- Average latency of **~1.3 s in the cloud** and **~4 s fully on-device**, including the self-check.
- The full app **works with Wi-Fi off**: page, on-device translation, dictionary and signing.
- Grew from 15 playable signs in our earlier prototype to **221** (of AUTSL's 226 classes); every sign was visually checked by our team for animation quality, and 5 technically broken ones were excluded.

## What we learned

Hybrid isn't just "fallback when offline". It's deciding, per request, which model fits the language, the length, the privacy need and the connection, and then designing the guardrails each model needs. A small on-device model is very useful once you give it a constrained job and verify its output.

## What's next

- A bigger vocabulary from more TİD sources, and fingerspelling for names.
- Facial grammar (the head shake that also marks negation, question brows).
- Sign → text with the camera, using our earlier recognition models.
- Android with Gemini Nano through the same Firebase AI Logic SDK.

## Built during the submission period

Everything in the repository was written since Nov 23, 2026. Before the hackathon we had a university TİD project: MediaPipe landmark extraction for AUTSL, a 15-word Python text-to-sign prototype and a stick-figure renderer. We reused the extracted landmarks and rewrote and extended the rest for the browser. Details: the README sections "What was built during the submission period" and "Pre-existing work we reused".

**Team:** Ram İsmail (hybrid AI, Firebase) · Muhammet Ay (TİD data, signing figure) · Maaz Arish (UI/UX, docs, video)
