"""Build signs.bin (float16, 226x64x225) + vocab.json from AUTSL packed test split.
Per class: drop samples with many collapsed-hand frames, then pick the medoid."""
import json, sys, numpy as np
sys.path.insert(0, "/home/claude/build")
from vocab_src import VOCAB
X = np.load(sys.argv[1], mmap_mode="r"); y = np.load(sys.argv[2])
cm = json.load(open(sys.argv[3])); out = sys.argv[4]
N = len(cm); T, D = X.shape[1], X.shape[2]
res = np.zeros((N, T, D), np.float16); vocab = []; stats = []
def collapsed(s, a, b):  # hand frames where all 21 pts are (near) identical
    h = s[:, a:b].reshape(T, 21, 3); return (h.std(axis=1).max(axis=1) < 1e-4)
for c in range(N):
    idx = np.where(y == c)[0]; S = np.asarray(X[idx], np.float32)
    bad = np.array([collapsed(s,99,162).mean() + collapsed(s,162,225).mean() for s in S])
    keep = bad <= np.quantile(bad, 0.5) + 1e-9
    K = S[keep].reshape(keep.sum(), -1)
    d = ((K[:, None, :] - K[None, :, :]) ** 2).sum(-1).sum(1)
    best = np.where(keep)[0][d.argmin()]
    res[c] = S[best]; stats.append(float(bad[best]))
    gid = cm[str(c)]; tr, en = VOCAB[gid]
    vocab.append({"id": gid, "index": c, "tr": tr, "en": en})
res.tofile(f"{out}/signs.bin")
json.dump({"frames": T, "dims": D, "fps": 30, "dtype": "float16",
           "layout": "pose33 | leftHand21 | rightHand21, xyz, shoulder-centered",
           "source": "AUTSL test split, per-class medoid", "signs": vocab},
          open(f"{out}/vocab.json", "w"), ensure_ascii=False, indent=1)
print(N, "signs", res.nbytes/1e6, "MB; mean collapsed-hand rate", round(np.mean(stats),3),
      "max", round(max(stats),3), "nonfinite", int((~np.isfinite(res.astype(np.float32))).sum()))
