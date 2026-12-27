import Foundation

public struct TerminalLaunch {
    private let assignment: String

    public init?(_ assignment: String) {
        let pattern = #"^(DEMO|APP|PROJECT|TEST|EXAMPLE|MY)_[A-Z0-9_]{1,38}=[a-zA-Z0-9_-]{1,24}\z"#
        guard assignment.range(of: pattern, options: .regularExpression) != nil else { return nil }
        self.assignment = assignment
    }

    public func write(in folder: URL) throws {
        let script = """
        #!/bin/zsh -f
        export SPARK_EXPORT_DIR="${0:A:h}"
        export SPARK_PREVIOUS_ZDOTDIR="${ZDOTDIR-}" SPARK_HAS_ZDOTDIR="${+ZDOTDIR}"
        export ZDOTDIR="$SPARK_EXPORT_DIR"
        exec /bin/zsh -il
        """
        let startup = """
        if [[ "$SPARK_HAS_ZDOTDIR" == 1 ]]; then
            export ZDOTDIR="$SPARK_PREVIOUS_ZDOTDIR"
        else
            unset ZDOTDIR
        fi
        unset SPARK_HAS_ZDOTDIR SPARK_PREVIOUS_ZDOTDIR
        typeset -gr _spark_export_dir="$SPARK_EXPORT_DIR"
        unset SPARK_EXPORT_DIR
        [[ ! -r "${ZDOTDIR-$HOME}/.zshenv" ]] || source "${ZDOTDIR-$HOME}/.zshenv"
        _spark_export_once() {
            emulate -L zsh
            precmd_functions=("${(@)precmd_functions:#_spark_export_once}")
            unfunction _spark_export_once
            export \(assignment) || return 1
            [[ "$(/usr/bin/printenv \(assignment.prefix { $0 != "=" }))" == "\(assignment.split(separator: "=")[1])" ]] || return 1
            /bin/rm -f -- "$_spark_export_dir/.zshenv" "$_spark_export_dir/Spark.command"
            /bin/rmdir -- "$_spark_export_dir"
        }
        precmd_functions+=(_spark_export_once)
        """
        try startup.write(to: folder.appendingPathComponent(".zshenv"), atomically: true, encoding: .utf8)
        try script.write(to: folder.appendingPathComponent("Spark.command"), atomically: true, encoding: .utf8)
    }
}
