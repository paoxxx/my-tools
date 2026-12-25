import Foundation

@main
struct LearnerTestRunner {
    static func main() {
        var comps = DateComponents()
        comps.calendar = Calendar(identifier: .gregorian)
        comps.year = 2026
        comps.month = 12
        comps.day = 23
        comps.hour = 15
        comps.minute = 57
        comps.second = 30
        let refDate = comps.date!

        let testCases: [(example: String, expectedPattern: String)] = [
            ("26-1223-1557", "yy-MMdd-HHmm"),
            ("2026-12-23 15:57", "yyyy-MM-dd HH:mm"),
            ("20261223-1557", "yyyyMMdd-HHmm"),
            ("261223_1557", "yyMMdd_HHmm"),
            ("2026/12/23 15:57:30", "yyyy/MM/dd HH:mm:ss"),
            ("2026年12月23日 15时57分", "yyyy年MM月dd日 HH时mm分"),
            ("2026年12月23日 15:57", "yyyy年MM月dd日 HH:mm"),
            ("26年12月23日 15点57分", "yy年MM月dd日 HH点mm分"),
            ("[26-1223-1557] ", "[yy-MMdd-HHmm] "),
            ("笔记_26-1223-1557", "笔记_yy-MMdd-HHmm"),
            ("2026-12-23 周三 15:57", "yyyy-MM-dd EEE HH:mm"),
            ("2026-12-23 03:57 PM", "yyyy-MM-dd hh:mm a"),
            ("12-23 15:57", "MM-dd HH:mm"),
            ("202612231557", "yyyyMMddHHmm")
        ]

        var passed = 0
        var failed = 0

        for tc in testCases {
            let candidates = FormatLearner.learn(from: tc.example, referenceDate: refDate)
            let top = candidates.first
            let rendered = top.map { TimeFormatRenderer.render(pattern: $0.pattern, date: refDate) } ?? "<none>"
            let ok = (top?.pattern == tc.expectedPattern) || (rendered == tc.example)
            if ok {
                passed += 1
                print("[PASS] \"\(tc.example)\" -> pattern=\"\(top?.pattern ?? "")\" -> rendered=\"\(rendered)\"")
            } else {
                failed += 1
                print("[FAIL] \"\(tc.example)\"")
                print("       expected: \(tc.expectedPattern)")
                print("       got:      \(top?.pattern ?? "<none>") (rendered: \(rendered))")
                for (i, c) in candidates.enumerated() {
                    print("       cand[\(i)]: \(c.pattern) (conf: \(String(format: "%.2f", c.confidence)))")
                }
            }
        }

        print("\nSummary: \(passed) passed, \(failed) failed out of \(testCases.count)")
        if failed > 0 {
            exit(1)
        }
    }
}
