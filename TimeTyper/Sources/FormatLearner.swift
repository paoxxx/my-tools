import Foundation

/// A single visual/semantic component learned from a user's timestamp example.
struct LearnedSegment: Identifiable, Equatable {
    let id = UUID()
    let rawText: String
    let patternToken: String
    let label: String
    let isField: Bool
}

/// One candidate interpretation of the user's example timestamp.
struct LearnedFormatCandidate: Identifiable, Equatable {
    let id = UUID()
    let pattern: String
    let segments: [LearnedSegment]
    let confidence: Double // 0.0 ... 1.0
    let summary: String

    func preview(date: Date = Date()) -> String {
        TimeFormatRenderer.render(pattern: pattern, date: date)
    }
}

/// Intelligent By-Example Timestamp Format Learner.
/// Given an example like "26-1223-1557", "2026年12月23日 15点57分", "[261223_1557]",
/// it infers the DateFormatter pattern and ranks plausible candidates.
enum FormatLearner {

    private enum FieldKind: String, Hashable {
        case year
        case month
        case day
        case hour
        case minute
        case second
        case weekday
        case ampm
    }

    private struct Token {
        enum Kind {
            case digits(String)
            case weekday(String, String) // (pattern, label)
            case ampm(String)            // raw
            case englishMonth(String, String) // (pattern, label)
            case literal(String)
        }
        let raw: String
        let kind: Kind
    }

    private struct Interpretation {
        let pattern: String
        let segments: [LearnedSegment]
        let fields: [FieldKind]
        let score: Double
    }

    private struct ContextHints {
        let hasAMPM: Bool
        let referenceComponents: DateComponents
    }

    static func learn(from example: String, referenceDate: Date = Date()) -> [LearnedFormatCandidate] {
        guard !example.isEmpty else { return [] }

        let tokens = tokenize(example)
        let hasAMPM = tokens.contains {
            if case .ampm = $0.kind { return true }
            return false
        }
        let cal = Calendar(identifier: .gregorian)
        let refComps = cal.dateComponents([.year, .month, .day, .hour, .minute, .second], from: referenceDate)
        let context = ContextHints(hasAMPM: hasAMPM, referenceComponents: refComps)

        // Generate per-token options
        var tokenOptions: [[Interpretation]] = []
        for idx in 0..<tokens.count {
            let prevRaw = idx > 0 ? tokens[idx - 1].raw : ""
            let nextRaw = idx + 1 < tokens.count ? tokens[idx + 1].raw : ""
            let opts = optionsForToken(tokens[idx], prevRaw: prevRaw, nextRaw: nextRaw, context: context)
            tokenOptions.append(opts)
        }

        // Backtracking beam search over token interpretations
        struct BeamState {
            var pattern: String
            var segments: [LearnedSegment]
            var usedFields: Set<FieldKind>
            var fieldOrder: [FieldKind]
            var score: Double
        }

        var beams: [BeamState] = [
            BeamState(pattern: "", segments: [], usedFields: [], fieldOrder: [], score: 0)
        ]

        for options in tokenOptions {
            var nextBeams: [BeamState] = []
            for beam in beams {
                for opt in options {
                    // Reject duplicate time fields (e.g., two months or two hours)
                    var conflict = false
                    for f in opt.fields {
                        if beam.usedFields.contains(f) {
                            conflict = true
                            break
                        }
                    }
                    if conflict { continue }

                    var newUsed = beam.usedFields
                    var newOrder = beam.fieldOrder
                    var orderBonus = 0.0

                    for f in opt.fields {
                        if let last = newOrder.last {
                            orderBonus += transitionScore(from: last, to: f)
                        }
                        newUsed.insert(f)
                        newOrder.append(f)
                    }

                    nextBeams.append(
                        BeamState(
                            pattern: beam.pattern + opt.pattern,
                            segments: beam.segments + opt.segments,
                            usedFields: newUsed,
                            fieldOrder: newOrder,
                            score: beam.score + opt.score + orderBonus
                        )
                    )
                }
            }

            // Keep top 40 beams at each step to prevent combinatorial explosion
            nextBeams.sort { $0.score > $1.score }
            if nextBeams.count > 40 {
                nextBeams = Array(nextBeams.prefix(40))
            }
            beams = nextBeams
        }

        // Global structural bonuses
        var scoredResults: [(BeamState, Double)] = []
        for beam in beams {
            // Must recognize at least 2 time fields (or 1 field if input is very short like "2026" or "15:57")
            if beam.usedFields.isEmpty { continue }

            var finalScore = beam.score
            // Bonus for having standard date+time completeness
            let hasDate = beam.usedFields.contains(.month) && beam.usedFields.contains(.day)
            let hasTime = beam.usedFields.contains(.hour) && beam.usedFields.contains(.minute)
            if hasDate { finalScore += 18 }
            if hasTime { finalScore += 18 }
            if beam.usedFields.contains(.year) && hasDate { finalScore += 15 }
            if hasDate && hasTime { finalScore += 20 }
            if beam.usedFields.contains(.second) && !beam.usedFields.contains(.minute) {
                finalScore -= 25
            }
            if beam.usedFields.contains(.minute) && !beam.usedFields.contains(.hour) {
                finalScore -= 20
            }
            if beam.usedFields.contains(.day) && !beam.usedFields.contains(.month) {
                finalScore -= 15
            }
            // Prefer recognizing digits as fields rather than leaving them as literals
            let recognizedFieldCount = beam.usedFields.count
            finalScore += Double(recognizedFieldCount) * 4.0

            scoredResults.append((beam, finalScore))
        }

        scoredResults.sort { $0.1 > $1.1 }

        // Deduplicate by pattern
        var seenPatterns = Set<String>()
        var uniqueResults: [(BeamState, Double)] = []
        for item in scoredResults {
            if !seenPatterns.contains(item.0.pattern) {
                seenPatterns.insert(item.0.pattern)
                uniqueResults.append(item)
            }
            if uniqueResults.count >= 4 { break }
        }

        guard let topScore = uniqueResults.first?.1 else { return [] }

        return uniqueResults.map { beam, score in
            let delta = max(0, topScore - score)
            let confidence = max(0.35, min(0.99, 0.96 - delta * 0.012))
            let summary = summarize(fields: beam.fieldOrder, pattern: beam.pattern)
            return LearnedFormatCandidate(
                pattern: beam.pattern,
                segments: mergeAdjacentLiterals(beam.segments),
                confidence: confidence,
                summary: summary
            )
        }
    }

