import Foundation
import Vision

/// Reads IDs on the phone with Apple's Vision. Pictures are only looked at, never saved or sent.
enum IDReader {
    /// The PDF417 barcode on the back of a license, as raw text. Nil when there isn't one in the picture.
    static func barcode(in image: Data) async -> String? {
        await run {
            let request = VNDetectBarcodesRequest()
            request.symbologies = [.pdf417]
            try VNImageRequestHandler(data: image).perform([request])
            return request.results?.compactMap(\.payloadStringValue).first
        }
    }

    /// The printed text on the front of an ID, one line per line, top to bottom.
    static func text(in image: Data) async -> String? {
        await run {
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = false   // names and addresses aren't dictionary words
            try VNImageRequestHandler(data: image).perform([request])
            let lines = (request.results ?? []).sorted { $0.boundingBox.midY > $1.boundingBox.midY }
            let text = lines.compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
            return text.isEmpty ? nil : text
        }
    }

    private static func run(_ work: @escaping () throws -> String?) async -> String? {
        await withCheckedContinuation { done in
            DispatchQueue.global(qos: .userInitiated).async { done.resume(returning: (try? work()) ?? nil) }
        }
    }
}
