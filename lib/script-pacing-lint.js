"use strict";

/**
 * Zero-dependency offline narration timing, storyboard pacing audit,
 * and SRT/VTT subtitle cue chunking & line-wrapping linter.
 *
 * Online reference: https://sagacut.com/
 */

const DEFAULT_NARRATION_WPM = 150.0;
const MAX_SCRIPT_WORDS = 5000;
const MAX_LONGFORM_SECONDS = 1800.0;
const MIN_CAPTION_CHARS = 12;
const DEFAULT_CAPTION_MAX_CHARS = 42;
const DEFAULT_MAX_LINES_PER_CUE = 2;

const SRT_TIMING_RE = /^(\d{2}):(\d{2}):(\d{2}),(\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2}),(\d{3})(?:\s+.*)?$/;
const VTT_TIMING_RE = /^(?:(\d{2}):)?(\d{2}):(\d{2})\.(\d{3})\s*-->\s*(?:(\d{2}):)?(\d{2}):(\d{2})\.(\d{3})(?:\s+.*)?$/;

function roundTo(value, decimals) {
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function validatePositive(name, value) {
  const v = Number(value);
  if (!Number.isFinite(v) || v <= 0) {
    throw new Error(`${name} must be a positive finite number, got ${value}.`);
  }
  return v;
}

function splitWords(text) {
  if (typeof text !== "string") {
    throw new Error("scriptText must be a string.");
  }
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return [];
  }
  return trimmed.split(/\s+/);
}

