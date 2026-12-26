import Accelerate
import CryptoKit
import Foundation

final class WeSpeaker {
    private var data: Data
    private var filtersByLayer: [(BNNSNDArrayDescriptor, BNNSNDArrayDescriptor)] = []
    private lazy var projection = weights(8467, 256 * 5120)
    private lazy var projectionBias = weights(5251376, 256)
    private lazy var mean = weights(7405, 256)

    deinit {
        for (filter, bias) in filtersByLayer {
            filter.deallocate()
            bias.deallocate()
        }
    }

    private static let queue = DispatchQueue(label: "spark.speaker", qos: .userInitiated)
    private static let offsets: [(Int, Int)] = [
        (5252421, 5253588),
        (5253739, 5290618),
        (5290769, 5327648),
        (5327799, 5364678),
        (5364829, 5401708),
        (5401859, 5438738),
        (5438889, 5475768),
        (5475919, 5549662),
        (5549941, 5697412),
        (5697689, 5705896),
        (5706175, 5853646),
        (5853925, 6001396),
        (6001675, 6149146),
        (6149425, 6296896),
        (6297175, 6444646),
        (6444925, 6592396),
        (6592676, 6887604),
        (6888141, 7477981),
        (7478517, 7511301),
        (7511838, 8101678),
        (8102215, 8692055),
        (8692592, 9282432),
        (9282969, 9872809),
        (9873346, 10463186),
        (10463723, 11053563),
        (11054100, 11643940),
        (11644477, 12234317),
        (12234854, 12824694),
        (12825231, 13415071),
        (13415608, 14595272),
        (14596323, 16955635),
        (16956684, 17087772),
        (17088823, 19448135),
        (19449186, 21808498),
        (21809549, 24168861),
        (24169912, 26529224),
    ]

    init?(_ path: String) {
        guard let data = try? Data(contentsOf: URL(fileURLWithPath: path)),
              data.count == 26530309,
              SHA256.hash(data: data).map({ String(format: "%02x", $0) }).joined() ==
                "7bb2f06e9df17cdf1ef14ee8a15ab08ed28e8d0ef5054ee135741560df2ec068"
        else { return nil }
        self.data = data
    }

    func embed(_ audio: [Float], enrollment: Bool, reply: DispatchQueue, token: DecodeToken? = nil, done: @escaping ([Float]?) -> Void) {
        Self.queue.async {
            guard token?.isCancelled != true else { return }
            let vector = try? self.vector(audio, enrollment: enrollment)
            reply.async { done(vector) }
        }
    }

    private struct Tensor {
        var values: [Float]
        var channels: Int
        var height: Int
        var width: Int

        mutating func relu() {
            for i in values.indices { values[i] = max(0, values[i]) }
        }
    }

    private func weights(_ offset: Int, _ count: Int) -> [Float] {
        var floats = [Float](repeating: 0, count: count)
        _ = floats.withUnsafeMutableBytes { data.copyBytes(to: $0, from: offset..<(offset + count * 4)) }
        return floats
    }

    private enum ModelError: Error { case invalid }

    private func conv(_ tensor: Tensor, _ channels: Int, _ kernel: Int, _ stride: Int, _ index: inout Int) throws -> Tensor {
        let (w, b) = Self.offsets[index]
        index += 1
        let h = (tensor.height + stride - 1) / stride
        let t = (tensor.width + stride - 1) / stride
        let input = BNNSNDArrayDescriptor.allocate(initializingFrom: tensor.values, shape: .imageCHW(tensor.width, tensor.height, tensor.channels))
        if filtersByLayer.count < index {
            let filter = BNNSNDArrayDescriptor.allocate(
                initializingFrom: weights(w, channels * tensor.channels * kernel * kernel),
                shape: .convolutionWeightsOIHW(kernel, kernel, tensor.channels, channels))
            let bias = BNNSNDArrayDescriptor.allocate(initializingFrom: weights(b, channels), shape: .vector(channels))
            filtersByLayer.append((filter, bias))
        }
        let (filter, bias) = filtersByLayer[index - 1]
        let output = BNNSNDArrayDescriptor.allocateUninitialized(scalarType: Float.self, shape: .imageCHW(t, h, channels))
        defer {
            input.deallocate()
            output.deallocate()
        }
        let padding = kernel / 2
        guard let layer = BNNS.ConvolutionLayer(type: .standard, input: input, weights: filter, output: output, bias: bias,
            padding: .symmetric(x: padding, y: padding), activation: .identity, groupCount: 1,
            stride: (stride, stride), dilationStride: (1, 1),
            filterParameters: BNNSFilterParameters(options: [], threadCount: 2, allocator: nil, deallocator: nil))
        else { throw ModelError.invalid }
        try layer.apply(batchSize: 1, input: input, output: output)
        guard let values = output.makeArray(of: Float.self) else { throw ModelError.invalid }
        return Tensor(values: values, channels: channels, height: h, width: t)
    }

