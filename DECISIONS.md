# Decisions

- **Scaffold by hand with `electron-vite`** instead of a template, to match the requested folder layout (`electron/`, `src/`).
- **`shared/types.ts`** (extra top-level folder): type-only IPC contract used by main, preload and renderer.
- **Settings in a JSON file for Phase 1** (`userData/settings.json`); moves to SQLite in Phase 3. No secrets in it.
- **Placeholder model:** pixiv's `VRM1_Constraint_Twist_Sample.vrm` (metadata: avatarPermission "everyone", © pixiv Inc., VRM license 1.0). Replace with an original VRoid model before release.
- **Click-through:** main polls the cursor at 20 Hz and sends it to the renderer, which hit-tests the canvas alpha (`preserveDrawingBuffer`) and `[data-interactive]` elements, then toggles `setIgnoreMouseEvents`. Chosen over per-pixel native shaped windows (not possible with transparent Electron windows). Cost: up to ~50 ms lag at the character's edge.
- **Onboarding window is never click-through** and not always-on-top; floating mode is applied once the user accepts.
- **Sandboxed preload** (`sandbox: true`), so the preload only uses `contextBridge`/`ipcRenderer`.
- **CSP** allows `'unsafe-inline'` styles (React inline styles) and localhost connections (Vite dev and Ollama in Phase 2). Tighten in Phase 6.
- **Arm rest pose** is a hard-coded angle (`ARM_DOWN` in `src/avatar/idle.ts`); replaced by Mixamo clips in later phases.
- **Known:** renderer bundle is ~2.3 MB (three + three-vrm); fine for desktop, could be code-split later.

## Phase 2
- **Cosmetic fields are lenient, `messages` is strict.** A bad emotion/gesture falls back to a default (no extra LLM call); invalid JSON or empty `messages` triggers one repair retry, then plain-prose fallback.
- **Crisis detection:** hard keywords (English, Hinglish, Devanagari) trigger immediately without an LLM; "soft" distress keywords get a small LLM classifier call; classifier failure counts as a crisis (fail safe). Keyword matching over-triggers by design (e.g. "mar jaunga" as an idiom). The normal-chat LLM does not separately flag crisis.
- **Crisis replies** use a stripped prompt (no persona/examples) and a static fallback text if no model is reachable; memory candidates are dropped and nothing is logged.
- **Explicit-content output check** is a regex blocklist (English + Hinglish), intentionally conservative on ambiguous words ("cum", "chod" excluded). It replaces the whole reply with a gentle deflection.
- **Procedural gestures** (bone offsets) stand in for Mixamo clips; swap in clips later behind the same `playGesture` API.
- **History is in-memory only** (last 12 turns sent). Phase 3 moves to SQLite + retrieval.
- **Default Ollama model `gemma3:4b`:** runs on CPU, but Hinglish quality is modest; bigger models are better.
- **Minimal settings panel** (provider order, model names, Groq key). The renderer can set or clear a key but never read it.
- **Only `ollama.com` and `console.groq.com` HTTPS links** can be opened from the renderer.
- **Crisis replies are fixed text, not model output** (`safety/crisisFallback.ts`). A live test with gemma3:4b produced garbled Hinglish for a crisis message; a curated reply is reliable, instant, and needs no LLM call. Cost: no personalisation.
- **Groq model names churn:** `llama-3.3-70b-versatile` was retired (HTTP 404). Default is now `openai/gpt-oss-120b` with `reasoning_effort: low`. A "model not found" error now tells the user to change the model in Settings.
- **Ollama:** `keep_alive: 30m` and one retry on 5xx, because cold model loads on CPU were failing once (~40 s).
- **Few-shot examples** are rendered as JSON arrays; small models copied the old `a | b` format into single messages. The parser also splits `" | "` defensively.

