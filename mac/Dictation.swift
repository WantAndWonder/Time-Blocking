@preconcurrency import AVFoundation
import Foundation
@preconcurrency import Speech

@MainActor
final class DictationCapture {
    typealias Update = @MainActor ([String: Any]) -> Void

    private var id: String?
    private var update: Update?
    private var engine: AVAudioEngine?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var operation: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?
    private var limit: Task<Void, Never>?
    private var transcript = ""

    func start(id requestedID: String, update: @escaping Update) async -> String? {
        clear()
        id = requestedID
        self.update = update

        let microphone: Bool
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized: microphone = true
        case .notDetermined: microphone = await AVCaptureDevice.requestAccess(for: .audio)
        default: microphone = false
        }
        guard id == requestedID else { return nil }
        guard microphone else {
            clear()
            return "Allow microphone access for Time Blocking in System Settings, or type instead."
        }

        let speech = await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
            SFSpeechRecognizer.requestAuthorization { status in
                continuation.resume(returning: status == .authorized)
            }
        }
        guard id == requestedID else { return nil }
        guard speech else {
            clear()
            return "Allow Speech Recognition for Time Blocking in System Settings, or type instead."
        }
        guard let recognizer = SFSpeechRecognizer(), recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else {
            clear()
            return "On-device speech recognition is unavailable for your current language. Try keyboard dictation or type instead."
        }

        let engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            clear()
            return "No audio input is available. Check your microphone and try again."
        }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.requiresOnDeviceRecognition = true
        request.taskHint = .dictation
        self.engine = engine
        self.request = request
        self.recognizer = recognizer
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in request.append(buffer) }

        do {
            engine.prepare()
            try engine.start()
        } catch {
            clear()
            return "The microphone couldn’t start. Check your audio input or type instead."
        }

        operation = recognizer.recognitionTask(with: request) { [weak self] result, error in
            let words = result?.bestTranscription.formattedString
            let final = result?.isFinal == true
            let failed = error != nil
            Task { @MainActor in
                guard let self, self.id == requestedID else { return }
                if let words, !words.isEmpty { self.transcript = String(words.prefix(4000)) }
                if final || failed {
                    self.finish(requestedID, error: failed && self.transcript.isEmpty
                                ? "No speech was captured. Try again or type instead." : nil)
                } else if words != nil {
                    self.update?(["id": requestedID, "text": self.transcript, "final": false])
                }
            }
        }
        limit = Task { [weak self] in
            try? await Task.sleep(for: .seconds(90))
            guard !Task.isCancelled else { return }
            self?.stop(id: requestedID)
        }
        return nil
    }

    func stop(id requestedID: String) {
        guard id == requestedID else { return }
        stopInput()
        request?.endAudio()
        limit?.cancel()
        limit = Task { [weak self] in
            try? await Task.sleep(for: .seconds(1.5))
            guard !Task.isCancelled else { return }
            self?.finish(requestedID)
        }
    }

    func cancel(id requestedID: String) {
        if id == requestedID { clear() }
    }

    private func finish(_ requestedID: String, error: String? = nil) {
        guard id == requestedID else { return }
        var result: [String: Any] = ["id": requestedID, "text": transcript, "final": true]
        if let error { result["error"] = error }
        let callback = update
        clear()
        callback?(result)
    }

    private func stopInput() {
        guard let engine else { return }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        self.engine = nil
    }

    private func clear() {
        id = nil
        limit?.cancel()
        limit = nil
        stopInput()
        operation?.cancel()
        operation = nil
        request = nil
        recognizer = nil
        update = nil
        transcript = ""
    }
}