    // MARK: - Tokenizer

    private static func tokenize(_ input: String) -> [Token] {
        var tokens: [Token] = []
        var i = input.startIndex

        let weekdayPatterns: [(String, String, String)] = [
            ("星期一", "EEEE", "星期"), ("星期二", "EEEE", "星期"), ("星期三", "EEEE", "星期"),
            ("星期四", "EEEE", "星期"), ("星期五", "EEEE", "星期"), ("星期六", "EEEE", "星期"),
            ("星期日", "EEEE", "星期"), ("星期天", "EEEE", "星期"),
            ("周一", "EEE", "周几"), ("周二", "EEE", "周几"), ("周三", "EEE", "周几"),
            ("周四", "EEE", "周几"), ("周五", "EEE", "周几"), ("周六", "EEE", "周几"),
            ("周日", "EEE", "周几"), ("周天", "EEE", "周几"),
            ("Monday", "EEEE", "Weekday"), ("Tuesday", "EEEE", "Weekday"),
            ("Wednesday", "EEEE", "Weekday"), ("Thursday", "EEEE", "Weekday"),
            ("Friday", "EEEE", "Weekday"), ("Saturday", "EEEE", "Weekday"),
            ("Sunday", "EEEE", "Weekday"),
            ("Mon", "EEE", "Weekday"), ("Tue", "EEE", "Weekday"), ("Wed", "EEE", "Weekday"),
            ("Thu", "EEE", "Weekday"), ("Fri", "EEE", "Weekday"), ("Sat", "EEE", "Weekday"),
            ("Sun", "EEE", "Weekday")
        ]

        let monthPatterns: [(String, String)] = [
            ("January", "MMMM"), ("February", "MMMM"), ("March", "MMMM"), ("April", "MMMM"),
            ("May", "MMMM"), ("June", "MMMM"), ("July", "MMMM"), ("August", "MMMM"),
            ("September", "MMMM"), ("October", "MMMM"), ("November", "MMMM"), ("December", "MMMM"),
            ("Jan", "MMM"), ("Feb", "MMM"), ("Mar", "MMM"), ("Apr", "MMM"),
            ("Jun", "MMM"), ("Jul", "MMM"), ("Aug", "MMM"), ("Sep", "MMM"),
            ("Oct", "MMM"), ("Nov", "MMM"), ("Dec", "MMM")
        ]

        let ampmPatterns = ["上午", "下午", "AM", "PM", "am", "pm"]

        while i < input.endIndex {
            let remaining = input[i...]

            // 1. Digits run
            if remaining.first!.isASCII && remaining.first!.isNumber {
                var j = i
                while j < input.endIndex && input[j].isASCII && input[j].isNumber {
                    j = input.index(after: j)
                }
                let raw = String(input[i..<j])
                tokens.append(Token(raw: raw, kind: .digits(raw)))
                i = j
                continue
            }

            // 2. Weekday token
            if let match = weekdayPatterns.first(where: { remaining.hasPrefix($0.0) && isWordBoundary(remaining, prefixCount: $0.0.count) }) {
                tokens.append(Token(raw: match.0, kind: .weekday(match.1, match.2)))
                i = input.index(i, offsetBy: match.0.count)
                continue
            }

            // 3. AM/PM token
            if let match = ampmPatterns.first(where: { remaining.hasPrefix($0) && isWordBoundary(remaining, prefixCount: $0.count) }) {
                tokens.append(Token(raw: match, kind: .ampm(match)))
                i = input.index(i, offsetBy: match.count)
                continue
            }

            // 4. English Month token
            if let match = monthPatterns.first(where: { remaining.hasPrefix($0.0) && isWordBoundary(remaining, prefixCount: $0.0.count) }) {
                tokens.append(Token(raw: match.0, kind: .englishMonth(match.1, "英文月")))
                i = input.index(i, offsetBy: match.0.count)
                continue
            }

            // 5. Literal single character (merged later when possible, kept single for crisp neighbor hints)
            let ch = String(input[i])
            tokens.append(Token(raw: ch, kind: .literal(ch)))
            i = input.index(after: i)
        }

        return tokens
    }