## Phase 3
- **better-sqlite3 13 + sqlite-vec need no compiler:** v13 ships N-API prebuilds (ABI-stable across Node and Electron) and sqlite-vec ships a prebuilt extension. Verified inside Electron 45 and under vitest, so the DB layer is unit-tested with real SQLite.
- **Embedding chain:** Ollama `nomic-embed-text` -> in-process transformers.js (`all-MiniLM-L6-v2`) -> no embeddings (lexical search). Each vector is tagged with its model; vectors of different models are never compared. If the model changes, the vec0 index is rebuilt (re-embedding memories) in the background while that turn uses keyword search.
- **Dedupe uses measured thresholds:** with nomic, full-sentence paraphrases score >= 0.96 but "Monday" vs "Tuesday" also scores 0.94, so embeddings can't tell a repeat from a correction. At >= 0.9 the *newer* wording replaces the old text (unless much terser) and importance is bumped. Memory phrasing is steered to full "User ..." sentences at the source.
- **Retrieval score** = 0.65 similarity + 0.2 importance + 0.15 recency (30-day decay); min similarity 0.35 (relevant vs irrelevant differs by only ~0.1 with nomic, so ranking matters more than the cutoff).
- **Learn after success:** profile, language mix and mood are computed before the call (so the current message shapes the reply) but saved only after a successful reply, so a failed/retried turn can't double-apply a rude message.
- **Mood:** value in [-0.6, 1], baseline 0.2, half-life 8 h, keyword tone detection (no extra LLM call). A single rude message makes her quieter for ~4 h; an apology restores baseline+. The prompt hint explicitly forbids guilt-tripping or mentioning absence.
- **Language mix:** lexicon-based (Roman Hindi words, Devanagari, English stop/common words), EMA-smoothed. Words that exist in both languages ("to", "do", "me", "hi", "is") are deliberately never counted.
- **Never-invent rule:** a live test showed her claiming to have watched a match, partly because a few-shot example taught it. Prompt now forbids made-up events/scores; the example was rewritten.
- **Crisis turns are not persisted** (no messages, memories, mood or profile changes).
- **Delete all my data** removes saathi.db(+wal/shm), secrets.json and settings.json, then relaunches (packaged) or quits (dev). The cached transformers.js model files are not user data and are kept.
- **Known limits:** conflicting facts that aren't near-duplicates (e.g. lives in Pune vs Delhi, sim 0.78) can coexist until the summarizer reconciles them; free Groq tiers rate-limit quickly with ~1.3k-token prompts (the router falls back to Ollama); onnxruntime-node adds ~290 MB to node_modules (Phase 6 will prune non-Windows binaries).

## Personal seed (about-me.json)
- **Layers, not one blob:** every memory has a `kind` (fact/identity, preference, goal, project, episode, trait). `trait` = inferred personality; stored at lower importance, worded "seems... (inferred, not confirmed)", and the prompt says guesses are never to be stated as facts.
- **Versioned facts:** ratings/CGPA/solved-counts carry `asOf`; retrieval shows "(as of ...)" to the model, and the prompt says such facts may be outdated.
- **Three tiers in the prompt:** `core` (always on, ~8 lines), `guidance` (always on, how to treat him: hints-first DSA, minimal C++ fixes, honest feedback...), and `memories` (retrieved top-5 by relevance). Profile fields are always on too.
- **Seed re-import** happens only when the file's hash changes; it replaces memories with `source = seed`, and keeps chat-learned and user-corrected ones. Seed items use exact dedupe only (similar-looking project/goal lines must not be merged).
- **Corrections:** the Memory tab can edit (✎) or delete any memory; edited rows become `source = user` and survive a re-import.
- **Left out on purpose** (from the pasted profile): the LeetCode "Knight" badge (inconsistent with a 1482 rating; I believe Knight needs ~1850+, unverified) and the "390+ day contest streak" (ambiguous). A test enforces both stay out. Dated numbers are labelled "earlier profile".
- **Token budget:** the free Groq tier is 8,000 tokens/min for every model (read from rate-limit headers). The personal profile pushed prompts to ~2.3k tokens, so only 8 of the 18 tone examples are sent per turn (~2.1k worst case) and Groq waits once on a short `retry-after` instead of failing over to slow local inference. Expect roughly 3-4 messages/min on the free tier.
- **Privacy:** core, guidance and retrieved memories are part of each prompt, so they reach whichever provider answers (Groq when it is on). Use Ollama only if you want your profile to stay entirely on the PC.