    private func vector(_ audio: [Float], enrollment: Bool) throws -> [Float]? {
        guard audio.count >= (enrollment ? 24000 : 16000), audio.count <= 340000, audio.allSatisfy(\.isFinite) else { return nil }
        let power = stride(from: 0, through: audio.count - 320, by: 320).map { i in
            vDSP.sumOfSquares(audio[i..<(i + 320)])
        }
        let peak = power.max() ?? 0
        guard peak > 0.001, power.filter({ $0 > peak * 0.0225 }).count >= (enrollment ? 40 : 25),
              let first = power.firstIndex(where: { $0 > peak * 0.0225 }),
              let last = power.lastIndex(where: { $0 > peak * 0.0225 }),
              last - first >= (enrollment ? 60 : 42)
        else { return nil }
        let start = max(0, first - 1) * 320
        let end = min(audio.count, (last + 2) * 320)
        let features = try Self.mel(Array(audio[start..<end]))
        var index = 0
        var x = try conv(features, 32, 3, 1, &index)
        x.relu()
        for (channels, blocks) in [(32, 3), (64, 4), (128, 6), (256, 3)] {
            for _ in 0..<blocks {
                let stride = channels == x.channels ? 1 : 2
                var y = try conv(x, channels, 3, stride, &index)
                y.relu()
                y = try conv(y, channels, 3, 1, &index)
                if stride == 2 { x = try conv(x, channels, 1, 2, &index) }
                vDSP.add(x.values, y.values, result: &y.values)
                y.relu()
                x = y
            }
        }
        var pooled = [Float](repeating: 0, count: 5120)
        for i in 0..<2560 {
            let row = x.values[(i * x.width)..<((i + 1) * x.width)]
            let avg = vDSP.mean(row)
            pooled[i] = avg
            pooled[i + 2560] = sqrt(row.reduce(Float.zero) { $0 + ($1 - avg) * ($1 - avg) } / Float(x.width - 1) + 1e-8)
        }
        var result = [Float](repeating: 0, count: 256)
        vDSP_mmul(projection, 1, pooled, 1, &result, 1, 256, 1, 5120)
        let centered = vDSP.subtract(vDSP.add(result, projectionBias), mean)
        data = Data()
        let norm = sqrt(vDSP.sumOfSquares(centered))
        guard norm.isFinite, norm > 0 else { return nil }
        return centered.map { $0 / norm }
    }

    private static let filters: [[(Int, Float)]] = {
        func scale(_ freq: Double) -> Double { 1127 * log(1 + freq / 700) }
        let start = scale(20)
        let step = (scale(8000) - start) / 81
        return (0..<80).map { band in
            let center = start + step * Double(band + 1)
            return (0..<256).compactMap { bin -> (Int, Float)? in
                let weight = 1 - abs(scale(Double(bin) * 31.25) - center) / step
                return weight > 0 ? (bin, Float(weight)) : nil
            }
        }
    }()

    private static func mel(_ audio: [Float]) throws -> Tensor {
        guard let fft = vDSP_DFT_zop_CreateSetup(nil, 512, .FORWARD) else { throw ModelError.invalid }
        defer { vDSP_DFT_DestroySetup(fft) }
        let window = (0..<400).map { Float(pow(0.5 - 0.5 * cos(2 * .pi * Double($0) / 399), 0.85)) }
        let length = 1 + (audio.count - 400) / 160
        var features = [Float](repeating: 0, count: 80 * length)
        let zeros = [Float](repeating: 0, count: 512)
        var signal = zeros, real = zeros, imag = zeros, power = zeros
        for t in 0..<length {
            let pos = t * 160
            let mean = vDSP.mean(audio[pos..<(pos + 400)])
            var previous = audio[pos] - mean
            for i in 0..<400 {
                let value = audio[pos + i] - mean
                signal[i] = (value - 0.97 * previous) * window[i] * 32768
                previous = value
            }
            vDSP_DFT_Execute(fft, signal, zeros, &real, &imag)
            for i in 0..<256 { power[i] = real[i] * real[i] + imag[i] * imag[i] }
            for band in filters.indices {
                let energy = filters[band].reduce(Float.zero) { $0 + power[$1.0] * $1.1 }
                features[band * length + t] = log(max(1.19e-7, energy))
            }
        }
        for band in filters.indices {
            let range = (band * length)..<((band + 1) * length)
            let mean = vDSP.mean(features[range])
            for i in range { features[i] -= mean }
        }
        return Tensor(values: features, channels: 1, height: 80, width: length)
    }
}
