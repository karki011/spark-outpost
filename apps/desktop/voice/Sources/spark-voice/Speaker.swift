import AVFoundation
import Foundation

final class Speaker: NSObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
    private let synthesizer = AVSpeechSynthesizer()
    private var player: AVAudioPlayer?
    private var active: AVSpeechUtterance?
    private var done: ((Bool) -> Void)?

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    func speak(text: String, voice: String?, language: String?, done: @escaping (Bool) -> Void) {
        finish(interrupted: true)
        self.done = done
        if let voice, voice.hasPrefix("mp3:") || voice.hasPrefix("wav:"), let data = Data(base64Encoded: String(voice.dropFirst(4))),
           let audio = try? AVAudioPlayer(data: data) {
            audio.delegate = self
            player = audio
            if audio.play() { return }
            player = nil
        }
        let utterance = AVSpeechUtterance(string: text)
        if let voice, let chosen = AVSpeechSynthesisVoice(identifier: voice) {
            utterance.voice = chosen
        } else if let language {
            utterance.voice = AVSpeechSynthesisVoice(language: language)
        }
        active = utterance
        synthesizer.speak(utterance)
    }

    func hush() {
        player?.stop()
        synthesizer.stopSpeaking(at: .immediate)
        finish(interrupted: true)
    }

    private func finish(interrupted: Bool) {
        player = nil
        active = nil
        let callback = done
        done = nil
        callback?(interrupted)
    }

    func audioPlayerDidFinishPlaying(_ audio: AVAudioPlayer, successfully flag: Bool) {
        if player === audio { finish(interrupted: !flag) }
    }

    func audioPlayerDecodeErrorDidOccur(_ audio: AVAudioPlayer, error: Error?) {
        if player === audio { finish(interrupted: true) }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        guard active === utterance else { return }
        finish(interrupted: false)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        guard active === utterance else { return }
        finish(interrupted: true)
    }
}