    private static func isWordBoundary(_ slice: Substring, prefixCount: Int) -> Bool {
        guard let firstChar = slice.first else { return true }
        // Only check ASCII word boundary for ASCII words
        if !firstChar.isASCII { return true }
        guard let endIdx = slice.index(slice.startIndex, offsetBy: prefixCount, limitedBy: slice.endIndex) else {
            return false
        }
        if endIdx == slice.endIndex { return true }
        let nextChar = slice[endIdx]
        return !(nextChar.isASCII && nextChar.isLetter)
    }

    // MARK: - Token Interpretations

    private static func optionsForToken(
        _ token: Token,
        prevRaw: String,
        nextRaw: String,
        context: ContextHints
    ) -> [Interpretation] {
        switch token.kind {
        case .literal(let raw):
            return [
                Interpretation(
                    pattern: escapeLiteral(raw),
                    segments: [LearnedSegment(rawText: raw, patternToken: escapeLiteral(raw), label: "原样", isField: false)],
                    fields: [],
                    score: 0
                )
            ]

        case .weekday(let pat, let label):
            return [
                Interpretation(
                    pattern: pat,
                    segments: [LearnedSegment(rawText: token.raw, patternToken: pat, label: label, isField: true)],
                    fields: [.weekday],
                    score: 25
                )
            ]

        case .ampm(let raw):
            return [
                Interpretation(
                    pattern: "a",
                    segments: [LearnedSegment(rawText: raw, patternToken: "a", label: "上下午", isField: true)],
                    fields: [.ampm],
                    score: 25
                )
            ]

        case .englishMonth(let pat, let label):
            return [
                Interpretation(
                    pattern: pat,
                    segments: [LearnedSegment(rawText: token.raw, patternToken: pat, label: label, isField: true)],
                    fields: [.month],
                    score: 25
                )
            ]

        case .digits(let digits):
            return interpretDigits(digits, prevRaw: prevRaw, nextRaw: nextRaw, context: context)
        }
    }

