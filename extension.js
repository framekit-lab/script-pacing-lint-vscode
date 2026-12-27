"use strict";

const vscode = require("vscode");
const {
  estimateScriptDuration,
  auditStoryboardPacing,
  buildCaptionCues,
  lintSubtitleDocument,
  getSampleScript,
} = require("./lib/script-pacing-lint");

function getActiveText(editor) {
  const selection = editor.selection;
  if (selection && !selection.isEmpty) {
    return editor.document.getText(selection);
  }
  return editor.document.getText();
}

async function showResultWithCopy(summary) {
  const action = await vscode.window.showInformationMessage(summary, "Copy Result");
  if (action === "Copy Result") {
    await vscode.env.clipboard.writeText(summary);
  }
}

function activate(context) {
  const durationCmd = vscode.commands.registerCommand("scriptPacingLint.estimateDuration", async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage("Open a narration script file in the active editor first.");
      return;
    }
    try {
      const text = getActiveText(editor);
      const report = estimateScriptDuration(text);
      const errPreview = report.errors.length > 0 ? ` | First error: ${report.errors[0]}` : "";
      const warnPreview = report.warnings.length > 0 ? ` | First warning: ${report.warnings[0]}` : "";
      const summary =
        `Script Duration [${report.status.toUpperCase()}]: ${report.wordCount} words | ` +
        `${report.estimatedSeconds}s (${report.formattedDurationSrt}) @ ${report.wpm} WPM | ` +
        `Avg ${report.averageWordsPerSentence} words/sentence${errPreview}${warnPreview}`;
      await showResultWithCopy(summary);
    } catch (err) {
      vscode.window.showErrorMessage(String(err.message || err));
    }
  });

  const pacingCmd = vscode.commands.registerCommand("scriptPacingLint.auditStoryboard", async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage("Open a narration script file in the active editor first.");
      return;
    }
    try {
      const text = getActiveText(editor);
      const report = auditStoryboardPacing(text);
      const errPreview = report.errors.length > 0 ? ` | First error: ${report.errors[0]}` : "";
      const warnPreview = report.warnings.length > 0 ? ` | First warning: ${report.warnings[0]}` : "";
      const summary =
        `Storyboard Pacing [${report.status.toUpperCase()}]: ${report.shotCount} shots | ` +
        `Total ${report.totalSeconds}s (avg ${report.averageShotSeconds}s/shot) | ` +
        `Short: ${report.tooShortShots}, Long: ${report.tooLongShots}${errPreview}${warnPreview}`;
      await showResultWithCopy(summary);
    } catch (err) {
      vscode.window.showErrorMessage(String(err.message || err));
    }
  });

  const chunkCmd = vscode.commands.registerCommand("scriptPacingLint.chunkSubtitles", async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage("Open a narration script file in the active editor first.");
      return;
    }
    const fmt = await vscode.window.showQuickPick(["srt", "vtt"], {
      placeHolder: "Select subtitle cue output format (SRT or WebVTT)",
    });
    if (!fmt) return;
    try {
      const text = getActiveText(editor);
      const result = buildCaptionCues(text, { subtitleFormat: fmt });
      const doc = await vscode.workspace.openTextDocument({
        language: "plaintext",
        content: result.rendered,
      });
      await vscode.window.showTextDocument(doc);
      const summary =
        `Generated ${result.cueCount} ${result.format.toUpperCase()} cues | ` +
        `Total ${result.totalSeconds}s | Max line length: ${result.maxLineChars}/${result.maxChars} chars`;
      await showResultWithCopy(summary);
    } catch (err) {
      vscode.window.showErrorMessage(String(err.message || err));
    }
  });

  const lintSubCmd = vscode.commands.registerCommand("scriptPacingLint.lintSubtitles", async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage("Open an .srt or .vtt subtitle file in the active editor first.");
      return;
    }
    try {
      const text = getActiveText(editor);
      const report = lintSubtitleDocument(text);
      const errPreview = report.errors.length > 0 ? ` | First error: ${report.errors[0]}` : "";
      const warnPreview = report.warnings.length > 0 ? ` | First warning: ${report.warnings[0]}` : "";
      const summary =
        `Subtitle Lint [${report.status.toUpperCase()}] (${report.format.toUpperCase()}): ` +
        `${report.cueCount} cues | Max line: ${report.maxLineChars} chars | ` +
        `Over-length lines: ${report.overLengthLines} | Multi-line alerts: ${report.overLineCountCues}${errPreview}${warnPreview}`;
      await showResultWithCopy(summary);
    } catch (err) {
      vscode.window.showErrorMessage(String(err.message || err));
    }
  });

  const sampleCmd = vscode.commands.registerCommand("scriptPacingLint.insertSampleScript", async () => {
    const doc = await vscode.workspace.openTextDocument({
      language: "plaintext",
      content: `${getSampleScript()}\n`,
    });
    await vscode.window.showTextDocument(doc);
  });

  context.subscriptions.push(durationCmd, pacingCmd, chunkCmd, lintSubCmd, sampleCmd);
}

function deactivate() {}

module.exports = { activate, deactivate };
