# Saathi

A desktop AI companion for Windows that chats in Hinglish. A 3D elf sits in a small, transparent,
always-on-top window, listens, and gives practical life advice like a chill friend.

Built with Electron, React, TypeScript and Three.js. Chat can run fully on your PC with
[Ollama](https://ollama.com), or use a cloud provider with your own API key.

> **18+ and AI.** Saathi is an AI, not a person, therapist or doctor. The first launch asks you to confirm both.
>
> **Language warning.** The default persona swears in Hindi (including strong abuses) as part of its banter.
> To change this, edit `SAFETY_RULES` in [`electron/persona/promptBuilder.ts`](electron/persona/promptBuilder.ts).

## Features

- **Chat** in Hinglish as short, text-message style replies, with tappable quick replies.
- **3D character** you can rotate, zoom and move, with customisable hair, outfit, eyes, background and lighting.
  She breathes, turns towards your cursor, gestures, and shows mood through a coloured glow.
- **Memory** stored locally in SQLite with vector search. You can view, edit and delete what she remembers.
- **Voice** with push-to-talk and spoken replies, using free local engines or optional cloud ones.
- **Call mode**: a larger window with a live transcript.
- **Crisis safety**: messages that suggest self-harm get a fixed, calm reply and Indian helpline numbers.
  Those turns are not saved.

## Requirements

- Windows 10 or 11 (other platforms are not supported)
- Node.js 22.12 or newer
- At least one chat provider: Ollama (local) or a Groq API key (cloud)

## Getting started

```bash
npm ci --ignore-scripts
node node_modules/electron/install.js
npm run dev
```

Why `--ignore-scripts`: some npm versions try to compile `better-sqlite3` from source, which fails without
Visual Studio C++ build tools. The package already ships a prebuilt Windows binary, so nothing needs compiling.
The second command downloads Electron itself.

### Set up a chat provider

**Ollama (local, default)**

1. Install it from <https://ollama.com/download>.
2. Pull a chat model and the embedding model used for memory search:

   ```bash
   ollama pull gemma3:4b
   ollama pull nomic-embed-text
   ```

Larger models such as `qwen2.5:7b` write better Hinglish. Change the model name in **Settings → Providers**.

**Groq (cloud, free tier)**

Create a key at <https://console.groq.com/keys> and paste it in **Settings → Providers**.
If both are on, a failing or rate-limited provider falls through to the next one in your chosen order.

### Set up voice (optional)

Open **Settings → Voice** and install the four local components:

| Component | Approximate size |
|---|---|
| whisper.cpp (speech to text engine) | 5 MB |
| Whisper small model | 190 MB |
| Piper (text to speech engine) | 22 MB |
| Hindi Piper voice | 64 MB |

For cloud voices you can add a [Gemini](https://aistudio.google.com/apikey) key (speech output) or a
Sarvam key (speech input and output).

## Using Saathi

| Action | How |
|---|---|
| Show or hide | `Ctrl+Shift+Space` or the tray icon |
| Move the window | Drag the grip button in the top bar |
| Rotate the character | Left-drag |
| Move the character | Right-drag, or turn on move mode |
| Zoom | Scroll |
| Full body / close-up | Double-click |
| Talk | Hold the mic button (in call mode you can also hold `Space`) |

Clicks pass through to the apps underneath, except on the character and the controls.

## Tell her about yourself (optional)

Copy the template and edit it:

```bash
cp personal/about-me.example.json personal/about-me.json
```

Restart the app after saving. Everything in `personal/` except the template is ignored by Git.
The file can also live at `%APPDATA%\saathi\about-me.json`.

## Privacy

Chats, memories, settings and downloaded voice files are stored in `%APPDATA%\saathi\`.
API keys are encrypted with Windows secure storage. The microphone is open only while you hold
push-to-talk, and recordings are deleted after transcription.

What leaves your PC depends on what you turn on:

| If you use | What is sent |
|---|---|
| Ollama only, local voice | Nothing from your chats |
| Groq | The full prompt: your message, recent history, your profile, relevant memories and the conversation summary |
| Gemini voice | The text of her replies |
| Sarvam | Your recorded speech (input) and the text of her replies (output) |

Notes:

- If you add a Groq key, it is used as a fallback whenever Ollama fails. Turn Groq off in Settings to stay local.
- Installing voice components downloads from GitHub and Hugging Face. Without the Ollama embedding model,
  a small model is downloaded from Hugging Face for memory search.
- **Settings → Memory → Delete all my data** removes the database, API keys and settings.

## Crisis support

Saathi is not a mental health service, and its keyword-based detection can miss things.
If you are in India and need help: **Tele-MANAS 14416** or **KIRAN 1800-599-0019** (both free).

## Development

| Command | What it does |
|---|---|
| `npm run dev` | Start the app with hot reload |
| `npm test` | Run the unit tests |
| `npm run typecheck` | Type-check the main and renderer code |
| `npm run build` | Build into `out/` |
| `npm run preview` | Run the built app |

There is no installer or packaged release yet.

### Project layout

```
electron/   Main process: chat, LLM providers, memory, persona, safety, voice
src/        Renderer: avatar, chat UI, modes, onboarding, settings
shared/     Types and constants used by both
assets/     3D model, textures, icon, audio worklet
personal/   Template for your own facts
```

Tone examples are in [`electron/persona/examples.hinglish.json`](electron/persona/examples.hinglish.json).
Design choices and known limits are recorded in [`DECISIONS.md`](DECISIONS.md).

## Known limitations

- The character has no skeleton or face rig, so there is no mouth movement, blinking or facial expression.
- Small local models produce weaker Hinglish.
- The persona prompt assumes a male user, and one example line in it uses the author's name.

## Assets and licence

- The elf model and textures in `assets/characters/elf/` are third-party work and are not covered by
  any licence for this code.
- `assets/characters/sample.vrm` is an unused sample model by pixiv Inc. (VRM License 1.0).
- No licence has been added for the source code yet.
