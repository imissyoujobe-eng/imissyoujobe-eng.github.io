import AVFoundation
import Speech
import UIKit

/// "Talk instead of typing": a small sheet that shows the words as they're heard. Done puts them in the answer.
/// Uses on-phone recognition when the iPhone has it for that language.
final class SpeechSheet: UIViewController {
    private let spanish: Bool
    private let onDone: (String) -> Void
    private let recognizer: SFSpeechRecognizer?
    private let engine = AVAudioEngine()
    private let request = SFSpeechAudioBufferRecognitionRequest()
    private var task: SFSpeechRecognitionTask?
    private let words = UILabel()
    private let done = UIButton(configuration: .filled())

    init(spanish: Bool, onDone: @escaping (String) -> Void) {
        self.spanish = spanish
        self.onDone = onDone
        recognizer = SFSpeechRecognizer(locale: Locale(identifier: spanish ? "es-US" : "en-US"))
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    private func say(_ en: String, _ es: String) -> String { spanish ? es : en }

    /// Asks for the microphone and speech permissions (first time only).
    static func allowed() async -> Bool {
        let speech = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0) } }
        guard speech == .authorized else { return false }
        return await withCheckedContinuation { c in AVAudioSession.sharedInstance().requestRecordPermission { c.resume(returning: $0) } }
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let title = UILabel()
        title.text = say("🎤 Say your answer", "🎤 Diga su respuesta")
        title.font = .preferredFont(forTextStyle: .headline)
        words.text = say("Listening…", "Escuchando…")
        words.font = .preferredFont(forTextStyle: .body)
        words.textColor = .secondaryLabel
        words.numberOfLines = 0
        done.setTitle(say("Done", "Listo"), for: .normal)
        done.tintColor = UIColor(named: "Brand")
        done.isEnabled = false
        done.addAction(UIAction { [weak self] _ in self?.finish() }, for: .touchUpInside)
        let cancel = UIButton(configuration: .plain())
        cancel.setTitle(say("Cancel", "Cancelar"), for: .normal)
        cancel.addAction(UIAction { [weak self] _ in self?.dismiss(animated: true) }, for: .touchUpInside)

        let scroll = UIScrollView()
        words.translatesAutoresizingMaskIntoConstraints = false
        scroll.addSubview(words)
        let stack = UIStackView(arrangedSubviews: [title, scroll, done, cancel])
        stack.axis = .vertical
        stack.spacing = 14
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: safe.topAnchor, constant: 28),
            stack.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -8),
            stack.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 22),
            stack.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -22),
            words.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor),
            words.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor),
            words.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor),
            words.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
            words.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor)
        ])
        sheetPresentationController?.detents = [.medium()]
        listen()
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        stop()
    }

    private func listen() {
        guard let recognizer, recognizer.isAvailable else { return unavailable() }
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
        do {
            let audio = AVAudioSession.sharedInstance()
            try audio.setCategory(.record, mode: .measurement, options: .duckOthers)
            try audio.setActive(true, options: .notifyOthersOnDeactivation)
            let mic = engine.inputNode, format = mic.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else { return unavailable() }
            mic.installTap(onBus: 0, bufferSize: 1024, format: format) { [request] buffer, _ in request.append(buffer) }
            engine.prepare()
            try engine.start()
        } catch { return unavailable() }
        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let text = result?.bestTranscription.formattedString, !text.isEmpty {
                    self.words.text = text
                    self.words.textColor = .label
                    self.done.isEnabled = true
                } else if error != nil, !self.done.isEnabled {
                    self.unavailable()
                }
            }
        }
    }

    private func unavailable() {
        words.text = say("Voice typing isn’t available right now. You can type instead, or use the microphone key on the keyboard.",
                         "El dictado por voz no está disponible ahora. Puede escribir, o usar la tecla de micrófono del teclado.")
    }

    private func finish() {
        let text = words.text ?? ""
        stop()
        dismiss(animated: true) { [onDone] in onDone(text) }
    }

    private func stop() {
        guard engine.isRunning || task != nil else { return }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        request.endAudio()
        task?.cancel()
        task = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
