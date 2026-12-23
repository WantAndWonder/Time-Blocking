import { test } from "node:test";
import assert from "node:assert/strict";
import { createVoiceCapture, speechEventText } from "./voice.mjs";

test("speech results combine revised phrases into a single draft", () => {
  assert.equal(speechEventText([[{ transcript: " I finished the agenda." }], [{ transcript: "Move the quiz to tomorrow." }]]),
    "I finished the agenda. Move the quiz to tomorrow.");
});

test("Dictate starts recognition, shows text, and stops without applying a plan", async () => {
  let recognizer;
  let started = 0;
  let stopped = 0;
  const received = [];
  const phases = [];
  class Recognition {
    constructor() { recognizer = this; }
    start() { started++; this.onstart(); }
    stop() { stopped++; this.onend(); }
    abort() {}
  }
  globalThis.window = { SpeechRecognition: Recognition, setTimeout, clearTimeout };
  try {
    const voice = createVoiceCapture({ status: phase => phases.push(phase), text: words => received.push(words) });
    await voice.start();
    recognizer.onresult({ results: [[{ transcript: "Lunch at noon." }]] });
    voice.stop();
    assert.equal(started, 1);
    assert.equal(stopped, 1);
    assert.deepEqual(received, ["Lunch at noon."]);
    assert.deepEqual(phases, ["starting", "listening", "finishing", "idle"]);
  } finally {
    delete globalThis.window;
  }
});
