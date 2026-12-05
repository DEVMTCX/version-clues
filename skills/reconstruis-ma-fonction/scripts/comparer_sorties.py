"""Comparer deux petits fichiers JSON. Utiliser des identifiants de cas fictifs."""
import argparse
from decimal import Decimal, InvalidOperation
import json
import os
from pathlib import Path
import stat

MAX_BYTES = 1_048_576
MAX_CASES = 2_000
MAX_ID = 80
MAX_DEPTH = 64
MAX_DISPLAY = 20


def unique(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError
        obj[key] = value
    return obj


def bad_number(_value):
    raise ValueError


def check_depth(value, depth=0):
    if depth > MAX_DEPTH:
        raise ValueError
    if isinstance(value, dict):
        for child in value.values():
            check_depth(child, depth + 1)
    elif isinstance(value, list):
        for child in value:
            check_depth(child, depth + 1)


def read(path):
    flags = os.O_RDONLY | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    if not Path(path).is_file():
        raise ValueError
    with os.fdopen(os.open(path, flags), "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_BYTES:
            raise ValueError
        raw = stream.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError
    value = json.loads(raw.decode("utf-8"), object_pairs_hook=unique, parse_float=Decimal,
                       parse_constant=bad_number)
    if not isinstance(value, dict) or not 1 <= len(value) <= MAX_CASES:
        raise ValueError
    if any(not key.strip() or len(key) > MAX_ID or not key.isprintable() for key in value):
        raise ValueError
    check_depth(value)
    return value


def same(left, right):
    if type(left) is not type(right):
        return False
    if isinstance(left, dict):
        return left.keys() == right.keys() and all(same(left[k], right[k]) for k in left)
    if isinstance(left, list):
        return len(left) == len(right) and all(same(a, b) for a, b in zip(left, right))
    return left == right


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("attendus")
    parser.add_argument("predictions")
    args = parser.parse_args()
    try:
        expected, actual = read(args.attendus), read(args.predictions)
        shared = expected.keys() & actual.keys()
        failed = sorted(key for key in shared if not same(expected[key], actual[key]))
        missing = sorted(expected.keys() - actual.keys())
        extra = sorted(actual.keys() - expected.keys())
    except (OSError, ValueError, RecursionError, InvalidOperation):
        parser.exit(2, "Comparaison impossible. Vérifiez les fichiers JSON et les limites indiquées.\n")
    groups = {"ecarts": failed, "manquants": missing, "inattendus": extra}
    report = {"concordants": len(shared) - len(failed), "attendus": len(expected),
              "totaux": {name: len(items) for name, items in groups.items()},
              "listes_tronquees": any(len(items) > MAX_DISPLAY for items in groups.values())}
    report.update({name: items[:MAX_DISPLAY] for name, items in groups.items()})
    print(json.dumps(report, ensure_ascii=True))
    return int(bool(failed or missing or extra))


if __name__ == "__main__":
    raise SystemExit(main())
