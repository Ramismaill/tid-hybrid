import { translate, detectLang, deviceProgress, warmUp } from "./translate";
import { createPlayer } from "./avatar/player";
import { SAMPLE_SENTENCES } from "./samples";

type TranslationSource = "on_device" | "in_cloud" | "cache" | "local_lexicon";

interface VocabEntry {
  tr?: string;
}

type VocabMap = Record<string, string | VocabEntry>;

const BADGE_META: Record<TranslationSource, { icon: string; label: string }> = {
  on_device: { icon: "🟢", label: "On-device" },
  in_cloud: { icon: "🔵", label: "In cloud" },
  cache: { icon: "⚪", label: "Cached" },
  local_lexicon: { icon: "🟠", label: "Offline dictionary" },
};

function formatFallbackTurkish(rawId: string): string {
  const cleaned = rawId.replace(/[_-]+/g, " ").trim();
  if (!cleaned) return "";
  return cleaned.charAt(0).toLocaleUpperCase("tr-TR") + cleaned.slice(1).toLocaleLowerCase("tr-TR");
}

function getTurkishLabel(glossId: string, vocab: VocabMap): string {
  const entry = vocab[glossId];
  if (typeof entry === "string" && entry.trim().length > 0) {
    return entry.trim();
  }
  if (entry && typeof entry === "object" && typeof entry.tr === "string" && entry.tr.trim().length > 0) {
    return entry.tr.trim();
  }
  return formatFallbackTurkish(glossId);
}

async function loadVocabTrMap(): Promise<VocabMap> {
  try {
    const response = await fetch("/data/vocab.json", { cache: "no-store" });
    if (!response.ok) return {};
    const data: unknown = await response.json();
    if (Array.isArray(data)) {
      const map: VocabMap = {};
      for (const item of data) {
        if (item && typeof item === "object") {
          const rec = item as { id?: unknown; gloss?: unknown; key?: unknown; tr?: unknown };
          const key =
            typeof rec.id === "string"
              ? rec.id
              : typeof rec.gloss === "string"
                ? rec.gloss
                : typeof rec.key === "string"
                  ? rec.key
                  : undefined;
          if (key && typeof rec.tr === "string" && rec.tr.trim().length > 0) {
            map[key] = rec.tr.trim();
          }
        }
      }
      return map;
    }
    if (data && typeof data === "object") {
      return data as VocabMap;
    }
  } catch {
    // Fallback to normalized gloss label when vocab.json cannot be loaded
  }
  return {};
}

