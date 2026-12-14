# Third-party notices

This repository is MIT-licensed (see `LICENSE`) and **bundles no third-party code, models, voices or binaries**. It only
contains scripts that call the tools below, which you install yourself. Each has its own licence and terms; you are
responsible for complying with them. Check the upstream pages for the current terms: the summaries here may be out of date.

| Component | How it is used | Licence / terms |
|---|---|---|
| **Playwright** (`playwright-core`, Microsoft) | npm dependency; drives the system Chrome and records video | Apache-2.0 |
| **Google Chrome** | Used through Playwright's `channel: 'chrome'`; not bundled | Google Chrome Terms of Service |
| **FFmpeg** | Called as an external program (`ffmpeg`, `ffprobe`); not bundled | LGPL/GPL depending on your build (libx264 builds are GPL) |
| **Remotion** | Optional intro/outro wrapper in `skills/demo-video/scripts/remotion/`, installed from npm by you | **Not open source.** Free for individuals and small teams (at the time of writing: companies of up to three people); a paid company licence is required beyond that. https://www.remotion.pro/license . This repository contains only a small project that depends on Remotion; it does not include or redistribute Remotion's code |
| **faster-whisper** (SYSTRAN) and **OpenAI Whisper** models | Optional audio gate; installed with pip, models downloaded on first use | faster-whisper: MIT. Whisper model weights: MIT |
| **numpy** | Used by `retime.py` | BSD-3-Clause |
| **OmniVoice** (`k2-fsa/OmniVoice`) and the **VoiceStudio** toolkit (LatentForge) | Optional local narration; installed by you, models downloaded from Hugging Face | See the upstream repositories and model cards for their licences and any use restrictions. Not verified here |
| **ElevenLabs** | Optional narration through a connector or API you configure | ElevenLabs Terms of Service and Prohibited Use Policy. Voices in the Voice Library have their own licences; do not clone voices you have no right to use |
| **macOS `say`** | Default narration engine on macOS | Part of macOS; the licence of individual system voices is set by Apple |

Voice cloning: use only your own voice or a voice whose owner gave explicit permission. The authors take no responsibility for misuse.

Credits: this skill grew out of a private tutorial-video pipeline written by Jonathan Albertus Widjaja.
