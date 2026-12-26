import Accelerate
import Foundation

enum WakeNoise {
    private static let width = 512
    private static let hop = width / 2
    private static let window = (0..<width).map { Float(0.5 - 0.5 * cos(2 * .pi * Double($0) / Double(width))) }

    static func reduce(_ samples: [Float]) -> [Float]? {
        guard samples.count >= 2 * ListenRules.sampleRate / 3, samples.count < 5 * ListenRules.sampleRate else { return nil }
        let peak = vDSP.maximumMagnitude(samples)
        let power = stride(from: 0, to: 8 * hop, by: hop).map { vDSP.sumOfSquares(samples[$0..<($0 + hop)]) }
        let floor = power.sorted()[3]
        guard floor > 0.000025 * Float(hop), peak > sqrt(floor / Float(hop)) * 6,
              power.allSatisfy({ $0 < floor * 4 }) else { return nil }
        let stable = (0..<7).filter { n in
            (n...(n + 1)).allSatisfy { power[$0] > floor / 1.5 && power[$0] < floor * 1.5 }
        }
        guard stable.count >= 5 else { return nil }
        guard let fft = vDSP_DFT_zop_CreateSetup(nil, vDSP_Length(width), .FORWARD) else { return nil }
        defer { vDSP_DFT_DestroySetup(fft) }
        guard let inverse = vDSP_DFT_zop_CreateSetup(nil, vDSP_Length(width), .INVERSE) else { return nil }
        defer { vDSP_DFT_DestroySetup(inverse) }
        let zeros = [Float](repeating: 0, count: width)
        var signal = zeros, real = zeros, imag = zeros, noise = zeros, discard = zeros
        var output = [Float](repeating: 0, count: samples.count)
        func transform(_ start: Int) {
            for i in 0..<width {
                signal[i] = samples.indices.contains(start + i) ? samples[start + i] * window[i] : 0
            }
            vDSP_DFT_Execute(fft, signal, zeros, &real, &imag)
        }
        for n in stable {
            transform(n * hop)
            for i in 0..<width { noise[i] += (real[i] * real[i] + imag[i] * imag[i]) * (1.2 / Float(stable.count)) }
        }
        for start in stride(from: -hop, to: samples.count, by: hop) {
            transform(start)
            for i in 0..<width {
                let power = real[i] * real[i] + imag[i] * imag[i]
                let gain = max(0.15, 1 - noise[i] / (power + 1e-12))
                real[i] *= gain
                imag[i] *= gain
            }
            vDSP_DFT_Execute(inverse, real, imag, &signal, &discard)
            for i in max(0, -start)..<min(width, samples.count - start) {
                let w = window[i]
                output[start + i] += signal[i] * w / (Float(width) * (w * w + (1 - w) * (1 - w)))
            }
        }
        return output
    }
}
