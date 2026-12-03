#!/usr/bin/env bash
# shellcheck disable=SC2329  # check helpers are called indirectly via check()
# Tests for kids/update. Hermetic: temporary repos, a stub gh, no network.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
UPDATE="$HERE/update"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

export GIT_CONFIG_GLOBAL=/dev/null
export GIT_CONFIG_NOSYSTEM=1
export KIDS_POLL_SECONDS=0

FAILED=0
FORK_URL="https://github.com/testowner/fork.git"

# Stub gh: logs its arguments, answers from files in $KIDS_FIXTURES.
mkdir -p "$TMP/bin"
cat > "$TMP/bin/gh" <<'STUB'
#!/usr/bin/env bash
echo "$*" >> "$KIDS_GH_LOG"
fx="$KIDS_FIXTURES"
now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
sha="$(git rev-parse HEAD)"
case "$1 $2" in
  "release view")
    if [ -e "$fx/release_exists" ] || [ -e "$fx/released" ]; then
      echo "https://github.com/testowner/fork/releases/tag/$3"
      exit 0
    fi
    echo "release not found" >&2
    exit 1
    ;;
  "workflow run")
    : > "$fx/dispatched_$3"
    case "$3" in kids-release.yml) : > "$fx/released" ;; esac
    exit 0
    ;;
  "run list")
    case "$*" in
      *kids-release.yml*) wf=kids-release.yml; id=222 ;;
      *) wf=build-pipeline.yml; id=111 ;;
    esac
    # A run of this very commit already existed before the dispatch (its id is
    # higher than the new one, so picking it by "newest" would be wrong).
    out="{\"databaseId\":999,\"headSha\":\"$sha\"}"
    if [ -e "$fx/dispatched_$wf" ]; then
      # After a dispatch: a new run of another commit (highest id) and,
      # unless the case says otherwise, the new run of this commit.
      out="$out,{\"databaseId\":9999,\"headSha\":\"0000000000000000000000000000000000000000\"}"
      [ -e "$fx/no_fresh_run" ] || out="$out,{\"databaseId\":$id,\"headSha\":\"$sha\"}"
    fi
    echo "[$out]"
    exit 0
    ;;
  "run watch")
    exit 0
    ;;
  "run view")
    case "$*" in
      *"--json status"*)
        # in_progress_<id> holds how many status reads answer in_progress
        # before the run completes ("forever" never completes).
        n=0; [ -e "$fx/status_reads_$3" ] && n="$(cat "$fx/status_reads_$3")"
        echo $((n + 1)) > "$fx/status_reads_$3"
        limit=0; [ -e "$fx/in_progress_$3" ] && limit="$(cat "$fx/in_progress_$3")"
        if [ "$limit" = forever ] || [ "$n" -lt "$limit" ]; then
          echo '{"status":"in_progress"}'
        else
          echo '{"status":"completed"}'
        fi
        exit 0
        ;;
    esac
    if [ "$3" = 222 ]; then
      printf '{"url":"https://github.com/testowner/fork/actions/runs/222","conclusion":"%s","jobs":[]}\n' \
        "$(cat "$fx/release_conclusion")"
    else
      printf '{"url":"https://github.com/testowner/fork/actions/runs/111","conclusion":"completed","jobs":%s}\n' \
        "$(cat "$fx/jobs.json")"
    fi
    exit 0
    ;;
esac
echo "stub gh: unexpected call: $*" >&2
exit 99
STUB
chmod +x "$TMP/bin/gh"

mkgit() { git -C "$1" config user.name Test; git -C "$1" config user.email test@example.com; git -C "$1" config commit.gpgsign false; }

# jobs <browser> <android> [windows]  -> writes jobs.json
jobs() {
  printf '[{"name":"Browser Tests","conclusion":"%s"},{"name":"Build (Android)","conclusion":"%s"},{"name":"Build (Windows)","conclusion":"%s"}]\n' \
    "$1" "$2" "${3:-success}" > "$FX/jobs.json"
}