    private static func interpretDigits(
        _ digits: String,
        prevRaw: String,
        nextRaw: String,
        context: ContextHints
    ) -> [Interpretation] {
        var opts: [Interpretation] = []
        let len = digits.count
        let refYear = context.referenceComponents.year ?? 2026
        let refYear2 = refYear % 100
        let refMonth = context.referenceComponents.month ?? 1
        let refDay = context.referenceComponents.day ?? 1
        let refHour = context.referenceComponents.hour ?? 12

        let hourToken2 = context.hasAMPM ? "hh" : "HH"
        let hourToken1 = context.hasAMPM ? "h" : "H"
        let hourLabel = context.hasAMPM ? "12小时" : "24小时"

        // Always allow treating digits as literal with a low score (for prefixes like "v2" or "No.1")
        opts.append(
            Interpretation(
                pattern: escapeLiteral(digits),
                segments: [LearnedSegment(rawText: digits, patternToken: escapeLiteral(digits), label: "数字文本", isField: false)],
                fields: [],
                score: -18
            )
        )

        if len == 1 || len == 2, let val = Int(digits) {
            let isPadded = (len == 2)

            // 2-digit Year
            if len == 2 {
                var score = 6.0
                if nextRaw == "年" { score += 45 }
                if prevRaw.isEmpty || prevRaw == "[" || prevRaw == "【" || prevRaw == "#" || prevRaw == "_" || prevRaw == " " {
                    score += 8
                }
                if val == refYear2 { score += 16 }
                else if (20...35).contains(val) { score += 10 }
                if nextRaw == ":" || prevRaw == ":" { score -= 30 }
                opts.append(singleField(digits, "yy", "两位年", .year, score))
            }

            // Month (1..12)
            if (1...12).contains(val) {
                var score = 10.0
                if nextRaw == "月" { score += 48 }
                if prevRaw == "年" { score += 20 }
                if nextRaw == ":" || prevRaw == ":" { score -= 25 }
                if val == refMonth { score += 8 }
                let pat = isPadded ? "MM" : "M"
                opts.append(singleField(digits, pat, isPadded ? "两位月" : "月", .month, score))
            }

            // Day (1..31)
            if (1...31).contains(val) {
                var score = 10.0
                if nextRaw == "日" || nextRaw == "号" { score += 48 }
                if prevRaw == "月" { score += 22 }
                if nextRaw == ":" || prevRaw == ":" { score -= 25 }
                if val == refDay { score += 8 }
                if val > 12 { score += 8 } // Cannot be month
                let pat = isPadded ? "dd" : "d"
                opts.append(singleField(digits, pat, isPadded ? "两位日" : "日", .day, score))
            }

            // Hour (0..23 or 1..12)
            let validHour = context.hasAMPM ? (1...12).contains(val) : (0...23).contains(val)
            if validHour {
                var score = 10.0
                if nextRaw == "时" || nextRaw == "点" { score += 48 }
                if nextRaw == ":" { score += 26 }
                if prevRaw == " " || prevRaw == "T" || prevRaw == "日" { score += 8 }
                if val == refHour { score += 6 }
                let pat = isPadded ? hourToken2 : hourToken1
                opts.append(singleField(digits, pat, hourLabel, .hour, score))
            }

            // Minute (0..59)
            if (0...59).contains(val) {
                var score = 9.0
                if nextRaw == "分" { score += 48 }
                if prevRaw == ":" || prevRaw == "时" || prevRaw == "点" { score += 28 }
                let pat = isPadded ? "mm" : "m"
                opts.append(singleField(digits, pat, isPadded ? "两位分" : "分", .minute, score))
            }

            // Second (0..59)
            if (0...59).contains(val) {
                var score = 5.0
                if nextRaw == "秒" { score += 48 }
                if prevRaw == ":" || prevRaw == "分" { score += 20 }
                let pat = isPadded ? "ss" : "s"
                opts.append(singleField(digits, pat, isPadded ? "两位秒" : "秒", .second, score))
            }
        } else if len == 4, let val = Int(digits) {
            // Option A: 4-digit Year (e.g. 2026)
            if (1900...2099).contains(val) {
                var score = 34.0
                if nextRaw == "年" { score += 40 }
                if val == refYear { score += 18 }
                else if (2020...2035).contains(val) { score += 12 }
                opts.append(singleField(digits, "yyyy", "四位年", .year, score))
            }

            let p1 = String(digits.prefix(2))
            let p2 = String(digits.suffix(2))
            if let v1 = Int(p1), let v2 = Int(p2) {
                // Option B: MMdd (e.g. 1223)
                if (1...12).contains(v1) && (1...31).contains(v2) {
                    var score = 22.0
                    if v1 == refMonth && v2 == refDay { score += 18 }
                    if v2 > 23 { score += 6 }
                    if prevRaw == "-" || prevRaw == "_" || prevRaw == "/" { score += 6 }
                    opts.append(
                        Interpretation(
                            pattern: "MMdd",
                            segments: [
                                LearnedSegment(rawText: p1, patternToken: "MM", label: "两位月", isField: true),
                                LearnedSegment(rawText: p2, patternToken: "dd", label: "两位日", isField: true)
                            ],
                            fields: [.month, .day],
                            score: score
                        )
                    )
                }

                // Option C: HHmm (e.g. 1557)
                let hValid = context.hasAMPM ? (1...12).contains(v1) : (0...23).contains(v1)
                if hValid && (0...59).contains(v2) {
                    var score = 22.0
                    if v2 > 31 { score += 18 } // Definitely minute, not day!
                    if v1 > 12 { score += 14 } // Definitely 24h hour, not month!
                    if v1 == refHour { score += 8 }
                    if nextRaw.isEmpty || nextRaw == "]" || nextRaw == "】" || nextRaw == " " { score += 6 }
                    opts.append(
                        Interpretation(
                            pattern: "\(hourToken2)mm",
                            segments: [
                                LearnedSegment(rawText: p1, patternToken: hourToken2, label: hourLabel, isField: true),
                                LearnedSegment(rawText: p2, patternToken: "mm", label: "两位分", isField: true)
                            ],
                            fields: [.hour, .minute],
                            score: score
                        )
                    )
                }

                // Option D: yyMM (e.g. 2612)
                if (20...39).contains(v1) && (1...12).contains(v2) {
                    var score = 12.0
                    if v1 == refYear2 && v2 == refMonth { score += 10 }
                    opts.append(
                        Interpretation(
                            pattern: "yyMM",
                            segments: [
                                LearnedSegment(rawText: p1, patternToken: "yy", label: "两位年", isField: true),
                                LearnedSegment(rawText: p2, patternToken: "MM", label: "两位月", isField: true)
                            ],
                            fields: [.year, .month],
                            score: score
                        )
                    )
                }
            }
        } else if len == 6 {
            let c1 = slice(digits, 0, 2)
            let c2 = slice(digits, 2, 2)
            let c3 = slice(digits, 4, 2)
            let y4 = slice(digits, 0, 4)

            // Option A: yyMMdd (e.g. 261223)
            if let v1 = Int(c1), let v2 = Int(c2), let v3 = Int(c3),
               (1...12).contains(v2), (1...31).contains(v3) {
                var score = 34.0
                if v1 == refYear2 { score += 14 }
                if v2 == refMonth && v3 == refDay { score += 14 }
                opts.append(
                    Interpretation(
                        pattern: "yyMMdd",
                        segments: [
                            LearnedSegment(rawText: c1, patternToken: "yy", label: "两位年", isField: true),
                            LearnedSegment(rawText: c2, patternToken: "MM", label: "两位月", isField: true),
                            LearnedSegment(rawText: c3, patternToken: "dd", label: "两位日", isField: true)
                        ],
                        fields: [.year, .month, .day],
                        score: score
                    )
                )
            }

            // Option B: HHmmss (e.g. 155730)
            if let v1 = Int(c1), let v2 = Int(c2), let v3 = Int(c3),
               (0...23).contains(v1), (0...59).contains(v2), (0...59).contains(v3) {
                var score = 26.0
                if v2 > 12 || v3 > 31 { score += 16 }
                opts.append(
                    Interpretation(
                        pattern: "\(hourToken2)mmss",
                        segments: [
                            LearnedSegment(rawText: c1, patternToken: hourToken2, label: hourLabel, isField: true),
                            LearnedSegment(rawText: c2, patternToken: "mm", label: "两位分", isField: true),
                            LearnedSegment(rawText: c3, patternToken: "ss", label: "两位秒", isField: true)
                        ],
                        fields: [.hour, .minute, .second],
                        score: score
                    )
                )
            }

            // Option C: yyyyMM (e.g. 202612)
            if let vy = Int(y4), let vm = Int(c3),
               (1900...2099).contains(vy), (1...12).contains(vm) {
                opts.append(
                    Interpretation(
                        pattern: "yyyyMM",
                        segments: [
                            LearnedSegment(rawText: y4, patternToken: "yyyy", label: "四位年", isField: true),
                            LearnedSegment(rawText: c3, patternToken: "MM", label: "两位月", isField: true)
                        ],
                        fields: [.year, .month],
                        score: 28.0
                    )
                )
            }
        } else if len == 8 {
            let y4 = slice(digits, 0, 4)
            let m2 = slice(digits, 4, 2)
            let d2 = slice(digits, 6, 2)
            // Option A: yyyyMMdd (e.g. 20261223)
            if let vy = Int(y4), let vm = Int(m2), let vd = Int(d2),
               (1900...2099).contains(vy), (1...12).contains(vm), (1...31).contains(vd) {
                var score = 48.0
                if vy == refYear { score += 12 }
                opts.append(
                    Interpretation(
                        pattern: "yyyyMMdd",
                        segments: [
                            LearnedSegment(rawText: y4, patternToken: "yyyy", label: "四位年", isField: true),
                            LearnedSegment(rawText: m2, patternToken: "MM", label: "两位月", isField: true),
                            LearnedSegment(rawText: d2, patternToken: "dd", label: "两位日", isField: true)
                        ],
                        fields: [.year, .month, .day],
                        score: score
                    )
                )
            }

            // Option B: MMddHHmm (e.g. 12231557)
            let p1 = slice(digits, 0, 2), p2 = slice(digits, 2, 2)
            let p3 = slice(digits, 4, 2), p4 = slice(digits, 6, 2)
            if let v1 = Int(p1), let v2 = Int(p2), let v3 = Int(p3), let v4 = Int(p4),
               (1...12).contains(v1), (1...31).contains(v2), (0...23).contains(v3), (0...59).contains(v4) {
                opts.append(
                    Interpretation(
                        pattern: "MMdd\(hourToken2)mm",
                        segments: [
                            LearnedSegment(rawText: p1, patternToken: "MM", label: "两位月", isField: true),
                            LearnedSegment(rawText: p2, patternToken: "dd", label: "两位日", isField: true),
                            LearnedSegment(rawText: p3, patternToken: hourToken2, label: hourLabel, isField: true),
                            LearnedSegment(rawText: p4, patternToken: "mm", label: "两位分", isField: true)
                        ],
                        fields: [.month, .day, .hour, .minute],
                        score: 36.0
                    )
                )
            }
        } else if len == 10 {
            // yyMMddHHmm (e.g. 2612231557)
            let p1 = slice(digits, 0, 2), p2 = slice(digits, 2, 2), p3 = slice(digits, 4, 2)
            let p4 = slice(digits, 6, 2), p5 = slice(digits, 8, 2)
            if let v2 = Int(p2), let v3 = Int(p3), let v4 = Int(p4), let v5 = Int(p5),
               (1...12).contains(v2), (1...31).contains(v3), (0...23).contains(v4), (0...59).contains(v5) {
                opts.append(
                    Interpretation(
                        pattern: "yyMMdd\(hourToken2)mm",
                        segments: [
                            LearnedSegment(rawText: p1, patternToken: "yy", label: "两位年", isField: true),
                            LearnedSegment(rawText: p2, patternToken: "MM", label: "两位月", isField: true),
                            LearnedSegment(rawText: p3, patternToken: "dd", label: "两位日", isField: true),
                            LearnedSegment(rawText: p4, patternToken: hourToken2, label: hourLabel, isField: true),
                            LearnedSegment(rawText: p5, patternToken: "mm", label: "两位分", isField: true)
                        ],
                        fields: [.year, .month, .day, .hour, .minute],
                        score: 52.0
                    )
                )
            }
        } else if len == 12 {
            // Option A: yyyyMMddHHmm (e.g. 202612231557)
            let y4 = slice(digits, 0, 4), m2 = slice(digits, 4, 2), d2 = slice(digits, 6, 2)
            let h2 = slice(digits, 8, 2), min2 = slice(digits, 10, 2)
            if let vy = Int(y4), let vm = Int(m2), let vd = Int(d2), let vh = Int(h2), let vmin = Int(min2),
               (1900...2099).contains(vy), (1...12).contains(vm), (1...31).contains(vd),
               (0...23).contains(vh), (0...59).contains(vmin) {
                opts.append(
                    Interpretation(
                        pattern: "yyyyMMdd\(hourToken2)mm",
                        segments: [
                            LearnedSegment(rawText: y4, patternToken: "yyyy", label: "四位年", isField: true),
                            LearnedSegment(rawText: m2, patternToken: "MM", label: "两位月", isField: true),
                            LearnedSegment(rawText: d2, patternToken: "dd", label: "两位日", isField: true),
                            LearnedSegment(rawText: h2, patternToken: hourToken2, label: hourLabel, isField: true),
                            LearnedSegment(rawText: min2, patternToken: "mm", label: "两位分", isField: true)
                        ],
                        fields: [.year, .month, .day, .hour, .minute],
                        score: 60.0
                    )
                )
            }

            // Option B: yyMMddHHmmss (e.g. 261223155730)
            let p1 = slice(digits, 0, 2), p2 = slice(digits, 2, 2), p3 = slice(digits, 4, 2)
            let p4 = slice(digits, 6, 2), p5 = slice(digits, 8, 2), p6 = slice(digits, 10, 2)
            if let v2 = Int(p2), let v3 = Int(p3), let v4 = Int(p4), let v5 = Int(p5), let v6 = Int(p6),
               (1...12).contains(v2), (1...31).contains(v3), (0...23).contains(v4),
               (0...59).contains(v5), (0...59).contains(v6) {
                opts.append(
                    Interpretation(
                        pattern: "yyMMdd\(hourToken2)mmss",
                        segments: [
                            LearnedSegment(rawText: p1, patternToken: "yy", label: "两位年", isField: true),
                            LearnedSegment(rawText: p2, patternToken: "MM", label: "两位月", isField: true),
                            LearnedSegment(rawText: p3, patternToken: "dd", label: "两位日", isField: true),
                            LearnedSegment(rawText: p4, patternToken: hourToken2, label: hourLabel, isField: true),
                            LearnedSegment(rawText: p5, patternToken: "mm", label: "两位分", isField: true),
                            LearnedSegment(rawText: p6, patternToken: "ss", label: "两位秒", isField: true)
                        ],
                        fields: [.year, .month, .day, .hour, .minute, .second],
                        score: 54.0
                    )
                )
            }
        } else if len == 14 {
            // yyyyMMddHHmmss
            let y4 = slice(digits, 0, 4), m2 = slice(digits, 4, 2), d2 = slice(digits, 6, 2)
            let h2 = slice(digits, 8, 2), min2 = slice(digits, 10, 2), s2 = slice(digits, 12, 2)
            if let vy = Int(y4), let vm = Int(m2), let vd = Int(d2),
               let vh = Int(h2), let vmin = Int(min2), let vs = Int(s2),
               (1900...2099).contains(vy), (1...12).contains(vm), (1...31).contains(vd),
               (0...23).contains(vh), (0...59).contains(vmin), (0...59).contains(vs) {
                opts.append(
                    Interpretation(
                        pattern: "yyyyMMdd\(hourToken2)mmss",
                        segments: [
                            LearnedSegment(rawText: y4, patternToken: "yyyy", label: "四位年", isField: true),
                            LearnedSegment(rawText: m2, patternToken: "MM", label: "两位月", isField: true),
                            LearnedSegment(rawText: d2, patternToken: "dd", label: "两位日", isField: true),
                            LearnedSegment(rawText: h2, patternToken: hourToken2, label: hourLabel, isField: true),
                            LearnedSegment(rawText: min2, patternToken: "mm", label: "两位分", isField: true),
                            LearnedSegment(rawText: s2, patternToken: "ss", label: "两位秒", isField: true)
                        ],
                        fields: [.year, .month, .day, .hour, .minute, .second],
                        score: 65.0
                    )
                )
            }
        }

        return opts
    }

