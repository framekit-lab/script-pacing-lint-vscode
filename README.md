# Script Pacing Lint for VS Code

Lightweight, zero-dependency VS Code extension for offline spoken narration timing, storyboard shot pacing audits, and `.SRT` / `.VTT` subtitle line-wrapping checks directly from the Command Palette.

All calculations run locally in Node.js with zero external API keys and zero network calls.

## Commands

Open the Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`) and run:

- **Script Pacing Lint: Estimate Active Script Duration** — counts words, sentences, and paragraphs in the active editor (or selection), estimates spoken runtime at a configurable WPM rate (default `150 WPM`), formats `SRT`/`VTT` total duration, and validates against word-count (`5,000 words`) and runtime (`1,800s`) limits.
- **Script Pacing Lint: Audit Storyboard Pacing** — splits a narration script into timed storyboard shot beats and flags beats shorter than `2s` or longer than `10s`, plus total runtime guardrails.
- **Script Pacing Lint: Generate Timed SRT / VTT Cues** — wraps the active script into readable subtitle cues capped at `42` characters per line and opens the generated `.SRT` or `.VTT` output in a new tab.
- **Script Pacing Lint: Lint Active SRT / VTT Line Wrapping** — validates an active `.SRT` or `.VTT` document for timestamp syntax, monotonic ordering, line-character width (`<= 42` chars), and lines per cue (`<= 2` lines).
- **Script Pacing Lint: Open Sample Narration Script** — opens a starter narration script in a new editor tab.

Every lint command lets you copy the summary to your clipboard in one click.

## Reference & Long-Form Video Workflow

For turning original English scripts (up to 5,000 words) into finished 16:9 1080p MP4 long-form documentaries and explainers across 5 visual presets with `.SRT`/`.VTT` captions and YouTube chapters:

- [SagaCut](https://sagacut.com/)
- [Script-to-Video Workflow](https://sagacut.com/script-to-video-ai)
- [1080p Long-Form Samples](https://sagacut.com/samples)

## License

MIT — Copyright (c) 2026 framekit-lab