# new_env: builds $T/up, $T/origin.git, $T/work (on kids, one commit ahead).
new_env() {
  T="$(mktemp -d "$TMP/case.XXXXXX")"
  FX="$T/fx"; mkdir -p "$FX"
  export KIDS_FIXTURES="$FX" KIDS_GH_LOG="$T/gh.log"
  : > "$KIDS_GH_LOG"
  jobs success success
  echo success > "$FX/release_conclusion"

  git init -q -b main "$T/up"; mkgit "$T/up"
  printf 'one\ntwo\nthree\n' > "$T/up/app.txt"
  printf '{ "name": "maxplus", "version": "1.2.3" }\n' > "$T/up/package.json"
  git -C "$T/up" add . && git -C "$T/up" commit -q -m base

  git init -q --bare -b main "$T/origin.git"
  git clone -q "$T/up" "$T/work"; mkgit "$T/work"
  git -C "$T/work" remote rename origin upstream
  git -C "$T/work" remote add origin "$FORK_URL"
  git -C "$T/work" config "url.$T/origin.git.insteadOf" "$FORK_URL"
  git -C "$T/work" checkout -q -b kids
  printf 'kids\ntwo\nthree\n' > "$T/work/app.txt"
  git -C "$T/work" commit -q -am "kids change"
  git -C "$T/work" push -q origin kids
  ORIGIN_KIDS="$(origin_kids)"
}

origin_kids() { git --git-dir="$T/origin.git" rev-parse kids; }
upstream_commit() { # <file> <content> : commit to upstream main
  printf '%s\n' "$2" > "$T/up/$1"; git -C "$T/up" add . && git -C "$T/up" commit -q -m "upstream $1"
  git -C "$T/work" fetch -q upstream
}
run_update() { OUT="$(cd "$T/work" && PATH="$TMP/bin:$PATH" "$UPDATE" 2>&1)"; RC=$?; }

# check <description> <command...>: records a failed assertion.
PROBLEMS=""
check() { local d="$1"; shift; if ! "$@" >/dev/null 2>&1; then PROBLEMS="$PROBLEMS [$d]"; fi; }
no_gh_calls() { [ ! -s "$KIDS_GH_LOG" ]; }
log_has() { grep -Eq -- "$1" "$KIDS_GH_LOG"; }
log_lacks() { ! grep -Eq -- "$1" "$KIDS_GH_LOG"; }
out_has() { grep -Fq -- "$1" <<<"$OUT"; }
out_has_re() { grep -Eq -- "$1" <<<"$OUT"; }
status_reads() { [ "$(cat "$FX/status_reads_$1" 2>/dev/null)" = "$2" ]; }
rc_is() { [ "$RC" = "$1" ]; }
origin_unchanged() { [ "$(origin_kids)" = "$ORIGIN_KIDS" ]; }
rebase_running() { [ -d "$T/work/.git/rebase-merge" ] || [ -d "$T/work/.git/rebase-apply" ]; }
origin_is_head() { [ "$(origin_kids)" = "$(git -C "$T/work" rev-parse HEAD)" ]; }

finish() { # <name>
  if [ -z "$PROBLEMS" ]; then echo "ok $1"; else echo "FAIL $1:$PROBLEMS"; printf '%s\n' "${OUT//$'\n'/$'\n'    | }"; FAILED=1; fi
  PROBLEMS=""
}

# 1. dirty tree
new_env
echo "uncommitted" >> "$T/work/app.txt"
run_update
check "exit 1" rc_is 1
check "gh log empty" no_gh_calls
check "nothing pushed" origin_unchanged
finish "dirty tree"

# 2. wrong branch
new_env
git -C "$T/work" checkout -q main
run_update
check "exit 1" rc_is 1
check "gh log empty" no_gh_calls
finish "wrong branch"

# 3. conflict
new_env
upstream_commit app.txt "upstream-edit"$'\ntwo\nthree'
run_update
check "exit 2" rc_is 2
check "names app.txt" out_has "app.txt"
check "says nothing published" out_has "Nothing was published."
check "origin unchanged" origin_unchanged
check "rebase in progress" rebase_running
check "no workflow run" log_lacks "workflow run"
finish "conflict"