    // MARK: - Helpers

    private static func singleField(
        _ raw: String,
        _ pattern: String,
        _ label: String,
        _ field: FieldKind,
        _ score: Double
    ) -> Interpretation {
        Interpretation(
            pattern: pattern,
            segments: [LearnedSegment(rawText: raw, patternToken: pattern, label: label, isField: true)],
            fields: [field],
            score: score
        )
    }

    private static func transitionScore(from a: FieldKind, to b: FieldKind) -> Double {
        switch (a, b) {
        case (.year, .month): return 22
        case (.month, .day): return 22
        case (.day, .hour): return 18
        case (.day, .weekday): return 16
        case (.day, .ampm): return 14
        case (.weekday, .hour): return 16
        case (.weekday, .ampm): return 14
        case (.ampm, .hour): return 20
        case (.hour, .minute): return 24
        case (.minute, .second): return 22
        case (.minute, .ampm): return 16
        case (.second, .ampm): return 16
        case (.month, .year): return 6
        case (.day, .month): return 4
        case (.day, .year): return 4
        case (.year, .day): return -12
        case (.hour, .day): return -18
        case (.minute, .hour): return -22
        case (.second, .minute): return -22
        case (.hour, .month): return -20
        case (.minute, .day): return -20
        default: return 0
        }
    }

