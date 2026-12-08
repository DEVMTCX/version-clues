"""Classify two results already observed. This script does not run the product's test."""
import argparse
import json

VERDICTS = {
    ("fail", "pass"): "The test distinguishes the two versions for this case.",
    ("pass", "pass"): "Both versions pass. This test does not distinguish the fix.",
    ("fail", "fail"): "The promised result was obtained on neither version.",
    ("pass", "fail"): "Possible regression on this case.",
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    states = ("pass", "fail", "unknown")
    parser.add_argument("before", choices=states)
    parser.add_argument("after", choices=states)
    parser.add_argument("--conditions", required=True, choices=("comparable", "different", "unknown"))
    args = parser.parse_args()
    verdict = "Comparison undetermined."
    if args.conditions == "comparable":
        verdict = VERDICTS.get((args.before, args.after), verdict)
    print(json.dumps({"before": args.before, "after": args.after, "conditions": args.conditions,
                      "verdict": verdict}, ensure_ascii=False))


if __name__ == "__main__":
    main()