function countWords(text) {
  return splitWords(text).length;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function pad3(n) {
  return String(n).padStart(3, "0");
}

function formatSrtTimestamp(ms) {
  if (!Number.isInteger(ms) || ms < 0) {
    throw new Error(`Timestamp milliseconds must be a non-negative integer, got ${ms}.`);
  }
  const millis = ms % 1000;
  const totalSecs = Math.floor(ms / 1000);
  const secs = totalSecs % 60;
  const mins = Math.floor(totalSecs / 60) % 60;
  const hours = Math.floor(totalSecs / 3600);
  return `${pad2(hours)}:${pad2(mins)}:${pad2(secs)},${pad3(millis)}`;
}

function formatVttTimestamp(ms) {
  if (!Number.isInteger(ms) || ms < 0) {
    throw new Error(`Timestamp milliseconds must be a non-negative integer, got ${ms}.`);
  }
  const millis = ms % 1000;
  const totalSecs = Math.floor(ms / 1000);
  const secs = totalSecs % 60;
  const mins = Math.floor(totalSecs / 60) % 60;
  const hours = Math.floor(totalSecs / 3600);
  return `${pad2(hours)}:${pad2(mins)}:${pad2(secs)}.${pad3(millis)}`;
}

function estimateNarrationSeconds(text, wpm = DEFAULT_NARRATION_WPM) {
  const speed = validatePositive("wpm", wpm);
  const words = countWords(text);
  return (words / speed) * 60.0;
}

function estimateScriptDuration(scriptText, options = {}) {
  const speed = validatePositive("wpm", options.wpm === undefined ? DEFAULT_NARRATION_WPM : options.wpm);
  const maxWords = options.maxWords === undefined ? MAX_SCRIPT_WORDS : Number(options.maxWords);
  const maxRuntimeSeconds = validatePositive(
    "maxRuntimeSeconds",
    options.maxRuntimeSeconds === undefined ? MAX_LONGFORM_SECONDS : options.maxRuntimeSeconds
  );

  if (!Number.isInteger(maxWords) || maxWords <= 0) {
    throw new Error(`maxWords must be a positive integer, got ${options.maxWords}.`);
  }

  const words = countWords(scriptText);
  const trimmed = scriptText.trim();
  const paragraphs = trimmed
    ? trimmed
        .split(/\r?\n\s*\r?\n/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];
  const sentences = trimmed
    ? trimmed
        .split(/[.!?]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const estSeconds = roundTo((words / speed) * 60.0, 2);
  const estMs = Math.round(estSeconds * 1000.0);

  const errors = [];
  const warnings = [];

  if (words === 0) {
    errors.push("Script is empty; provide spoken narration text.");
  }

  const exceedsWordLimit = words > maxWords;
  if (exceedsWordLimit) {
    errors.push(`Word count (${words}) exceeds configured script limit (${maxWords} words).`);
  }

  const exceedsMaxRuntime = estSeconds > maxRuntimeSeconds;
  if (exceedsMaxRuntime) {
    errors.push(`Estimated duration (${estSeconds}s) exceeds max runtime (${maxRuntimeSeconds}s).`);
  }

  if (speed < 110.0) {
    warnings.push(`Narration speed (${speed} WPM) is unusually slow for spoken delivery.`);
  } else if (speed > 195.0) {
    warnings.push(`Narration speed (${speed} WPM) is fast; verify subtitle reading speed.`);
  }

  const averageWordsPerSentence = sentences.length > 0 ? roundTo(words / sentences.length, 2) : 0.0;
  if (sentences.length > 0 && averageWordsPerSentence > 28.0) {
    warnings.push(
      `Average sentence length is ${averageWordsPerSentence} words; shorter clauses improve narration rhythm.`
    );
  }

  const status = errors.length > 0 ? "reject" : warnings.length > 0 ? "warn" : "pass";

  return {
    status,
    wordCount: words,
    sentenceCount: sentences.length,
    paragraphCount: paragraphs.length,
    averageWordsPerSentence,
    wpm: speed,
    estimatedSeconds: estSeconds,
    estimatedMinutes: roundTo(estSeconds / 60.0, 2),
    formattedDurationSrt: formatSrtTimestamp(estMs),
    formattedDurationVtt: formatVttTimestamp(estMs),
    exceedsWordLimit,
    exceedsMaxRuntime,
    errors,
    warnings,
  };
}

function planShotTimings(scriptText, options = {}) {
  const speed = validatePositive("wpm", options.wpm === undefined ? DEFAULT_NARRATION_WPM : options.wpm);
  const target = validatePositive(
    "targetShotSeconds",
    options.targetShotSeconds === undefined ? 5.0 : options.targetShotSeconds
  );

  const words = splitWords(scriptText);
  if (words.length === 0) {
    return [];
  }

  const wordsPerShot = Math.max(1, Math.round((speed / 60.0) * target));
  const msPerWord = 60000.0 / speed;
  const beats = [];
  let cursorMs = 0;

  for (let idx = 0; idx < words.length; idx += wordsPerShot) {
    const chunk = words.slice(idx, idx + wordsPerShot);
    const durMs = Math.max(500, Math.round(chunk.length * msPerWord));
    const endMs = cursorMs + durMs;
    beats.push({
      index: beats.length + 1,
      startMs: cursorMs,
      endMs,
      durationMs: durMs,
      durationSeconds: roundTo(durMs / 1000.0, 2),
      startSrt: formatSrtTimestamp(cursorMs),
      endSrt: formatSrtTimestamp(endMs),
      startVtt: formatVttTimestamp(cursorMs),
      endVtt: formatVttTimestamp(endMs),
      wordCount: chunk.length,
      text: chunk.join(" "),
    });
    cursorMs = endMs;
  }

  return beats;
}

function auditStoryboardPacing(scriptText, options = {}) {
  const speed = validatePositive("wpm", options.wpm === undefined ? DEFAULT_NARRATION_WPM : options.wpm);
  const targetShotSeconds = validatePositive(
    "targetShotSeconds",
    options.targetShotSeconds === undefined ? 5.0 : options.targetShotSeconds
  );
  const minShotSeconds = validatePositive(
    "minShotSeconds",
    options.minShotSeconds === undefined ? 2.0 : options.minShotSeconds
  );
  const maxShotSeconds = validatePositive(
    "maxShotSeconds",
    options.maxShotSeconds === undefined ? 10.0 : options.maxShotSeconds
  );
  if (minShotSeconds > maxShotSeconds) {
    throw new Error("minShotSeconds must be <= maxShotSeconds.");
  }
  const maxRuntimeSeconds = validatePositive(
    "maxRuntimeSeconds",
    options.maxRuntimeSeconds === undefined ? MAX_LONGFORM_SECONDS : options.maxRuntimeSeconds
  );
  const maxWords = options.maxWords === undefined ? MAX_SCRIPT_WORDS : Number(options.maxWords);
  if (!Number.isInteger(maxWords) || maxWords <= 0) {
    throw new Error(`maxWords must be a positive integer, got ${options.maxWords}.`);
  }

  const words = countWords(scriptText);
  const beats = planShotTimings(scriptText, { wpm: speed, targetShotSeconds });

  if (beats.length === 0) {
    return {
      status: "reject",
      wordCount: 0,
      totalSeconds: 0.0,
      shotCount: 0,
      averageShotSeconds: 0.0,
      tooShortShots: 0,
      tooLongShots: 0,
      exceedsWordLimit: false,
      exceedsMaxRuntime: false,
      errors: ["Script is empty; no storyboard shots could be planned."],
      warnings: [],
      shots: [],
    };
  }

  const totalMs = beats.reduce((acc, beat) => acc + beat.durationMs, 0);
  const totalSeconds = roundTo(totalMs / 1000.0, 2);
  const tooShortShots = beats.filter((b) => b.durationMs / 1000.0 < minShotSeconds).length;
  const tooLongShots = beats.filter((b) => b.durationMs / 1000.0 > maxShotSeconds).length;
  const exceedsWordLimit = words > maxWords;
  const exceedsMaxRuntime = totalSeconds > maxRuntimeSeconds;

  const errors = [];
  const warnings = [];

  if (exceedsWordLimit) {
    errors.push(`Word count (${words}) exceeds ${maxWords}-word script limit.`);
  }
  if (exceedsMaxRuntime) {
    errors.push(`Total storyboard runtime (${totalSeconds}s) exceeds ${maxRuntimeSeconds}s ceiling.`);
  }
  if (tooShortShots > 0) {
    warnings.push(
      `${tooShortShots} shot beat(s) are shorter than ${minShotSeconds}s; consider merging trailing fragments.`
    );
  }
  if (tooLongShots > 0) {
    warnings.push(
      `${tooLongShots} shot beat(s) exceed ${maxShotSeconds}s; consider splitting long narration stretches.`
    );
  }

  const status = errors.length > 0 ? "reject" : warnings.length > 0 ? "warn" : "pass";

  return {
    status,
    wordCount: words,
    totalSeconds,
    shotCount: beats.length,
    averageShotSeconds: roundTo(totalSeconds / beats.length, 2),
    tooShortShots,
    tooLongShots,
    exceedsWordLimit,
    exceedsMaxRuntime,
    errors,
    warnings,
    shots: beats,
  };
}

function chunkCaptions(text, maxChars = DEFAULT_CAPTION_MAX_CHARS) {
  const words = splitWords(text);
  const cap = Math.max(MIN_CAPTION_CHARS, Math.trunc(Number(maxChars)));
  const chunks = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= cap) {
      current = `${current} ${word}`;
    } else {
      chunks.push(current);
      current = word;
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

function buildCaptionCues(scriptText, options = {}) {
  const rawFormat = options.subtitleFormat === undefined ? "srt" : String(options.subtitleFormat);
  const fmt = rawFormat.trim().toLowerCase();
  if (fmt !== "srt" && fmt !== "vtt") {
    throw new Error(`subtitleFormat must be 'srt' or 'vtt', got '${options.subtitleFormat}'.`);
  }
  const speed = validatePositive("wpm", options.wpm === undefined ? DEFAULT_NARRATION_WPM : options.wpm);
  const cap = Math.max(
    MIN_CAPTION_CHARS,
    Math.trunc(Number(options.maxChars === undefined ? DEFAULT_CAPTION_MAX_CHARS : options.maxChars))
  );

  const lines = chunkCaptions(scriptText, cap);
  const msPerWord = 60000.0 / speed;
  const cues = [];
  let cursorMs = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const wordCnt = Math.max(1, splitWords(line).length);
    const durMs = Math.max(600, Math.round(wordCnt * msPerWord));
    const endMs = cursorMs + durMs;
    cues.push({
      index: i + 1,
      startMs: cursorMs,
      endMs,
      startSrt: formatSrtTimestamp(cursorMs),
      endSrt: formatSrtTimestamp(endMs),
      startVtt: formatVttTimestamp(cursorMs),
      endVtt: formatVttTimestamp(endMs),
      charCount: line.length,
      text: line,
    });
    cursorMs = endMs;
  }

  let rendered = "";
  if (fmt === "vtt") {
    const blocks = ["WEBVTT", ""];
    for (const cue of cues) {
      blocks.push(`${cue.startVtt} --> ${cue.endVtt}`);
      blocks.push(cue.text);
      blocks.push("");
    }
    rendered = blocks.join("\n").trim() + (cues.length > 0 ? "\n" : "");
  } else {
    const blocks = [];
    for (const cue of cues) {
      blocks.push(String(cue.index));
      blocks.push(`${cue.startSrt} --> ${cue.endSrt}`);
      blocks.push(cue.text);
      blocks.push("");
    }
    rendered = blocks.join("\n").trim() + (cues.length > 0 ? "\n" : "");
  }

  const maxLineChars = cues.reduce((maxLen, c) => Math.max(maxLen, c.charCount), 0);

  return {
    format: fmt,
    maxChars: cap,
    cueCount: cues.length,
    totalSeconds: roundTo(cursorMs / 1000.0, 2),
    maxLineChars,
    cues,
    rendered,
  };
}

function parseTimestampToMs(hStr, mStr, sStr, msStr) {
  const h = hStr ? Number(hStr) : 0;
  const m = Number(mStr);
  const s = Number(sStr);
  const ms = Number(msStr);
  if (m >= 60 || s >= 60) {
    return null;
  }
  return ((h * 60 + m) * 60 + s) * 1000 + ms;
}

function lintSubtitleDocument(subtitleText, options = {}) {
  if (typeof subtitleText !== "string") {
    throw new Error("subtitleText must be a string.");
  }
  const maxChars = Math.max(
    MIN_CAPTION_CHARS,
    Math.trunc(Number(options.maxChars === undefined ? DEFAULT_CAPTION_MAX_CHARS : options.maxChars))
  );
  const maxLinesPerCue = Math.max(
    1,
    Math.trunc(Number(options.maxLinesPerCue === undefined ? DEFAULT_MAX_LINES_PER_CUE : options.maxLinesPerCue))
  );

  const normalized = subtitleText.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return {
      status: "reject",
      format: "unknown",
      cueCount: 0,
      maxLineChars: 0,
      maxLinesInCue: 0,
      overLengthLines: 0,
      overLineCountCues: 0,
      errors: ["Subtitle document is empty."],
      warnings: [],
    };
  }

  const isVtt = normalized.startsWith("WEBVTT");
  const format = isVtt ? "vtt" : "srt";
  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const errors = [];
  const warnings = [];
  let cueCount = 0;
  let maxLineChars = 0;
  let maxLinesInCue = 0;
  let overLengthLines = 0;
  let overLineCountCues = 0;
  let prevEndMs = 0;

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const rawLines = blocks[bIdx].split("\n").map((l) => l.trimEnd());
    if (bIdx === 0 && isVtt && rawLines[0].startsWith("WEBVTT")) {
      continue;
    }
    if (isVtt && (rawLines[0].startsWith("NOTE") || rawLines[0].startsWith("STYLE"))) {
      continue;
    }

    const timingIdx = rawLines.findIndex((line) => line.includes("-->"));
    if (timingIdx === -1) {
      errors.push(`Block #${bIdx + 1} is missing a valid timestamp range ('-->').`);
      continue;
    }

    const timingLine = rawLines[timingIdx].trim();
    const match = isVtt ? VTT_TIMING_RE.exec(timingLine) : SRT_TIMING_RE.exec(timingLine);
    if (!match) {
      errors.push(`Cue #${cueCount + 1} has invalid ${format.toUpperCase()} timestamp syntax: "${timingLine}".`);
      continue;
    }

    const startMs = parseTimestampToMs(match[1], match[2], match[3], match[4]);
    const endMs = parseTimestampToMs(match[5], match[6], match[7], match[8]);
    if (startMs === null || endMs === null) {
      errors.push(`Cue #${cueCount + 1} has out-of-range minutes or seconds: "${timingLine}".`);
      continue;
    }
    if (endMs <= startMs) {
      errors.push(`Cue #${cueCount + 1} end time must be after start time ("${timingLine}").`);
    }
    if (cueCount > 0 && startMs < prevEndMs) {
      warnings.push(`Cue #${cueCount + 1} overlaps the previous cue (${startMs}ms < ${prevEndMs}ms).`);
    }
    prevEndMs = Math.max(prevEndMs, endMs);

    const textLines = rawLines.slice(timingIdx + 1).filter((line) => line.trim().length > 0);
    cueCount += 1;

    if (textLines.length === 0) {
      errors.push(`Cue #${cueCount} has no caption text lines.`);
      continue;
    }

    if (textLines.length > maxLinesInCue) {
      maxLinesInCue = textLines.length;
    }
    if (textLines.length > maxLinesPerCue) {
      overLineCountCues += 1;
      warnings.push(`Cue #${cueCount} has ${textLines.length} lines (recommended <= ${maxLinesPerCue}).`);
    }

    for (const textLine of textLines) {
      const len = textLine.trim().length;
      if (len > maxLineChars) {
        maxLineChars = len;
      }
      if (len > maxChars) {
        overLengthLines += 1;
        warnings.push(`Cue #${cueCount} line exceeds ${maxChars} chars (${len} chars): "${textLine.trim()}".`);
      }
    }
  }

  if (cueCount === 0 && errors.length === 0) {
    errors.push("No subtitle cues found in document.");
  }

  const status = errors.length > 0 ? "reject" : warnings.length > 0 ? "warn" : "pass";

  return {
    status,
    format,
    cueCount,
    maxLineChars,
    maxLinesInCue,
    overLengthLines,
    overLineCountCues,
    errors,
    warnings,
  };
}

function getSampleScript() {
  return [
    "In 1912, three rival cartographers set out to chart a sunken limestone ridge along the eastern Adriatic coast.",
    "Their instruments were brass sextants, weighted lead lines, and notebooks wrapped in oilcloth to survive winter storms.",
    "",
    "By the second month, their depth logs revealed a terraced shelf sixty meters below the shipping lane.",
    "Each reading took twenty minutes to record, forcing the crew to pace their bearings against the tide.",
  ].join("\n");
}

module.exports = {
  DEFAULT_NARRATION_WPM,
  MAX_SCRIPT_WORDS,
  MAX_LONGFORM_SECONDS,
  MIN_CAPTION_CHARS,
  DEFAULT_CAPTION_MAX_CHARS,
  DEFAULT_MAX_LINES_PER_CUE,
  countWords,
  formatSrtTimestamp,
  formatVttTimestamp,
  estimateNarrationSeconds,
  estimateScriptDuration,
  planShotTimings,
  auditStoryboardPacing,
  chunkCaptions,
  buildCaptionCues,
  lintSubtitleDocument,
  getSampleScript,
};