    private static func escapeLiteral(_ raw: String) -> String {
        // In Unicode DateFormat (UTS #35), ASCII letters [A-Za-z] and single quote ' must be escaped.
        // Non-ASCII characters (like 年月日) and punctuation (- / : . [ ] space) can be quoted safely
        // if they contain ASCII letters or single quotes.
        if raw == "'" { return "''" }
        let needsQuoting = raw.unicodeScalars.contains { scalar in
            (scalar.value >= 65 && scalar.value <= 90) ||
            (scalar.value >= 97 && scalar.value <= 122)
        }
        if needsQuoting {
            return "'\(raw.replacingOccurrences(of: "'", with: "''"))'"
        }
        return raw
    }

    private static func slice(_ str: String, _ offset: Int, _ length: Int) -> String {
        let start = str.index(str.startIndex, offsetBy: offset)
        let end = str.index(start, offsetBy: length)
        return String(str[start..<end])
    }

    private static func mergeAdjacentLiterals(_ segments: [LearnedSegment]) -> [LearnedSegment] {
        var result: [LearnedSegment] = []
        for seg in segments {
            if !seg.isField, let last = result.last, !last.isField {
                result[result.count - 1] = LearnedSegment(
                    rawText: last.rawText + seg.rawText,
                    patternToken: last.patternToken + seg.patternToken,
                    label: "原样",
                    isField: false
                )
            } else {
                result.append(seg)
            }
        }
        return result
    }

    private static func summarize(fields: [FieldKind], pattern: String) -> String {
        let names: [FieldKind: String] = [
            .year: "年", .month: "月", .day: "日",
            .hour: pattern.contains("hh") || pattern.contains("h") ? "12时" : "24时",
            .minute: "分", .second: "秒", .weekday: "星期", .ampm: "上下午"
        ]
        let list = fields.compactMap { names[$0] }
        return list.joined(separator: "·")
    }
}