# 4. nothing new
new_env
upstream_commit other.txt "x"
: > "$FX/release_exists"
run_update
check "exit 0" rc_is 0
check "says Nothing new" out_has "Nothing new"
check "prints the tag" out_has_re "^Tag: kids-1\.2\.3-[0-9a-f]{7}$"
check "no workflow run" log_lacks "workflow run"
check "nothing pushed" origin_unchanged
finish "nothing new"

# 5. android build failed
new_env
upstream_commit other.txt "x"
jobs success failure
run_update
check "exit 3" rc_is 3
check "pushed rebased HEAD" origin_is_head
check "build pipeline dispatched" log_has "workflow run build-pipeline.yml"
check "no release dispatch" log_lacks "kids-release.yml"
check "names Android" out_has "Build (Android)"
finish "android build failed"

# 6. tests failed
new_env
upstream_commit other.txt "x"
jobs failure skipped
run_update
check "exit 3" rc_is 3
check "names Browser Tests" out_has "Browser Tests"
check "no release dispatch" log_lacks "kids-release.yml"
check "says nothing published" out_has "Nothing was published."
finish "tests failed"

# 7. other platform failed
new_env
upstream_commit other.txt "x"
jobs success success failure
run_update
check "exit 0" rc_is 0
check "release dispatched with run id and tag" \
  log_has "workflow run kids-release.yml --ref kids -f run_id=111 -f tag=kids-1.2.3-[0-9a-f]{7}( |$)"
check "says Released:" out_has "Released:"
finish "other platform failed"

# 8. release failed
new_env
upstream_commit other.txt "x"
echo failure > "$FX/release_conclusion"
run_update
check "exit 4" rc_is 4
check "release dispatched" log_has "workflow run kids-release.yml"
check "gives release run url" out_has "actions/runs/222"
check "exit message names the tag" out_has_re "kids-release\.yml.*run_id=111.*tag=kids-1\.2\.3-[0-9a-f]{7}"
finish "release failed"

# 10. (extra) second run while the rebase is still stopped
new_env
upstream_commit app.txt "upstream-edit"$'\ntwo\nthree'
run_update
: > "$KIDS_GH_LOG"
run_update
check "exit 1" rc_is 1
check "mentions rebase --continue" out_has "git rebase --continue"
check "mentions rebase --abort" out_has "git rebase --abort"
check "says nothing published" out_has "Nothing was published."
check "no checkout advice" bash -c '! grep -Fq "git checkout" <<<"$0"' "$OUT"
check "no gh calls" no_gh_calls
check "rebase still in progress" rebase_running
finish "rerun during rebase"

# 9. (extra) only a pre-existing run of this commit exists: the script must not adopt it
new_env
upstream_commit other.txt "x"
: > "$FX/no_fresh_run"
run_update
check "exit 3" rc_is 3
check "no release dispatch" log_lacks "kids-release.yml"
finish "existing run ignored"

# 11. (extra) the watch returns early while the build is still running
new_env
upstream_commit other.txt "x"
echo 2 > "$FX/in_progress_111"
run_update
check "exit 0" rc_is 0
check "build status read until completed" status_reads 111 3
check "release status read" status_reads 222 1
check "says Released:" out_has "Released:"
finish "build still running after watch"

# 12. (extra) the build never completes while we wait
new_env
upstream_commit other.txt "x"
echo forever > "$FX/in_progress_111"
run_update
check "exit 3" rc_is 3
check "says still running" out_has "still running"
check "gives build url" out_has "actions/runs/111"
check "says nothing published" out_has "Nothing was published."
check "no release dispatch" log_lacks "kids-release.yml"
finish "build never completes"

# 13. (extra) the release never completes while we wait
new_env
upstream_commit other.txt "x"
echo forever > "$FX/in_progress_222"
run_update
check "exit 4" rc_is 4
check "says still running" out_has "still running"
check "gives release run url" out_has "actions/runs/222"
check "exit message names the tag" out_has_re "tag=kids-1\.2\.3-[0-9a-f]{7}"
check "no Released: line" bash -c '! grep -Fq "Released:" <<<"$0"' "$OUT"
finish "release never completes"

exit "$FAILED"
