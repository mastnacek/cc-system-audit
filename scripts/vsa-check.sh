#!/usr/bin/env bash
# vsa-check.sh — hlídá hranice vertikálních řezů (VSA) v hooks/.
#
# Struktura:
#   hooks/register.tsx          kořen kompozice (smí importovat cokoli)
#   hooks/features/<řez>/**     jedna složka = jedna funkce
#   hooks/shared/**             sdílené jádro (technika bez obchodní logiky, hluboké moduly)
#
# Výstup: každé porušení jako "soubor:řádek: zpráva", exit 1; jinak "VSA OK (<n> files)".
# Kontrolují se všechny *.ts a *.tsx pod hooks/ kromě *.test.ts a jména skillů proti příkazům.
set -euo pipefail

ROOT="$(realpath -m "$(dirname "${BASH_SOURCE[0]}")/..")"
cd "$ROOT"

HOOKS="$ROOT/hooks"
FEATURES="$HOOKS/features"
SHARED="$HOOKS/shared"

violations=0
report() { # $1=soubor (relativně) $2=řádek $3=zpráva
  printf '%s:%s: %s\n' "$1" "$2" "$3"
  violations=$((violations + 1))
}

# Seznam kontrolovaných souborů (testy se přeskakují: smí sahat do vnitřností).
mapfile -t FILES < <(find hooks -type f \( -name '*.ts' -o -name '*.tsx' \) ! -name '*.test.ts' | sort)

# Regulární výraz pro řetězec v uvozovkách a pro `from "..."` / `import("...")`.
STR_RE='["'"'"']([^"'"'"']+)["'"'"']'
IMPORT_GREP='(from[[:space:]]+|import\()["'"'"'][^"'"'"']+["'"'"']'

# Čistý bash místo realpath/dirname: na Windows stojí každý spuštěný proces až stovky ms.
normalize() { # $1=absolutní cesta s ./ a ../ -> výsledek v NORM
  local part out=()
  local IFS=/
  for part in $1; do
    case "$part" in
      '' | .) ;;
      ..) ((${#out[@]})) && unset "out[$((${#out[@]} - 1))]" ;;
      *) out+=("$part") ;;
    esac
  done
  NORM="/${out[*]}"
}

# Oba greppy jednou přes všechny soubory; řádky se rozdělí podle jména souboru.
declare -A IMPORTS=() FETCHES=()
if ((${#FILES[@]})); then
  while IFS= read -r m; do IMPORTS["${m%%:*}"]+="${m#*:}"$'\n'; done < <(grep -HnoE "$IMPORT_GREP" "${FILES[@]}" || true)
  while IFS= read -r m; do FETCHES["${m%%:*}"]+="${m#*:}"$'\n'; done < <(grep -HnF '$.http.fetch' "${FILES[@]}" || true)
fi

for file in "${FILES[@]}"; do
  abs="$ROOT/$file"
  dir="${abs%/*}"

  # Řez, ve kterém soubor leží (prázdné, pokud není pod hooks/features/<řez>/).
  slice=""
  if [[ "$abs" == "$FEATURES"/*/* ]]; then
    rest="${abs#"$FEATURES"/}"
    slice="${rest%%/*}"
  fi

  # --- Pravidla 1–2: importy ----------------------------------------------
  while IFS= read -r match; do
    [[ -n "$match" ]] || continue
    line="${match%%:*}"
    text="${match#*:}"
    [[ "$text" =~ $STR_RE ]] || continue
    spec="${BASH_REMATCH[1]}"
    [[ "$spec" == .* ]] || continue # jen relativní cesty (balíčky jako "claude-code" ignorujeme)

    normalize "$dir/$spec"; target="$NORM"
    target="${target%.tsx}"; target="${target%.ts}"; target="${target%.js}"

    # 1) Řez nesmí záviset na jiném řezu. Proč: řez musí jít smazat jako celek
    #    (složka pryč = funkce pryč), aniž by se rozbil kdokoli jiný.
    if [[ -n "$slice" && "$target" == "$FEATURES"/*/* ]]; then
      rest="${target#"$FEATURES"/}"
      other="${rest%%/*}"
      if [[ "$other" != "$slice" ]]; then
        report "$file" "$line" "řez '$slice' importuje z jiného řezu '$other' ($spec)"
      fi
    fi

    # 2) Sdílené jádro nesmí znát funkce ani kořen kompozice. Proč: závislosti
    #    míří dolů (register -> features -> shared); opačný směr dělá cykly.
    if [[ "$abs" == "$SHARED"/* ]]; then
      if [[ "$target" == "$FEATURES"/* || "$target" == "$FEATURES" ]]; then
        report "$file" "$line" "shared importuje z hooks/features ($spec)"
      elif [[ "$target" == "$HOOKS/register" ]]; then
        report "$file" "$line" "shared importuje hooks/register ($spec)"
      fi
    fi
  done <<<"${IMPORTS[$file]:-}"

  # --- Pravidlo 3: síť patří jen sdílenému jádru ---------------------------
  # Proč: jedno místo pro HTTP (klíče, chyby, opakování, telemetrie); řezy volají
  # shared, ne přímo $.http.fetch.
  if [[ "$abs" != "$SHARED"/* ]]; then
    while IFS= read -r match; do
      [[ -n "$match" ]] || continue
      report "$file" "${match%%:*}" 'použití "$.http.fetch" mimo hooks/shared (síť je úkol sdíleného jádra)'
    done <<<"${FETCHES[$file]:-}"
  fi
done

# --- Pravidlo 4: skill se nesmí jmenovat jako příkaz pluginu ---------------
# Proč: napsaný /zmena ok pak otevřel stejnojmenný skill místo schválení.
mapfile -t COMMANDS < <(grep -hoE 'command\.register\(\{ name: "[^"]+"' "${FILES[@]}" | sed -E 's/.*"([^"]+)"$/\1/')
((${#COMMANDS[@]})) || report hooks 0 "nenalezen žádný registrovaný příkaz, kontrola jmen nic neověřila"
for skill in skills/*/SKILL.md; do
  name="$(sed -n 's/^name: *//p' "$skill" | head -1)"
  dir="${skill#skills/}"; dir="${dir%/SKILL.md}"
  for command in "${COMMANDS[@]}"; do
    if [[ "$name" == "$command" || "$dir" == "$command" ]]; then
      report "$skill" 2 "skill se jmenuje stejně jako příkaz /$command"
    fi
  done
done

if ((violations > 0)); then
  exit 1
fi
echo "VSA OK (${#FILES[@]} files)"
