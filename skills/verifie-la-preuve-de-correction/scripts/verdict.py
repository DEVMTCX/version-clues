"""Classer deux résultats déjà observés. Ce script n'exécute pas le test du produit."""
import argparse
import json

VERDICTS = {
    ("echec", "reussite"): "Le test distingue les deux versions pour ce cas.",
    ("reussite", "reussite"): "Les deux versions réussissent. Ce test ne distingue pas la correction.",
    ("echec", "echec"): "Le résultat promis n’a été obtenu sur aucune des deux versions.",
    ("reussite", "echec"): "Régression possible sur ce cas.",
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    etats = ("reussite", "echec", "inconnu")
    parser.add_argument("avant", choices=etats)
    parser.add_argument("apres", choices=etats)
    parser.add_argument("--conditions", required=True, choices=("comparables", "differentes", "inconnues"))
    args = parser.parse_args()
    verdict = "Comparaison indéterminée."
    if args.conditions == "comparables":
        verdict = VERDICTS.get((args.avant, args.apres), verdict)
    print(json.dumps({"avant": args.avant, "apres": args.apres, "conditions": args.conditions,
                      "verdict": verdict}, ensure_ascii=False))


if __name__ == "__main__":
    main()