function initUI(): void {
  const canvas = document.getElementById("avatar") as HTMLCanvasElement | null;
  const chipsContainer = document.getElementById("gloss-chips") as HTMLElement | null;
  const unknownCaption = document.getElementById("unknown-caption") as HTMLElement | null;
  const form = document.getElementById("translate-form") as HTMLFormElement | null;
  const input = document.getElementById("sentence-input") as HTMLInputElement | null;
  const translateBtn = document.getElementById("translate-btn") as HTMLButtonElement | null;
  const sourceBadge = document.getElementById("source-badge") as HTMLElement | null;
  const statusPill = document.getElementById("connectivity-pill") as HTMLElement | null;
  const errorMessage = document.getElementById("error-message") as HTMLElement | null;
  const downloadProgress = document.getElementById("download-progress") as HTMLElement | null;
  const downloadProgressFill = document.getElementById("download-progress-fill") as HTMLElement | null;
  const downloadProgressLabel = document.getElementById("download-progress-label") as HTMLElement | null;
  const samplePills = document.getElementById("sample-pills") as HTMLElement | null;
  const speedButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".speed-btn"));

  if (!canvas || !form || !input || !translateBtn) {
    return;
  }

  const player = createPlayer(canvas);
  let vocabMap: VocabMap = {};
  let currentGlosses: string[] = [];
  let isTranslating = false;

  let warmedUp = false;
  const handleFirstInteraction = (): void => {
    if (warmedUp) return;
    warmedUp = true;
    void warmUp();
  };
  window.addEventListener("pointerdown", handleFirstInteraction, { passive: true, once: true });
  window.addEventListener("keydown", handleFirstInteraction, { passive: true, once: true });

  const syncConnectivity = (): void => {
    if (!statusPill) return;
    const online = navigator.onLine;
    if (online) {
      statusPill.textContent = "Online";
      statusPill.classList.remove("is-offline");
    } else {
      statusPill.textContent = "Offline – on-device and dictionary only";
      statusPill.classList.add("is-offline");
    }
  };
  syncConnectivity();
  window.addEventListener("online", syncConnectivity);
  window.addEventListener("offline", syncConnectivity);

  const setError = (message: string | null): void => {
    if (!errorMessage) return;
    if (!message) {
      errorMessage.textContent = "";
      errorMessage.hidden = true;
    } else {
      errorMessage.textContent = message;
      errorMessage.hidden = false;
    }
  };

  const updateDownloadProgress = (): void => {
    if (!downloadProgress || !downloadProgressFill || !downloadProgressLabel) return;
    const progress = Number(deviceProgress);
    if (Number.isFinite(progress) && progress > 0 && progress < 1) {
      const pct = Math.round(progress * 100);
      downloadProgress.hidden = false;
      downloadProgressFill.style.width = `${pct}%`;
      downloadProgressLabel.textContent = `Downloading on-device model ${pct}%`;
    } else {
      downloadProgress.hidden = true;
    }
  };

  const renderChips = (glosses: string[], activeIndex: number): void => {
    if (!chipsContainer) return;
    chipsContainer.innerHTML = "";
    glosses.forEach((glossId, idx) => {
      const chip = document.createElement("span");
      chip.className = "gloss-chip";
      chip.setAttribute("role", "listitem");
      chip.dataset.glossId = glossId;
      chip.textContent = getTurkishLabel(glossId, vocabMap);
      if (idx === activeIndex) {
        chip.classList.add("is-active");
        chip.setAttribute("aria-current", "step");
      }
      chipsContainer.appendChild(chip);
    });
  };

  const renderUnknown = (unknown: string[]): void => {
    if (!unknownCaption) return;
    if (unknown.length > 0) {
      unknownCaption.textContent = `No sign yet for: ${unknown.join(", ")}`;
    } else {
      unknownCaption.textContent = "";
    }
  };

  const renderBadge = (source: TranslationSource, ms: number): void => {
    if (!sourceBadge) return;
    const meta = BADGE_META[source];
    const seconds = (ms / 1000).toFixed(1);
    sourceBadge.dataset.source = source;
    sourceBadge.textContent = `${meta.icon} ${meta.label} · ${seconds} s`;
  };

  for (const speedBtn of speedButtons) {
    speedBtn.addEventListener("click", () => {
      const speed = Number(speedBtn.dataset.speed ?? "1");
      player.setSpeed(speed);
      for (const btn of speedButtons) {
        const active = btn === speedBtn;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      }
    });
  }

  if (samplePills) {
    for (const sample of SAMPLE_SENTENCES) {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "sample-pill";
      pill.textContent = sample;
      pill.addEventListener("click", () => {
        input.value = sample;
        void runTranslation(sample);
      });
      samplePills.appendChild(pill);
    }
  }

  const runTranslation = async (rawText: string): Promise<void> => {
    const text = rawText.trim();
    if (!text || isTranslating) return;

    setError(null);
    isTranslating = true;
    translateBtn.disabled = true;
    translateBtn.textContent = "Translating…";
    player.stop();
    updateDownloadProgress();

    const progressTimer = window.setInterval(updateDownloadProgress, 150);

    try {
      detectLang(text);
      const result = await translate(text);
      updateDownloadProgress();

      currentGlosses = Array.isArray(result.glosses) ? result.glosses : [];
      renderChips(currentGlosses, -1);
      renderUnknown(Array.isArray(result.unknown) ? result.unknown : []);
      renderBadge(result.source as TranslationSource, Number(result.ms) || 0);

      if (currentGlosses.length > 0) {
        await player.playSequence(currentGlosses, (_id: string, index: number) => {
          renderChips(currentGlosses, index);
        });
        renderChips(currentGlosses, -1);
      }
    } catch {
      setError("Could not complete the translation right now. Please try again.");
    } finally {
      window.clearInterval(progressTimer);
      updateDownloadProgress();
      isTranslating = false;
      translateBtn.disabled = false;
      translateBtn.textContent = "Translate";
    }
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void runTranslation(input.value);
  });

  void loadVocabTrMap().then((loaded) => {
    vocabMap = loaded;
    if (currentGlosses.length > 0) {
      renderChips(currentGlosses, -1);
    }
  });
}

initUI();
