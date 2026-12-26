import Foundation
import Testing
@testable import MacControlCore

@Suite struct YouTubeResultsTests {
    @Test func verifiesOriginalSearch() throws {
        let path = "https://www.youtube.com/results?search_query="
        let url = try #require(URL(string: path + "R%26B+concerts"))
        #expect(YouTubeResults.matches(url, query: "R&B concerts"))
        #expect(!YouTubeResults.matches(url, query: "other"))
        for address in [path + "test&v=bad", "https://example.net/results?search_query=test"] {
            let mismatch = try #require(URL(string: address))
            #expect(!YouTubeResults.matches(mismatch, query: "test"))
        }
    }

    @Test func secondUniqueVideoSkipsAdsShortsAndMixes() throws {
        let base = "https://www.youtube.com/"
        let first = try #require(URL(string: base + "watch?v=abcdefghijk"))
        let second = try #require(URL(string: base + "watch?v=1234567890_&list=RD123"))
        let short = try #require(URL(string: base + "shorts/00000000000"))
        var results = YouTubeResults()
        #expect(results.consider(second, identifier: nil, position: 2) == nil)
        #expect(results.consider(short, identifier: "video-title", position: 2) == nil)
        #expect(results.consider(first, identifier: "video-title", position: 2) == nil)
        #expect(results.consider(first, identifier: "video-title", position: 2) == nil)
        #expect(results.consider(second, identifier: "video-title", position: 2) == "1234567890_")
    }
}
