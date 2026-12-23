const speechErrors = {
  "not-allowed": "Microphone access is blocked. Allow it in your browser settings, or type instead.",
  "service-not-allowed": "This browser has blocked speech recognition. Try the Mac app or type instead.",
  "audio-capture": "No microphone was found. Connect a microphone or type instead.",
  "no-speech": "I didn’t catch anything. Try again or type instead.",
  network: "The browser’s speech service didn’t respond. Try again, or use the Mac app.",
  "language-not-supported": "Speech recognition for this language is unavailable here. Try the Mac app or type instead.",
};

export function speechEventText(results) {
  return Array.from(results || []).map(result => String(result[0]?.transcript || "").trim())
    .filter(Boolean).join(" ").slice(0, 4000);
}

export function createVoiceCapture({ native, text, status, transcribe }) {
  const BrowserRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let active = null;

  function release(session) {
    window.clearTimeout(session.timeout);
    session.stream?.getTracks().forEach(track => track.stop());
  }

  function finished(session, message, failed = false) {
    if (active !== session) return;
    release(session);
    active = null;
    status(failed ? "error" : "idle", message);
  }

  function stop() {
    const session = active;
    if (!session || session.phase !== "listening") return;
    session.phase = "finishing";
    window.clearTimeout(session.timeout);
    if (session.kind === "cloud") {
      status("finishing", "Transcribing…");
      session.recorder.stop();
      session.stream.getTracks().forEach(track => track.stop());
    } else if (session.kind === "native") {
      status("finishing", "Finishing dictation…");
      native.postMessage({ action: "voice-stop", id: session.id }).catch(() => {
        finished(session, "Dictation stopped. You can edit the transcript.");
      });
    } else {
      status("finishing", "Finishing dictation…");
      try { session.recognition.stop(); } catch { finished(session, "Dictation stopped."); }
    }
    if (active === session) {
      session.timeout = window.setTimeout(() => {
        if (active === session) cancel("Dictation stopped. You can edit the transcript.");
      }, session.kind === "cloud" ? 35_000 : 3000);
    }
  }

  function cancel(message = "") {
    const session = active;
    if (!session) return;
    finished(session, message);
    if (session.kind === "browser") {
      try { session.recognition.abort(); } catch {}
    } else if (session.kind === "native") {
      native.postMessage({ action: "voice-cancel", id: session.id }).catch(() => {});
    } else {
      if (session.recorder?.state === "recording") session.recorder.stop();
      session.request?.abort();
    }
  }

  function listening(session) {
    if (active !== session) return;
    window.clearTimeout(session.timeout);
    session.phase = "listening";
    status("listening", "Listening…");
    session.timeout = window.setTimeout(stop, 90_000);
  }

  function browserSpeech(session) {
    const recognition = new BrowserRecognition();
    session.recognition = recognition;
    recognition.lang = navigator.language || "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onstart = () => listening(session);
    recognition.onresult = event => {
      if (active !== session) return;
      session.transcript = speechEventText(event.results);
      if (session.transcript) text(session.transcript);
    };
    recognition.onerror = event => finished(session, speechErrors[event.error] || "Dictation ended. You can retry or type instead.", true);
    recognition.onend = () => finished(session, session.transcript ? "Transcript ready. You can edit it before reviewing." : "No transcript yet. Try again or type instead.");
    recognition.start();
  }

  async function cloudSpeech(session) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (active !== session) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    session.stream = stream;
    const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"].find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error("unsupported audio");
    const recorder = new MediaRecorder(stream, { mimeType });
    session.recorder = recorder;
    const chunks = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => finished(session, "The recording couldn’t be captured. Try again or type instead.", true);
    recorder.onstop = async () => {
      if (active !== session) return;
      const audio = new Blob(chunks, { type: recorder.mimeType });
      if (!audio.size) return finished(session, "The recording was empty. Try again or type instead.", true);
      session.request = new AbortController();
      try {
        const transcript = await transcribe(audio, session.request.signal);
        if (active !== session) return;
        if (transcript) text(transcript.slice(0, 4000));
        finished(session, transcript ? "Transcript ready. You can edit it before reviewing." : "No speech found. Try again or type instead.");
      } catch {
        finished(session, "OpenAI couldn’t transcribe the recording. Try again or type instead.", true);
      }
    };
    recorder.start();
    listening(session);
  }

  if (native) window.addEventListener("planner-voice", event => {
    const session = active;
    const update = event.detail;
    if (!session || session.id !== update?.id) return;
    if (update.text) text(update.text.slice(0, 4000));
    if (update.error) finished(session, update.error, true);
    else if (update.final) finished(session, update.text ? "Transcript ready. You can edit it before reviewing." : "No speech found. Try again or type instead.");
  });

  async function start(mode = "direct") {
    if (active) return;
    const kind = mode === "cloud" ? "cloud" : native ? "native" : "browser";
    if ((kind === "cloud" && !navigator.mediaDevices?.getUserMedia) || (kind === "browser" && !BrowserRecognition)) {
      status("error", "This browser can’t start dictation here. Open the Mac app or use your keyboard’s dictation shortcut.");
      return;
    }
    const session = { id: `speech-${Date.now()}`, kind, phase: "starting" };
    active = session;
    status("starting", "Requesting microphone…");
    try {
      if (kind === "native") {
        const reply = await native.postMessage({ action: "voice-start", id: session.id });
        if (reply?.error) return finished(session, reply.error, true);
        if (active !== session) {
          native.postMessage({ action: "voice-cancel", id: session.id }).catch(() => {});
          return;
        }
        listening(session);
      } else if (kind === "browser") {
        browserSpeech(session);
        if (active === session && session.phase === "starting") {
          session.timeout = window.setTimeout(() => {
            cancel();
            status("error", "The microphone didn’t start. Check browser permissions, or use the Mac app.");
          }, 20_000);
        }
      } else {
        await cloudSpeech(session);
      }
    } catch (error) {
      const message = error?.name === "NotAllowedError"
        ? speechErrors["not-allowed"] : "The microphone couldn’t start. Try again or type instead.";
      finished(session, message, true);
    }
  }

  return { start, stop, cancel, get phase() { return active?.phase || "idle"; },
    direct: Boolean(native || BrowserRecognition), cloud: Boolean(!native && navigator.mediaDevices?.getUserMedia && window.MediaRecorder) };
}