## Phase 4 — voice
- **STT**: whisper.cpp prebuilt `whisper-cli.exe` (no compiler; found via the GitHub release API because asset URLs are build-numbered) + `ggml-small-q5_1` (190 MB): best Hinglish accuracy that still runs on CPU. `-l auto` plus a Hinglish `--prompt` biases output to Roman script. Silent clips are skipped (whisper hallucinates on silence). Optional Sarvam `saaras:v4` (`mode=translit`) with the user's own key.
- **TTS**: order Sarvam Bulbul (own key) → Piper `hi_IN-priyamvada-medium` (local) → browser `speechSynthesis`. Engines read Devanagari much better than Roman Hinglish, so replies go through a small cached LLM transliteration step first (`mixed` for Sarvam, `full` for Piper). If that call fails the original text is spoken.
- **Capture**: renderer records 16 kHz mono PCM with an AudioWorklet (`assets/pcm-worklet.js`) and sends Int16 PCM over IPC; main writes the WAV. Only push-to-talk opens the mic; it is released on key/button up, on window blur and at 30 s. Permission handler allows audio only for our own window.
- **Lip sync**: Web Audio `AnalyserNode` RMS -> smoothed `aa` blend shape (`AmplitudeLipSync`). `LipSyncDriver` is the hook for a future viseme driver. The browser voice has no audio tap, so it gets a synthetic mouth wobble.
- **Call mode** is a normal resizable window (not transparent/click-through); chat state lives in `App` so the conversation continues across modes.
- **Windows**: archives are extracted with `%SystemRoot%\System32\tar.exe` (Git's GNU tar misreads `C:`).
- **Phase 6 note**: the worklet is loaded from `'self'`; verify it under `file://` in the packaged build, and ship voice engines via download (not bundled) to keep the installer small.

## Phase 5 — life-advice persona + 3D elf
- **Persona is a chill friend giving life advice, not a flirty girlfriend / coding mentor.** The flirty tone, pet-name rule, "taareef" rule and technical-answer length exception were removed from `promptBuilder.ts`; replaced by a listen-first advice style (one clarifying question, one concrete next step, no lectures, suggest a professional for health/money/legal/safety). Coding help is allowed but brief. Tone examples were rewritten (first `hi` and last `tune mujhe ignore kiya kal` kept because tests anchor on them). Gemini TTS style prompts no longer say "flirty/girlfriend".
- **`personal/about-me.json`:** `companion` and `guidance` rewritten for life advice (DSA/C++ teaching rules removed); `core` and `memories` (facts about him) untouched. The previous file is kept as `personal/about-me.coding-backup.json`. The seed re-imports on the next launch because its hash changed.
- **Avatar is the elf OBJ, not a VRM.** The model (`assets/characters/elf/`: elf.obj + 4 PNGs) has no skeleton, no blend shapes and no UV-animated face, so the VRM expression/gesture/idle/lip-sync code cannot drive it. `ElfAvatar` keeps the same `AvatarController` API and animates the whole figure instead: breathing, weight shift, gaze turn towards the cursor, and gestures (nod, shake, wave, laugh, lean, shy, think) as small body rotations/hops. **Emotion shows as the colour of a soft floor glow + rim light**, and **speech as a pulse** driven by the same amplitude lip-sync level. No mouth movement is possible on this model; a rigged model would be needed for that.
- **Materials are rebuilt in code** (the MTL has Kd 0 0 0 which would render black) and the OBJ is split into one mesh per material group (face / body / hair / stand). Textures use RepeatWrapping because the Maya UVs go outside 0..1 (clamping showed grey patches on a leg and arm).
- **Customisation:** hair, outfit and eye colour are hue shifts applied on a CPU copy of each texture, only to pixels in a hue band (so skin and the white sweater do not change). Plus background theme, lighting preset, auto-turn, show/hide stand, mood glow, full-body / close-up framing. Stored in `localStorage` (cosmetic, per PC), not in settings.json.
- **Controls:** OrbitControls on the canvas (drag rotates, wheel zooms, no pan, polar angle limited, double-click toggles close-up). In the transparent floating window the **window is now moved by a grip button**, because dragging the figure rotates it; click-through stays on while idle and is held off during a rotate drag.
- **Textures are decoded with fetch + createImageBitmap** so the canvas is not tainted under `file://` (needed to read pixels for recolouring).
- **Old VRM code is unused but not deleted** (`VrmAvatar.ts`, `expressions.ts`, `gestures.ts`, `idle.ts`, `assets/characters/sample.vrm`, dependency `@pixiv/three-vrm`). Existing `settings.json` files that still point at a `.vrm` fall back to the elf.
- **Model licence unknown:** the zip came without a licence file. Check the source page before distributing the app.

## Phase 5b — movable figure + chat layout
- **Moving her:** right-drag always pans; a Move toggle in the top bar (and "Drag with mouse" in Look) makes left-drag pan too. Panning is clamped so she can't leave the stage; "Put her back in the centre" and the framing toggle glide her back. The window itself still moves with the grip button.
- **Chat no longer overlays the figure.** Floating mode is a column: top bar, a fixed 136 px speech strip, the 3D stage, and an input dock. Her reply (everything since your last message) is one speech bubble above her head; the history button opens the full log upwards from the dock. Helpline card and mic indicator also pop up from the dock so the stage size never changes mid-chat. The strip height is fixed so the camera does not jump when a bubble appears.

## Phase 5c — realism + quick replies
- **Hair sway:** vertex-shader displacement on the hair material only (ends move more than roots; more while she speaks). Skirt sway was skipped: the skirt shares the body material and texture, so shader sway would also move legs and torso.
- **Shadows:** key light casts a shadow map (PCF; `PCFSoftShadowMap` no longer exists in three 0.187) onto an invisible shadow-only floor, and onto the stand. The rim light is now tinted by the chosen background theme (50/50 with the lighting preset).
- **Quick replies:** the model may return `quick_replies` (0-3 chips of 2-4 words). The schema is lenient (bad value => `[]`), crisis replies never get chips. Chips live in a reserved 36 px slot in the dock so they never cover her; verified by measuring layout (chips below the stage bottom; stage height moves by 1 px).
- **Not done:** blinking/face animation (needs a rigged model), depth-of-field blur (needs a postprocessing pass).
- **Test harness caveat:** under software GL the shadow pass makes screenshots slow/flaky; layout was therefore verified numerically, and shadows/sway on a screenshot without chat.
