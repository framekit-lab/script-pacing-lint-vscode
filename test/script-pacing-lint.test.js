"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  MAX_LONGFORM_SECONDS,
  countWords,
  formatSrtTimestamp,
  formatVttTimestamp,
  estimateNarrationSeconds,
  estimateScriptDuration,
  auditStoryboardPacing,
  chunkCaptions,
  buildCaptionCues,
  lintSubtitleDocument,
  getSampleScript,
} = require("../lib/script-pacing-lint");

test("word count and narration duration estimation", () => {
  const sample = "One two three four five six seven eight nine ten.";
  assert.equal(countWords(sample), 10);
  assert.ok(Math.abs(estimateNarrationSeconds(sample, 120.0) - 5.0) < 1e-9);

  const report = estimateScriptDuration(sample, { wpm: 120.0 });
  assert.equal(report.status, "pass");
  assert.equal(report.wordCount, 10);
  assert.equal(report.sentenceCount, 1);
  assert.equal(report.paragraphCount, 1);
  assert.equal(report.estimatedSeconds, 5.0);
  assert.equal(report.exceedsWordLimit, false);
  assert.equal(report.exceedsMaxRuntime, false);
});

test("duration estimator rejects empty and over-limit scripts", () => {
  const empty = estimateScriptDuration("   ");
  assert.equal(empty.status, "reject");
  assert.ok(empty.errors.length >= 1);

  const overWords = "word ".repeat(5001);
  const res = estimateScriptDuration(overWords, {
    wpm: 150.0,
    maxWords: 5000,
    maxRuntimeSeconds: 1800.0,
  });
  assert.equal(res.status, "reject");
  assert.equal(res.exceedsWordLimit, true);
  assert.equal(res.exceedsMaxRuntime, true);
});

test("duration estimator warns on extreme WPM and long sentences", () => {
  const slow = estimateScriptDuration("Short clear sentence.", { wpm: 95.0 });
  assert.equal(slow.status, "warn");
  assert.ok(slow.warnings.some((w) => w.includes("unusually slow")));

  const longSentence = "word ".repeat(35).trim() + ".";
  const longRes = estimateScriptDuration(longSentence, { wpm: 150.0 });
  assert.equal(longRes.status, "warn");
  assert.ok(longRes.warnings.some((w) => w.includes("Average sentence length")));
});

test("SRT and VTT timestamp formatting", () => {
  assert.equal(formatSrtTimestamp(0), "00:00:00,000");
  assert.equal(formatSrtTimestamp(3661042), "01:01:01,042");
  assert.equal(formatVttTimestamp(3661042), "01:01:01.042");
  assert.throws(() => formatSrtTimestamp(-1));
});

test("storyboard pacing audit pass, warn, and reject", () => {
  const script = "word ".repeat(30);
  const audit = auditStoryboardPacing(script, {
    wpm: 150.0,
    targetShotSeconds: 4.0,
    minShotSeconds: 2.0,
    maxShotSeconds: 8.0,
    maxRuntimeSeconds: MAX_LONGFORM_SECONDS,
  });
  assert.equal(audit.status, "pass");
  assert.equal(audit.shotCount, 3);
  assert.equal(audit.tooShortShots, 0);
  assert.equal(audit.tooLongShots, 0);
  assert.equal(audit.exceedsMaxRuntime, false);

  const shortTail = "word ".repeat(22);
  const warnAudit = auditStoryboardPacing(shortTail, {
    wpm: 150.0,
    targetShotSeconds: 4.0,
    minShotSeconds: 2.0,
    maxShotSeconds: 8.0,
  });
  assert.equal(warnAudit.status, "warn");
  assert.equal(warnAudit.tooShortShots, 1);

  const emptyAudit = auditStoryboardPacing("  ");
  assert.equal(emptyAudit.status, "reject");
  assert.equal(emptyAudit.shotCount, 0);
});

test("caption chunking and SRT/VTT cue generation", () => {
  const text = "Long form documentary narration needs clean readable subtitle lines for viewers.";
  const chunks = chunkCaptions(text, 28);
  assert.ok(chunks.length >= 3);
  assert.ok(chunks.every((c) => c.length <= 28));

  const srt = buildCaptionCues(text, { maxChars: 32, wpm: 150.0, subtitleFormat: "srt" });
  assert.equal(srt.format, "srt");
  assert.equal(srt.cueCount, srt.cues.length);
  assert.ok(srt.rendered.includes("-->"));
  assert.ok(srt.cues[0].endSrt.includes(","));

  const vtt = buildCaptionCues(text, { maxChars: 32, wpm: 150.0, subtitleFormat: "vtt" });
  assert.equal(vtt.format, "vtt");
  assert.ok(vtt.rendered.startsWith("WEBVTT"));
  assert.throws(() => buildCaptionCues(text, { subtitleFormat: "ass" }));
});

test("lintSubtitleDocument validates SRT and WebVTT wrapping and timestamps", () => {
  const generatedSrt = buildCaptionCues(getSampleScript(), { maxChars: 42, subtitleFormat: "srt" });
  const srtLint = lintSubtitleDocument(generatedSrt.rendered, { maxChars: 42 });
  assert.equal(srtLint.status, "pass");
  assert.equal(srtLint.format, "srt");
  assert.equal(srtLint.cueCount, generatedSrt.cueCount);
  assert.equal(srtLint.overLengthLines, 0);

  const generatedVtt = buildCaptionCues(getSampleScript(), { maxChars: 42, subtitleFormat: "vtt" });
  const vttLint = lintSubtitleDocument(generatedVtt.rendered, { maxChars: 42 });
  assert.equal(vttLint.status, "pass");
  assert.equal(vttLint.format, "vtt");

  const noisySrt = [
    "1",
    "00:00:00,000 --> 00:00:03,000",
    "This single subtitle line is deliberately much longer than forty-two characters.",
    "Second line here.",
    "Third line triggers line count warning.",
    "",
    "2",
    "00:00:02,500 --> 00:00:05,000",
    "Overlapping cue.",
  ].join("\n");
  const noisyReport = lintSubtitleDocument(noisySrt, { maxChars: 42, maxLinesPerCue: 2 });
  assert.equal(noisyReport.status, "warn");
  assert.equal(noisyReport.overLengthLines, 1);
  assert.equal(noisyReport.overLineCountCues, 1);
  assert.ok(noisyReport.warnings.some((w) => w.includes("overlaps")));

  const brokenSrt = "1\n00:00:05,000 --> 00:00:02,000\nReversed timestamps.";
  const brokenReport = lintSubtitleDocument(brokenSrt);
  assert.equal(brokenReport.status, "reject");
  assert.ok(brokenReport.errors.some((e) => e.includes("end time must be after start time")));
});

test("package.json declares valid extension metadata and commands", () => {
  const pkgPath = path.resolve(__dirname, "..", "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  assert.equal(pkg.name, "script-pacing-lint");
  assert.equal(pkg.publisher, "visualcraft-lab");
  assert.equal(pkg.version, "0.1.0");
  assert.equal(pkg.author.email, "hello@sagacut.com");
  assert.equal(pkg.homepage, "https://sagacut.com/");
  assert.equal(pkg.contributes.commands.length, 5);
});
