import Foundation

public struct YouTubeResults {
    private var seen = Set<String>()

    public init() {}

    public static func matches(_ page: URL, query: String) -> Bool {
        guard let parts = URLComponents(url: page, resolvingAgainstBaseURL: false),
              parts.scheme == "https", parts.host == "www.youtube.com", parts.port == nil,
              parts.path == "/results", parts.fragment == nil, parts.user == nil, parts.password == nil,
              let encoded = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%20"),
              encoded.hasPrefix("search_query="), !encoded.contains("&") else { return false }
        return String(encoded.dropFirst("search_query=".count)).removingPercentEncoding == query
    }

    public mutating func consider(_ link: URL, identifier: String?, position: Int) -> String? {
        guard identifier == "video-title", link.scheme == "https", link.host == "www.youtube.com",
              link.path == "/watch", link.port == nil, link.user == nil, link.password == nil,
              let items = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems,
              let id = items.first(where: { $0.name == "v" })?.value,
              id.range(of: "^[A-Za-z0-9_-]{11}$", options: .regularExpression) != nil,
              seen.insert(id).inserted, seen.count == position else { return nil }
        return id
    }
}
