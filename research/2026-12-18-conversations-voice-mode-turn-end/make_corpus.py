"""Builds turn-end test WAVs from macOS `say` (written to files, never played).
Usage: python -I make_corpus.py <out dir>"""
import json, subprocess, sys, wave
from pathlib import Path
import numpy as np

OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
SR = 16000
EN = ["Samantha", "Daniel", "Karen", "Moira", "Tessa", "Rishi"]
FR = ["Thomas", "Amélie", "Jacques"]
P = "{P}"  # pause marker

HES_EN = [
 ("I want you to look at the {P} build logs from this morning.", 1500),
 ("Can you check why the {P} dictation server keeps restarting?", 2000),
 ("So the thing I'm worried about is {P} the migration on the tasks table.", 1200),
 ("Let's open the report about, uh, {P} the speech host.", 2500),
 ("I think we should, um, {P} maybe rename that function first.", 1500),
 ("Could you summarize {P} what changed since yesterday?", 1000),
 ("The problem is that when I pause, {P} the agent starts answering.", 2000),
 ("Add a task for {P} the scroll bug in the mail app.", 3000),
 ("What I'd like is, uh, {P} a shorter reply when I ask a question.", 1200),
 ("Before you push, {P} run the tests on the voice mode plugin.", 1500),
 ("Find the file where we, um, {P} define the end of turn pause.", 3000),
 ("I was going to say {P} that the build is too slow.", 2000),
 ("Remind me to {P} call the bank tomorrow.", 1000),
 ("Hmm, {P} let me think about how to phrase this.", 2500),
 ("Show me the {P} last three commits on main.", 1200),
 ("My question is about {P} the licence of the voice model.", 1800),
 ("Okay so first {P} I want to fix the tests.", 1500),
 ("It would be great if you could {P} explain the design.", 2200),
]
HES_FR = [
 ("Je voudrais que tu regardes {P} les journaux du build de ce matin.", 1500),
 ("Est-ce que tu peux, euh, {P} vérifier pourquoi le serveur redémarre ?", 2000),
 ("Le problème c'est que {P} l'agent répond trop vite.", 1200),
 ("Ajoute une tâche pour {P} le bug de défilement.", 2500),
 ("Alors, euh, {P} on va commencer par les tests.", 1500),
 ("Montre-moi {P} les trois derniers commits.", 1000),
 ("Je pense qu'il faudrait {P} renommer cette fonction.", 2000),
 ("Ce que j'aimerais, c'est {P} une réponse plus courte.", 1800),
]
FIN_EN = ["Can you check the build status?", "Run the tests on the voice mode plugin.",
 "What time is it in Tokyo?", "Thanks, that's all for now.", "Push it.", "Yes.",
 "No, use the other one.", "Open the latest report about the speech host.",
 "Why did the migration fail last night?", "Summarize the open questions for me.",
 "That sounds good to me.", "I'd like a shorter answer next time.",
 "Rename the function to settle turn.", "Okay.", "Show me the diff.",
 "Let's do the second option.", "How long will the build take?", "Stop there, that's enough."]
FIN_FR = ["Tu peux vérifier le build ?", "Lance les tests.", "Merci, c'est tout.", "Oui.",
 "Pourquoi la migration a échoué hier soir ?", "Ouvre le dernier rapport.",
 "D'accord, on fait comme ça.", "Quelle heure est-il ?"]

def say(voice, text, path):
    subprocess.run(["say", "-v", voice, "-o", str(path), "--file-format=WAVE",
                    "--data-format=LEI16@16000", text], check=True)
    with wave.open(str(path)) as w:
        assert w.getframerate() == SR and w.getnchannels() == 1
        return np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768

def voiced_span(x):
    """First and last 20 ms frame over -45 dBFS."""
    n = 320; fr = x[: len(x)//n*n].reshape(-1, n)
    rms = np.sqrt((fr**2).mean(1)); idx = np.nonzero(rms > 10**(-45/20))[0]
    return idx[0]*n/SR, (idx[-1]+1)*n/SR

def clips():
    out = []
    for i, (t, p) in enumerate(HES_EN): out.append(("hes", "en", EN[i % len(EN)], t, p))
    for i, (t, p) in enumerate(HES_FR): out.append(("hes", "fr", FR[i % len(FR)], t, p))
    for i, t in enumerate(FIN_EN): out.append(("fin", "en", EN[i % len(EN)], t, 0))
    for i, t in enumerate(FIN_FR): out.append(("fin", "fr", FR[i % len(FR)], t, 0))
    return out

GAP_S = 6.0; LEAD_S = 4.0
rng = np.random.default_rng(1)
all_clips = clips()
# Interleave kinds, then split into wavs of ~13 clips.
order = sorted(range(len(all_clips)), key=lambda i: (i * 7919) % len(all_clips))
groups = [order[k:k+13] for k in range(0, len(order), 13)]
manifest = []
for g, idxs in enumerate(groups):
    parts = [np.zeros(int(LEAD_S*SR), np.float32)]; t = LEAD_S; items = []
    for i in idxs:
        kind, lang, voice, text, pause = all_clips[i]
        spoken = text.replace(P, f"[[slnc {pause}]]")
        x = say(voice, spoken, OUT / "tmp.wav")
        a, b = voiced_span(x); x = x[int(a*SR): int(b*SR)]
        # The pause as heard: longest inner silence.
        n = 320; fr = x[: len(x)//n*n].reshape(-1, n); quiet = np.sqrt((fr**2).mean(1)) < 10**(-45/20)
        best = run = 0
        for q in quiet:
            run = run + 1 if q else 0; best = max(best, run)
        items.append(dict(wav=g, kind=kind, lang=lang, voice=voice, text=text.replace(P+" ", "").replace(P, ""),
                          pause_ms=pause, longest_inner_silence_ms=best*20, start_s=round(t, 3), end_s=round(t + len(x)/SR, 3)))
        parts += [x, np.zeros(int(GAP_S*SR), np.float32)]; t += len(x)/SR + GAP_S
    y = np.concatenate(parts)
    y = y + rng.normal(0, 10**(-62/20), len(y)).astype(np.float32)  # a quiet room
    with wave.open(str(OUT / f"turns-{g}.wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(y, -1, 1)*32767).astype("<i2").tobytes())
    manifest += items
    print(f"turns-{g}.wav {t:.0f}s {len(items)} clips")
(OUT / "tmp.wav").unlink()
(OUT / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
