"""Count authenticated team ballots from the dedicated GitHub issue."""
import base64
import datetime
import json
import os
import re
import urllib.error
import urllib.request


PREFIX = "TME-SIZE-VOTE "
RESULT_BRANCH = "size-review-results"
RESULT_PATH = "scores.json"
TEAM_REPO = "djorchard/thats-my-egg-wiki"


def parse_ballot(body):
    lines = [line.strip() for line in body.splitlines() if line.strip().startswith(PREFIX)]
    if len(lines) != 1 or len(lines[0]) > 650:
        return None
    try:
        row = json.loads(lines[0][len(PREFIX):])
    except ValueError:
        return None
    if not isinstance(row, dict) or set(row) != {"creature", "revision", "score"}:
        return None
    creature, revision, score = row["creature"], row["revision"], row["score"]
    if not isinstance(creature, str) or not 1 <= len(creature) <= 96 or not creature.isprintable():
        return None
    if not isinstance(revision, str) or not re.fullmatch(r"[0-9a-f]{64}", revision):
        return None
    if score is not None and (type(score) is not int or not -3 <= score <= 3):
        return None
    return creature, revision, score


def tally(comments, team):
    votes = {}
    for comment in comments:
        author = comment.get("user") or {}
        if author.get("type") != "User" or author.get("id") not in team:
            continue
        ballot = parse_ballot(comment.get("body") or "")
        if not ballot:
            continue
        creature, revision, score = ballot
        key = (creature, revision, author["id"])
        # Sorting also makes edits, repeated submissions and equal timestamps deterministic.
        event = (comment["updated_at"], int(comment["id"]))
        if key not in votes or event > votes[key][0]:
            votes[key] = (event, score)
    snapshots = {}
    for (creature, revision, _), (_, score) in sorted(votes.items()):
        if score is None:
            continue
        counts = snapshots.setdefault(creature, {}).setdefault(revision, [0] * 7)
        counts[score + 3] += 1
    return snapshots


def api(path, method="GET", data=None, allow_missing=False):
    request = urllib.request.Request(
        "https://api.github.com/repos/" + TEAM_REPO + "/" + path,
        headers={
            "Authorization": "Bearer " + os.environ["GITHUB_TOKEN"],
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "thats-my-egg-size-review",
        },
        data=None if data is None else json.dumps(data).encode(),
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        if allow_missing and error.code == 404:
            return None
        raise


def main():
    team = set(json.loads(os.environ["SIZE_REVIEW_TEAM_IDS"]))
    if not team or not all(type(person) is int and person > 0 for person in team):
        raise ValueError("The size review team has not been configured")
    issue = int(os.environ["SIZE_REVIEW_ISSUE"])
    comments, page = [], 1
    while True:
        batch = api(f"issues/{issue}/comments?per_page=100&page={page}")
        comments.extend(batch)
        if len(batch) < 100:
            break
        page += 1
    scores = tally(comments, team)
    previous = api(f"contents/{RESULT_PATH}?ref={RESULT_BRANCH}", allow_missing=True)
    if previous:
        old = json.loads(base64.b64decode(previous["content"]))
        if old.get("issue") == issue and old.get("scores") == scores:
            print("The shared scores are current.")
            return
    result = {
        "format": 1, "issue": issue, "scores": scores,
        "updatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
    }
    body = {
        "message": "Update creature size review totals",
        "branch": RESULT_BRANCH,
        "content": base64.b64encode((json.dumps(result, separators=(",", ":"), ensure_ascii=False) + "\n").encode()).decode(),
    }
    if previous:
        body["sha"] = previous["sha"]
    api(f"contents/{RESULT_PATH}", "PUT", body)
    print(f"Published totals for {sum(len(r) for r in scores.values())} creature previews.")


if __name__ == "__main__":
    main()
